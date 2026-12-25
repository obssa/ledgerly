<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A posted expense is edited in place, as a posted invoice or bill is (142): it keeps its number and its entry number
 * and shows the new figures; the version before stays in its history, with one audit record of the edit. Everything on
 * it may change but its number. What the bank's statement agrees with (a matched line, a completed reconciliation) and
 * closed books are confirmed first (150): asked with 409 NeedsConfirmation, and saved once `acknowledge` names them. A
 * filed VAT return stops an edit that changes its VAT, as it stops any other posting; one that leaves the VAT as it was
 * (a receipt number, a description, an account) goes ahead (154). A void expense is not changed.
 */
final class ExpenseEditTest extends TestCase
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
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> */
    private function expense(array $over = [], array $line = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => 'R-0091', 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Electricity, October', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200'), ...$line]], ...$over];
    }

    public function test_a_posted_expense_is_edited_in_place_and_listed_once_everywhere(): void
    {
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true]);
        $vat = ['tax_rate_id' => $this->taxRate('VAT15')];
        $cash = $this->account('1000');
        $cost = $this->account('6200');
        $costBefore = $this->net($cost);
        $cashBefore = $this->net($cash);
        $bankBefore = $this->net($this->c['bank']);

        $first = $this->postJson('/api/v1/expenses', $this->expense([], $vat), $this->h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('total', '2300.00')
            ->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)->json();
        $id = $first['id'];
        $old = (string) $first['journal_entry_id'];
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');

        // Everything but the number: the date, the account it was paid from, how, the receipt, the price, the notes.
        $edited = $this->putJson("/api/v1/expenses/{$id}", $this->expense([
            'issue_date' => '2026-11-13', 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'bank_transfer', 'reference' => 'R-0092',
            'notes' => 'October and the reconnection fee', 'lock_version' => $first['lock_version'], 'reason' => 'The receipt says 2,500, paid from the bank',
        ], [...$vat, 'unit_price' => '2500']), $this->h)->assertOk()
            ->assertJsonPath('number', $first['number'])->assertJsonPath('status', 'posted')->assertJsonPath('type', 'expense')
            ->assertJsonPath('total', '2875.00')->assertJsonPath('amount_due', '0.00')->assertJsonPath('issue_date', '2026-11-13')
            ->assertJsonPath('reference', 'R-0092')->assertJsonPath('payment_method', 'bank_transfer')
            ->assertJsonPath('paid_from.id', $this->c['bank'])->assertJsonPath('lines.0.unit_price', '2500.00')->assertJsonPath('can.correct', true)->json();
        $new = (string) $edited['journal_entry_id'];
        $t = $this->trio($old, $new);

        // The entry that stands: the cost and the input VAT, out of the bank on the new date.
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $new)->get()->keyBy('account_id');
        $this->assertSame('2500.00', $lines[$cost]->debit);
        $this->assertSame('375.00', $lines[$this->account('1350')]->debit);
        $this->assertSame('2875.00', $lines[$this->c['bank']]->credit);
        $this->assertSame('2026-11-13', substr((string) $this->owner()->table('journal_entries')->where('id', $new)->value('entry_date'), 0, 10));

        // One record of the edit, naming the three entries and the version it saved; nothing is "posted" a second time.
        $since = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->get(['action', 'subject_type', 'subject_id', 'after', 'reason']);
        $this->assertSame(1, $since->where('action', 'edited_after_posting')->count());
        $this->assertSame(0, $since->where('action', 'posted')->count());
        $record = $since->firstWhere('action', 'edited_after_posting');
        $this->assertSame(['expense', $id, 'The receipt says 2,500, paid from the bank'], [$record->subject_type, (string) $record->subject_id, $record->reason]);
        $after = json_decode((string) $record->after, true);
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);
        $this->assertSame(1, $after['version_saved']);
        $this->assertSame(['2300.00', '2875.00'], [$after['changes']['total']['old'], $after['changes']['total']['new']]);
        $this->assertSame(['cash', 'bank_transfer'], [$after['changes']['payment_method']['old'], $after['changes']['payment_method']['new']]);
        $this->assertArrayHasKey('paid_from', $after['changes']);

        // The version before is in its history, as it was.
        $history = $this->getJson("/api/v1/expenses/{$id}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.version', 1)->assertJsonPath('versions.0.reason', 'The receipt says 2,500, paid from the bank')
            ->assertJsonPath('versions.0.snapshot.total', '2300.00')->assertJsonPath('versions.0.snapshot.reference', 'R-0091')
            ->assertJsonPath('versions.0.snapshot.paid_from_account_id', $cash)->assertJsonPath('versions.0.snapshot.lines.0.unit_price', '2000.00')
            ->assertJsonPath('modified.action', 'edited_after_posting');
        $this->assertTrue(collect($history->json('audit'))->pluck('action')->contains('edited_after_posting'));
        $this->assertSame($old, (string) $this->owner()->table('document_versions')->where(['company_id' => $this->c['company'], 'document_id' => $id])->value('journal_entry_id'));

        // One row in the expenses list, the journal list, the transaction list, the general ledger and the bank register.
        $listed = collect($this->getJson('/api/v1/expenses', $this->h)->assertOk()->json('data'))->where('id', $id);
        $this->assertCount(1, $listed);
        $this->assertSame(['2875.00', $first['number']], [$listed->first()['total'], $listed->first()['number']]);
        $journals = collect($this->getJson('/api/v1/journal-entries?from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('data'))->where('number', $t->number);
        $this->assertSame([$t->new], $journals->pluck('id')->values()->all());
        $rows = collect($this->getJson('/api/v1/reports/transactions?report=transactions&from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('rows'))->pluck('id');
        $this->assertTrue($rows->contains($t->new));
        $this->assertFalse($rows->contains($t->old) || $rows->contains($t->mirror));
        $ledger = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-12&to=2026-11-13&account_id={$cost}", $this->h)->assertOk()->json('accounts.0.lines'));
        $this->assertSame([$t->new], $ledger->where('entry', $t->number)->pluck('entry_id')->values()->all());
        $this->assertCount(1, $this->register($this->c['bank'])->where('entry', $t->number));
        $this->assertCount(0, $this->register($cash)->where('entry', $t->number), 'the cash account it was first paid from shows nothing');

        // The books hold the corrected amounts once: the sums count every entry and come to the same.
        $this->assertSame(bcadd($costBefore, '2500.00', 2), $this->net($cost));
        $this->assertSame($cashBefore, $this->net($cash));
        $this->assertSame(bcsub($bankBefore, '2875.00', 2), $this->net($this->c['bank']));
        $row = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-30', $this->h)->assertOk()->json('data'))->firstWhere('account_id', $cost);
        $this->assertSame(bcadd($costBefore, '2500.00', 2), bcsub((string) ($row['debit'] ?? '0'), (string) ($row['credit'] ?? '0'), 2));

        // Edited again: the next version, still under the one number.
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['paid_from_account_id' => $this->c['bank'], 'payment_method' => 'bank_transfer',
            'reference' => 'R-0092', 'issue_date' => '2026-11-13', 'reason' => 'The fee was refunded on the spot'], [...$vat, 'unit_price' => '2400']), $this->h)
            ->assertOk()->assertJsonPath('number', $first['number'])->assertJsonPath('total', '2760.00')->assertJsonPath('amount_due', '0.00')
            ->assertJsonPath('status', 'posted')->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null);
        $second = (string) $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id');
        $again = $this->trio($new, $second);
        $this->assertSame($t->number, $again->number);
        $this->getJson("/api/v1/expenses/{$id}/history", $this->h)->assertOk()->assertJsonCount(2, 'versions')
            ->assertJsonPath('versions.0.version', 2)->assertJsonPath('versions.0.snapshot.total', '2875.00');
        $this->assertSame(bcadd($costBefore, '2400.00', 2), $this->net($cost));

        // And a third time: an expense is paid on the spot, so it stays posted and is edited as often as it needs.
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['paid_from_account_id' => $cash, 'payment_method' => 'cash',
            'reference' => 'R-0092', 'issue_date' => '2026-11-13', 'reason' => 'Paid in cash after all'], [...$vat, 'unit_price' => '2400']), $this->h)
            ->assertOk()->assertJsonPath('number', $first['number'])->assertJsonPath('total', '2760.00')->assertJsonPath('amount_due', '0.00')
            ->assertJsonPath('status', 'posted')->assertJsonPath('paid_from.id', $cash)->assertJsonPath('can.correct', true);
        $third = $this->trio($second, (string) $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id'));
        $this->assertSame($t->number, $third->number);
        // History shows each version, newest first, with the reason given for the edit that replaced it.
        $this->getJson("/api/v1/expenses/{$id}/history", $this->h)->assertOk()->assertJsonCount(3, 'versions')
            ->assertJsonPath('versions.0.version', 3)->assertJsonPath('versions.0.reason', 'Paid in cash after all')
            ->assertJsonPath('versions.0.snapshot.total', '2760.00')->assertJsonPath('versions.0.snapshot.paid_from_account_id', $this->c['bank'])
            ->assertJsonPath('versions.1.version', 2)->assertJsonPath('versions.1.reason', 'The fee was refunded on the spot')
            ->assertJsonPath('versions.1.snapshot.total', '2875.00')
            ->assertJsonPath('versions.2.version', 1)->assertJsonPath('versions.2.reason', 'The receipt says 2,500, paid from the bank')
            ->assertJsonPath('versions.2.snapshot.total', '2300.00');
        $this->assertSame(3, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'edited_after_posting', 'subject_id' => $id])->count());
        $this->assertSame('posted', $this->owner()->table('documents')->where('id', $id)->value('status'));
        $this->assertSame(1, collect($this->getJson('/api/v1/expenses', $this->h)->assertOk()->json('data'))->where('id', $id)->count());
        $this->assertSame(bcadd($costBefore, '2400.00', 2), $this->net($cost));
        $this->assertSame(bcsub($cashBefore, '2760.00', 2), $this->net($cash));
        $this->assertSame($bankBefore, $this->net($this->c['bank']));

        // Voided afterwards: a reversal someone asked for, of the entry that stands.
        $this->postJson("/api/v1/expenses/{$id}/void", ['reason' => 'Paid by the landlord after all'], $this->h)->assertOk()->assertJsonPath('status', 'void')
            ->assertJsonPath('can.correct', false);
        $this->assertSame($costBefore, $this->net($cost));
    }

    public function test_an_edit_needs_a_reason_and_a_posted_expense_never_goes_back_to_a_draft(): void
    {
        $first = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->json();
        $id = $first['id'];

        $this->putJson("/api/v1/expenses/{$id}", $this->expense([], ['unit_price' => '2100']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'x'], ['unit_price' => '2100']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['intent' => 'draft', 'reason' => 'Back to a draft'], ['unit_price' => '2100']), $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        // Checked as a new expense is: a money account, a supplier, a cost account, a date not after today.
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Wrong account', 'paid_from_account_id' => $this->account('6200')]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Wrong supplier', 'contact_id' => $this->c['contact']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Wrong account'], ['account_id' => $this->account('1100')]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Wrong date', 'issue_date' => '2099-01-01']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('issue_date');
        // Someone else saved it meanwhile: the version it was read at is no longer the one that stands.
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Read before the last change', 'lock_version' => $first['lock_version'] + 5]), $this->h)->assertStatus(409);

        // Nothing changed: the same entry, no version, no record of an edit.
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('total', '2000.00')->assertJsonPath('journal_entry_id', $first['journal_entry_id']);
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $first['journal_entry_id'])->value('status'));
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->count());

        // A void expense is not changed.
        $this->postJson("/api/v1/expenses/{$id}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['reason' => 'Bring it back'], ['unit_price' => '2100']), $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('status', 'void')->assertJsonPath('can.correct', false)->assertJsonPath('correct_blocked', null);
    }

    public function test_an_expense_the_bank_statement_agrees_with_is_edited_once_the_warning_is_confirmed(): void
    {
        // The fixture's expense: 115.00 of fuel paid from the bank on 7 Nov, and the bank's statement line for it.
        $id = $this->c['expense'];
        $number = (string) $this->owner()->table('documents')->where('id', $id)->value('number');
        $entry = (string) $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id');
        $body = fn (string $price, string $reason, array $acknowledge = []) => ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->c['bank'],
            'payment_method' => 'cash', 'reference' => 'R-7781', 'issue_date' => '2026-11-07', 'currency' => 'ETB', 'reason' => $reason,
            'lines' => [['description' => 'Fuel, pump 4', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->c['rent']]],
            ...($acknowledge === [] ? [] : ['acknowledge' => $acknowledge])];
        $bankLine = fn () => (string) $this->owner()->table('journal_lines')->where(['account_id' => $this->c['bank'],
            'journal_entry_id' => $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id')])->value('id');
        $statement = fn () => $this->owner()->table('bank_transactions')->where('id', $this->c['statement_fuel'])->first(['status', 'journal_line_id']);
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('edit_warnings', []);

        // Matched to a statement line: not a refusal any more. The page says what an edit will ask, and the save asks.
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_fuel']}/match", ['journal_line_id' => $this->c['bank_line']], $this->h)->assertOk();
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)
            ->assertJsonCount(1, 'edit_warnings')->assertJsonPath('edit_warnings.0.kind', 'matched')->assertJsonPath('edit_warnings.0.can_proceed', true)
            ->assertJsonPath('edit_warnings.0.statement_date', '2026-11-07');
        $asked = $this->putJson("/api/v1/expenses/{$id}", $body('115', 'It was pump 4'), $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonCount(1, 'warnings')->assertJsonPath('warnings.0.kind', 'matched');
        $this->assertStringContainsString('matched', (string) $asked->json('message'));
        // A kind that does not exist is a mistake in the request, not a confirmation.
        $this->putJson("/api/v1/expenses/{$id}", $body('115', 'It was pump 4', ['everything']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('acknowledge.0');

        // In a completed reconciliation as well: both are asked, each by name.
        $r = $this->c['reconciliation'];
        $lines = collect($this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('lines'));
        $balance = (string) $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-01-01&to=2026-11-08", $this->h)->assertOk()->json('closing');
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed');
        $shown = $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)->json('edit_warnings');
        $this->assertSame(['reconciled', 'matched'], array_column($shown, 'kind'));
        $this->assertSame([$r, '2026-11-08'], [$shown[0]['reconciliation_id'], $shown[0]['statement_date']]);
        $asked = $this->putJson("/api/v1/expenses/{$id}", $body('115', 'It was pump 4', ['matched']), $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation');
        $this->assertSame(['reconciled', 'matched'], array_column($asked->json('warnings'), 'kind'), 'what is confirmed in part is asked again in full');

        // Asked each time, it is as it was: the same entry, the same total, no version, nothing confirmed on record.
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $entry)->value('status'));
        $this->assertSame($entry, (string) $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id'));
        $this->assertSame('115.00', (string) $this->owner()->table('documents')->where('id', $id)->value('total'));
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        $this->assertSame(0, $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count());

        // Confirmed, with the bank's side as it was (the same account, amount and day): saved under its number, and the
        // reconciliation's tick and the statement match follow the entry. Nothing is flagged as changed.
        $this->putJson("/api/v1/expenses/{$id}", $body('115', 'It was pump 4', ['reconciled', 'matched']), $this->h)->assertOk()
            ->assertJsonPath('number', $number)->assertJsonPath('total', '115.00')->assertJsonPath('lines.0.description', 'Fuel, pump 4');
        $carried = $bankLine();
        $this->assertNotSame($this->c['bank_line'], $carried);
        $this->assertSame($r, (string) $this->owner()->table('reconciliation_lines')->where('journal_line_id', $carried)->value('reconciliation_id'));
        $this->assertSame(['reconciled', $carried], [$statement()->status, (string) $statement()->journal_line_id]);
        $this->assertSame(['carried'], $this->owner()->table('reconciliation_changes')->where('reconciliation_id', $r)->pluck('kind')->all());
        $record = $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->orderByDesc('id')->first();
        $this->assertSame(['reconciled', 'matched'], json_decode((string) $record->after, true)['acknowledged']);
        $override = $this->owner()->table('edit_overrides')->where('journal_entry_id', $entry)->sole();
        $this->assertSame(['{reconciled,matched}', 'It was pump 4', $this->c['user']], [$override->kinds, $override->reason, (string) $override->user_id]);

        // Confirmed, with another amount: saved, the tick released with the change on record, the statement line back to review.
        $this->putJson("/api/v1/expenses/{$id}", $body('120', 'The pump said 120'), $this->h)->assertStatus(409);
        $this->putJson("/api/v1/expenses/{$id}", $body('120', 'The pump said 120', ['reconciled', 'matched']), $this->h)->assertOk()
            ->assertJsonPath('number', $number)->assertJsonPath('total', '120.00');
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->whereIn('journal_line_id', [$this->c['bank_line'], $carried, $bankLine()])->count());
        $change = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'kind' => 'released'])->sole();
        $this->assertSame([$carried, $bankLine(), '-115.00', '-120.00', 'The pump said 120'],
            [(string) $change->old_journal_line_id, (string) $change->new_journal_line_id, $change->old_amount, $change->new_amount, $change->reason]);
        $this->assertSame(['imported', null], [$statement()->status, $statement()->journal_line_id]);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'reconciliation_changed'])->count());
        $this->getJson("/api/v1/expenses/{$id}/history", $this->h)->assertOk()->assertJsonCount(2, 'versions');

        // An expense paid from another account, moved onto the reconciled account inside its reconciled days: the same
        // question, asked once the new entry's accounts are known, and nothing of the attempt is kept.
        $other = $this->postJson('/api/v1/expenses', $this->expense(['issue_date' => '2026-11-06']), $this->h)->assertCreated()->json();
        $this->getJson("/api/v1/expenses/{$other['id']}", $this->h)->assertOk()->assertJsonPath('edit_warnings', []);
        $moved = $this->expense(['issue_date' => '2026-11-06', 'paid_from_account_id' => $this->c['bank'], 'reason' => 'It was paid from the bank']);
        $this->putJson("/api/v1/expenses/{$other['id']}", $moved, $this->h)->assertStatus(409)->assertJsonPath('warnings.0.kind', 'reconciled')
            ->assertJsonPath('warnings.0.statement_date', '2026-11-08');
        $this->assertSame((string) $other['journal_entry_id'], (string) $this->owner()->table('documents')->where('id', $other['id'])->value('journal_entry_id'));
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $other['id'])->count());
        $this->putJson("/api/v1/expenses/{$other['id']}", [...$moved, 'acknowledge' => ['reconciled']], $this->h)->assertOk()
            ->assertJsonPath('number', $other['number'])->assertJsonPath('paid_from_account_id', $this->c['bank']);
    }

    public function test_a_filed_vat_return_stops_the_edit_and_closed_books_are_an_owners_to_open_once_confirmed(): void
    {
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
        $vat = ['tax_rate_id' => $this->taxRate('VAT15')];
        $taxed = $this->postJson('/api/v1/expenses', $this->expense([], $vat), $this->h)->assertCreated()->json();
        $plain = $this->postJson('/api/v1/expenses', $this->expense(['reference' => 'R-0093']), $this->h)->assertCreated()->json();

        // November's VAT return is filed: the expense with VAT in it is not edited; one without VAT still is.
        Carbon::setTestNow(Carbon::parse('2026-12-05 09:00:00', 'UTC'));
        $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-04'], $this->h)->assertCreated();
        $message = (string) $this->putJson("/api/v1/expenses/{$taxed['id']}", $this->expense(['reason' => 'The receipt says 2,100'], [...$vat, 'unit_price' => '2100']), $this->h)
            ->assertUnprocessable()->json('message');
        $this->assertStringContainsString('VAT return for 01/11/2026 to 30/11/2026', $message);
        $this->assertStringContainsString('this edit changes the tax in it', $message);
        $this->assertSame((string) $taxed['journal_entry_id'], (string) $this->owner()->table('documents')->where('id', $taxed['id'])->value('journal_entry_id'));
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $taxed['journal_entry_id'])->value('status'));
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $taxed['id'])->count());
        // Moved to December, out of the filed return, its VAT would leave it: refused the same way.
        $this->putJson("/api/v1/expenses/{$taxed['id']}", $this->expense(['issue_date' => '2026-12-02', 'reason' => 'Paid in December'], $vat), $this->h)
            ->assertUnprocessable()->assertJsonFragment(['type' => 'LedgerException']);
        // Its VAT as it was (another receipt number, description and day in November): edited; the return's VAT is the same.
        $vatAccount = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'vat_receivable'])->value('id');
        $lines = fn () => $this->owner()->table('journal_lines as l')->join('journal_entries as e', 'e.id', '=', 'l.journal_entry_id')
            ->where('l.account_id', $vatAccount)->whereBetween('e.entry_date', ['2026-11-01', '2026-11-30']);
        // The edit adds the old entry's mirror and the new entry, so debits and credits both grow; the net stays.
        $november = fn () => bcsub((string) $lines()->sum('l.debit'), (string) $lines()->sum('l.credit'), 2);
        $before = $november();
        $this->putJson("/api/v1/expenses/{$taxed['id']}", $this->expense(['reference' => 'R-0094', 'issue_date' => '2026-11-20', 'reason' => 'The receipt number was wrong'],
            [...$vat, 'description' => 'Electricity, October (corrected)']), $this->h)
            ->assertOk()->assertJsonPath('number', $taxed['number'])->assertJsonPath('reference', 'R-0094')->assertJsonPath('total', $taxed['total']);
        $this->assertSame($before, $november());
        $this->assertSame(1, $this->owner()->table('document_versions')->where('document_id', $taxed['id'])->count());
        $this->putJson("/api/v1/expenses/{$plain['id']}", $this->expense(['reference' => 'R-0093', 'reason' => 'The receipt says 2,100'], ['unit_price' => '2100']), $this->h)
            ->assertOk()->assertJsonPath('total', '2100.00');

        // The books are closed through November: a bookkeeper cannot edit it; an owner can, and the books close again.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $moves = fn (string $action) => $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action])->count();
        [$reopened, $relocked] = [$moves('period_reopened'), $moves('period_relocked')];
        $change = $this->expense(['reference' => 'R-0093', 'reason' => 'The receipt says 2,200'], ['unit_price' => '2200']);
        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        // The bookkeeper's page says so before they start; confirming changes nothing for them.
        $this->getJson("/api/v1/expenses/{$plain['id']}", $this->h)->assertOk()->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', false);
        $this->putJson("/api/v1/expenses/{$plain['id']}", $change, $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->putJson("/api/v1/expenses/{$plain['id']}", [...$change, 'acknowledge' => ['closed_period']], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        // The owner is asked first, and nothing is opened or written until the closed period is confirmed.
        $this->getJson("/api/v1/expenses/{$plain['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true)
            ->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.closed_until', '2026-11-30')->assertJsonPath('edit_warnings.0.can_proceed', true);
        $this->putJson("/api/v1/expenses/{$plain['id']}", $change, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-11-30');
        $this->assertSame([$reopened, $relocked], [$moves('period_reopened'), $moves('period_relocked')]);
        $this->putJson("/api/v1/expenses/{$plain['id']}", [...$change, 'acknowledge' => ['closed_period']], $this->h)->assertOk()->assertJsonPath('total', '2200.00')->assertJsonPath('number', $plain['number']);
        $this->assertSame(['closed_period'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $plain['id'], 'action' => 'edited_after_posting'])
            ->orderByDesc('id')->value('after'), true)['acknowledged']);
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame([$reopened + 1, $relocked + 1], [$moves('period_reopened'), $moves('period_relocked')], 'the reopening and the closing again are both on record');
        $this->getJson("/api/v1/expenses/{$plain['id']}/history", $this->h)->assertOk()->assertJsonCount(2, 'versions');
    }

    public function test_who_may_edit_a_posted_expense(): void
    {
        $posted = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->json();
        $draft = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft', 'reference' => 'R-0094']), $this->h)->assertCreated()->json();
        $change = $this->expense(['reason' => 'The receipt says 2,100'], ['unit_price' => '2100']);

        // An approver or a viewer reads expenses and edits none.
        foreach (['approver', 'viewer'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $this->getJson("/api/v1/expenses/{$posted['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->assertJsonPath('correct_blocked', null);
            $this->assertStringContainsString('transactions.edit', (string) $this->putJson("/api/v1/expenses/{$posted['id']}", $change, $this->h)->assertForbidden()->json('message'));
        }

        // Recording expenses is not editing posted ones: a custom role with expenses.create changes the draft only.
        $this->actingAs($this->member('custom', ['expenses.view', 'expenses.create']), 'sanctum');
        $this->getJson("/api/v1/expenses/{$posted['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', false);
        $this->putJson("/api/v1/expenses/{$posted['id']}", $change, $this->h)->assertForbidden();
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['reference' => 'R-0094'], ['unit_price' => '150']), $this->h)->assertOk()->assertJsonPath('status', 'draft');
        // And editing posted ones is not recording them: transactions.edit alone edits the posted expense, not the draft.
        $this->actingAs($this->member('custom', ['expenses.view', 'transactions.edit']), 'sanctum');
        $this->assertStringContainsString('expenses.create', (string) $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['reference' => 'R-0094']), $this->h)->assertForbidden()->json('message'));
        $this->putJson("/api/v1/expenses/{$posted['id']}", $change, $this->h)->assertOk()->assertJsonPath('total', '2100.00')->assertJsonPath('can.correct', true);
        $this->assertSame('posted', $this->owner()->table('documents')->where('id', $posted['id'])->value('status'));

        // A bookkeeper edits it too, and the record says who.
        $keeper = $this->member('bookkeeper');
        $this->actingAs($keeper, 'sanctum');
        $this->putJson("/api/v1/expenses/{$posted['id']}", $this->expense(['reason' => 'Back to 2,000']), $this->h)->assertOk()->assertJsonPath('total', '2000.00');
        $last = $this->owner()->table('audit_log')->where(['subject_id' => $posted['id'], 'action' => 'edited_after_posting'])->orderByDesc('id')->first();
        $this->assertSame((string) $keeper->getKey(), (string) $last->user_id);
        $this->assertSame((string) $keeper->getKey(), (string) $this->owner()->table('document_versions')->where('document_id', $posted['id'])->orderByDesc('version')->value('edited_by'));
    }

    public function test_another_company_cannot_edit_the_expense_and_nothing_of_theirs_goes_on_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        // A real posted expense in each company, so the same request on one's own succeeds.
        $theirs = $this->postJson('/api/v1/expenses', ['contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [['description' => 'Water', 'quantity' => '1', 'unit_price' => '80', 'account_id' => $b['rent']]]], $hb)
            ->assertCreated()->json();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $ours = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->json();

        // Our own expense takes nothing of theirs: not their bank, their supplier, their account, their tax rate or their project.
        $reason = ['reason' => 'Planted'];
        $this->putJson("/api/v1/expenses/{$ours['id']}", $this->expense([...$reason, 'paid_from_account_id' => $b['bank']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->putJson("/api/v1/expenses/{$ours['id']}", $this->expense([...$reason, 'contact_id' => $b['supplier']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->putJson("/api/v1/expenses/{$ours['id']}", $this->expense($reason, ['account_id' => $b['rent']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $theirRate = (string) $this->owner()->table('tax_rates')->where(['company_id' => $b['company'], 'code' => 'VAT15'])->value('id');
        $this->putJson("/api/v1/expenses/{$ours['id']}", $this->expense($reason, ['tax_rate_id' => $theirRate]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
        // Their expense is not found from here, whatever is sent.
        $this->getJson("/api/v1/expenses/{$theirs['id']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/expenses/{$theirs['id']}/history", $this->h)->assertNotFound();
        $this->putJson("/api/v1/expenses/{$theirs['id']}", $this->expense($reason), $this->h)->assertNotFound();
        $this->assertSame((string) $ours['journal_entry_id'], (string) $this->owner()->table('documents')->where('id', $ours['id'])->value('journal_entry_id'));
        $this->assertSame((string) $theirs['journal_entry_id'], (string) $this->owner()->table('documents')->where('id', $theirs['id'])->value('journal_entry_id'));
        $this->assertSame(0, $this->owner()->table('document_versions')->whereIn('document_id', [$ours['id'], $theirs['id']])->count());

        // The same edit on our own succeeds, and they see none of it: not the expense, not its versions, not its entries.
        $this->putJson("/api/v1/expenses/{$ours['id']}", $this->expense([...$reason, 'reason' => 'The receipt says 2,100'], ['unit_price' => '2100']), $this->h)
            ->assertOk()->assertJsonPath('total', '2100.00');
        $t = $this->trio((string) $ours['journal_entry_id'], (string) $this->owner()->table('documents')->where('id', $ours['id'])->value('journal_entry_id'));
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->getJson("/api/v1/expenses/{$ours['id']}", $hb)->assertNotFound();
        $this->getJson("/api/v1/expenses/{$ours['id']}/history", $hb)->assertNotFound();
        $this->putJson("/api/v1/expenses/{$ours['id']}", ['contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash', 'issue_date' => '2026-11-12',
            'currency' => 'ETB', 'reason' => 'Taking it', 'lines' => [['description' => 'Water', 'quantity' => '1', 'unit_price' => '1', 'account_id' => $b['rent']]]], $hb)->assertNotFound();
        foreach ([$t->old, $t->mirror, $t->new] as $entry) {
            $this->getJson("/api/v1/journal-entries/{$entry}", $hb)->assertNotFound();
        }
        $listed = collect($this->getJson('/api/v1/journal-entries?versions=1', $hb)->assertOk()->json('data'))->pluck('id');
        $this->assertFalse($listed->contains($t->old) || $listed->contains($t->mirror) || $listed->contains($t->new));
        $this->assertNotContains($ours['id'], array_column($this->getJson('/api/v1/expenses', $hb)->assertOk()->json('data'), 'id'));

        // Their own edit succeeds under their own number, and ours stays as it was left.
        $this->putJson("/api/v1/expenses/{$theirs['id']}", ['contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash', 'issue_date' => '2026-11-12',
            'currency' => 'ETB', 'reason' => 'The receipt says 90', 'lines' => [['description' => 'Water', 'quantity' => '1', 'unit_price' => '90', 'account_id' => $b['rent']]]], $hb)
            ->assertOk()->assertJsonPath('number', $theirs['number'])->assertJsonPath('total', '90.00');
        $this->assertSame('2100.00', (string) $this->owner()->table('documents')->where('id', $ours['id'])->value('total'));
        $this->assertSame($t->new, (string) $this->owner()->table('documents')->where('id', $ours['id'])->value('journal_entry_id'));
    }

    /** The entry an edit replaced, the entry that cancels it and the entry that stands, checked as the database holds them. */
    private function trio(string $oldId, string $newId): object
    {
        $entries = $this->owner()->table('journal_entries');
        $old = (clone $entries)->where('id', $oldId)->sole();
        $new = (clone $entries)->where('id', $newId)->sole();
        $mirror = (clone $entries)->where(['company_id' => $old->company_id, 'source_type' => 'reversal', 'source_id' => $oldId])->sole();
        $this->assertNotSame($oldId, $newId);
        $this->assertSame(['replaced', 'replaced', 'posted'], [$old->status, $mirror->status, $new->status]);
        $this->assertSame([(int) $old->number, (int) $old->number], [(int) $mirror->number, (int) $new->number], 'one entry number through the edit');
        $this->assertSame((string) $old->entry_date, (string) $mirror->entry_date, 'cancelled on its own date');
        $this->assertSame($oldId, (string) $new->replaces_id);
        $this->assertSame(['expense', 'expense'], [$old->source_type, $new->source_type]);
        $this->assertSame((string) $old->source_id, (string) $new->source_id, 'the entry of the same expense');

        return (object) ['old' => $oldId, 'mirror' => (string) $mirror->id, 'new' => $newId, 'number' => (int) $old->number];
    }

    /** @return Collection<int, array<string, mixed>> the account's register lines for the days the tests use */
    private function register(string $accountId): Collection
    {
        return collect($this->getJson("/api/v1/bank-accounts/{$accountId}/register?from=2026-11-12&to=2026-11-13", $this->h)->assertOk()->json('lines'));
    }

    private function net(string $accountId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $accountId])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    /** @param list<string>|null $permissions grants stored on the membership (the custom role) */
    private function member(string $role, ?array $permissions = null): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]
            + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    private function taxRate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
