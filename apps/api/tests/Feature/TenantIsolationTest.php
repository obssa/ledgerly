<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Tenancy\Models\BelongsToCompany;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Routing\Middleware\ThrottleRequestsWithRedis;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * SECURITY.md task S1: two companies, and company B's ids sent by a user of company A in the header, the URL
 * and the body. The answer is 403 or 404 (or a validation refusal), never B's data.
 *
 * The route list is read from the router, so a new company route is covered the moment it exists, and a new
 * route parameter fails the suite until it gets a fixture below.
 *
 * Each wall is also tested on its own, so removing one is caught even though the other would still hold:
 *   - row-level security, with the Eloquent company scope switched off;
 *   - the Eloquent company scope, on the owner connection where row-level security does not apply.
 */
final class TenantIsolationTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $a;

    /** @var array<string, string> */
    private array $b;

    private User $userA;

    protected function setUp(): void
    {
        parent::setUp();
        // Every company route, twice over, as one user: more than the API's limit of requests a minute. Not what this test is about.
        // The general API limit runs as ThrottleApiRequests (its own store); every class that throttles is left out.
        $this->withoutMiddleware([ThrottleRequests::class, ThrottleRequestsWithRedis::class, \App\Http\Middleware\ThrottleApiRequests::class]);
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);

        $this->b = $this->companyWithRecords('b@example.test', 'Company B Trading');
        $this->b['bank_deposit'] = $this->depositIn($this->b);
        $this->b['transfer'] = $this->transferIn($this->b);
        $this->b['transaction_draft'] = $this->draftIn($this->b);
        $this->b['credit_application'] = $this->creditAppliedIn($this->b);
        $this->b['assist_event'] = $this->preparedIn($this->b);
        $this->a = $this->companyWithRecords('a@example.test', 'Company A Trading');
        $this->a['bank_deposit'] = $this->depositIn($this->a);
        $this->a['transfer'] = $this->transferIn($this->a);
        $this->a['transaction_draft'] = $this->draftIn($this->a);
        $this->a['credit_application'] = $this->creditAppliedIn($this->a);
        $this->userA = $this->lastUser;
        $this->actingAs($this->userA, 'sanctum');
    }

    /**
     * A bank deposit in the company (as its owner, signed in last): 5.00 of the owner's money banked. Made here, not in
     * the shared fixture, so the other tests' ledger figures stay as they are.
     *
     * @param  array<string, string>  $ids
     */
    private function depositIn(array $ids): string
    {
        return $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $ids['bank'],
            'lines' => [['account_id' => $ids['equity'], 'amount' => '5', 'description' => 'Owner put in']]], ['X-Company-Id' => $ids['company']])
            ->assertCreated()->json('id');
    }

    /**
     * A transfer in the company (148, as its owner, signed in last): 5.00 from the bank to the cash on hand. Made here, not
     * in the shared fixture, for the same reason.
     *
     * @param  array<string, string>  $ids
     */
    private function transferIn(array $ids): string
    {
        $cash = $this->owner()->table('accounts')->where(['company_id' => $ids['company'], 'code' => '1000'])->value('id');

        return $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-10', 'from_account_id' => $ids['bank'], 'to_account_id' => $cash, 'amount' => '5'],
            ['X-Company-Id' => $ids['company']])->assertCreated()->json('id');
    }

    /**
     * A credit applied in the company (169 names one in its route), by its owner: a credit note of 5.00 on the fixture's
     * invoice, approved, which applies it to that invoice. Made here, not in the shared fixture, for the same reason.
     *
     * @param  array<string, string>  $ids
     */
    private function creditAppliedIn(array $ids): string
    {
        $h = ['X-Company-Id' => $ids['company']];
        $credit = $this->postJson("/api/v1/invoices/{$ids['invoice']}/credit-notes", ['issue_date' => '2026-11-05', 'notes' => 'Allowance agreed',
            'lines' => [['description' => 'Allowance', 'quantity' => '1', 'unit_price' => '5', 'account_id' => $ids['sales']]]], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $h)->assertOk();

        return (string) $this->owner()->table('credit_applications')->where(['company_id' => $ids['company'], 'credit_note_id' => $credit])->value('id');
    }

    /**
     * A journal kept as a draft in the company (138), by its owner: it posts nothing, so the ledger is as it was. The
     * control call that posts it makes a real entry, rolled back.
     *
     * @param  array<string, string>  $ids
     */
    private function draftIn(array $ids): string
    {
        return $this->postJson('/api/v1/transaction-drafts', ['kind' => 'journal', 'payload' => ['date' => '2026-11-10', 'memo' => 'Owner money, to post',
            'lines' => [['account_id' => $ids['bank'], 'debit' => '5'], ['account_id' => $ids['equity'], 'credit' => '5']]]], ['X-Company-Id' => $ids['company']])
            ->assertCreated()->json('id');
    }

    /**
     * The company's draft invoice logged as prepared with the assistant (165), by its owner who has just saved it: an
     * event of company B for the two walls to hide. It posts nothing.
     *
     * @param  array<string, string>  $ids
     */
    private function preparedIn(array $ids): string
    {
        return $this->postJson('/api/v1/assist/events', ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $ids['draft']],
            ['X-Company-Id' => $ids['company']])->assertCreated()->json('data.id');
    }

    public function test_another_companys_id_in_the_header_is_refused_on_every_company_route(): void
    {
        foreach ($this->companyRoutes() as $route) {
            foreach ([$this->b, $this->a] as $ids) {   // B's records and A's: the header alone decides
                $response = $this->callRoute($route, $ids, ['X-Company-Id' => $this->b['company']]);
                $this->assertSame(403, $response->getStatusCode(), $this->describe($route, 'header of company B', $response));
                $this->assertNoDataOf($this->b, $response, $route);
            }
        }
    }

    public function test_another_companys_id_in_the_url_is_not_found(): void
    {
        $routes = array_filter($this->companyRoutes(), fn (Route $r) => $r->parameterNames() !== []);
        $this->assertNotEmpty($routes);

        foreach ($routes as $route) {
            $response = $this->callRoute($route, $this->b, ['X-Company-Id' => $this->a['company']]);
            $this->assertSame(404, $response->getStatusCode(), $this->describe($route, "company B's id in the URL", $response));
            $this->assertNoDataOf($this->b, $response, $route);

            // Control: the same route with A's own record is found, so the 404 above is isolation, not a broken route.
            // Rolled back, so a route that removes or uses up a record (a milestone deleted) leaves it for the next.
            DB::beginTransaction();
            try {
                $own = $this->callRoute($route, $this->a, ['X-Company-Id' => $this->a['company']]);
            } finally {
                DB::rollBack();
            }
            $this->assertNotSame(404, $own->getStatusCode(), $this->describe($route, "company A's own id", $own));
            $this->assertLessThan(500, $own->getStatusCode(), $this->describe($route, "company A's own id", $own));
        }
    }

    /**
     * Routes that read one record named in the query string, not a list: called as company A with B's id they find
     * nothing (404), as a URL with B's id does; with A's own id they answer (the permission matrix calls them so).
     */
    private const LOOKS_UP_ONE = ['api/v1/assist/suggestions'];

    public function test_lists_and_reports_never_contain_another_companys_records(): void
    {
        $routes = array_filter($this->companyRoutes(), fn (Route $r) => in_array('GET', $r->methods(), true) && $r->parameterNames() === []);
        $this->assertNotEmpty($routes);

        foreach ($routes as $route) {
            $response = $this->callRoute($route, $this->b, ['X-Company-Id' => $this->a['company']]);
            $this->assertSame(in_array($route->uri(), self::LOOKS_UP_ONE, true) ? 404 : 200, $response->getStatusCode(), $this->describe($route, 'company A', $response));
            $this->assertNoDataOf($this->b, $response, $route);
        }

        // Outside a company: the company switcher lists only the user's own companies.
        $companies = $this->getJson('/api/v1/companies')->assertOk();
        $this->assertSame([$this->a['company']], array_column($companies->json('data'), 'id'));
    }

    /**
     * Ctrl+K's lookup by number (step 13) and the search box of the lists: both companies hold the same numbers (the
     * first invoice, deposit, transfer and manual journal, the supplier's R-100) and the same kinds of names. A's owner,
     * in company A, finds A's alone; B's owner, in company B, finds B's alone.
     */
    public function test_finding_by_number_names_only_this_companys_records(): void
    {
        $ha = ['X-Company-Id' => $this->a['company']];
        $numberOf = fn (string $table, string $id): string => (string) $this->owner()->table($table)->where('id', $id)->value('number');
        $typed = ['1', 'R-100', $numberOf('documents', $this->a['invoice']), 'DEP-' . $numberOf('bank_deposits', $this->a['bank_deposit']),
            'TRF-' . $numberOf('transfers', $this->a['transfer'])];
        foreach ($typed as $number) {
            $found = $this->getJson('/api/v1/search/documents?' . http_build_query(['number' => $number]), $ha)->assertOk();
            $this->assertNotEmpty($found->json('data'), "control: A finds its own for {$number}");
            $this->assertNoDataOf($this->b, $found, null, "search/documents for {$number}");
        }
        foreach (['invoices', 'bills', 'payments-received', 'payments-made', 'bank-deposits', 'banking/transfers', 'journal-entries'] as $list) {
            foreach (['1', 'R-100', 'Company'] as $search) {
                $this->assertNoDataOf($this->b, $this->getJson("/api/v1/{$list}?" . http_build_query(['search' => $search]), $ha)->assertOk(), null, "{$list} searched for {$search}");
            }
        }

        // Control: B's owner, in company B, finds B's own bill by the same number, and nothing of A's.
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::query()->findOrFail($this->b['user']), 'sanctum');
        $own = $this->getJson('/api/v1/search/documents?number=R-100', ['X-Company-Id' => $this->b['company']])->assertOk();
        $this->assertSame([$this->b['posted_bill']], array_column($own->json('data'), 'id'));
        $this->assertStringNotContainsString($this->a['posted_bill'], (string) $own->getContent());
    }

    public function test_another_companys_ids_in_the_body_are_refused_and_nothing_is_written(): void
    {
        $headers = ['X-Company-Id' => $this->a['company']];
        $line = fn (array $over = []) => [...['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->a['sales'], 'tax_rate_id' => $this->a['tax_rate']], ...$over];
        $invoice = fn (array $over = [], array $lineOver = []) => [
            ...['contact_id' => $this->a['contact'], 'issue_date' => '2026-11-03', 'currency' => 'ETB', 'lines' => [$line($lineOver)]],
            ...$over,
        ];
        $before = $this->ledgerCounts();

        $attempts = [
            'invoice for B\'s customer' => ['POST', '/api/v1/invoices', $invoice(['contact_id' => $this->b['contact']])],
            'invoice to B\'s income account' => ['POST', '/api/v1/invoices', $invoice([], ['account_id' => $this->b['sales']])],
            'invoice with B\'s tax rate' => ['POST', '/api/v1/invoices', $invoice([], ['tax_rate_id' => $this->b['tax_rate']])],
            'invoice with B\'s item' => ['POST', '/api/v1/invoices', $invoice([], ['item_id' => $this->b['item']])],
            'edit A\'s draft onto B\'s customer' => ['PUT', "/api/v1/invoices/{$this->a['draft']}", $invoice(['contact_id' => $this->b['contact']])],
            'journal entry on B\'s accounts' => ['POST', '/api/v1/journal-entries', ['date' => '2026-11-05', 'lines' => [
                ['account_id' => $this->b['bank'], 'debit' => '10'], ['account_id' => $this->b['equity'], 'credit' => '10'],
            ]]],
            'journal entry half on B\'s account' => ['POST', '/api/v1/journal-entries', ['date' => '2026-11-05', 'lines' => [
                ['account_id' => $this->a['bank'], 'debit' => '10'], ['account_id' => $this->b['equity'], 'credit' => '10'],
            ]]],
            'journal line tagged with B\'s location' => ['POST', '/api/v1/journal-entries', ['date' => '2026-11-05', 'lines' => [
                ['account_id' => $this->a['bank'], 'debit' => '10', 'location_id' => $this->b['dimension']], ['account_id' => $this->a['equity'], 'credit' => '10'],
            ]]],
            'payment from B\'s customer' => ['POST', '/api/v1/payments-received', ['contact_id' => $this->b['contact'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-05', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10']],
            'payment into B\'s bank' => ['POST', '/api/v1/payments-received', ['contact_id' => $this->a['contact'], 'account_id' => $this->b['bank'],
                'payment_date' => '2026-11-05', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10']],
            'payment settling B\'s invoice' => ['POST', '/api/v1/payments-received', ['contact_id' => $this->a['contact'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-05', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10', 'allocations' => [['invoice_id' => $this->b['invoice'], 'amount' => '10']]]],
            'credit note for B\'s invoice' => ['POST', "/api/v1/invoices/{$this->b['invoice']}/credit-notes", ['issue_date' => '2026-11-05', 'notes' => 'Planted',
                'lines' => [['description' => 'x', 'quantity' => '1', 'unit_price' => '1', 'account_id' => $this->a['sales']]]]],
            'credit applied to B\'s invoice' => ['POST', "/api/v1/credit-notes/{$this->a['credit_note']}/apply", ['invoice_id' => $this->b['invoice'], 'amount' => '1']],
            'bill from B\'s supplier' => ['POST', '/api/v1/bills', ['contact_id' => $this->b['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB',
                'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'bill to B\'s expense account' => ['POST', '/api/v1/bills', ['contact_id' => $this->a['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB',
                'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->b['rent']]]]],
            'edit A\'s draft bill onto B\'s supplier' => ['PUT', "/api/v1/bills/{$this->a['bill']}", ['contact_id' => $this->b['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB',
                'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'payment to B\'s supplier' => ['POST', '/api/v1/payments-made', ['contact_id' => $this->b['supplier'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-06', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10']],
            'payment out of B\'s bank' => ['POST', '/api/v1/payments-made', ['contact_id' => $this->a['supplier'], 'account_id' => $this->b['bank'],
                'payment_date' => '2026-11-06', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10']],
            'payment settling B\'s bill' => ['POST', '/api/v1/payments-made', ['contact_id' => $this->a['supplier'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-06', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '10', 'allocations' => [['bill_id' => $this->b['posted_bill'], 'amount' => '10']]]],
            'expense paid from B\'s bank' => ['POST', '/api/v1/expenses', ['contact_id' => $this->a['supplier'], 'paid_from_account_id' => $this->b['bank'],
                'payment_method' => 'cash', 'issue_date' => '2026-11-07', 'currency' => 'ETB',
                'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'expense for B\'s supplier' => ['POST', '/api/v1/expenses', ['contact_id' => $this->b['supplier'], 'paid_from_account_id' => $this->a['bank'],
                'payment_method' => 'cash', 'issue_date' => '2026-11-07', 'currency' => 'ETB',
                'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'A\'s payment allocated to B\'s invoice' => ['POST', "/api/v1/payments-received/{$this->a['payment']}/allocate", ['allocations' => [['invoice_id' => $this->b['invoice'], 'amount' => '1']]]],
            'A\'s advance allocated to B\'s bill' => ['POST', "/api/v1/payments-made/{$this->a['payment_made']}/allocate", ['allocations' => [['bill_id' => $this->b['posted_bill'], 'amount' => '1']]]],
            'refund of B\'s credit note' => ['POST', '/api/v1/refunds/customer', ['contact_id' => $this->a['contact'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-08', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '1', 'credit_id' => $this->b['credit_note']]],
            'refund to B\'s customer' => ['POST', '/api/v1/refunds/customer', ['contact_id' => $this->b['contact'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-08', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '1', 'payment_id' => $this->a['payment']]],
            'refund of B\'s advance' => ['POST', '/api/v1/refunds/supplier', ['contact_id' => $this->a['supplier'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-08', 'method' => 'cash', 'currency' => 'ETB', 'amount' => '1', 'payment_id' => $this->b['payment_made']]],
            'invoice from B\'s warehouse' => ['POST', '/api/v1/invoices', $invoice(['warehouse_id' => $this->b['store']])],
            'bill bringing in B\'s stock item' => ['POST', '/api/v1/bills', ['contact_id' => $this->a['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB',
                'warehouse_id' => $this->a['store'], 'lines' => [['description' => 'x', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent'], 'item_id' => $this->b['stock_item']]]]],
            'supplier defaulting to B\'s account' => ['POST', '/api/v1/suppliers', ['name' => 'Planted', 'default_expense_account_id' => $this->b['rent']]],
            'account under B\'s account' => ['POST', '/api/v1/accounts', ['code' => '6101', 'name' => 'Planted', 'type' => 'expense', 'parent_id' => $this->b['rent']]],
            'account moved under B\'s account' => ['PUT', "/api/v1/accounts/{$this->a['rent']}", ['parent_id' => $this->b['rent']]],
            'transfer out of B\'s bank' => ['POST', '/api/v1/banking/transfers', ['date' => '2026-11-05', 'from_account_id' => $this->b['bank'], 'to_account_id' => $this->a['bank'], 'amount' => '10']],
            'transfer into B\'s bank' => ['POST', '/api/v1/banking/transfers', ['date' => '2026-11-05', 'from_account_id' => $this->a['bank'], 'to_account_id' => $this->b['bank'], 'amount' => '10']],
            'deposit into B\'s bank' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->b['bank'],
                'lines' => [['account_id' => $this->a['equity'], 'amount' => '10']]]],
            'deposit of money from B\'s account' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'],
                'lines' => [['account_id' => $this->b['equity'], 'amount' => '10']]]],
            'deposit of B\'s payment' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'], 'payments' => [$this->b['payment']]]],
            'deposit line from B\'s customer' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'],
                'lines' => [['account_id' => $this->a['equity'], 'amount' => '10', 'contact_id' => $this->b['contact']]]]],
            'deposit line at B\'s location' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'],
                'lines' => [['account_id' => $this->a['equity'], 'amount' => '10', 'location_id' => $this->b['dimension']]]]],
            'deposit with cash back to B\'s account' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'],
                'lines' => [['account_id' => $this->a['equity'], 'amount' => '10']], 'cash_back_account_id' => $this->b['rent'], 'cash_back_amount' => '5']],
            'bank account under B\'s bank' => ['POST', '/api/v1/bank-accounts', ['name' => 'Planted', 'kind' => 'bank', 'parent_id' => $this->b['bank']]],
            'statement into B\'s bank' => ['POST', "/api/v1/bank-accounts/{$this->b['bank']}/statements", ['csv' => "Date,Description,Amount\n05/11/2026,Planted,-10\n"]],
            'statement line matched to B\'s entry' => ['POST', "/api/v1/statement-lines/{$this->a['statement_fuel']}/match", ['journal_line_id' => $this->b['bank_line']]],
            'statement line categorised to B\'s account' => ['POST', "/api/v1/statement-lines/{$this->a['statement_line']}/categorise", ['account_id' => $this->b['rent']]],
            'general ledger of B\'s bank' => ['GET', "/api/v1/reports/general-ledger?from=2026-07-08&to=2027-07-07&account_id={$this->b['bank']}", []],
            'general ledger of B\'s location' => ['GET', "/api/v1/reports/general-ledger?from=2026-07-08&to=2027-07-07&location_id={$this->b['dimension']}", []],
            // Step 11: the Filter bar's ids, on each report that takes them.
            'general ledger of B\'s customer' => ['GET', "/api/v1/reports/general-ledger?from=2026-07-08&to=2027-07-07&names={$this->a['contact']},{$this->b['contact']}", []],
            'general ledger of B\'s accounts' => ['GET', "/api/v1/reports/general-ledger?from=2026-07-08&to=2027-07-07&account_ids={$this->b['bank']}&subs=1", []],
            'general ledger entered by B\'s owner' => ['GET', "/api/v1/reports/general-ledger?from=2026-07-08&to=2027-07-07&created_by={$this->b['user']}", []],
            'journal of B\'s supplier' => ['GET', "/api/v1/reports/journal?names={$this->b['supplier']}", []],
            'journal with B\'s tag' => ['GET', "/api/v1/reports/journal?tag_id={$this->b['tag']}", []],
            'transaction list on B\'s bank' => ['GET', "/api/v1/reports/transactions?report=transactions&account_ids={$this->b['bank']}", []],
            'invoice list of B\'s customer' => ['GET', "/api/v1/reports/transactions?report=invoices&names={$this->b['contact']}", []],
            'bill list on B\'s project' => ['GET', "/api/v1/reports/transactions?report=bills&project_id={$this->b['project']}", []],
            'payments made by B\'s owner' => ['GET', "/api/v1/reports/transactions?report=payments_made&created_by={$this->b['user']}", []],
            'saved ledger of B\'s customer' => ['POST', '/api/v1/saved-reports', ['name' => 'Planted', 'report' => 'general-ledger', 'period' => 'last_month',
                'options' => ['names' => $this->b['contact']]]],
            // Step 12: the Filter on every other report: each id is loaded through this company, or refused.
            'trial balance at B\'s location' => ['GET', "/api/v1/reports/trial-balance?as_of=2026-11-30&location_id={$this->b['dimension']}", []],
            'balance sheet of B\'s project' => ['GET', "/api/v1/reports/balance-sheet?as_of=2026-11-30&project_id={$this->b['project']}", []],
            'profit and loss at B\'s location' => ['GET', "/api/v1/reports/profit-and-loss?from=2026-07-08&to=2027-07-07&location_id={$this->b['dimension']}", []],
            'cash flow at B\'s location' => ['GET', "/api/v1/reports/cash-flow?from=2026-07-08&to=2027-07-07&location_id={$this->b['dimension']}", []],
            'changes in equity on B\'s project' => ['GET', "/api/v1/reports/changes-in-equity?from=2026-07-08&to=2027-07-07&project_id={$this->b['project']}", []],
            'AR ageing of B\'s customer' => ['GET', "/api/v1/reports/ar-ageing?as_of=2026-11-30&names={$this->b['contact']}", []],
            'AP ageing of B\'s supplier' => ['GET', "/api/v1/reports/ap-ageing?as_of=2026-11-30&names={$this->a['supplier']},{$this->b['supplier']}", []],
            'sales of B\'s item' => ['GET', "/api/v1/reports/sales?group=item&from=2026-07-08&to=2027-07-07&item_id={$this->b['stock_item']}", []],
            'sales by B\'s owner' => ['GET', "/api/v1/reports/sales?group=contact&from=2026-07-08&to=2027-07-07&salesperson_id={$this->b['user']}", []],
            'purchases from B\'s supplier' => ['GET', "/api/v1/reports/purchases?group=contact&from=2026-07-08&to=2027-07-07&names={$this->b['supplier']}", []],
            'stock movement of B\'s item' => ['GET', "/api/v1/reports/stock-movement?from=2026-07-08&to=2027-07-07&item_id={$this->b['stock_item']}", []],
            'stock ageing in B\'s warehouse' => ['GET', "/api/v1/reports/stock-ageing?as_of=2026-11-30&warehouse_id={$this->b['store']}", []],
            'inventory valuation in B\'s warehouse' => ['GET', "/api/v1/reports/inventory-valuation?as_of=2026-11-30&warehouse_id={$this->b['store']}", []],
            'profit by tag of B\'s tag' => ['GET', "/api/v1/reports/by-tag?from=2026-07-08&to=2027-07-07&tag_id={$this->b['tag']}", []],
            'profit by location on B\'s account' => ['GET', "/api/v1/reports/profit-by-dimension?kind=location&from=2026-07-08&to=2027-07-07&account_ids={$this->b['rent']}", []],
            'custom report on B\'s project' => ['GET', "/api/v1/reports/custom?from=2026-07-08&to=2027-07-07&project_id={$this->b['project']}", []],
            'budget against B\'s account' => ['GET', "/api/v1/reports/budget-vs-actuals?budget_id={$this->a['budget']}&account_ids={$this->b['rent']}", []],
            'saved trial balance at B\'s location' => ['POST', '/api/v1/saved-reports', ['name' => 'Planted', 'report' => 'trial-balance', 'period' => 'last_month',
                'options' => ['location_id' => $this->b['dimension']]]],
            'saved stock ageing in B\'s warehouse' => ['POST', '/api/v1/saved-reports', ['name' => 'Planted', 'report' => 'stock-ageing', 'period' => 'last_month',
                'options' => ['warehouse_id' => $this->b['store']]]],
            'statement line categorised for B\'s supplier' => ['POST', "/api/v1/statement-lines/{$this->a['statement_line']}/categorise", ['account_id' => $this->a['rent'], 'contact_id' => $this->b['supplier']]],
            'reconciliation of B\'s bank' => ['POST', "/api/v1/bank-accounts/{$this->b['bank']}/reconciliations", ['statement_date' => '2026-11-09', 'ending_balance' => '1']],
            'recurring journal on B\'s accounts' => ['POST', '/api/v1/recurring-journals', ['name' => 'Planted', 'memo' => 'Planted', 'frequency' => 'monthly', 'next_on' => '2026-12-01',
                'lines' => [['account_id' => $this->b['rent'], 'debit' => '10'], ['account_id' => $this->b['equity'], 'credit' => '10']]]],
            'A\'s recurring journal edited onto B\'s account' => ['PUT', "/api/v1/recurring-journals/{$this->a['recurring_journal']}", ['name' => 'Planted', 'memo' => 'Planted',
                'frequency' => 'monthly', 'next_on' => '2026-12-01', 'lines' => [['account_id' => $this->a['rent'], 'debit' => '10'], ['account_id' => $this->b['equity'], 'credit' => '10']]]],
            'audit adjustment on B\'s accounts' => ['POST', "/api/v1/fiscal-years/{$this->a['fiscal_year']}/adjustments", ['memo' => 'Planted',
                'lines' => [['account_id' => $this->b['rent'], 'debit' => '10'], ['account_id' => $this->b['equity'], 'credit' => '10']]]],
            'reclassifying B\'s ledger line' => ['POST', '/api/v1/journal-entries/reclassify', ['line_ids' => [$this->b['bank_line']], 'to_account_id' => $this->a['rent'], 'date' => '2026-11-10']],
            'reclassifying onto B\'s account' => ['POST', '/api/v1/journal-entries/reclassify', ['line_ids' => [$this->a['bank_line']], 'to_account_id' => $this->b['rent'], 'date' => '2026-11-10']],
            'tax return settled from B\'s bank' => ['POST', "/api/v1/tax-returns/{$this->a['tax_return']}/settle", ['date' => '2026-11-10', 'bank_account_id' => $this->b['bank']]],
            // 172: tax customers withheld, cleared to another company's account.
            'withholding cleared to B\'s expense' => ['POST', '/api/v1/tax/withholding/clear', ['how' => 'write_off', 'date' => '2026-11-10', 'amount' => '1.00',
                'account_id' => $this->b['rent'], 'note' => 'Planted']],
            'expense with tax withheld from B\'s supplier' => ['POST', '/api/v1/expenses', ['contact_id' => $this->b['supplier'], 'paid_from_account_id' => $this->a['bank'],
                'payment_method' => 'cash', 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'withholding' => '1.00',
                'lines' => [['description' => 'Planted', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            // 179: a withholding line naming another company's tax, on an expense and on a cash sale.
            'expense with B\'s tax on a withholding line' => ['POST', '/api/v1/expenses', ['contact_id' => $this->a['supplier'], 'paid_from_account_id' => $this->a['bank'],
                'payment_method' => 'cash', 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'withholdings' => [['tax_rate_id' => $this->b['tax_rate'], 'amount' => '1.00']],
                'lines' => [['description' => 'Planted', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'cash sale with B\'s tax on a withholding line' => ['POST', '/api/v1/sales-receipts', ['contact_id' => $this->a['contact'], 'paid_from_account_id' => $this->a['bank'],
                'payment_method' => 'cash', 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'withholdings' => [['tax_rate_id' => $this->b['tax_rate'], 'amount' => '1.00']],
                'lines' => [['description' => 'Planted', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['sales']]]]],
            'invoice line on B\'s project' => ['POST', '/api/v1/invoices', $invoice([], ['project_id' => $this->b['project']])],
            'invoice at B\'s location' => ['POST', '/api/v1/invoices', [...$invoice(), 'location_id' => $this->b['dimension']]],
            'invoice line at B\'s location' => ['POST', '/api/v1/invoices', $invoice([], ['location_id' => $this->b['dimension']])],
            'statement of B\'s customer' => ['GET', "/api/v1/customer-statements?contact_id={$this->b['contact']}", []],
            'emailing B\'s customer their statement' => ['POST', '/api/v1/customer-statements/email', ['contact_ids' => [$this->b['contact']]]],
            'invoice on B\'s term' => ['POST', '/api/v1/invoices', [...$invoice(), 'payment_terms_id' => $this->b['payment_term']]],
            'customer on B\'s term' => ['PUT', "/api/v1/customers/{$this->a['contact']}", ['payment_terms_id' => $this->b['payment_term']]],
            'B\'s term changed' => ['PUT', "/api/v1/payment-terms/{$this->b['payment_term']}", ['name' => 'Planted', 'kind' => 'days', 'days' => 1]],
            // 173: another company's payment method, on each record that names one, and changed.
            'payment by B\'s method' => ['POST', '/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->a['contact'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-10', 'payment_method_id' => $this->b['payment_method'], 'currency' => 'ETB', 'amount' => '1']],
            'payment made by B\'s method' => ['POST', '/api/v1/payments-made', ['acknowledge' => ['unallocated'], 'contact_id' => $this->a['supplier'], 'account_id' => $this->a['bank'],
                'payment_date' => '2026-11-10', 'payment_method_id' => $this->b['payment_method'], 'currency' => 'ETB', 'amount' => '1']],
            'A\'s payment edited onto B\'s method' => ['PUT', "/api/v1/payments-received/{$this->a['payment']}", ['account_id' => $this->a['bank'], 'payment_date' => '2026-11-03',
                'payment_method_id' => $this->b['payment_method'], 'amount' => '50', 'allocations' => [['invoice_id' => $this->a['invoice'], 'amount' => '50']], 'reason' => 'Planted']],
            'expense paid by B\'s method' => ['POST', '/api/v1/expenses', ['contact_id' => $this->a['supplier'], 'paid_from_account_id' => $this->a['bank'],
                'payment_method_id' => $this->b['payment_method'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
                'lines' => [['description' => 'Planted', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->a['rent']]]]],
            'payment scheduled by B\'s method' => ['POST', '/api/v1/scheduled-payments', ['contact_id' => $this->a['supplier'], 'account_id' => $this->a['bank'], 'currency' => 'ETB',
                'pay_on' => '2027-12-30', 'payment_method_id' => $this->b['payment_method'], 'bills' => [['bill_id' => $this->a['posted_bill']]]]],
            'deposit line by B\'s method' => ['POST', '/api/v1/bank-deposits', ['date' => '2026-11-05', 'bank_account_id' => $this->a['bank'],
                'lines' => [['account_id' => $this->a['equity'], 'amount' => '5', 'payment_method_id' => $this->b['payment_method']]]]],
            'B\'s method renamed' => ['PUT', "/api/v1/payment-methods/{$this->b['payment_method']}", ['name' => 'Planted']],
            'B\'s invoice logged as prepared with the assistant' => ['POST', '/api/v1/assist/events', ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $this->b['draft']]],
            'B\'s customer logged as prepared with the assistant' => ['POST', '/api/v1/assist/events', ['kind' => 'prepared', 'subject_type' => 'customer', 'subject_id' => $this->b['contact']]],
            'suggestions from B\'s supplier\'s bills' => ['GET', '/api/v1/assist/suggestions?' . http_build_query(['form' => 'bill', 'contact_id' => $this->b['supplier']]), []],
            'checks on a bill from B\'s supplier' => ['POST', '/api/v1/assist/check', ['form' => 'bill', 'contact_id' => $this->b['supplier'], 'date' => '2026-11-10', 'total' => '100.00']],
            'checks on a journal to B\'s bank' => ['POST', '/api/v1/assist/check', ['form' => 'journal', 'date' => '2026-11-10', 'lines' => [['account_id' => $this->b['bank'], 'debit' => '10.00']]]],
            'why a row changed, at B\'s location' => ['GET', '/api/v1/assist/explain?' . http_build_query(['account_code' => '6100', 'from' => '2026-07-01', 'to' => '2026-12-31', 'location_id' => $this->b['dimension']]), []],
            'a suggestion for B\'s supplier dismissed' => ['POST', '/api/v1/assist/suggestions/answer', ['form' => 'bill', 'contact_id' => $this->b['supplier'], 'part' => 'account', 'answer' => 'dismissed']],
            'project for B\'s customer' => ['POST', '/api/v1/projects', ['code' => 'P-X', 'name' => 'Planted', 'status' => 'active', 'billing' => 'fixed_fee', 'customer_id' => $this->b['contact']]],
            'asset on B\'s expense account' => ['POST', '/api/v1/fixed-assets', ['code' => 'X-B', 'name' => 'Planted', 'asset_account_id' => $this->a['rent'],
                'depreciation_account_id' => $this->a['rent'], 'expense_account_id' => $this->b['rent'], 'acquired_on' => '2026-11-03', 'cost' => '10', 'method' => 'straight_line', 'useful_life_months' => 12]],
            'asset at B\'s location' => ['PUT', "/api/v1/fixed-assets/{$this->a['fixed_asset']}", ['code' => 'IT-001', 'name' => 'Planted', 'location_id' => $this->b['dimension'],
                'asset_account_id' => $this->a['rent'], 'depreciation_account_id' => $this->a['rent'], 'expense_account_id' => $this->a['rent'], 'acquired_on' => '2026-11-03',
                'cost' => '36000', 'method' => 'straight_line', 'useful_life_months' => 36]],
            'asset sold into B\'s bank' => ['POST', "/api/v1/fixed-assets/{$this->a['fixed_asset']}/dispose", ['date' => '2026-11-10', 'proceeds' => '100', 'bank_account_id' => $this->b['bank']]],
            'reconciliation ticking B\'s entry' => ['PUT', "/api/v1/reconciliations/{$this->a['reconciliation']}", ['cleared' => [$this->b['bank_line']]]],
        ];

        foreach ($attempts as $what => [$method, $uri, $body]) {
            $response = $this->json($method, $uri, $body, $headers);
            $this->assertContains($response->getStatusCode(), [403, 404, 422], "{$what}: expected a refusal, got {$response->getStatusCode()}: {$response->getContent()}");
            $this->assertNoDataOf($this->b, $response, null, $what);
        }

        $this->assertSame($before, $this->ledgerCounts(), 'A refused request must not leave rows behind.');
        foreach (['journal_lines' => 'account_id', 'document_lines' => 'account_id', 'documents' => 'contact_id'] as $table => $column) {
            $this->assertSame(0, $this->owner()->table($table)->where('company_id', $this->a['company'])
                ->whereIn($column, [$this->b['bank'], $this->b['equity'], $this->b['sales'], $this->b['contact']])->count(),
                "{$table}.{$column} of company A points at a record of company B");
        }
    }

    public function test_row_level_security_alone_hides_every_other_companys_row(): void
    {
        $tables = collect($this->owner()->select(<<<'SQL'
            SELECT c.relname AS name,
                   EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'company_id' AND NOT a.attisdropped) AS has_company
              FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = current_schema() AND c.relrowsecurity AND NOT c.relispartition
             ORDER BY 1
            SQL));
        $this->assertNotEmpty($tables);

        $bRows = fn (string $table, bool $hasCompany, $db) => match (true) {
            $table === 'users' => $db->table('users')->where('id', $this->b['user'])->count(),
            $table === 'user_recovery_codes' => $db->table('user_recovery_codes')->where('user_id', $this->b['user'])->count(),
            $table === 'user_email_tokens' => $db->table('user_email_tokens')->where('user_id', $this->b['user'])->count(),
            $table === 'companies' => $db->table('companies')->where('id', $this->b['company'])->count(),
            $table === 'organisations' => $db->table('organisations')->where('id', $this->b['organisation'])->count(),
            // 146: public reference data (the rates their sources publish), the same for every company: no row is company B's.
            $table === 'published_rates' => 0,
            $hasCompany => $db->table($table)->where('company_id', $this->b['company'])->count(),
            default => $this->fail("{$table} has row-level security but no company_id: teach TenantIsolationTest how to find company B's rows."),
        };

        $this->owner()->table('user_recovery_codes')->insert(['user_id' => $this->b['user'], 'code_hash' => 'hash-of-a-code-of-b']);
        $this->owner()->table('user_email_tokens')->insert(['user_id' => $this->b['user'], 'purpose' => 'reset_password', 'token_hash' => 'hash-of-a-link-of-b', 'expires_at' => now()->addHour()]);

        // Fixtures are real: B has rows in the tables that matter (otherwise the check below proves nothing).
        foreach (['companies', 'organisations', 'users', 'user_recovery_codes', 'user_email_tokens', 'memberships', 'accounts', 'journal_entries', 'journal_lines', 'account_balances',
            'documents', 'document_lines', 'contacts', 'tax_rates', 'audit_log', 'einvoice_submissions', 'fiscal_years', 'bank_transactions', 'reconciliations', 'cash_counts',
            'assist_events'] as $table) {
            $row = $tables->firstWhere('name', $table);
            $this->assertNotNull($row, "{$table} has no row-level security");
            $this->assertGreaterThan(0, $bRows($table, (bool) $row->has_company, $this->owner()), "fixture: company B has no {$table} rows");
        }

        // As the application, working in company A, with no Eloquent model (so no company scope) involved.
        DatabaseTenantContext::run($this->userA->getKey(), $this->a['company'], function () use ($tables, $bRows) {
            foreach ($tables as $t) {
                // A table the application cannot read at all is out of reach for every company (053's billing events, 066's staff tables,
                // 166's kept questions, which the application may only add to).
                if (! DB::selectOne("SELECT has_table_privilege(current_user, ?, 'SELECT') AS p", [$t->name])->p) {
                    $this->assertContains($t->name, ['assist_questions', 'subscription_events', 'staff_log', 'staff_sessions', 'staff_tokens', 'staff_users'], "{$t->name} is closed to the application: say so here if that is meant");
                    continue;
                }
                $this->assertSame(0, $bRows($t->name, (bool) $t->has_company, DB::connection()), "row-level security on {$t->name} lets company A see company B");
            }
        });
    }

    public function test_the_eloquent_company_scope_alone_hides_every_other_companys_row(): void
    {
        $models = $this->modelsScopedToCompany();
        $this->assertNotEmpty($models);

        // The owner connection: row-level security does not apply, so only the scope stands between A and B.
        app(CurrentCompany::class)->set(Company::on('owner')->findOrFail($this->a['company']));

        try {
            foreach ($models as $model) {
                $unscoped = $model::on('owner')->withoutGlobalScope('company')->where('company_id', $this->b['company'])->count();
                $scoped = $model::on('owner')->where('company_id', $this->b['company'])->count();
                $this->assertSame(0, $scoped, "{$model} returns company B's rows while company A is selected");
                if (in_array($model, [\App\Domain\Sales\Models\Document::class, \App\Domain\Ledger\Models\JournalEntry::class, \App\Domain\Ledger\Models\Account::class,
                    \App\Domain\Assist\AssistEvent::class], true)) {
                    $this->assertGreaterThan(0, $unscoped, "fixture: company B has no {$model} rows");
                }
            }
        } finally {
            app(CurrentCompany::class)->forget();
        }
    }

    // ---------------------------------------------------------------------------------------------------

    /** @param array<string, string> $ids */
    private function assertNoDataOf(array $ids, TestResponse $response, ?Route $route, string $what = ''): void
    {
        $body = self::bodyOf($response);
        $values = [...array_values($ids), ...$this->owner()->table('accounts')->where('company_id', $ids['company'])->pluck('id')->all(), 'Company B Trading'];
        foreach ($values as $value) {
            $this->assertStringNotContainsString($value, $body, ($route ? "{$route->methods()[0]} {$route->uri()}" : $what) . " leaked a value of company B ({$value})");
        }
    }

    /** What a response carries: a file's contents (each file of a ZIP, as the company export), otherwise its body. */
    private static function bodyOf(TestResponse $response): string
    {
        $base = $response->baseResponse;
        if (! $base instanceof \Symfony\Component\HttpFoundation\BinaryFileResponse) {
            return (string) $response->getContent();
        }
        $path = $base->getFile()->getPathname();
        $zip = new \ZipArchive();
        if ($zip->open($path) !== true) {
            return (string) file_get_contents($path);
        }
        $body = '';
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $body .= $zip->getFromIndex($i) . "\n";
        }
        $zip->close();

        return $body;
    }

    private function describe(Route $route, string $case, TestResponse $response): string
    {
        return "{$route->methods()[0]} {$route->uri()} with {$case}: got {$response->getStatusCode()} " . Str::limit((string) $response->getContent(), 300);
    }

    /** @return array<string, int> */
    private function ledgerCounts(): array
    {
        return collect(['journal_entries', 'journal_lines', 'documents', 'document_lines', 'document_withholdings', 'payments', 'payment_allocations', 'audit_log', 'idempotency_keys', 'bank_transactions', 'reconciliations', 'reconciliation_lines', 'recurring_journals', 'tax_returns', 'projects', 'fixed_assets', 'assist_events'])
            ->mapWithKeys(fn ($t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    /** @return list<class-string> every Eloquent model that uses the company scope */
    private function modelsScopedToCompany(): array
    {
        $models = [];
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(app_path()));
        foreach ($files as $file) {
            if ($file->getExtension() !== 'php') {
                continue;
            }
            $class = 'App\\' . str_replace(['/', '.php'], ['\\', ''], Str::after($file->getPathname(), app_path() . DIRECTORY_SEPARATOR));
            if (class_exists($class) && ! (new \ReflectionClass($class))->isAbstract() && in_array(BelongsToCompany::class, class_uses_recursive($class), true)) {
                $models[] = $class;
            }
        }
        sort($models);

        return $models;
    }
}
