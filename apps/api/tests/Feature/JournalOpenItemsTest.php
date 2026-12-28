<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A manual journal's line on accounts receivable or payable (140): it names a customer or a supplier and is an open item
 * on their account. It moves their ledger balance, shows in the ageing (owed in the periods by its due date, a credit
 * under Not applied) with its journal number, settles no invoice or bill by itself, and closes when its journal is
 * reversed or edited.
 *
 * The fixture: the customer owes 1,000.00 on an invoice of 2 Nov 2026 (no due date); the supplier is owed a bill of
 * 400.00 (5 Nov) and holds an advance of 90.00 not applied, so 310.00 in all.
 */
final class JournalOpenItemsTest extends TestCase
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

    /** @param list<array<string, mixed>> $lines @param array<string, mixed> $more */
    private function journal(array $lines, array $more = []): TestResponse
    {
        return $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => $lines, ...$more], $this->h);
    }

    /** The supplier paid 300.00 by journal: Dr accounts payable (the supplier), Cr bank. */
    private function paidByJournal(array $more = []): TestResponse
    {
        return $this->journal([
            ['account_id' => $this->system('accounts_payable'), 'debit' => '300', 'contact_id' => $this->c['supplier'], 'description' => 'Paid by transfer'],
            ['account_id' => $this->c['bank'], 'credit' => '300'],
        ], ['reference' => 'JV-AP-1', ...$more]);
    }

    /** @return array<string, mixed> the row of the customer or supplier in the ageing at the date */
    private function row(string $asOf, string $report, string $contact): array
    {
        return collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json('rows'))->firstWhere('contact_id', $contact) ?? [];
    }

    /** @return array<string, mixed>|null the journal's line in a list of the ageing ('documents' or 'not_applied') at the date */
    private function listed(string $asOf, string $report, string $list, string $entryId): ?array
    {
        return collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json($list))->firstWhere('journal_entry_id', $entryId);
    }

    /** @return array<string, mixed> one side of the payables and receivables check at the date */
    private function check(string $asOf, string $side): array
    {
        return collect($this->getJson("/api/v1/reports/payables-receivables-check?as_of={$asOf}", $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
    }

    private function items(?string $company = null)
    {
        return $this->owner()->table('journal_open_items')->where('company_id', $company ?? $this->c['company']);
    }

    public function test_a_supplier_paid_by_journal_is_a_credit_not_applied_and_the_bill_stays_open(): void
    {
        $supplier = $this->c['supplier'];
        $this->assertSame(['-90.00', '0.00', '310.00'], array_map(fn ($k) => $this->row('2026-11-30', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $before = $this->check('2026-11-30', 'payable');

        $entry = $this->paidByJournal()->assertCreated()->assertJsonPath('display_number', 'JV-AP-1')
            ->assertJsonPath('lines.0.control', 'payable')->assertJsonPath('lines.0.open_item.side', 'payable')->assertJsonPath('lines.0.open_item.direction', 'credit')
            ->assertJsonPath('lines.0.open_item.amount', '300.00')->assertJsonPath('lines.0.open_item.amount_open', '300.00')
            ->assertJsonPath('lines.0.open_item.status', 'open')->assertJsonPath('lines.0.open_item.due_date', null)
            ->assertJsonPath('lines.1.control', null)->assertJsonPath('lines.1.open_item', null)->json();

        // One item, for the line on the payable, saying what the line says.
        $item = $this->items()->sole();
        $this->assertSame([$entry['id'], $supplier, 'payable', 'credit', 'ETB', '300.00', '300.00', '300.00', '2026-11-12', 'open', null],
            [$item->journal_entry_id, $item->contact_id, $item->side, $item->direction, trim((string) $item->currency), (string) $item->amount, (string) $item->base_amount,
                (string) $item->amount_open, (string) $item->item_date, $item->status, $item->closed_on]);

        // The supplier's ledger balance is 300.00 lower; the ageing lists the journal under Not applied with its number;
        // nothing is left as other ledger movement; the bill is still fully open.
        $this->assertSame(['-390.00', '0.00', '10.00'], array_map(fn ($k) => $this->row('2026-11-30', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $credit = $this->listed('2026-11-30', 'ap-ageing', 'not_applied', $entry['id']);
        $this->assertSame(['journal', 'JV-AP-1', '2026-11-12', '300.00', '-300.00', $supplier],
            [$credit['type'], $credit['number'], $credit['date'], $credit['open'], $credit['amount'], $credit['contact_id']]);
        $bill = collect($this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30', $this->h)->json('documents'))->firstWhere('id', $this->c['posted_bill']);
        $this->assertSame('400.00', $bill['amount_due']);
        $this->assertSame('400.00', (string) $this->owner()->table('documents')->where('id', $this->c['posted_bill'])->value('amount_due'));
        // The day before the journal it is not there.
        $this->assertNull($this->listed('2026-11-11', 'ap-ageing', 'not_applied', $entry['id']));
        $this->assertSame('310.00', $this->row('2026-11-11', 'ap-ageing', $supplier)['total']);

        // The payables and receivables check agrees: the journal's line is an open item, not a difference.
        $ap = $this->check('2026-11-30', 'payable');
        $this->assertSame([$before['difference'], $before['contacts'], $before['no_contact']['count']], [$ap['difference'], $ap['contacts'], $ap['no_contact']['count']]);
        $this->assertNotContains($supplier, array_column($ap['contacts'], 'contact_id'));
        $this->assertSame(bcsub($before['ledger'], '300.00', 2), $ap['ledger']);
        $this->assertSame(bcsub($before['open_items'], '300.00', 2), $ap['open_items']);

        // The supplier's statement shows the journal by its number, with its memo.
        $line = collect($this->getJson("/api/v1/suppliers/{$supplier}/statement?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()->json('lines'))
            ->firstWhere('entry_id', $entry['id']);
        $this->assertSame(['JV-AP-1', 'manual', '300.00', 'Entered by journal'], [$line['journal_no'], $line['type'], $line['debit'], $line['memo']]);

        // The audit records say an open item was made, and for whom.
        $posted = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'journal_posted', 'subject_id' => $entry['id']])->value('after'), true);
        $this->assertSame(['payable', 'credit', '300.00'], [$posted['open_items'][0]['side'], $posted['open_items'][0]['direction'], $posted['open_items'][0]['amount']]);
        $this->assertStringContainsString('supplier', $posted['open_items'][0]['name']);
        $ledger = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'posted', 'subject_id' => $entry['id']])->value('after'), true);
        $this->assertSame($supplier, $ledger['open_items'][0]['contact_id']);
    }

    public function test_a_customer_debit_is_aged_by_its_due_date_with_the_invoices(): void
    {
        $customer = $this->c['contact'];
        $entry = $this->journal([
            ['account_id' => $this->system('accounts_receivable'), 'debit' => '200', 'contact_id' => $customer, 'due_date' => '2026-11-20', 'description' => 'Interest charged'],
            ['account_id' => $this->c['sales'], 'credit' => '200'],
        ], ['reference' => 'JV-AR-1'])->assertCreated()->assertJsonPath('lines.0.control', 'receivable')->assertJsonPath('lines.0.open_item.direction', 'owed')
            ->assertJsonPath('lines.0.open_item.due_date', '2026-11-20')->json();

        // Not due yet on 19 Nov: Current, beside the invoice in 1-30.
        $early = $this->row('2026-11-19', 'ar-ageing', $customer);
        $this->assertSame(['200.00', '1000.00', '0.00', '0.00', '1200.00'], [$early['current'], $early['days_1_30'], $early['not_applied'], $early['other'], $early['total']]);
        $doc = $this->listed('2026-11-19', 'ar-ageing', 'documents', $entry['id']);
        $this->assertSame(['journal', 'JV-AR-1', '2026-11-12', '2026-11-20', 0, 'current', '200.00', '200.00'],
            [$doc['type'], $doc['number'], $doc['issue_date'], $doc['due_date'], $doc['days_late'], $doc['bucket'], $doc['amount_due'], $doc['amount']]);
        // 10 days past its due date at the end of November: in 1-30, with the invoice.
        $nov = $this->listed('2026-11-30', 'ar-ageing', 'documents', $entry['id']);
        $this->assertSame([10, 'days_1_30'], [$nov['days_late'], $nov['bucket']]);
        $this->assertSame(['0.00', '1200.00'], [$this->row('2026-11-30', 'ar-ageing', $customer)['current'], $this->row('2026-11-30', 'ar-ageing', $customer)['days_1_30']]);
        // Before the journal: not owed yet.
        $this->assertNull($this->listed('2026-11-11', 'ar-ageing', 'documents', $entry['id']));
        $this->assertSame('1000.00', $this->row('2026-11-11', 'ar-ageing', $customer)['total']);
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);

        // Without a due date it ages from the journal's date.
        $second = $this->journal([
            ['account_id' => $this->system('accounts_receivable'), 'debit' => '50', 'contact_id' => $customer],
            ['account_id' => $this->c['sales'], 'credit' => '50'],
        ])->assertCreated()->json();
        $this->assertSame([18, 'days_1_30'], array_map(fn ($k) => $this->listed('2026-11-30', 'ar-ageing', 'documents', $second['id'])[$k], ['days_late', 'bucket']));
    }

    public function test_a_line_on_a_control_account_names_the_right_kind_of_name(): void
    {
        $payable = $this->system('accounts_payable');
        $receivable = $this->system('accounts_receivable');
        $bank = ['account_id' => $this->c['bank'], 'credit' => '300'];

        // No name: refused, for the payable and the receivable.
        $refused = $this->journal([['account_id' => $payable, 'debit' => '300'], $bank])->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        $this->assertStringContainsString('Choose the supplier this line is for', (string) ($refused->json('errors')['lines.0.contact_id'][0] ?? ''));
        $refused = $this->journal([['account_id' => $receivable, 'debit' => '300'], $bank])->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        $this->assertStringContainsString('Choose the customer this line is for', (string) ($refused->json('errors')['lines.0.contact_id'][0] ?? ''));
        // The wrong kind: a customer who is no supplier on the payable, a supplier who is no customer on the receivable.
        $this->journal([['account_id' => $payable, 'debit' => '300', 'contact_id' => $this->c['contact']], $bank])->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        $this->journal([['account_id' => $receivable, 'debit' => '300', 'contact_id' => $this->c['supplier']], $bank])->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        // A supplier no longer active.
        $old = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $old, 'company_id' => $this->c['company'], 'name' => 'Old supplier', 'is_vendor' => true, 'is_active' => false]);
        $this->journal([['account_id' => $payable, 'debit' => '300', 'contact_id' => $old], $bank])->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        // A due date before the journal's date.
        $this->journal([['account_id' => $payable, 'debit' => '300', 'contact_id' => $this->c['supplier'], 'due_date' => '2026-11-11'], $bank])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.due_date');
        $this->assertSame(0, $this->items()->count());
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'memo' => 'Entered by journal'])->count());

        // A contact who is both is taken on either account.
        $this->owner()->table('contacts')->where('id', $this->c['supplier'])->update(['is_customer' => true]);
        $this->journal([['account_id' => $receivable, 'debit' => '300', 'contact_id' => $this->c['supplier']], $bank])->assertCreated();
        $this->assertSame(1, $this->items()->count());

        // An ordinary liability account is as it was: no name needed, no open item, and a due date on it is left out.
        $accrued = $this->postJson('/api/v1/accounts', ['code' => '2150', 'name' => 'Accrued expenses', 'type' => 'liability', 'kind' => 'accrual'], $this->h)->assertCreated()->json('id');
        $this->journal([['account_id' => $this->c['rent'], 'debit' => '500'], ['account_id' => $accrued, 'credit' => '500', 'due_date' => '2026-12-31']])->assertCreated()
            ->assertJsonPath('lines.1.control', null)->assertJsonPath('lines.1.open_item', null);
        $this->assertSame(1, $this->items()->count());
    }

    public function test_reversing_the_journal_closes_its_item_on_the_reversal_date(): void
    {
        $supplier = $this->c['supplier'];
        $entry = $this->paidByJournal()->assertCreated()->json();
        $reversal = $this->postJson("/api/v1/journal-entries/{$entry['id']}/reverse", ['date' => '2026-11-20', 'reason' => 'Paid twice'], $this->h)->assertCreated()
            ->assertJsonPath('lines.0.open_item', null)->assertJsonPath('lines.1.open_item', null)->json();

        // The reversal's mirrored line made no item: the journal's own is closed on the reversal's date.
        $this->assertSame(0, $this->items()->where('journal_entry_id', $reversal['id'])->count());
        $item = $this->items()->sole();
        $this->assertSame(['closed', '0.00', '2026-11-20', '300.00'], [$item->status, (string) $item->amount_open, (string) $item->closed_on, (string) $item->amount]);
        $this->getJson("/api/v1/journal-entries/{$entry['id']}", $this->h)->assertOk()->assertJsonPath('status', 'reversed')
            ->assertJsonPath('lines.0.open_item.status', 'closed')->assertJsonPath('lines.0.open_item.closed_on', '2026-11-20')->assertJsonPath('lines.0.open_item.amount_open', '0.00');

        // The day before the reversal it was open, for its whole amount; from the reversal's date it is not.
        $this->assertSame(['-390.00', '0.00', '10.00'], array_map(fn ($k) => $this->row('2026-11-19', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $this->assertSame('300.00', $this->listed('2026-11-19', 'ap-ageing', 'not_applied', $entry['id'])['open']);
        $this->assertSame(['-90.00', '0.00', '310.00'], array_map(fn ($k) => $this->row('2026-11-20', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $this->assertNull($this->listed('2026-11-20', 'ap-ageing', 'not_applied', $entry['id']));
        $this->assertNotContains($supplier, array_column($this->check('2026-11-19', 'payable')['contacts'], 'contact_id'));
        $this->assertNotContains($supplier, array_column($this->check('2026-11-30', 'payable')['contacts'], 'contact_id'));

        // A journal set to reverse: its item is open until the day it reverses.
        $accrual = $this->paidByJournal(['reference' => 'JV-AP-2', 'reverse_on' => '2026-11-25'])->assertCreated()->json();
        $set = $this->items()->where('journal_entry_id', $accrual['id'])->sole();
        $this->assertSame(['closed', '2026-11-25'], [$set->status, (string) $set->closed_on]);
        $this->assertNotNull($this->listed('2026-11-24', 'ap-ageing', 'not_applied', $accrual['id']));
        $this->assertNull($this->listed('2026-11-25', 'ap-ageing', 'not_applied', $accrual['id']));
    }

    public function test_an_applied_item_stops_the_reversal_and_the_edit_until_it_is_unapplied(): void
    {
        $entry = $this->paidByJournal()->assertCreated()->json();
        // 100.00 of it applied to the supplier's bill (141).
        $applied = $this->postJson('/api/v1/open-items/apply', ['credit' => ['type' => 'journal', 'id' => $this->items()->sole()->id], 'date' => '2026-11-15',
            'targets' => [['type' => 'bill', 'id' => $this->c['posted_bill'], 'amount' => '100']]], $this->h)->assertOk()->json('applied.0');

        $refused = $this->postJson("/api/v1/journal-entries/{$entry['id']}/reverse", ['date' => '2026-11-20', 'reason' => 'Paid twice'], $this->h)->assertUnprocessable();
        $this->assertStringContainsString('un-apply it first', (string) $refused->json('message'));
        $shown = $this->getJson("/api/v1/journal-entries/{$entry['id']}", $this->h)->assertOk()->assertJsonPath('status', 'posted')->assertJsonPath('can.edit', false)
            ->assertJsonPath('lines.0.open_item.amount_open', '200.00');
        $this->assertStringContainsString('un-apply it first', (string) $shown->json('edit_blocked'));
        $this->putJson("/api/v1/journal-entries/{$entry['id']}", ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'reason' => 'Wrong amount', 'lines' => [
            ['account_id' => $this->system('accounts_payable'), 'debit' => '350', 'contact_id' => $this->c['supplier']], ['account_id' => $this->c['bank'], 'credit' => '350']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('entry');
        $this->assertSame(['open', '200.00'], [$this->items()->sole()->status, (string) $this->items()->sole()->amount_open]);
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'reversal', 'source_id' => $entry['id']])->count());

        // Un-applied, it reverses.
        $this->postJson('/api/v1/open-items/unapply', ['kind' => $applied['kind'], 'id' => $applied['id'], 'date' => '2026-11-18'], $this->h)->assertOk();
        $this->assertSame('300.00', (string) $this->items()->sole()->amount_open);
        $this->postJson("/api/v1/journal-entries/{$entry['id']}/reverse", ['date' => '2026-11-20', 'reason' => 'Paid twice'], $this->h)->assertCreated();
        $this->assertSame('closed', $this->items()->sole()->status);
    }

    public function test_a_request_sent_twice_makes_one_journal_and_one_item_and_a_line_never_has_two(): void
    {
        $key = ['Idempotency-Key' => 'b6c1a4f0-0000-4000-8000-000000000140'];
        $body = ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'reference' => 'JV-AP-1', 'lines' => [
            ['account_id' => $this->system('accounts_payable'), 'debit' => '300', 'contact_id' => $this->c['supplier']], ['account_id' => $this->c['bank'], 'credit' => '300']]];
        $first = $this->postJson('/api/v1/journal-entries', $body, [...$this->h, ...$key])->assertCreated()->json('id');
        $this->assertSame($first, $this->postJson('/api/v1/journal-entries', $body, [...$this->h, ...$key])->assertCreated()->json('id'));
        $this->assertSame(1, $this->items()->count());
        // Without the key the same journal number is refused, and nothing more is made.
        $this->postJson('/api/v1/journal-entries', $body, $this->h)->assertUnprocessable()->assertJsonValidationErrors('reference');
        $this->assertSame(1, $this->items()->count());

        // One item per line, whoever writes it.
        $item = (array) $this->items()->sole();
        try {
            $this->owner()->table('journal_open_items')->insert([...$item, 'id' => (string) Str::uuid7()]);
            $this->fail('A line was given a second open item');
        } catch (QueryException $e) {
            $this->assertSame('23505', (string) $e->getCode());
        }
    }

    public function test_a_journal_in_another_currency_makes_its_item_in_that_currency_and_is_revalued(): void
    {
        $customer = $this->c['contact'];
        // A customer's credit of USD 100.00 at 150: Dr rent (as the other side here), Cr accounts receivable.
        $entry = $this->journal([
            ['account_id' => $this->c['rent'], 'debit' => '100'],
            ['account_id' => $this->system('accounts_receivable'), 'credit' => '100', 'contact_id' => $customer],
        ], ['currency' => 'USD', 'fx_rate' => '150', 'reference' => 'JV-USD-1'])->assertCreated()
            ->assertJsonPath('lines.1.open_item.currency', 'USD')->assertJsonPath('lines.1.open_item.amount', '100.00')->assertJsonPath('lines.1.open_item.direction', 'credit')->json();
        $item = $this->items()->sole();
        $this->assertSame(['USD', '100.00', '15000.00', '150.000000', '100.00'],
            [trim((string) $item->currency), (string) $item->amount, (string) $item->base_amount, (string) $item->fx_rate, (string) $item->amount_open]);

        $credit = $this->listed('2026-11-30', 'ar-ageing', 'not_applied', $entry['id']);
        $this->assertSame(['journal', 'JV-USD-1', 'USD', '100.00', '-15000.00'], [$credit['type'], $credit['number'], $credit['currency'], $credit['open'], $credit['amount']]);
        $row = $this->row('2026-11-30', 'ar-ageing', $customer);
        $this->assertSame(['-15000.00', '0.00', '-14000.00'], [$row['not_applied'], $row['other'], $row['total']]);
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);

        // Revalued at 160 like a credit note: the credit is worth 16,000.00, so 1,000.00 more is owed to the customer.
        $run = $this->postJson('/api/v1/revaluations', ['as_of' => '2026-11-30', 'rates' => ['USD' => '160']], $this->h)->assertCreated()->json();
        $line = collect($run['lines'])->firstWhere('journal_entry_id', $entry['id']);
        $this->assertSame(['journal', 'Journal JV-USD-1', '100.00', '15000.00', '16000.00', '-1000.00', $customer],
            [$line['kind'], $line['label'], $line['amount'], $line['booked'], $line['restated'], $line['difference'], $line['contact_id']]);
        // The revaluation is the unrealised exchange difference on its day, as it is for documents (169), and gone the next.
        $this->assertSame(['-1000.00', '0.00'], [$this->row('2026-11-30', 'ar-ageing', $customer)['unrealised'], $this->row('2026-11-30', 'ar-ageing', $customer)['other']]);
        $this->assertSame(['-1000.00', '0.00'], [$this->check('2026-11-30', 'receivable')['unrealised'], $this->check('2026-11-30', 'receivable')['difference']]);
        $this->assertSame(['0.00', '0.00', '-14000.00'], [$this->row('2026-12-01', 'ar-ageing', $customer)['unrealised'], $this->row('2026-12-01', 'ar-ageing', $customer)['other'],
            $this->row('2026-12-01', 'ar-ageing', $customer)['total']]);
    }

    public function test_editing_the_journal_gives_the_corrected_line_its_own_item(): void
    {
        $customer = $this->c['contact'];
        $receivable = $this->system('accounts_receivable');
        $first = $this->journal([
            ['account_id' => $receivable, 'debit' => '200', 'contact_id' => $customer, 'due_date' => '2026-12-15'], ['account_id' => $this->c['sales'], 'credit' => '200'],
        ], ['reference' => 'JV-AR-1'])->assertCreated()->json();
        $edit = fn (string $id, array $lines) => $this->putJson("/api/v1/journal-entries/{$id}",
            ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'reason' => 'The amount was wrong', 'lines' => $lines], $this->h);

        // The amount corrected, the due date left out: the new line keeps it (same account, same customer).
        $second = $edit($first['id'], [['account_id' => $receivable, 'debit' => '250', 'contact_id' => $customer], ['account_id' => $this->c['sales'], 'credit' => '250']])
            ->assertOk()->assertJsonPath('reference', 'JV-AR-1')->assertJsonPath('lines.0.open_item.amount_open', '250.00')
            ->assertJsonPath('lines.0.open_item.due_date', '2026-12-15')->assertJsonPath('lines.0.open_item.status', 'open')->json();
        $this->assertNotSame($first['id'], $second['id']);
        // The old item closed on the journal's own date, so it is open on no day; one open item for the line, never two.
        $old = $this->items()->where('journal_entry_id', $first['id'])->sole();
        $this->assertSame(['closed', '2026-11-12', '0.00'], [$old->status, (string) $old->closed_on, (string) $old->amount_open]);
        $this->assertSame(1, $this->items()->where('status', 'open')->count());
        $this->assertNull($this->listed('2026-11-30', 'ar-ageing', 'documents', $first['id']));
        $this->assertSame('250.00', $this->listed('2026-11-30', 'ar-ageing', 'documents', $second['id'])['amount_due']);
        $row = $this->row('2026-11-30', 'ar-ageing', $customer);
        $this->assertSame(['250.00', '0.00', '1250.00'], [$row['current'], $row['other'], $row['total']]);
        $this->assertSame('0.00', $this->check('2026-11-30', 'receivable')['difference']);
        // The edit's audit record carries the due date with the line.
        $audit = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'journal_edited', 'subject_id' => $second['id']])->value('after'), true);
        $this->assertSame('2026-12-15', $audit['lines'][0]['due_date']);

        // A due date given replaces it; cleared (sent as nothing), there is none.
        $third = $edit($second['id'], [['account_id' => $receivable, 'debit' => '250', 'contact_id' => $customer, 'due_date' => '2026-12-31'], ['account_id' => $this->c['sales'], 'credit' => '250']])
            ->assertOk()->assertJsonPath('lines.0.open_item.due_date', '2026-12-31')->json();
        $fourth = $edit($third['id'], [['account_id' => $receivable, 'debit' => '250', 'contact_id' => $customer, 'due_date' => null], ['account_id' => $this->c['sales'], 'credit' => '250']])
            ->assertOk()->assertJsonPath('lines.0.open_item.due_date', null)->json();

        // Moved off the receivable: the item closes and the corrected journal has none.
        $fifth = $edit($fourth['id'], [['account_id' => $this->c['rent'], 'debit' => '250'], ['account_id' => $this->c['sales'], 'credit' => '250']])
            ->assertOk()->assertJsonPath('lines.0.open_item', null)->json();
        $this->assertSame(0, $this->items()->where('status', 'open')->count());
        $this->assertSame(0, $this->items()->where('journal_entry_id', $fifth['id'])->count());
        $this->assertSame(['0.00', '1000.00'], [$this->row('2026-11-30', 'ar-ageing', $customer)['current'], $this->row('2026-11-30', 'ar-ageing', $customer)['total']]);
    }

    public function test_a_draft_journal_with_a_control_line_keeps_its_due_date_and_posts(): void
    {
        $payload = ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'reference' => 'JV-DRAFT-AP', 'lines' => [
            ['account_id' => $this->system('accounts_payable'), 'credit' => '120', 'contact_id' => $this->c['supplier'], 'due_date' => '2026-12-12'],
            ['account_id' => $this->c['rent'], 'debit' => '120']]];
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'journal', 'payload' => $payload], $this->h)->assertCreated()->json('id');
        $this->assertSame(0, $this->items()->count());
        $this->assertSame('2026-12-12', $this->getJson("/api/v1/transaction-drafts/{$draft}", $this->h)->assertOk()->json('payload.lines.0.due_date'));

        $posted = $this->postJson("/api/v1/transaction-drafts/{$draft}/post", [], $this->h)->assertCreated()->json('document');
        $this->assertSame(['owed', '2026-12-12', '120.00'], [$posted['lines'][0]['open_item']['direction'], $posted['lines'][0]['open_item']['due_date'], $posted['lines'][0]['open_item']['amount_open']]);
        // A credit on the payable is owed to the supplier: aged with the bills.
        $doc = $this->listed('2026-11-30', 'ap-ageing', 'documents', $posted['id']);
        $this->assertSame(['journal', 'JV-DRAFT-AP', 'current', '120.00'], [$doc['type'], $doc['number'], $doc['bucket'], $doc['amount']]);
        $this->assertSame('430.00', $this->row('2026-11-30', 'ap-ageing', $this->c['supplier'])['total']);
    }

    public function test_a_journal_above_the_approval_limit_makes_its_item_when_it_is_approved(): void
    {
        $accountant = $this->createUser('Accountant', 'acc@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $accountant->getKey(), 'role' => 'accountant']);
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'approval' => ['journal_above' => '100']], $this->h)->assertOk();

        $asked = $this->journal([
            ['account_id' => $this->system('accounts_payable'), 'debit' => '300', 'contact_id' => $this->c['supplier'], 'due_date' => '2026-12-01'],
            ['account_id' => $this->c['bank'], 'credit' => '300'],
        ], ['reference' => 'JV-AP-9'])->assertStatus(202)->json('request.id');
        $this->assertSame(0, $this->items()->count());

        $this->app['auth']->forgetGuards();
        $entry = $this->actingAs($accountant, 'sanctum')->postJson("/api/v1/journal-requests/{$asked}/approve", [], $this->h)->assertCreated()
            ->assertJsonPath('lines.0.open_item.amount_open', '300.00')->assertJsonPath('lines.0.open_item.due_date', '2026-12-01')->json();
        $this->assertSame($entry['id'], $this->items()->sole()->journal_entry_id);
    }

    public function test_another_company_neither_names_these_contacts_nor_sees_these_items(): void
    {
        $entry = $this->paidByJournal()->assertCreated()->json();
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');

        // Company B cannot put company A's supplier on its own payable, nor its own supplier on company A's payable.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => [
            ['account_id' => $this->system('accounts_payable', $b['company']), 'debit' => '300', 'contact_id' => $this->c['supplier']], ['account_id' => $b['bank'], 'credit' => '300']]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => [
            ['account_id' => $this->system('accounts_payable'), 'debit' => '300', 'contact_id' => $b['supplier']], ['account_id' => $b['bank'], 'credit' => '300']]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->assertSame(0, $this->items($b['company'])->count());

        // It sees nothing of company A's journal, item or ageing line.
        $this->getJson("/api/v1/journal-entries/{$entry['id']}", $hb)->assertNotFound();
        $this->postJson("/api/v1/journal-entries/{$entry['id']}/reverse", ['date' => '2026-11-20', 'reason' => 'Not ours'], $hb)->assertNotFound();
        $ageing = $this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30', $hb)->assertOk();
        $this->assertNotContains($entry['id'], collect($ageing->json('not_applied'))->pluck('journal_entry_id')->all());
        $this->assertNotContains($this->c['supplier'], collect($ageing->json('rows'))->pluck('contact_id')->all());
        $theirCheck = collect($this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $hb)->assertOk()->json('accounts'))->firstWhere('side', 'payable');
        $this->assertNotContains($this->c['supplier'], array_column($theirCheck['contacts'], 'contact_id'));
        // Company A's member is refused with company B's header, and company A's item is as it was.
        $this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30', $this->h)->assertForbidden();
        $this->assertSame(['open', '300.00'], [$this->items()->sole()->status, (string) $this->items()->sole()->amount_open]);

        // Its own journal makes its own item, which company A does not see.
        $theirs = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Entered by journal', 'lines' => [
            ['account_id' => $this->system('accounts_payable', $b['company']), 'debit' => '75', 'contact_id' => $b['supplier']], ['account_id' => $b['bank'], 'credit' => '75']]], $hb)
            ->assertCreated()->json('id');
        $this->assertSame(1, $this->items($b['company'])->count());
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->getJson("/api/v1/journal-entries/{$theirs}", $this->h)->assertNotFound();
        $this->assertNotContains($theirs, collect($this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30', $this->h)->assertOk()->json('not_applied'))->pluck('journal_entry_id')->all());
    }
}
