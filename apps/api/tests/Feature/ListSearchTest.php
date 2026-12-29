<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Search\ListSearch;
use App\Models\User;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Routing\Middleware\ThrottleRequestsWithRedis;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 13: the search box of every list (ListSearch). Each list finds its records by their number, by the customer's or
 * supplier's own reference, by the name and, where the list has one, by the payment reference; capitals or not, part of
 * any of them. What is typed is only text: % and _ are characters, not wildcards. And only this company's records are
 * ever found, though both companies hold the same numbers and the same kinds of names.
 */
final class ListSearchTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $a;

    /** @var array<string, string> */
    private array $b;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // Many lists, many searches, as one user: more than the API's limit of requests a minute. Not what this test is about.
        $this->withoutMiddleware([ThrottleRequests::class, ThrottleRequestsWithRedis::class, \App\Http\Middleware\ThrottleApiRequests::class]);
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->b = $this->arranged($this->companyWithRecords('b@example.test', 'Company B Trading'));
        $this->a = $this->arranged($this->companyWithRecords('a@example.test', 'Company A Trading'));   // signed in last: A's owner
        $this->h = ['X-Company-Id' => $this->a['company']];
    }

    /**
     * The same in both companies, as their owners would have it: numbers and references on the drafts (arranged as the
     * owner, a fixture), a payment received by bank transfer and one made, each with its reference, each paying a document.
     *
     * @param  array<string, string>  $ids
     * @return array<string, string>
     */
    private function arranged(array $ids): array
    {
        $h = ['X-Company-Id' => $ids['company']];
        $draft = fn (string $id, array $set) => $this->assertSame(1, $this->owner()->table('documents')->where(['id' => $id, 'status' => 'draft'])->update($set));
        $draft($ids['draft'], ['reference' => 'PO-77-ABC']);                                    // the customer's PO number
        $draft($ids['quote'], ['number' => 'QT-0042', 'reference' => 'ENQ-9']);
        $draft($ids['sales_order'], ['number' => 'SO-0043']);
        $draft($ids['credit_note'], ['number' => 'CN-0044']);
        $draft($ids['sales_receipt'], ['number' => 'CS-0045', 'reference' => 'TILL-881']);       // the till slip
        $draft($ids['purchase_order'], ['number' => 'PO-0046']);                                // its reference is PO-REF
        $draft($ids['supplier_credit'], ['number' => 'SC-0047']);                               // the supplier's number is RC-1
        $ids['invoice_number'] = (string) $this->owner()->table('documents')->where('id', $ids['invoice'])->value('number');
        $ids['bill_number'] = (string) $this->owner()->table('documents')->where('id', $ids['posted_bill'])->value('number');
        $ids['expense_number'] = (string) $this->owner()->table('documents')->where('id', $ids['expense'])->value('number');
        $ids['po_fixture'] = (string) $this->owner()->table('documents')->where(['company_id' => $ids['company'], 'number' => 'PO-FIXTURE-1'])->value('id');
        $ids['so_fixture'] = (string) $this->owner()->table('documents')->where(['company_id' => $ids['company'], 'number' => 'SO-FIXTURE-1'])->value('id');
        $ids['received'] = $this->postJson('/api/v1/payments-received', ['contact_id' => $ids['contact'], 'account_id' => $ids['bank'], 'payment_date' => '2026-11-08',
            'method' => 'bank_transfer', 'reference' => 'FT-2611-9', 'currency' => 'ETB', 'amount' => '10',
            'allocations' => [['invoice_id' => $ids['invoice'], 'amount' => '10']]], $h)->assertCreated()->json('id');
        $ids['paid'] = $this->postJson('/api/v1/payments-made', ['contact_id' => $ids['supplier'], 'account_id' => $ids['bank'], 'payment_date' => '2026-11-08',
            'method' => 'bank_transfer', 'reference' => 'TT-555', 'currency' => 'ETB', 'amount' => '10',
            'allocations' => [['bill_id' => $ids['posted_bill'], 'amount' => '10']]], $h)->assertCreated()->json('id');
        $ids['deposit'] = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $ids['bank'], 'slip_number' => 'SLIP-31',
            'lines' => [['account_id' => $ids['equity'], 'amount' => '5', 'description' => 'Owner put in']]], $h)->assertCreated()->json('id');

        return $ids;
    }

    /** @return list<string> the ids a list gives for what was typed in its search box (company A) */
    private function found(string $list, string $search): array
    {
        $rows = $this->getJson("/api/v1/{$list}?" . http_build_query(['search' => $search]), $this->h)->assertOk()->json('data');

        return array_values(array_map(fn (array $row): string => (string) $row['id'], $rows));
    }

    public function test_each_list_finds_by_number_reference_and_name(): void
    {
        $a = $this->a;
        $same = fn (array $ids, string $list, string $search) => $this->assertEqualsCanonicalizing($ids, $this->found($list, $search), "{$list} for \"{$search}\"");

        // Invoices: our number (any case, any part), the customer's PO number, the customer's name.
        $same([$a['invoice']], 'invoices', $a['invoice_number']);
        $same([$a['invoice']], 'invoices', strtolower($a['invoice_number']));
        $same([$a['draft']], 'invoices', 'po-77');
        $same([$a['invoice'], $a['draft']], 'invoices', 'a trading customer');

        // Quotes and sales orders: their number, the customer's reference, the customer's name.
        $same([$a['quote']], 'quotes', 'QT-0042');
        $same([$a['quote']], 'quotes', 'enq-9');
        $same([$a['quote']], 'quotes', 'A Trading customer');
        $same([$a['sales_order']], 'sales-orders', '0043');
        $same([$a['so_fixture']], 'sales-orders', 'so-fixture');
        $same([$a['sales_order'], $a['so_fixture']], 'sales-orders', 'A Trading customer');

        // Credit notes: their number, the customer's name, and the number of the invoice they correct.
        $same([$a['credit_note']], 'credit-notes', 'CN-0044');
        $same([$a['credit_note']], 'credit-notes', $a['invoice_number']);
        $same([$a['credit_note']], 'credit-notes', 'a trading customer');

        // Cash sales: their number, the till slip or transaction number, the customer's name.
        $same([$a['sales_receipt']], 'sales-receipts', 'CS-0045');
        $same([$a['sales_receipt']], 'sales-receipts', 'till-881');
        $same([$a['sales_receipt']], 'sales-receipts', 'A Trading customer');

        // Payments received: the payment's reference, the customer's name, the number of an invoice it paid.
        $same([$a['received']], 'payments-received', 'FT-2611');
        $same([$a['payment'], $a['received']], 'payments-received', $a['invoice_number']);
        $same([$a['payment'], $a['received']], 'payments-received', 'a trading customer');

        // Bills, as before: our number or the supplier's (part of it will do); and now the supplier's name.
        $same([$a['posted_bill']], 'bills', 'R-100');
        $same([$a['posted_bill']], 'bills', $a['bill_number']);
        $same([$a['posted_bill'], $a['bill']], 'bills', 'r-10');
        $same([$a['posted_bill'], $a['bill']], 'bills', 'A Trading supplier');

        // Supplier credits: their number, the supplier's credit note number, the supplier's name, either number of the bill.
        $same([$a['supplier_credit']], 'supplier-credits', 'SC-0047');
        $same([$a['supplier_credit']], 'supplier-credits', 'rc-1');
        $same([$a['supplier_credit']], 'supplier-credits', 'R-100');
        $same([$a['supplier_credit']], 'supplier-credits', 'A Trading supplier');

        // Purchase orders: their number, their reference, the supplier's name.
        $same([$a['purchase_order']], 'purchase-orders', 'PO-0046');
        $same([$a['purchase_order']], 'purchase-orders', 'po-ref');
        $same([$a['po_fixture']], 'purchase-orders', 'PO-FIXTURE');
        $same([$a['purchase_order'], $a['po_fixture']], 'purchase-orders', 'A Trading supplier');

        // Expenses: their number, the receipt's number, the supplier's name.
        $same([$a['expense']], 'expenses', $a['expense_number']);
        $same([$a['expense']], 'expenses', 'r-7781');
        $same([$a['expense']], 'expenses', 'A Trading supplier');

        // Payments made: the payment's reference, the supplier's name, either number of a bill it paid.
        $same([$a['paid']], 'payments-made', 'tt-555');
        $same([$a['paid']], 'payments-made', 'R-100');
        $same([$a['paid']], 'payments-made', $a['bill_number']);
        $same([$a['payment_made'], $a['paid']], 'payments-made', 'A Trading supplier');

        // Deposits, as before, and now by the number people see: DEP-1, dep-0001 or 1; and by the slip.
        $number = (int) $this->owner()->table('bank_deposits')->where('id', $a['deposit'])->value('number');
        foreach (["DEP-{$number}", "dep-000{$number}", (string) $number, 'slip-3'] as $typed) {
            $this->assertContains($a['deposit'], $this->found('bank-deposits', $typed), "bank-deposits for \"{$typed}\"");
        }

        // Nothing typed: the whole list.
        $this->assertCount(2, $this->found('invoices', ''));
        $this->assertCount(2, $this->found('invoices', '   '));
    }

    public function test_what_is_typed_is_only_text(): void
    {
        $lists = ['invoices', 'quotes', 'sales-orders', 'credit-notes', 'sales-receipts', 'payments-received', 'bills', 'supplier-credits',
            'purchase-orders', 'expenses', 'payments-made', 'journal-entries', 'bank-deposits', 'banking/transfers'];
        foreach ($lists as $list) {
            // LIKE's own characters are characters: none of these documents holds them, so nothing is found.
            foreach (['%', '_', '\\', '%%', 'R_100', 'R%', "' OR 1=1 --", '0042)'] as $typed) {
                $this->assertSame([], $this->found($list, $typed), "{$list} for \"{$typed}\"");
            }
        }
        // A % that is really there is found as itself.
        $this->assertSame(1, $this->owner()->table('documents')->where('id', $this->a['quote'])->update(['reference' => 'DISC 5% OFF']));
        $this->assertSame([$this->a['quote']], $this->found('quotes', '5%'));
        $this->assertSame([], $this->found('quotes', '5_'));

        // The search is a short text: too long, or not text at all, is refused.
        foreach (['invoices', 'quotes', 'sales-orders', 'credit-notes', 'sales-receipts', 'payments-received', 'bills', 'supplier-credits',
            'purchase-orders', 'expenses', 'payments-made'] as $list) {
            $this->getJson("/api/v1/{$list}?" . http_build_query(['search' => str_repeat('x', 61)]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('search');
            $this->getJson("/api/v1/{$list}?" . http_build_query(['search' => ['INV']]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('search');
        }
    }

    public function test_only_this_companys_records_are_found(): void
    {
        $a = $this->a;
        $b = $this->b;
        // Both companies hold the same numbers and references: what A finds is A's alone.
        $shared = [
            'invoices' => [$a['invoice_number'], 'PO-77'], 'quotes' => ['QT-0042'], 'sales-orders' => ['SO-0043', 'SO-FIXTURE-1'],
            'credit-notes' => ['CN-0044'], 'sales-receipts' => ['TILL-881'], 'payments-received' => ['FT-2611-9', $a['invoice_number']],
            'bills' => ['R-100', 'R-'], 'supplier-credits' => ['RC-1'], 'purchase-orders' => ['PO-'], 'expenses' => ['R-7781'],
            'payments-made' => ['TT-555', 'R-100'], 'bank-deposits' => ['SLIP-31', '1'],
        ];
        $theirs = [...$this->owner()->table('documents')->where('company_id', $b['company'])->pluck('id')->all(),
            ...$this->owner()->table('payments')->where('company_id', $b['company'])->pluck('id')->all(),
            ...$this->owner()->table('bank_deposits')->where('company_id', $b['company'])->pluck('id')->all()];
        $this->assertNotEmpty($theirs);
        foreach ($shared as $list => $typed) {
            foreach ($typed as $search) {
                $found = $this->found($list, $search);
                $this->assertNotEmpty($found, "control: A finds its own in {$list} for \"{$search}\"");
                $this->assertSame([], array_values(array_intersect($theirs, $found)), "{$list} for \"{$search}\" named a record of company B");
            }
        }

        // Company B's names find nothing in company A, though A's own are found by the same words.
        foreach (['invoices', 'quotes', 'sales-orders', 'credit-notes', 'sales-receipts', 'payments-received', 'bills', 'supplier-credits',
            'purchase-orders', 'expenses', 'payments-made'] as $list) {
            $this->assertSame([], $this->found($list, 'Company B Trading'), "{$list}: company B's name");
            $this->assertNotEmpty($this->found($list, 'Company A Trading'), "control: {$list}: company A's name");
        }

        // And B's owner, in company B, finds B's own by the same number, and nothing of A's.
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->h = ['X-Company-Id' => $b['company']];
        $this->assertSame([$b['posted_bill']], $this->found('bills', 'R-100'));
        $this->assertSame([], $this->found('bills', 'Company A Trading'));
    }

    public function test_a_deposits_or_transfers_number_is_read_with_its_prefix_or_without(): void
    {
        $this->assertSame(12, ListSearch::numbered('DEP-12', 'DEP-'));
        $this->assertSame(12, ListSearch::numbered('dep-0012', 'DEP-'));
        $this->assertSame(12, ListSearch::numbered('12', 'DEP-'));
        $this->assertSame(7, ListSearch::numbered('trf-7', 'TRF-'));
        foreach (['DEP-', 'DEP-12a', 'TRF-12', '-12', '1 2', '1234567890', ''] as $not) {
            $this->assertNull(ListSearch::numbered($not, 'DEP-'), $not);
        }
        $this->assertSame('\\%\\_\\\\', ListSearch::literal('%_\\'));
        $this->assertSame('%R-100%', ListSearch::anywhere('R-100'));
        $this->assertSame('', ListSearch::text(['R-100']));
        $this->assertSame('R-100', ListSearch::text('  R-100 '));
    }
}
