<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A credit used against what is owed, and one settlement un-applied (141).
 *
 * A credit of a customer or supplier (a journal's credit, a payment with a part not applied, a credit note or supplier
 * credit) settles what the same one owes (invoices or bills, amounts owed by journal). Each pair is undone on its own.
 *
 * The fixture: the customer owes 1,000.00 on an invoice of 2 Nov 2026 (a payment of 50.00 is applied to it); the
 * supplier is owed a bill of 400.00 (5 Nov) and holds an advance of 90.00 not applied, so 310.00 in all.
 */
final class ApplyOpenItemsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    private function system(string $key, ?string $company = null): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $company ?? $this->c['company'], 'system_key' => $key])->value('id');
    }

    /**
     * A manual journal of 12 Nov with one line on a control account and the other on equity.
     *
     * @param array<string, mixed> $more
     * @return array{entry: string, item: string} the journal and the open item of its control line
     */
    private function byJournal(string $control, string $column, string $amount, string $contact, array $more = []): array
    {
        $other = $column === 'debit' ? 'credit' : 'debit';
        $entry = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => [
            ['account_id' => $this->system($control), $column => $amount, 'contact_id' => $contact],
            ['account_id' => $this->c['equity'], $other => $amount],
        ], ...$more], $this->h)->assertCreated()->json();

        return ['entry' => (string) $entry['id'], 'item' => (string) $entry['lines'][0]['open_item']['id']];
    }

    /** The supplier paid by journal: a credit with them. */
    private function supplierCredit(string $amount): array
    {
        return $this->byJournal('accounts_payable', 'debit', $amount, $this->c['supplier']);
    }

    /** Owed to the supplier by journal. */
    private function supplierOwed(string $amount): array
    {
        return $this->byJournal('accounts_payable', 'credit', $amount, $this->c['supplier']);
    }

    /** The customer's credit by journal. */
    private function customerCredit(string $amount, array $more = []): array
    {
        return $this->byJournal('accounts_receivable', 'credit', $amount, $this->c['contact'], $more);
    }

    /** Owed by the customer by journal. */
    private function customerOwed(string $amount): array
    {
        return $this->byJournal('accounts_receivable', 'debit', $amount, $this->c['contact']);
    }

    /** A posted bill of the supplier (10 Nov), no tax. */
    private function postedBill(string $amount, string $reference, ?string $supplier = null): string
    {
        $id = $this->postJson('/api/v1/bills', ['contact_id' => $supplier ?? $this->c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'reference' => $reference,
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    /** A posted invoice of the customer (10 Nov), no tax. */
    private function postedInvoice(string $amount, array $more = []): string
    {
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales']]], ...$more], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    /**
     * @param array{0: string, 1: string} $credit type and id
     * @param list<array{0: string, 1: string, 2: string}> $targets type, id and amount of each
     */
    private function applyCredit(array $credit, array $targets, ?string $date = '2026-11-15', ?array $headers = null): TestResponse
    {
        return $this->postJson('/api/v1/open-items/apply', [
            'credit' => ['type' => $credit[0], 'id' => $credit[1]],
            'targets' => array_map(fn (array $t) => ['type' => $t[0], 'id' => $t[1], 'amount' => $t[2]], $targets),
            ...($date === null ? [] : ['date' => $date]),
        ], $headers ?? $this->h);
    }

    private function unapplyOne(string $kind, string $id, ?string $date = null, ?array $headers = null): TestResponse
    {
        return $this->postJson('/api/v1/open-items/unapply', ['kind' => $kind, 'id' => $id, ...($date === null ? [] : ['date' => $date])], $headers ?? $this->h);
    }

    private function due(string $document): string
    {
        return (string) $this->owner()->table('documents')->where('id', $document)->value('amount_due');
    }

    private function open(string $item): string
    {
        return (string) $this->owner()->table('journal_open_items')->where('id', $item)->value('amount_open');
    }

    /** @return array<string, mixed> the row of the customer or supplier in the ageing at the date */
    private function row(string $asOf, string $report, string $contact): array
    {
        return collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json('rows'))->firstWhere('contact_id', $contact) ?? [];
    }

    /** @return array<string, mixed>|null a line of a list of the ageing ('documents' or 'not_applied') at the date, by a key */
    private function listed(string $asOf, string $report, string $list, string $key, string $value): ?array
    {
        return collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json($list))->firstWhere($key, $value);
    }

    /** @return array<string, mixed> one side of the payables and receivables check at the date */
    private function check(string $asOf, string $side): array
    {
        return collect($this->getJson("/api/v1/reports/payables-receivables-check?as_of={$asOf}", $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
    }

    /** @return list<array<string, mixed>> the audit records of an action on a subject, oldest first ('after' decoded) */
    private function audited(string $action, string $subject): array
    {
        return $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action, 'subject_id' => $subject])->orderBy('id')->get()
            ->map(fn ($r) => json_decode((string) $r->after, true) ?? [])->all();
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    public function test_a_supplier_paid_by_journal_is_applied_to_the_bill_and_the_ageing_follows_the_dates(): void
    {
        $supplier = $this->c['supplier'];
        // A bill of 2,000,000.00, and 1,000,000.00 of it paid by journal: Dr accounts payable (the supplier).
        $bill = $this->postedBill('2000000', 'BIG-1');
        $paid = $this->supplierCredit('1000000');
        $this->assertSame(['-1000090.00', '0.00', '1000310.00'], array_map(fn ($k) => $this->row('2026-11-30', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $before = $this->check('2026-11-30', 'payable');

        // The supplier's open items: the bills owed, and the credits held (the journal's, and the advance).
        $list = $this->getJson("/api/v1/suppliers/{$supplier}/open-items", $this->h)->assertOk()->assertJsonPath('side', 'payable')->assertJsonPath('can.apply', true)->json();
        $this->assertSame('2000000.00', collect($list['owed'])->firstWhere('id', $bill)['open']);
        $this->assertSame('400.00', collect($list['owed'])->firstWhere('id', $this->c['posted_bill'])['open']);
        $credit = collect($list['credits'])->firstWhere('id', $paid['item']);
        $this->assertSame(['journal', $paid['entry'], '1000000.00'], [$credit['kind'], $credit['journal_entry_id'], $credit['open']]);
        $this->assertSame('90.00', collect($list['credits'])->firstWhere('id', $this->c['payment_made'])['open']);

        // Applied on 15 Nov: the bill owes 1,000,000.00 and the journal's credit is used up.
        $applied = $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '1000000']])->assertOk()
            ->assertJsonPath('credit.open', '0.00')->assertJsonPath('applied.0.kind', 'item_application')->assertJsonPath('applied.0.amount', '1000000.00')->json('applied.0');
        $this->assertSame(['1000000.00', '0.00'], [$this->due($bill), $this->open($paid['item'])]);
        $this->assertSame('open', $this->owner()->table('journal_open_items')->where('id', $paid['item'])->value('status'));

        // At the end of November: the journal no longer stands apart, the bill owes half, the total is the same.
        $this->assertSame(['-90.00', '0.00', '1000310.00'], array_map(fn ($k) => $this->row('2026-11-30', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $this->assertSame('1000000.00', $this->listed('2026-11-30', 'ap-ageing', 'documents', 'id', $bill)['amount_due']);
        $this->assertNull($this->listed('2026-11-30', 'ap-ageing', 'not_applied', 'journal_entry_id', $paid['entry']));
        // The day before it was applied: as it was then.
        $this->assertSame(['-1000090.00', '0.00', '1000310.00'], array_map(fn ($k) => $this->row('2026-11-14', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $this->assertSame('2000000.00', $this->listed('2026-11-14', 'ap-ageing', 'documents', 'id', $bill)['amount_due']);
        $this->assertSame('1000000.00', $this->listed('2026-11-14', 'ap-ageing', 'not_applied', 'journal_entry_id', $paid['entry'])['open']);

        // The payables and receivables check agrees at both dates: applying moves nothing in the ledger.
        foreach (['2026-11-14', '2026-11-30'] as $asOf) {
            $ap = $this->check($asOf, 'payable');
            $this->assertSame($before['difference'], $ap['difference'], "the check as at {$asOf}");
            $this->assertNotContains($supplier, array_column($ap['contacts'], 'contact_id'));
        }
        $this->assertSame([$before['ledger'], $before['open_items']], [$this->check('2026-11-30', 'payable')['ledger'], $this->check('2026-11-30', 'payable')['open_items']]);

        // The bill and the journal each list the application, with what un-applies it.
        $onBill = $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->json('applications');
        $this->assertCount(1, $onBill);
        $this->assertSame(['item_application', $applied['id'], 'owed', '2026-11-15', '1000000.00', 'journal', $paid['entry'], true],
            [$onBill[0]['kind'], $onBill[0]['id'], $onBill[0]['role'], $onBill[0]['date'], $onBill[0]['amount'], $onBill[0]['other']['type'], $onBill[0]['other']['id'], $onBill[0]['can_unapply']]);
        $onJournal = $this->getJson("/api/v1/journal-entries/{$paid['entry']}", $this->h)->assertOk()->assertJsonPath('lines.0.open_item.amount_open', '0.00')
            ->json('lines.0.open_item.applications');
        $this->assertSame([$applied['id'], 'credit', 'bill', $bill], [$onJournal[0]['id'], $onJournal[0]['role'], $onJournal[0]['other']['type'], $onJournal[0]['other']['id']]);

        // The audit record names both sides and the amount; the log of applications has the day.
        $audit = $this->audited('applied', $paid['entry']);
        $this->assertCount(1, $audit);
        $this->assertSame(['bill', '1000000.00', 'ETB', '2026-11-15'], [$audit[0]['to_kind'], $audit[0]['amount'], $audit[0]['currency'], $audit[0]['date']]);
        $this->assertNotSame('', (string) $audit[0]['credit']);
        $this->assertNotSame('', (string) $audit[0]['to']);
        $log = $this->owner()->table('application_log')->where(['item_application_id' => $applied['id'], 'event' => 'applied'])->sole();
        $this->assertSame(['1000000.00', '2026-11-15'], [(string) $log->amount, (string) $log->event_on]);
    }

    public function test_one_credit_settles_several_bills_and_several_credits_settle_one_bill(): void
    {
        $first = $this->postedBill('300', 'M-1');
        $second = $this->postedBill('500', 'M-2');
        $big = $this->supplierCredit('1000');

        // One credit over two bills, one of them in part.
        $this->applyCredit(['journal', $big['item']], [['bill', $first, '300'], ['bill', $second, '200']])->assertOk()
            ->assertJsonCount(2, 'applied')->assertJsonPath('credit.open', '500.00');
        $this->assertSame(['0.00', '300.00', '500.00'], [$this->due($first), $this->due($second), $this->open($big['item'])]);

        // Two more credits on the second bill: another journal's, and the advance paid earlier.
        $small = $this->supplierCredit('100');
        $this->applyCredit(['journal', $small['item']], [['bill', $second, '100']])->assertOk()->assertJsonPath('credit.open', '0.00');
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['bill', $second, '90']])->assertOk()
            ->assertJsonPath('applied.0.kind', 'payment_allocation')->assertJsonPath('credit.open', '0.00');
        $this->assertSame('110.00', $this->due($second));
        $kinds = array_column($this->getJson("/api/v1/bills/{$second}", $this->h)->assertOk()->json('applications'), 'kind');
        sort($kinds);
        $this->assertSame(['item_application', 'item_application', 'payment_allocation'], $kinds);

        // A credit larger than the bill settles the whole bill and keeps the rest.
        $this->applyCredit(['journal', $big['item']], [['bill', $this->c['posted_bill'], '400']])->assertOk()->assertJsonPath('credit.open', '100.00');
        $this->assertSame(['0.00', '100.00'], [$this->due($this->c['posted_bill']), $this->open($big['item'])]);

        // More than the credit has left, or more than the bill owes: refused, and nothing moves.
        $third = $this->postedBill('1000', 'M-3');
        $this->applyCredit(['journal', $big['item']], [['bill', $third, '150']])->assertUnprocessable()->assertJsonValidationErrors('targets');
        $other = $this->supplierCredit('200');
        $this->applyCredit(['journal', $other['item']], [['bill', $second, '150']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.amount');
        $this->applyCredit(['journal', $other['item']], [['bill', $third, '50'], ['bill', $third, '50']])->assertUnprocessable()->assertJsonValidationErrors('targets.1.id');
        $this->assertSame(['1000.00', '110.00', '100.00', '200.00'], [$this->due($third), $this->due($second), $this->open($big['item']), $this->open($other['item'])]);

        // A credit by journal settles an amount owed by journal too.
        $owed = $this->supplierOwed('80');
        $this->applyCredit(['journal', $other['item']], [['journal', $owed['item'], '80']])->assertOk()->assertJsonPath('credit.open', '120.00');
        $this->assertSame('0.00', $this->open($owed['item']));
        $line = $this->getJson("/api/v1/journal-entries/{$owed['entry']}", $this->h)->assertOk()->json('lines.0.open_item.applications.0');
        $this->assertSame(['owed', 'journal', $other['entry'], '80.00'], [$line['role'], $line['other']['type'], $line['other']['id'], $line['amount']]);
    }

    public function test_a_credit_settles_only_what_the_same_customer_or_supplier_owes(): void
    {
        $paid = $this->supplierCredit('300');
        $otherSupplier = $this->postJson('/api/v1/suppliers', ['name' => 'Another supplier'], $this->h)->assertCreated()->json('id');
        $theirBill = $this->postedBill('200', 'OS-1', $otherSupplier);
        $theirOwed = $this->byJournal('accounts_payable', 'credit', '60', $otherSupplier);
        $customerOwes = $this->customerOwed('75');

        // Another supplier's bill or journal; the customer's invoice or journal: none of them.
        $this->applyCredit(['journal', $paid['item']], [['bill', $theirBill, '100']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $this->applyCredit(['journal', $paid['item']], [['journal', $theirOwed['item'], '60']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $this->applyCredit(['journal', $paid['item']], [['invoice', $this->c['invoice'], '100']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.type');
        $this->applyCredit(['journal', $paid['item']], [['journal', $customerOwes['item'], '75']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        // A credit is not settled by itself, nor by another credit; a draft bill owes nothing yet.
        $this->applyCredit(['journal', $paid['item']], [['journal', $paid['item'], '100']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $this->applyCredit(['journal', $paid['item']], [['bill', $this->c['bill'], '100']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        // What is owed is no credit, and an id that is nothing is not found.
        $this->applyCredit(['journal', $theirOwed['item']], [['bill', $theirBill, '10']])->assertNotFound();
        $this->applyCredit(['journal', (string) Str::uuid7()], [['bill', $theirBill, '10']])->assertNotFound();
        $this->applyCredit(['payment_made', $this->c['payment']], [['bill', $theirBill, '10']])->assertNotFound();   // a payment received is no payment made
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['bill', $theirBill, '10']])->assertUnprocessable();
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['journal', $theirOwed['item'], '10']])->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');

        $this->assertSame(['300.00', '200.00', '60.00', '75.00'], [$this->open($paid['item']), $this->due($theirBill), $this->open($theirOwed['item']), $this->open($customerOwes['item'])]);
        $this->assertSame(0, $this->owner()->table('open_item_applications')->where('company_id', $this->c['company'])->count());
        $this->assertSame('90.00', $this->getJson("/api/v1/payments-made/{$this->c['payment_made']}", $this->h)->assertOk()->json('unallocated'));
    }

    public function test_un_applying_restores_both_sides_and_frees_the_journal(): void
    {
        $bill = $this->c['posted_bill'];
        $paid = $this->supplierCredit('300');
        $applied = $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '100']])->assertOk()->json('applied.0');
        $this->assertSame(['300.00', '200.00'], [$this->due($bill), $this->open($paid['item'])]);

        // While it is applied the journal is neither reversed nor edited.
        $refused = $this->postJson("/api/v1/journal-entries/{$paid['entry']}/reverse", ['date' => '2026-11-20', 'reason' => 'Paid twice'], $this->h)->assertUnprocessable();
        $this->assertStringContainsString('un-apply it first', (string) $refused->json('message'));
        $edit = fn () => $this->putJson("/api/v1/journal-entries/{$paid['entry']}", ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'reason' => 'Wrong amount', 'lines' => [
            ['account_id' => $this->system('accounts_payable'), 'debit' => '350', 'contact_id' => $this->c['supplier']], ['account_id' => $this->c['equity'], 'credit' => '350']]], $this->h);
        $edit()->assertUnprocessable()->assertJsonValidationErrors('entry');

        // Not un-applied before the day it was applied.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-14')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->assertSame('300.00', $this->due($bill));

        // Un-applied on 18 Nov: both as they were, and nothing else moved.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-18')->assertOk()->assertJsonPath('kind', 'item_application')->assertJsonPath('amount', '100.00');
        $this->assertSame(['400.00', '300.00'], [$this->due($bill), $this->open($paid['item'])]);
        $row = $this->owner()->table('open_item_applications')->where('id', $applied['id'])->sole();
        $this->assertSame(['2026-11-15', '2026-11-18', (string) $this->c['user']], [(string) $row->applied_on, (string) $row->reversed_on, (string) $row->reversed_by]);
        $this->assertNotNull($row->reversed_at);
        $this->assertSame([], $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->json('applications'));
        $this->assertSame([], $this->getJson("/api/v1/journal-entries/{$paid['entry']}", $this->h)->assertOk()->json('lines.0.open_item.applications'));
        // Between the two days the bill owed 300.00; from the 18th, 400.00 again.
        $this->assertSame('300.00', $this->listed('2026-11-17', 'ap-ageing', 'documents', 'id', $bill)['amount_due']);
        $this->assertSame('400.00', $this->listed('2026-11-18', 'ap-ageing', 'documents', 'id', $bill)['amount_due']);
        $this->assertSame('200.00', $this->listed('2026-11-17', 'ap-ageing', 'not_applied', 'journal_entry_id', $paid['entry'])['open']);
        $this->assertSame('300.00', $this->listed('2026-11-18', 'ap-ageing', 'not_applied', 'journal_entry_id', $paid['entry'])['open']);

        // Once only.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-19')->assertNotFound();
        $this->assertSame('400.00', $this->due($bill));

        // The audit records: applied, then un-applied, on the journal.
        $undone = $this->audited('unapplied', $paid['entry']);
        $this->assertCount(1, $this->audited('applied', $paid['entry']));
        $this->assertCount(1, $undone);
        $this->assertSame(['bill', '100.00', '2026-11-18'], [$undone[0]['from_kind'], $undone[0]['amount'], $undone[0]['date']]);

        // Free again, the journal is edited.
        $edit()->assertOk();
    }

    public function test_a_payment_received_pays_an_amount_owed_by_journal_and_the_rest_is_an_advance(): void
    {
        $customer = $this->c['contact'];
        $owed = $this->customerOwed('250');
        $before = $this->check('2026-11-30', 'receivable');
        $pay = fn (array $items, string $amount = '400') => $this->postJson('/api/v1/payments-received', ['contact_id' => $customer, 'account_id' => $this->c['bank'],
            'payment_date' => '2026-11-14', 'method' => 'cash', 'currency' => 'ETB', 'amount' => $amount, 'items' => $items, 'acknowledge' => ['unallocated']], $this->h);

        // Not more than it owes; not a supplier's item; not a credit.
        $pay([['item_id' => $owed['item'], 'amount' => '300']])->assertUnprocessable()->assertJsonValidationErrors('items.0.amount');
        $pay([['item_id' => $this->supplierOwed('40')['item'], 'amount' => '40']])->assertUnprocessable()->assertJsonValidationErrors('items.0.item_id');
        $pay([['item_id' => $this->customerCredit('30')['item'], 'amount' => '30']])->assertUnprocessable()->assertJsonValidationErrors('items.0.item_id');
        $pay([['item_id' => $owed['item'], 'amount' => '250']], '200')->assertUnprocessable();   // more than the payment
        $this->assertSame('250.00', $this->open($owed['item']));

        // 400.00 received: 250.00 pays the journal's amount, 150.00 is the customer's advance.
        $payment = $pay([['item_id' => $owed['item'], 'amount' => '250']])->assertCreated()->json('id');
        $this->assertSame('0.00', $this->open($owed['item']));
        $shown = $this->getJson("/api/v1/payments-received/{$payment}", $this->h)->assertOk()->assertJsonPath('unallocated', '150.00')->json('applications');
        $this->assertCount(1, $shown);
        $this->assertSame(['item_application', 'credit', '250.00', 'journal', $owed['entry']],
            [$shown[0]['kind'], $shown[0]['role'], $shown[0]['amount'], $shown[0]['other']['type'], $shown[0]['other']['id']]);
        $list = $this->getJson("/api/v1/customers/{$customer}/open-items", $this->h)->assertOk()->assertJsonPath('side', 'receivable')->json();
        $this->assertSame('150.00', collect($list['credits'])->firstWhere('id', $payment)['open']);
        $this->assertNull(collect($list['owed'])->firstWhere('id', $owed['item']));
        // The ageing: 1,000.00 on the invoice, 150.00 and the 30.00 credit by journal not applied.
        $this->assertSame(['-180.00', '0.00', '820.00'], array_map(fn ($k) => $this->row('2026-11-30', 'ar-ageing', $customer)[$k], ['not_applied', 'other', 'total']));
        $this->assertSame($before['difference'], $this->check('2026-11-30', 'receivable')['difference']);
        $this->assertSame('250.00', $this->audited('payment_received', $payment)[0]['journal_items'][0]['amount'] ?? null);

        // The journal it pays is not reversed while it is paid.
        $this->postJson("/api/v1/journal-entries/{$owed['entry']}/reverse", ['date' => '2026-11-20', 'reason' => 'Entered twice'], $this->h)->assertUnprocessable();

        // Un-applied, the whole payment is an advance; applied again in part from the payment.
        $this->unapplyOne('item_application', $shown[0]['id'], '2026-11-16')->assertOk();
        $this->assertSame('250.00', $this->open($owed['item']));
        $this->getJson("/api/v1/payments-received/{$payment}", $this->h)->assertOk()->assertJsonPath('unallocated', '400.00')->assertJsonPath('applications', []);
        $this->applyCredit(['payment_received', $payment], [['journal', $owed['item'], '100'], ['invoice', $this->c['invoice'], '200']], '2026-11-17')->assertOk()
            ->assertJsonCount(2, 'applied')->assertJsonPath('credit.open', '100.00');
        $this->assertSame(['150.00', '800.00'], [$this->open($owed['item']), $this->due($this->c['invoice'])]);
        $this->assertCount(1, $this->audited('applied', $payment));

        // The payment reversed: what it paid of the journal owes again.
        $this->postJson("/api/v1/payments-received/{$payment}/reverse", ['date' => '2026-11-20', 'reason' => 'Cheque bounced'], $this->h)->assertOk();
        $this->assertSame(['250.00', '1000.00'], [$this->open($owed['item']), $this->due($this->c['invoice'])]);
        $this->assertSame(0, $this->owner()->table('open_item_applications')->where('payment_id', $payment)->whereNull('reversed_at')->count());
    }

    public function test_one_bill_of_a_payment_is_un_applied_and_the_others_stay(): void
    {
        $first = $this->postedBill('300', 'P-1');
        $second = $this->postedBill('200', 'P-2');
        $payment = $this->postJson('/api/v1/payments-made', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '500',
            'allocations' => [['bill_id' => $first, 'amount' => '300'], ['bill_id' => $second, 'amount' => '200']]], $this->h)->assertCreated()->json('id');
        $this->assertSame(['0.00', '0.00'], [$this->due($first), $this->due($second)]);
        $lines = collect($this->getJson("/api/v1/payments-made/{$payment}", $this->h)->assertOk()->assertJsonPath('unallocated', '0.00')->json('applications'));
        $this->assertCount(2, $lines);
        $one = $lines->firstWhere('other.id', $first);
        $this->assertSame(['payment_allocation', 'credit', '300.00', true], [$one['kind'], $one['role'], $one['amount'], $one['can_unapply']]);
        $onBill = $this->getJson("/api/v1/bills/{$first}", $this->h)->assertOk()->json('applications');
        $this->assertSame([$one['id'], 'owed', 'payment_made', $payment], [$onBill[0]['id'], $onBill[0]['role'], $onBill[0]['other']['type'], $onBill[0]['other']['id']]);

        // The first bill un-applied on 16 Nov: it owes again, the payment has 300.00 not applied, the second stays paid.
        $this->unapplyOne('payment_allocation', $one['id'], '2026-11-11')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->unapplyOne('payment_allocation', $one['id'], '2026-11-16')->assertOk()->assertJsonPath('amount', '300.00');
        $this->assertSame(['300.00', '0.00'], [$this->due($first), $this->due($second)]);
        $this->getJson("/api/v1/payments-made/{$payment}", $this->h)->assertOk()->assertJsonPath('unallocated', '300.00')->assertJsonPath('status', 'posted')->assertJsonCount(1, 'applications');
        $this->assertSame([], $this->getJson("/api/v1/bills/{$first}", $this->h)->assertOk()->json('applications'));
        $this->assertNull($this->listed('2026-11-15', 'ap-ageing', 'documents', 'id', $first));
        $this->assertSame('300.00', $this->listed('2026-11-16', 'ap-ageing', 'documents', 'id', $first)['amount_due']);
        $undone = $this->audited('unapplied', $payment);
        $this->assertCount(1, $undone);
        $this->assertSame(['300.00', '2026-11-16'], [$undone[0]['amount'], $undone[0]['date']]);
        $this->unapplyOne('payment_allocation', $one['id'], '2026-11-16')->assertNotFound();

        // A refund's allocation is not un-applied here: the refund is reversed on its own page.
        $refund = $this->owner()->table('payment_allocations')->where(['company_id' => $this->c['company'], 'payment_id' => $this->c['refund']])->value('id');
        if ($refund !== null) {
            $this->unapplyOne('payment_allocation', (string) $refund)->assertNotFound();
        }

        // Applied again, to the same bill.
        $this->applyCredit(['payment_made', $payment], [['bill', $first, '300']], '2026-11-17')->assertOk()->assertJsonPath('credit.open', '0.00');
        $this->assertSame('0.00', $this->due($first));
    }

    public function test_a_credit_note_is_un_applied_from_its_invoice_and_applied_again(): void
    {
        $invoice = $this->c['invoice'];
        $note = $this->c['credit_note'];
        // Posted, the credit note of 100.00 settles its own invoice.
        $this->postJson("/api/v1/invoices/{$note}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '0.00');
        $this->assertSame('900.00', $this->due($invoice));
        $first = $this->owner()->table('credit_applications')->where(['credit_note_id' => $note, 'invoice_id' => $invoice])->sole();
        $onInvoice = collect($this->getJson("/api/v1/invoices/{$invoice}", $this->h)->assertOk()->json('applications'));
        $line = $onInvoice->firstWhere('kind', 'credit_application');
        $this->assertSame([$first->id, 'owed', '100.00', 'credit_note', $note, true], [$line['id'], $line['role'], $line['amount'], $line['other']['type'], $line['other']['id'], $line['can_unapply']]);
        $this->assertNotNull($onInvoice->firstWhere('kind', 'payment_allocation'));
        $onNote = $this->getJson("/api/v1/invoices/{$note}", $this->h)->assertOk()->json('applications');
        $this->assertSame([$first->id, 'credit', $invoice], [$onNote[0]['id'], $onNote[0]['role'], $onNote[0]['other']['id']]);

        // Un-applied while both stay posted: the invoice owes 1,000.00 again and the credit is whole.
        $this->unapplyOne('credit_application', $first->id)->assertOk()->assertJsonPath('kind', 'credit_application')->assertJsonPath('amount', '100.00');
        $this->assertSame(['1000.00', '100.00'], [$this->due($invoice), $this->due($note)]);
        $this->assertNotNull($this->owner()->table('credit_applications')->where('id', $first->id)->value('reversed_at'));
        $this->unapplyOne('credit_application', $first->id)->assertNotFound();
        $this->assertCount(1, $this->audited('credit_unapplied', $note));

        // Applied again to the same invoice (the pair may meet again), and to an amount the customer owes by journal.
        $owed = $this->customerOwed('30');
        $again = $this->applyCredit(['credit_note', $note], [['invoice', $invoice, '60'], ['journal', $owed['item'], '30']], null)->assertOk()
            ->assertJsonPath('credit.open', '10.00')->json('applied');
        $this->assertSame(['credit_application', 'item_application'], array_column($again, 'kind'));
        $this->assertSame(['940.00', '10.00', '0.00'], [$this->due($invoice), $this->due($note), $this->open($owed['item'])]);
        $this->assertSame(2, $this->owner()->table('credit_applications')->where(['credit_note_id' => $note, 'invoice_id' => $invoice])->count());
        $this->assertCount(1, $this->audited('applied', $note));
        $kinds = array_column($this->getJson("/api/v1/invoices/{$note}", $this->h)->assertOk()->json('applications'), 'kind');
        sort($kinds);
        $this->assertSame(['credit_application', 'item_application'], $kinds);

        // While one application of the pair stands, a second is refused with the reason; never more than is left.
        $this->applyCredit(['credit_note', $note], [['invoice', $invoice, '10']], null)->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $this->assertSame('940.00', $this->due($invoice));

        // Each un-applied on its own; then the whole credit on the invoice.
        $this->unapplyOne('item_application', $again[1]['id'])->assertOk();
        $this->assertSame(['40.00', '30.00', '940.00'], [$this->due($note), $this->open($owed['item']), $this->due($invoice)]);
        $this->unapplyOne('credit_application', $again[0]['id'])->assertOk();
        $this->assertSame(['100.00', '1000.00'], [$this->due($note), $this->due($invoice)]);
        $this->applyCredit(['credit_note', $note], [['invoice', $invoice, '150']], null)->assertUnprocessable();
        $this->applyCredit(['credit_note', $note], [['invoice', $invoice, '100']], null)->assertOk()->assertJsonPath('credit.open', '0.00');
        $this->assertSame(['0.00', '900.00'], [$this->due($note), $this->due($invoice)]);
    }

    public function test_in_a_foreign_currency_applying_books_the_exchange_difference_and_un_applying_takes_it_back(): void
    {
        $fxAccount = $this->system('fx_gain_loss');
        $onFx = fn (array $where) => (string) $this->owner()->table('journal_lines as l')->join('journal_entries as e', 'e.id', '=', 'l.journal_entry_id')
            ->where(['l.company_id' => $this->c['company'], 'l.account_id' => $fxAccount])->where($where)->selectRaw('coalesce(sum(l.credit - l.debit), 0)::numeric(20,2)::text AS b')->value('b');

        // The customer's credit of USD 100.00 at 150 by journal; an invoice of USD 100.00 at 130.
        $credit = $this->customerCredit('100', ['currency' => 'USD', 'fx_rate' => '150']);
        $invoice = $this->postedInvoice('100', ['currency' => 'USD', 'fx_rate' => '130', 'issue_date' => '2026-11-11']);
        $receivable = fn () => (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $this->system('accounts_receivable'),
            'contact_id' => $this->c['contact']])->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
        $baseBefore = $receivable();

        $applied = $this->applyCredit(['journal', $credit['item']], [['invoice', $invoice, '100']])->assertOk()->json('applied.0');
        $this->assertSame(['0.00', '0.00'], [$this->due($invoice), $this->open($credit['item'])]);
        // 15,000.00 of credit settled an invoice of 13,000.00: 2,000.00 of exchange gain, in an entry of the application.
        $row = $this->owner()->table('open_item_applications')->where('id', $applied['id'])->sole();
        $this->assertNotNull($row->fx_entry_id);
        $entry = $this->owner()->table('journal_entries')->where('id', $row->fx_entry_id)->sole();
        $this->assertSame(['open_item_application', $applied['id'], '2026-11-15', 'posted'], [$entry->source_type, $entry->source_id, (string) $entry->entry_date, $entry->status]);
        $this->assertSame(0, bccomp('2000', $onFx(['e.id' => $row->fx_entry_id]), 2));
        // In the company's currency the two now cancel: the receivable is 2,000.00 higher than before (15,000 less 13,000 no longer left over).
        $this->assertSame(0, bccomp(bcadd($baseBefore, '2000', 2), $receivable(), 2));
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);

        // Un-applied on 18 Nov: the exchange entry is reversed on that day, and the ledger is as before.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-18')->assertOk();
        $this->assertSame(['100.00', '100.00'], [$this->due($invoice), $this->open($credit['item'])]);
        $after = $this->owner()->table('open_item_applications')->where('id', $applied['id'])->sole();
        $this->assertNotNull($after->fx_reversal_entry_id);
        $reversal = $this->owner()->table('journal_entries')->where('id', $after->fx_reversal_entry_id)->sole();
        $this->assertSame(['reversal', $row->fx_entry_id, '2026-11-18'], [$reversal->source_type, $reversal->source_id, (string) $reversal->entry_date]);
        $this->assertSame('reversed', $this->owner()->table('journal_entries')->where('id', $row->fx_entry_id)->value('status'));
        $this->assertSame(0, bccomp($baseBefore, $receivable(), 2));
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);

        // A payment in USD at 135 applied later to the same invoice books 500.00; one allocation un-applied takes it back.
        $usdCash = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => '1010'])->value('id');
        $this->owner()->table('accounts')->where('id', $usdCash)->update(['currency' => 'USD']);
        $payment = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $usdCash, 'payment_date' => '2026-11-12',
            'method' => 'cash', 'currency' => 'USD', 'fx_rate' => '135', 'amount' => '100'], $this->h)->assertCreated()->json('id');
        $allocation = $this->applyCredit(['payment_received', $payment], [['invoice', $invoice, '100']], '2026-11-19')->assertOk()->json('applied.0');
        $this->assertSame('payment_allocation', $allocation['kind']);
        $this->assertSame(0, bccomp('500', $onFx(['e.source_type' => 'payment_allocation', 'e.source_id' => $payment]), 2));
        $this->unapplyOne('payment_allocation', $allocation['id'], '2026-11-21')->assertOk();
        $this->assertSame('100.00', $this->due($invoice));
        $this->assertSame(0, bccomp('0', $onFx(['e.source_type' => 'payment_allocation', 'e.source_id' => $payment]), 2));
        $this->assertSame(2, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'payment_allocation', 'source_id' => $payment])->count());
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);
    }

    public function test_nothing_is_applied_or_un_applied_inside_closed_books(): void
    {
        $bill = $this->c['posted_bill'];
        $paid = $this->supplierCredit('300');
        $applied = $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '100']])->assertOk()->json('applied.0');
        $allocation = (string) $this->owner()->table('payment_allocations')->where(['company_id' => $this->c['company'], 'payment_id' => $this->c['payment']])->value('id');
        $this->postJson("/api/v1/invoices/{$this->c['credit_note']}/approve", [], $this->h)->assertOk();
        $creditApplication = (string) $this->owner()->table('credit_applications')->where('credit_note_id', $this->c['credit_note'])->value('id');

        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-20']);

        // Applying on a closed day: refused for a journal's item, a payment and a credit note alike.
        $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '50']], '2026-11-18')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['bill', $bill, '50']], '2026-11-18')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['bill', $bill, '50']], '2026-11-20')->assertUnprocessable()->assertJsonValidationErrors('date');
        // Un-applying on a closed day: refused for each kind.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-19')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->unapplyOne('payment_allocation', $allocation, '2026-11-10')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->unapplyOne('credit_application', $creditApplication, '2026-11-20')->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->assertSame(['300.00', '200.00', '900.00'], [$this->due($bill), $this->open($paid['item']), $this->due($this->c['invoice'])]);

        // The database refuses it too, whoever writes: an application dated in closed books, and its un-applying.
        try {
            $this->owner()->transaction(fn () => $this->owner()->table('open_item_applications')->insert(['id' => (string) Str::uuid7(), 'company_id' => $this->c['company'],
                'credit_item_id' => $paid['item'], 'document_id' => $bill, 'amount' => '10', 'applied_on' => '2026-11-18', 'created_by' => $this->c['user']]));
            $this->fail('An application was dated inside closed books');
        } catch (\Illuminate\Database\QueryException $e) {
            $this->assertStringContainsString('Books are closed', $e->getMessage());
        }

        // On an open day both go through.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-21')->assertOk();
        $this->unapplyOne('payment_allocation', $allocation, '2026-11-21')->assertOk();
        $this->unapplyOne('credit_application', $creditApplication)->assertOk();
        $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '50']], '2026-11-21')->assertOk();
        $this->assertSame(['350.00', '250.00', '1050.00'], [$this->due($bill), $this->open($paid['item']), $this->due($this->c['invoice'])]);
    }

    public function test_another_company_reaches_none_of_it(): void
    {
        $bill = $this->c['posted_bill'];
        $paid = $this->supplierCredit('300');
        $owed = $this->supplierOwed('60');
        $applied = $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '100']])->assertOk()->json('applied.0');
        $allocation = (string) $this->owner()->table('payment_allocations')->where(['company_id' => $this->c['company'], 'payment_id' => $this->c['payment']])->value('id');
        $this->postJson("/api/v1/invoices/{$this->c['credit_note']}/approve", [], $this->h)->assertOk();
        $creditApplication = (string) $this->owner()->table('credit_applications')->where('credit_note_id', $this->c['credit_note'])->value('id');

        // Company B, signed in as its own owner.
        $b = $this->companyWithRecords('other@example.test', 'Beta Trading');
        $hb = ['X-Company-Id' => $b['company']];

        // The lists of company A's customer and supplier are not found; its own are, with nothing of company A.
        $this->getJson("/api/v1/suppliers/{$this->c['supplier']}/open-items", $hb)->assertNotFound();
        $this->getJson("/api/v1/customers/{$this->c['contact']}/open-items", $hb)->assertNotFound();
        $own = $this->getJson("/api/v1/suppliers/{$b['supplier']}/open-items", $hb)->assertOk()->json();
        $this->assertSame('90.00', collect($own['credits'])->firstWhere('id', $b['payment_made'])['open']);
        $ids = [...array_column($own['credits'], 'id'), ...array_column($own['owed'], 'id')];
        $this->assertSame([], array_values(array_intersect($ids, [$paid['item'], $owed['item'], $bill, $this->c['payment_made']])));
        $this->getJson("/api/v1/customers/{$b['contact']}/open-items", $hb)->assertOk();

        // Company A's credit is no credit here; company B's own credit settles nothing of company A.
        $this->applyCredit(['journal', $paid['item']], [['bill', $b['posted_bill'], '50']], '2026-11-15', $hb)->assertNotFound();
        $this->applyCredit(['payment_made', $this->c['payment_made']], [['bill', $b['posted_bill'], '50']], '2026-11-15', $hb)->assertNotFound();
        $this->applyCredit(['credit_note', $this->c['credit_note']], [['invoice', $b['invoice'], '50']], '2026-11-15', $hb)->assertNotFound();
        $this->applyCredit(['payment_made', $b['payment_made']], [['bill', $bill, '50']], '2026-11-15', $hb)->assertUnprocessable();
        $this->applyCredit(['payment_made', $b['payment_made']], [['journal', $owed['item'], '50']], '2026-11-15', $hb)->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $theirs = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => [
            ['account_id' => $this->system('accounts_payable', $b['company']), 'debit' => '75', 'contact_id' => $b['supplier']], ['account_id' => $b['equity'], 'credit' => '75']]], $hb)
            ->assertCreated()->json();
        $theirItem = (string) $theirs['lines'][0]['open_item']['id'];
        $this->applyCredit(['journal', $theirItem], [['bill', $bill, '50']], '2026-11-15', $hb)->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        $this->applyCredit(['journal', $theirItem], [['journal', $owed['item'], '50']], '2026-11-15', $hb)->assertUnprocessable()->assertJsonValidationErrors('targets.0.id');
        // A payment of company B does not pay company A's journal.
        $this->postJson('/api/v1/payments-made', ['contact_id' => $b['supplier'], 'account_id' => $b['bank'], 'payment_date' => '2026-11-14', 'method' => 'bank_transfer',
            'currency' => 'ETB', 'amount' => '60', 'items' => [['item_id' => $owed['item'], 'amount' => '60']]], $hb)->assertUnprocessable()->assertJsonValidationErrors('items.0.item_id');

        // None of company A's settlements is un-applied from here.
        $this->unapplyOne('item_application', $applied['id'], '2026-11-18', $hb)->assertNotFound();
        $this->unapplyOne('payment_allocation', $allocation, null, $hb)->assertNotFound();
        $this->unapplyOne('credit_application', $creditApplication, null, $hb)->assertNotFound();

        // Company B's own credit works on its own bill; with company A's header it is refused outright.
        $this->applyCredit(['journal', $theirItem], [['bill', $b['posted_bill'], '75']], '2026-11-15', $hb)->assertOk()->assertJsonPath('credit.open', '0.00');
        $this->getJson("/api/v1/suppliers/{$this->c['supplier']}/open-items", $this->h)->assertForbidden();
        $this->applyCredit(['journal', $paid['item']], [['bill', $bill, '50']])->assertForbidden();
        $this->unapplyOne('item_application', $applied['id'], '2026-11-18')->assertForbidden();

        // Company A's records are as they were, and it sees nothing of company B's.
        $this->assertSame(['300.00', '200.00', '60.00', '900.00'], [$this->due($bill), $this->open($paid['item']), $this->open($owed['item']), $this->due($this->c['invoice'])]);
        $this->assertSame(1, $this->owner()->table('open_item_applications')->where('company_id', $this->c['company'])->whereNull('reversed_at')->count());
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->getJson("/api/v1/suppliers/{$b['supplier']}/open-items", $this->h)->assertNotFound();
        $theirApplication = (string) $this->owner()->table('open_item_applications')->where('company_id', $b['company'])->value('id');
        $this->unapplyOne('item_application', $theirApplication, '2026-11-18')->assertNotFound();
        $this->assertSame('325.00', (string) $this->owner()->table('documents')->where('id', $b['posted_bill'])->value('amount_due'));
    }

    public function test_each_side_asks_for_its_own_permission(): void
    {
        $paid = $this->supplierCredit('300');
        $supplierOwed = $this->supplierOwed('60');
        $customerCredit = $this->customerCredit('120');
        $customerOwed = $this->customerOwed('40');
        $onBill = $this->applyCredit(['journal', $paid['item']], [['bill', $this->c['posted_bill'], '100']])->assertOk()->json('applied.0');

        // Sales records customers' payments (payments.receive): nothing on the payable side, and no journal against a journal.
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->getJson("/api/v1/customers/{$this->c['contact']}/open-items", $this->h)->assertOk()->assertJsonPath('can.apply', true)->assertJsonPath('can.apply_journals', false);
        $refused = $this->getJson("/api/v1/suppliers/{$this->c['supplier']}/open-items", $this->h)->assertForbidden();
        $this->assertStringContainsString('payments.pay', (string) $refused->json('message'));
        $refused = $this->applyCredit(['journal', $paid['item']], [['bill', $this->c['posted_bill'], '50']])->assertForbidden();
        $this->assertStringContainsString('payments.pay', (string) $refused->json('message'));
        $refused = $this->unapplyOne('item_application', $onBill['id'], '2026-11-18')->assertForbidden();
        $this->assertStringContainsString('payments.pay', (string) $refused->json('message'));
        $refused = $this->applyCredit(['journal', $customerCredit['item']], [['journal', $customerOwed['item'], '40']])->assertForbidden();
        $this->assertStringContainsString('journals.create', (string) $refused->json('message'));
        // A customer's credit on an invoice is theirs to apply and to un-apply.
        $mine = $this->applyCredit(['journal', $customerCredit['item']], [['invoice', $this->c['invoice'], '70']])->assertOk()->json('applied.0');
        $this->unapplyOne('item_application', $mine['id'], '2026-11-18')->assertOk();

        // A viewer does neither.
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->member('viewer'), 'sanctum');
        $refused = $this->applyCredit(['journal', $customerCredit['item']], [['invoice', $this->c['invoice'], '70']])->assertForbidden();
        $this->assertStringContainsString('payments.receive', (string) $refused->json('message'));
        $this->unapplyOne('item_application', $onBill['id'], '2026-11-18')->assertForbidden();
        $this->getJson("/api/v1/customers/{$this->c['contact']}/open-items", $this->h)->assertForbidden();

        // The accountant does all of it, journals against journals too.
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->applyCredit(['journal', $customerCredit['item']], [['journal', $customerOwed['item'], '40']])->assertOk();
        $this->applyCredit(['journal', $paid['item']], [['journal', $supplierOwed['item'], '60']])->assertOk();
        $this->unapplyOne('item_application', $onBill['id'], '2026-11-18')->assertOk();

        $this->assertSame(['400.00', '240.00', '0.00', '80.00', '0.00', '1000.00'], [$this->due($this->c['posted_bill']), $this->open($paid['item']), $this->open($supplierOwed['item']),
            $this->open($customerCredit['item']), $this->open($customerOwed['item']), $this->due($this->c['invoice'])]);
    }
}
