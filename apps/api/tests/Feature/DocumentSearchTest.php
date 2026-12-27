<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Search\FindByNumber;
use App\Models\User;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Routing\Middleware\ThrottleRequestsWithRedis;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 13: Ctrl+K's lookup by number (GET search/documents). A number typed anywhere in the app finds the document,
 * payment, refund, deposit, transfer or manual journal that carries it: the whole number, capitals or not, or only its
 * figure, the same matching as the assistant's lookup. Each kind is named only to a role that may open its own list,
 * so a role that may not see bills finds no bill. It does not need the assistant, and it only reads.
 */
final class DocumentSearchTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/search/documents';

    /**
     * Each kind's own list and the permission it asks for, written again here on purpose: the test must not pass just
     * because it asks the code under test what the answer is.
     */
    private const OPENED_BY = [
        'invoice' => 'invoices.view', 'credit_note' => 'invoices.view', 'quote' => 'invoices.view', 'sales_order' => 'invoices.view',
        'sales_receipt' => 'invoices.view', 'bill' => 'bills.view', 'vendor_credit' => 'bills.view', 'purchase_order' => 'bills.view',
        'expense' => 'expenses.view', 'payment_received' => 'payments.view', 'payment_made' => 'payments.view', 'refund' => 'payments.view',
        'deposit' => 'banking.view', 'transfer' => 'banking.view', 'journal' => 'accounting.view',
    ];

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // Many searches as many roles: more than the API's limit of requests a minute. Not what this test is about.
        $this->withoutMiddleware([ThrottleRequests::class, ThrottleRequestsWithRedis::class, \App\Http\Middleware\ThrottleApiRequests::class]);
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];

        // A payment received by bank transfer and one made, each with its reference, a deposit, a transfer to the cash
        // on hand, and a manual journal with the number it was given; all as the owner.
        $c['received'] = $this->postJson('/api/v1/payments-received', ['contact_id' => $c['contact'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-08',
            'method' => 'bank_transfer', 'reference' => 'FT-2611-9', 'currency' => 'ETB', 'amount' => '10',
            'allocations' => [['invoice_id' => $c['invoice'], 'amount' => '10']]], $h)->assertCreated()->json('id');
        $c['paid'] = $this->postJson('/api/v1/payments-made', ['contact_id' => $c['supplier'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-08',
            'method' => 'bank_transfer', 'reference' => 'TT-555', 'currency' => 'ETB', 'amount' => '10',
            'allocations' => [['bill_id' => $c['posted_bill'], 'amount' => '10']]], $h)->assertCreated()->json('id');
        $c['deposit'] = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $c['bank'], 'slip_number' => 'SLIP-31',
            'lines' => [['account_id' => $c['equity'], 'amount' => '5', 'description' => 'Owner put in']]], $h)->assertCreated()->json('id');
        $cash = $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'code' => '1000'])->value('id');
        $c['transfer'] = $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-10', 'from_account_id' => $c['bank'], 'to_account_id' => $cash, 'amount' => '5'], $h)
            ->assertCreated()->json('id');
        $c['journal'] = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-09', 'memo' => 'Accrued audit fee', 'reference' => 'JV-1809-001', 'lines' => [
            ['account_id' => $c['rent'], 'debit' => '30'], ['account_id' => $c['equity'], 'credit' => '30'],
        ]], $h)->assertCreated()->json('id');
        $c['invoice_number'] = (string) $this->owner()->table('documents')->where('id', $c['invoice'])->value('number');
        $c['bill_number'] = (string) $this->owner()->table('documents')->where('id', $c['posted_bill'])->value('number');
        $c['deposit_number'] = (string) $this->owner()->table('bank_deposits')->where('id', $c['deposit'])->value('number');
        $c['transfer_number'] = (string) $this->owner()->table('transfers')->where('id', $c['transfer'])->value('number');
        $this->c = $c;
        $this->h = ['X-Company-Id' => $c['company'], 'Accept' => 'application/json'];
    }

    /** @return list<array{0: string, 1: string}> [kind, id] of each record found for what was typed */
    private function found(string $typed): array
    {
        $rows = $this->getJson(self::ROUTE . '?' . http_build_query(['number' => $typed]), $this->h)->assertOk()->json('data');

        return array_map(fn (array $r): array => [$r['kind'], $r['id']], $rows);
    }

    public function test_a_number_finds_its_record_whatever_the_kind(): void
    {
        $c = $this->c;
        $before = $this->written();

        // A document by its own number, capitals or not; what is shown of it.
        $invoice = $this->getJson(self::ROUTE . '?number=' . strtolower($c['invoice_number']), $this->h)->assertOk();
        $this->assertSame([['invoice', $c['invoice']]], array_map(fn (array $r): array => [$r['kind'], $r['id']], $invoice->json('data')));
        $this->assertFalse($invoice->json('more'));
        $this->assertSame(['kind', 'id', 'number', 'reference', 'date', 'status', 'name'], array_keys($invoice->json('data.0')));
        $this->assertSame([$c['invoice_number'], null, '2026-11-02', 'Abyssinia Coffee customer'],
            [$invoice->json('data.0.number'), $invoice->json('data.0.reference'), $invoice->json('data.0.date'), $invoice->json('data.0.name')]);

        // A bill by our number or by the supplier's own, as a whole: part of it is not the number.
        $this->assertSame([['bill', $c['posted_bill']]], $this->found($c['bill_number']));
        $bill = $this->getJson(self::ROUTE . '?number=r-100', $this->h)->assertOk();
        $this->assertSame([['bill', $c['posted_bill'], 'R-100', 'Abyssinia Coffee supplier']],
            array_map(fn (array $r): array => [$r['kind'], $r['id'], $r['reference'], $r['name']], $bill->json('data')));
        $this->assertSame([], $this->found('R-10'));

        // A payment by its reference, received or made.
        $this->assertSame([['payment_received', $c['received']]], $this->found('ft-2611-9'));
        $this->assertSame([['payment_made', $c['paid']]], $this->found('TT-555'));
        $this->assertSame([], $this->found('FT-2611'));

        // A deposit and a transfer by the number people see, with or without its letters; a manual journal by its number.
        $deposit = $this->getJson(self::ROUTE . '?number=DEP-' . $c['deposit_number'], $this->h)->assertOk();
        $this->assertSame([['deposit', $c['deposit'], 'DEP-' . $c['deposit_number']]],
            array_map(fn (array $r): array => [$r['kind'], $r['id'], $r['number']], $deposit->json('data')));
        $this->assertNotNull($deposit->json('data.0.name'));   // the bank account it went into
        $this->assertSame([['deposit', $c['deposit']]], $this->found('dep-' . $c['deposit_number']));
        $transfer = $this->getJson(self::ROUTE . '?number=trf-' . $c['transfer_number'], $this->h)->assertOk();
        $this->assertSame([['transfer', $c['transfer'], 'TRF-' . $c['transfer_number']]],
            array_map(fn (array $r): array => [$r['kind'], $r['id'], $r['number']], $transfer->json('data')));
        $this->assertStringContainsString(' to ', (string) $transfer->json('data.0.name'));
        $journal = $this->getJson(self::ROUTE . '?number=jv-1809-001', $this->h)->assertOk();
        $this->assertSame([['journal', $c['journal'], 'JV-1809-001', 'Accrued audit fee']],
            array_map(fn (array $r): array => [$r['kind'], $r['id'], $r['number'], $r['name']], $journal->json('data')));

        // Only the figure, as people say it: every kind whose number ends in it, the deposit and the transfer by theirs.
        $one = $this->found($c['deposit_number']);
        $this->assertContains(['deposit', $c['deposit']], $one);
        $this->assertContains(['transfer', $c['transfer']], $one);
        $this->assertSame([], $this->found('99999'));

        // Nothing in what was typed is a wildcard.
        $this->assertSame([], $this->found(str_replace('-', '_', $c['invoice_number'])));
        $this->assertSame([], $this->found('R_100'));
        $this->assertSame([], $this->found('JV-1809'));

        // It only read: nothing was written anywhere it could have been.
        $this->assertSame($before, $this->written());
    }

    public function test_each_kind_is_named_only_to_a_role_that_may_open_its_list(): void
    {
        $c = $this->c;
        $probes = [
            $c['invoice_number'] => ['invoice', $c['invoice']], 'R-100' => ['bill', $c['posted_bill']], $c['bill_number'] => ['bill', $c['posted_bill']],
            'FT-2611-9' => ['payment_received', $c['received']], 'TT-555' => ['payment_made', $c['paid']],
            'DEP-' . $c['deposit_number'] => ['deposit', $c['deposit']], 'TRF-' . $c['transfer_number'] => ['transfer', $c['transfer']],
            'JV-1809-001' => ['journal', $c['journal']],
        ];

        foreach (['owner', 'admin', 'accountant', 'bookkeeper', 'sales', 'purchasing', 'approver', 'viewer'] as $role) {
            $this->actingAs($role === 'owner' ? $this->lastUser : $this->member($role), 'sanctum');
            $grants = config("permissions.roles.{$role}");
            foreach ($probes as $typed => [$kind, $id]) {
                $may = self::grants($grants, self::OPENED_BY[$kind]);
                $this->assertSame($may ? [[$kind, $id]] : [], $this->found((string) $typed), "{$role} for \"{$typed}\"");
            }
            // And whatever else a figure finds is a kind the role may open.
            foreach ($this->found('1') as [$kind]) {
                $this->assertTrue(self::grants($grants, self::OPENED_BY[$kind]), "{$role} was shown a {$kind}");
            }
        }

        // Sales may not see bills: no bill by our number or the supplier's, though the bill's own page is refused too.
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->getJson("/api/v1/bills/{$c['posted_bill']}", $this->h)->assertForbidden();
        $this->assertSame([], $this->found('R-100'));
        $this->assertSame([], $this->found($c['bill_number']));
        $this->assertSame([['invoice', $c['invoice']]], $this->found($c['invoice_number']));   // control

        // A custom role with no grants may not ask at all; one given bills only finds bills and nothing else.
        $this->actingAs($this->member('custom'), 'sanctum');
        $refused = $this->getJson(self::ROUTE . '?number=R-100', $this->h)->assertForbidden();
        $this->assertStringContainsString('company.view', (string) $refused->json('message'));
        $this->assertStringNotContainsString($c['posted_bill'], (string) $refused->getContent());
        $this->actingAs($this->member('custom', ['company.view', 'bills.view']), 'sanctum');
        $this->assertSame([['bill', $c['posted_bill']]], $this->found('R-100'));
        $this->assertSame([], $this->found($c['invoice_number']));
        $this->assertSame([], $this->found('FT-2611-9'));
    }

    public function test_it_does_not_need_the_assistant(): void
    {
        $switch = fn (bool $on) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'),
            'assistant' => ['enabled' => $on]], $this->h)->assertOk();

        // Switched off by the company and for the deployment: the assistant's lookup is refused, Ctrl+K's still finds.
        $switch(false);
        config(['assistant.enabled' => false]);
        $this->getJson('/api/v1/assist/documents?number=R-100', $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->assertSame([['bill', $this->c['posted_bill']]], $this->found('R-100'));
    }

    public function test_what_is_sent_is_checked(): void
    {
        $bad = [[], ['number' => ''], ['number' => '%'], ['number' => 'INV-%'], ['number' => 'INV 0001'], ['number' => "12' OR '1'='1"],
            ['number' => '12; DROP TABLE documents'], ['number' => '.*'], ['number' => '(12|13)'], ['number' => '-12'],
            ['number' => str_repeat('1', 41)], ['number' => ['12']]];
        foreach ($bad as $query) {
            $this->getJson(self::ROUTE . '?' . http_build_query($query), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number');
        }
        // The longest number allowed is read, and finds nothing.
        $this->getJson(self::ROUTE . '?number=' . str_repeat('1', 40), $this->h)->assertOk()->assertExactJson(['data' => [], 'more' => false]);
    }

    public function test_no_more_than_a_few_are_named_and_it_says_when_there_are_more(): void
    {
        // Twelve draft quotes whose numbers end in 0005, written as the owner (a fixture).
        for ($i = 1; $i <= 12; $i++) {
            $this->owner()->table('documents')->insert(['id' => (string) Str::uuid7(), 'company_id' => $this->c['company'], 'type' => 'quote',
                'number' => "QT-{$i}-0005", 'contact_id' => $this->c['contact'], 'issue_date' => '2026-11-05', 'currency' => 'ETB']);
        }
        $found = $this->getJson(self::ROUTE . '?number=5', $this->h)->assertOk();
        $this->assertCount(FindByNumber::LIMIT, $found->json('data'));
        $this->assertTrue($found->json('more'));
        $this->assertSame([['quote', '2026-11-05']], array_values(array_unique(array_map(fn (array $r) => [$r['kind'], $r['date']], $found->json('data')), SORT_REGULAR)));
    }

    /** @param list<string>|null $permissions grants stored on the membership (custom role) */
    private function member(string $role, ?array $permissions = null): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]
            + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }

    /** The grant rule, written again here on purpose (as in PermissionMatrixTest). @param list<string> $grants */
    private static function grants(array $grants, string $permission): bool
    {
        [$module] = explode('.', $permission);

        return in_array('*', $grants, true) || in_array($permission, $grants, true) || in_array("{$module}.*", $grants, true);
    }

    /** @return array<string, int> how many rows there are wherever a lookup could have left something */
    private function written(): array
    {
        return collect(['documents', 'payments', 'bank_deposits', 'transfers', 'journal_entries', 'audit_log', 'assist_events'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }
}
