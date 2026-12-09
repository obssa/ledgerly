<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Collection;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * An edit is not a reversal (142). Editing a posted journal, invoice, bill or bank deposit keeps its entry number and
 * shows one row wherever entries or lines are listed: the entry it replaced and the entry that cancels it are kept, with
 * status 'replaced', and are found by their ids or when the list is asked for every version. The totals are the same
 * with them or without. A reversal someone asked for still shows both rows. Opening balances entered again are in
 * OpeningBalanceTest.
 */
final class EditInPlaceTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // No sandbox connector: an invoice registered with the tax authority is not edited, and these tests edit one.
        config(['einvoicing.force_sandbox' => false, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** The entry an edit replaced, the entry that cancels it and the entry that stands, checked as the database holds them. */
    private function trio(string $oldId, string $newId): object
    {
        $entries = $this->owner()->table('journal_entries')->where('company_id', $this->c['company']);
        $old = (clone $entries)->where('id', $oldId)->sole();
        $new = (clone $entries)->where('id', $newId)->sole();
        $mirror = (clone $entries)->where(['source_type' => 'reversal', 'source_id' => $oldId])->sole();
        $this->assertNotSame($oldId, $newId);
        $this->assertSame(['replaced', 'replaced', 'posted'], [$old->status, $mirror->status, $new->status]);
        $this->assertSame([(int) $old->number, (int) $old->number], [(int) $mirror->number, (int) $new->number], 'one entry number through the edit');
        $this->assertSame((string) $old->entry_date, (string) $mirror->entry_date, 'cancelled on its own date');
        $this->assertSame($oldId, (string) $new->replaces_id);
        $this->assertSame($old->source_type, $new->source_type);

        return (object) ['old' => $oldId, 'mirror' => (string) $mirror->id, 'new' => $newId, 'number' => (int) $old->number];
    }

    /** @return Collection<int, array<string, mixed>> */
    private function journals(string $query = ''): Collection
    {
        return collect($this->getJson("/api/v1/journal-entries{$query}", $this->h)->assertOk()->json('data'));
    }

    /** One row for the entry in the journal list, the journal report and the transaction list; three when every version is asked for. */
    private function assertListedOnce(object $t, string $date): void
    {
        $listed = $this->journals("?from={$date}&to={$date}")->where('number', $t->number);
        $this->assertSame([$t->new], $listed->pluck('id')->values()->all());
        $versions = $this->journals("?from={$date}&to={$date}&versions=1")->where('number', $t->number)->pluck('id')->all();
        $this->assertEqualsCanonicalizing([$t->old, $t->mirror, $t->new], $versions);

        $report = collect($this->getJson("/api/v1/reports/journal?from={$date}&to={$date}", $this->h)->assertOk()->json('lines'))->pluck('entry_id')->unique();
        $this->assertTrue($report->contains($t->new));
        $this->assertFalse($report->contains($t->old) || $report->contains($t->mirror));

        $rows = collect($this->getJson("/api/v1/reports/transactions?report=transactions&from={$date}&to={$date}", $this->h)->assertOk()->json('rows'))->pluck('id');
        $this->assertTrue($rows->contains($t->new));
        $this->assertFalse($rows->contains($t->old) || $rows->contains($t->mirror));
    }

    /** @return array{0: string, 1: string} the account's debit and credit in the trial balance */
    private function balance(string $accountId, string $asOf = '2026-11-30'): array
    {
        $row = collect($this->getJson("/api/v1/reports/trial-balance?as_of={$asOf}", $this->h)->assertOk()->json('data'))->firstWhere('account_id', $accountId);

        return [(string) ($row['debit'] ?? '0.00'), (string) ($row['credit'] ?? '0.00')];
    }

    private function net(string $accountId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $accountId])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    public function test_an_edited_journal_keeps_its_number_and_is_listed_once_everywhere(): void
    {
        $rentBefore = $this->net($this->c['rent']);
        $bankBefore = $this->net($this->c['bank']);
        $first = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Rent paid by transfer', 'reference' => 'JE-EDIT-1', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '400.00'], ['account_id' => $this->c['bank'], 'credit' => '400.00'],
        ]], $this->h)->assertCreated()->json();
        $tag = $this->postJson('/api/v1/tags', ['name' => 'Head office'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/journal-entries/{$first['id']}/tags", ['tag_ids' => [$tag]], $this->h)->assertOk();
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');

        $second = $this->putJson("/api/v1/journal-entries/{$first['id']}", ['date' => '2026-11-10', 'memo' => 'Rent paid by transfer', 'reason' => 'The landlord billed 450', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '450.00'], ['account_id' => $this->c['bank'], 'credit' => '450.00'],
        ]], $this->h)->assertOk()->assertJsonPath('number', $first['number'])->assertJsonPath('reference', 'JE-EDIT-1')
            ->assertJsonPath('status', 'posted')->assertJsonPath('reversed_by', null)->assertJsonPath('standing', null)->assertJsonPath('total', '450.00')->json();
        $t = $this->trio($first['id'], $second['id']);

        // One record of the edit; the entry that cancels the old one and the new one are not "posted" a second time.
        $since = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->get(['action', 'subject_id', 'after']);
        $this->assertSame(1, $since->where('action', 'journal_edited')->count());
        $this->assertSame(0, $since->where('action', 'posted')->count());
        $this->assertSame(0, $since->where('action', 'journal_reversed')->count());
        $after = json_decode((string) $since->firstWhere('action', 'journal_edited')->after, true);
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);

        // Listed once: journal list, journal report, transaction list, general ledger, bank register.
        $this->assertListedOnce($t, '2026-11-10');
        $this->assertFalse($this->journals('?source=reversal')->pluck('id')->contains($t->mirror), 'no reversal anyone asked for');
        $ledger = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-10&to=2026-11-10&account_id={$this->c['rent']}", $this->h)->assertOk()->json('accounts.0.lines'));
        $this->assertSame([$t->new], $ledger->where('entry', $t->number)->pluck('entry_id')->values()->all());
        $register = collect($this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-11-10&to=2026-11-10", $this->h)->assertOk()->json('lines'));
        $this->assertCount(1, $register->where('entry', $t->number));

        // To tick on a bank statement: the line that stands, not the two that cancel.
        $lineOf = fn (string $entry) => (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $this->c['bank']])->value('id');
        $this->deleteJson("/api/v1/reconciliations/{$this->c['reconciliation']}", ['reason' => 'Starting again to a later date'], $this->h)->assertSuccessful();   // the fixture's draft
        $toTick = collect($this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-30', 'ending_balance' => '0'], $this->h)
            ->assertCreated()->json('lines'))->pluck('journal_line_id');
        $this->assertTrue($toTick->contains($lineOf($t->new)));
        $this->assertFalse($toTick->contains($lineOf($t->old)) || $toTick->contains($lineOf($t->mirror)));

        // The books hold the corrected amount once: the sums count every entry and come to the same.
        $this->assertSame(bcadd($rentBefore, '450.00', 2), $this->net($this->c['rent']));
        $this->assertSame(bcsub($bankBefore, '450.00', 2), $this->net($this->c['bank']));
        [$debit, $credit] = $this->balance($this->c['rent']);
        $this->assertSame(bcadd($rentBefore, '450.00', 2), bcsub($debit, $credit, 2));

        // The versions are kept: each is found by its id, as it was, and names the entry that stands.
        $this->getJson("/api/v1/journal-entries/{$t->old}", $this->h)->assertOk()->assertJsonPath('status', 'replaced')->assertJsonPath('total', '400.00')
            ->assertJsonPath('reversed_by', null)->assertJsonPath('standing.id', $t->new)->assertJsonPath('standing.number', $t->number)->assertJsonPath('can.edit', false);
        $this->getJson("/api/v1/journal-entries/{$t->mirror}", $this->h)->assertOk()->assertJsonPath('status', 'replaced')->assertJsonPath('standing.id', $t->new);

        // Its tag came with it, and the tag counts the journal once.
        $this->assertSame(1, $this->owner()->table('transaction_tags')->where(['company_id' => $this->c['company'], 'journal_entry_id' => $t->new, 'tag_id' => $tag])->count());
        $this->assertSame(1, (int) collect($this->getJson('/api/v1/tags', $this->h)->assertOk()->json('data'))->firstWhere('id', $tag)['used']);

        // Neither version is reversed or edited again: only the entry that stands.
        $this->postJson("/api/v1/journal-entries/{$t->old}/reverse", ['date' => '2026-11-10', 'reason' => 'Trying the old one'], $this->h)->assertUnprocessable();
        $this->putJson("/api/v1/journal-entries/{$t->old}", ['date' => '2026-11-10', 'memo' => 'Again', 'reason' => 'Trying the old one', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '1'], ['account_id' => $this->c['bank'], 'credit' => '1']]], $this->h)->assertUnprocessable();
    }

    public function test_a_reversal_someone_asked_for_still_shows_both_entries(): void
    {
        $entry = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Entered twice', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '75.00'], ['account_id' => $this->c['bank'], 'credit' => '75.00'],
        ]], $this->h)->assertCreated()->json();
        $reversal = $this->postJson("/api/v1/journal-entries/{$entry['id']}/reverse", ['date' => '2026-11-10', 'reason' => 'Entered twice'], $this->h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('reverses.id', $entry['id'])->json();
        $this->assertNotSame($entry['number'], $reversal['number'], 'a reversal is an entry of its own');

        $listed = $this->journals('?from=2026-11-10&to=2026-11-10')->pluck('status', 'id');
        $this->assertSame(['reversed', 'posted'], [$listed[$entry['id']] ?? null, $listed[$reversal['id']] ?? null]);
        $this->getJson("/api/v1/journal-entries/{$entry['id']}", $this->h)->assertOk()->assertJsonPath('status', 'reversed')
            ->assertJsonPath('reversed_by.id', $reversal['id'])->assertJsonPath('standing', null);
        $register = collect($this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-11-10&to=2026-11-10", $this->h)->assertOk()->json('lines'));
        $this->assertCount(1, $register->where('entry', $entry['number']));
        $this->assertCount(1, $register->where('entry', $reversal['number']));

        // An edited journal reversed afterwards: the edit stays out of sight, the reversal shows.
        $first = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Accrual', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '20.00'], ['account_id' => $this->c['equity'], 'credit' => '20.00'],
        ]], $this->h)->assertCreated()->json();
        $second = $this->putJson("/api/v1/journal-entries/{$first['id']}", ['date' => '2026-11-10', 'memo' => 'Accrual', 'reason' => 'Wrong amount', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '25.00'], ['account_id' => $this->c['equity'], 'credit' => '25.00'],
        ]], $this->h)->assertOk()->json();
        $t = $this->trio($first['id'], $second['id']);
        $undo = $this->postJson("/api/v1/journal-entries/{$t->new}/reverse", ['date' => '2026-11-10', 'reason' => 'Not needed'], $this->h)->assertCreated()->json();
        $ids = $this->journals('?from=2026-11-10&to=2026-11-10')->pluck('id');
        $this->assertTrue($ids->contains($t->new) && $ids->contains($undo['id']));
        $this->assertFalse($ids->contains($t->old) || $ids->contains($t->mirror));
    }

    public function test_an_edited_invoice_and_bill_keep_their_entry_number_and_one_line_on_the_statement(): void
    {
        $receivable = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'accounts_receivable'])->value('id');
        $owedBefore = $this->net($receivable);
        $invoice = fn (string $price, ?string $reason = null) => array_filter([
            'reason' => $reason, 'contact_id' => $this->c['contact'], 'issue_date' => '2026-11-08', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->c['sales']]],
        ]);
        $id = $this->postJson('/api/v1/invoices', $invoice('300'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();
        $entryOf = fn (string $document) => (string) $this->owner()->table('documents')->where('id', $document)->value('journal_entry_id');
        $old = $entryOf($id);

        $this->putJson("/api/v1/invoices/{$id}", $invoice('350', 'Price agreed was 350'), $this->h)->assertOk()->assertJsonPath('total', '350.00')->assertJsonPath('status', 'posted');
        $t = $this->trio($old, $entryOf($id));
        $this->assertListedOnce($t, '2026-11-08');
        $this->assertSame(bcadd($owedBefore, '350.00', 2), $this->net($receivable));

        // The customer's statement has the invoice once, as it stands.
        $statement = collect($this->getJson("/api/v1/customers/{$this->c['contact']}/statement?from=2026-11-08&to=2026-11-08", $this->h)->assertOk()->json('lines'))->pluck('entry_id');
        $this->assertTrue($statement->contains($t->new));
        $this->assertFalse($statement->contains($t->old) || $statement->contains($t->mirror));
        // One record of the edit, naming the three entries.
        $edits = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $id, 'action' => 'edited_after_posting'])->get();
        $this->assertCount(1, $edits);
        $after = json_decode((string) $edits[0]->after, true);
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);

        // A bill, edited and then given another number: its entry stays listed, once.
        $bill = $this->c['posted_bill'];
        $oldBill = $entryOf($bill);
        $version = $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->json('lock_version');
        $this->putJson("/api/v1/bills/{$bill}", ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'reference' => 'R-100',
            'lock_version' => $version, 'reason' => 'Supplier corrected the amount',
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => '450', 'account_id' => $this->c['rent']]]], $this->h)
            ->assertOk()->assertJsonPath('total', '450.00');
        $b = $this->trio($oldBill, $entryOf($bill));
        $this->assertListedOnce($b, '2026-11-05');
        $this->postJson("/api/v1/documents/{$bill}/number", ['number' => 'R-100-2', 'reason' => 'Supplier reprinted it'], $this->h)->assertOk();
        $this->assertListedOnce($b, '2026-11-05');
        $supplier = collect($this->getJson("/api/v1/suppliers/{$this->c['supplier']}/statement?from=2026-11-05&to=2026-11-05", $this->h)->assertOk()->json('lines'))->pluck('entry_id');
        $this->assertTrue($supplier->contains($b->new));
        $this->assertFalse($supplier->contains($b->old) || $supplier->contains($b->mirror));
    }

    public function test_an_edited_bank_deposit_is_one_line_in_the_register(): void
    {
        $bankBefore = $this->net($this->c['bank']);
        $deposit = fn (string $amount) => ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'slip_number' => 'DS-9',
            'lines' => [['account_id' => $this->c['equity'], 'amount' => $amount, 'description' => 'Owner put in']]];
        $old = $this->postJson('/api/v1/bank-deposits', $deposit('100'), $this->h)->assertCreated()->json();
        $new = $this->putJson("/api/v1/bank-deposits/{$old['id']}", [...$deposit('120'), 'reason' => 'The slip says 120'], $this->h)->assertOk()
            ->assertJsonPath('number', $old['number'])->assertJsonPath('total', '120.00')->json();

        $t = $this->trio((string) $old['journal_entry']['id'], (string) $new['journal_entry']['id']);
        $this->assertListedOnce($t, '2026-11-10');
        $register = collect($this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-11-10&to=2026-11-10", $this->h)->assertOk()->json('lines'));
        $this->assertCount(1, $register->where('entry', $t->number));
        $this->assertSame(bcadd($bankBefore, '120.00', 2), $this->net($this->c['bank']));
        $this->getJson('/api/v1/bank-deposits', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $new['id']);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $new['id'], 'action' => 'deposit_edited'])->count());

        // Voided: a reversal someone asked for, so the deposit's entry and its reversal are both listed.
        $this->postJson("/api/v1/bank-deposits/{$new['id']}/void", ['reason' => 'Banked elsewhere'], $this->h)->assertOk();
        $this->assertSame('reversed', $this->owner()->table('journal_entries')->where('id', $t->new)->value('status'));
        $reversal = (string) $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'reversal', 'source_id' => $t->new])->value('id');
        $ids = $this->journals()->pluck('id');
        $this->assertTrue($ids->contains($t->new) && $ids->contains($reversal));
        $this->assertSame($bankBefore, $this->net($this->c['bank']));
    }

    public function test_another_company_sees_none_of_the_versions(): void
    {
        $first = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Ours', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '10.00'], ['account_id' => $this->c['equity'], 'credit' => '10.00'],
        ]], $this->h)->assertCreated()->json();
        $second = $this->putJson("/api/v1/journal-entries/{$first['id']}", ['date' => '2026-11-10', 'memo' => 'Ours', 'reason' => 'Wrong amount', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '11.00'], ['account_id' => $this->c['equity'], 'credit' => '11.00'],
        ]], $this->h)->assertOk()->json();
        $t = $this->trio($first['id'], $second['id']);

        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        foreach ([$t->old, $t->mirror, $t->new] as $id) {
            $this->getJson("/api/v1/journal-entries/{$id}", $hb)->assertNotFound();
            $this->getJson("/api/v1/journal-entries/{$id}/history", $hb)->assertNotFound();
        }
        $theirs = collect($this->getJson('/api/v1/journal-entries?versions=1', $hb)->assertOk()->json('data'))->pluck('id');
        $this->assertFalse($theirs->contains($t->old) || $theirs->contains($t->mirror) || $theirs->contains($t->new));
        $this->putJson("/api/v1/journal-entries/{$t->new}", ['date' => '2026-11-10', 'memo' => 'Theirs now', 'reason' => 'Taking it', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '1'], ['account_id' => $b['equity'], 'credit' => '1']]], $hb)->assertNotFound();

        // Their own edit keeps their own number, and leaves the first company's entries as they were. (The second
        // company's owner is signed in now: the database is read directly for the first company.)
        $own = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Theirs', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '5.00'], ['account_id' => $b['equity'], 'credit' => '5.00'],
        ]], $hb)->assertCreated()->json();
        $edited = $this->putJson("/api/v1/journal-entries/{$own['id']}", ['date' => '2026-11-10', 'memo' => 'Theirs', 'reason' => 'Wrong amount', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '6.00'], ['account_id' => $b['equity'], 'credit' => '6.00'],
        ]], $hb)->assertOk()->assertJsonPath('number', $own['number'])->json();
        $this->assertSame($own['id'], (string) $this->owner()->table('journal_entries')->where(['company_id' => $b['company'], 'id' => $edited['id']])->value('replaces_id'));
        $this->assertSame(['replaced', 'replaced', 'posted'], array_map(
            fn (string $id) => $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'id' => $id])->value('status'), [$t->old, $t->mirror, $t->new]));
    }
}
