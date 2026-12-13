<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\NeedsConfirmation;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use DateTimeImmutable;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Schema 150, the foundation: an entry the bank's statement agrees with is replaced or reversed only with an
 * acknowledgement. Without one PostingService refuses in the words it always used. With one that names what applies,
 * the acknowledgement is on record, the entries post, and each tick and statement match is carried to the line written
 * in its place (the bank's side unchanged) or released (changed, or reversed), with the change on record. The
 * completed reconciliation itself never changes. No screen or action sends an acknowledgement yet: the service and
 * EditGuard are called as an action will call them, as the application role inside the company.
 *
 * The fixtures leave a reconciliation of the bank to 8 Nov in progress; each test adds its own cash journals to the
 * bank before finishing it.
 */
final class AcknowledgedEditTest extends TestCase
{
    /** A message's date is in the company's format (dates on screen are), the ISO form accepted too. */
    private const THROUGH_8_NOV = '#reconciled through (2026-11-08|08/11/2026|11/08/2026|08\.11\.2026|8 Nov 2026)#';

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

    public function test_a_reconciled_entry_is_refused_without_an_acknowledgement_and_its_tick_is_carried_or_released_with_one(): void
    {
        [$journal, $line] = $this->journal('2026-11-05', '60', 'Cash banked');
        $r = $this->reconcile();
        $head = $this->header($r);
        $cleared = $this->cleared($r);
        $posting = app(PostingService::class);
        $user = $this->c['user'];

        // Without an acknowledgement, and with one for something else: refused as it always was, and nothing changed.
        $same = $this->draft($journal, '60', memo: 'Cash banked, slip 114');
        $said = $this->refused(fn () => $posting->replace($journal, $same, $user));
        $this->assertStringContainsString('is in a completed bank reconciliation: undo the reconciliation first.', $said);
        $this->assertSame($said, $this->refused(fn () => $posting->replace($journal, $same, $user, $this->ack([Acknowledged::MATCHED, Acknowledged::CLOSED_PERIOD]))));
        $this->assertSame($said, $this->refused(fn () => $posting->replace($journal, $same, $user, new Acknowledged([], '', $user))));
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $journal)->value('status'));
        $this->assertSame(0, $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count());

        // With one, the bank's side as it was: the tick goes to the line written in its place and the reconciliation
        // clears what it cleared.
        $edited = $this->act(fn () => $posting->replace($journal, $same, $user, $this->ack([Acknowledged::RECONCILED])));
        $second = (string) $edited->entry->getKey();
        $carried = $this->bankLine($second);
        $this->assertSame(['replaced', 'posted'], [$this->owner()->table('journal_entries')->where('id', $journal)->value('status'), $edited->entry->status]);
        $this->assertSame($r, (string) $this->owner()->table('reconciliation_lines')->where('journal_line_id', $carried)->value('reconciliation_id'));
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->where('journal_line_id', $line)->count());
        $this->assertSame($cleared, $this->cleared($r));
        $this->assertEquals($head, $this->header($r));
        $override = $this->owner()->table('edit_overrides')->where('journal_entry_id', $journal)->sole();
        $this->assertSame(['{reconciled}', 'The bank slip was read wrong', $user], [$override->kinds, $override->reason, (string) $override->user_id]);
        $change = $this->owner()->table('reconciliation_changes')->where('reconciliation_id', $r)->sole();
        $this->assertSame(['carried', $line, $carried, '60.00', '60.00', '2026-11-05', '2026-11-05'], [$change->kind, (string) $change->old_journal_line_id,
            (string) $change->new_journal_line_id, $change->old_amount, $change->new_amount, substr((string) $change->old_date, 0, 10), substr((string) $change->new_date, 0, 10)]);
        // Nothing differs, so nothing is flagged.
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'reconciliation_changed'])->count());

        // The amount changed: the tick is released, and the change is on record with both amounts.
        $more = $this->draft($second, '65');
        $again = $this->act(fn () => $posting->replace($second, $more, $user, $this->ack([Acknowledged::RECONCILED], 'The slip says 65')));
        $third = (string) $again->entry->getKey();
        $released = $this->bankLine($third);
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->whereIn('journal_line_id', [$line, $carried, $released])->count());
        $this->assertSame(bcsub($cleared, '60.00', 2), $this->cleared($r));
        $this->assertEquals($head, $this->header($r), 'the completed reconciliation and its saved report are as they were');
        $change = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'kind' => 'released'])->sole();
        $this->assertSame([$carried, $released, '60.00', '65.00', 'The slip says 65', $user, $this->c['bank']], [(string) $change->old_journal_line_id,
            (string) $change->new_journal_line_id, $change->old_amount, $change->new_amount, $change->reason, (string) $change->user_id, (string) $change->account_id]);
        $record = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'reconciliation_changed'])->sole();
        $this->assertSame(['bank_account', $this->c['bank'], 'The slip says 65', $user], [$record->subject_type, (string) $record->subject_id, $record->reason, (string) $record->user_id]);
        $this->assertSame(['60.00', '65.00'], [json_decode((string) $record->before, true)['amount'], json_decode((string) $record->after, true)['amount']]);

        // An entry dated after the statement, moved into the reconciled days: the same question, the same answer.
        [$late] = $this->journal('2026-11-09', '15', 'Late cash');
        $moved = $this->draft($late, '15', '2026-11-06');
        $this->assertMatchesRegularExpression(self::THROUGH_8_NOV, $this->refused(fn () => $posting->replace($late, $moved, $user)));
        $there = $this->act(fn () => $posting->replace($late, $moved, $user, $this->ack([Acknowledged::RECONCILED], 'It was banked on the 6th')));
        $this->assertSame('2026-11-06', substr((string) $this->owner()->table('journal_entries')->where('id', $there->entry->getKey())->value('entry_date'), 0, 10));
        $this->assertSame(2, $this->owner()->table('reconciliation_changes')->where('reconciliation_id', $r)->count(), 'it had no tick: nothing to carry or release');

        // A plain new entry in the reconciled days is refused as before.
        $this->assertMatchesRegularExpression(self::THROUGH_8_NOV, (string) $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-05', 'memo' => 'Late cash',
            'lines' => [['account_id' => $this->c['bank'], 'debit' => '5'], ['account_id' => $this->c['equity'], 'credit' => '5']]], $this->h)->assertUnprocessable()->json('message'));
        // The next reconciliation starts from the frozen ending balance and offers the released line to be ticked again.
        $next = $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-10', 'ending_balance' => '0'], $this->h)
            ->assertCreated()->assertJsonPath('opening_balance', $head['ending_balance']);
        $offered = collect($next->json('lines'))->pluck('journal_line_id');
        $this->assertTrue($offered->contains($released));
        $this->assertFalse($offered->contains($carried) || $offered->contains($line));
    }

    public function test_a_matched_statement_line_follows_its_entry_or_goes_back_to_review_and_a_reversal_releases(): void
    {
        [$journal, $line] = $this->journal('2026-11-05', '60', 'Cash banked');
        [$other, $otherLine] = $this->journal('2026-11-06', '40', 'More cash banked');
        $statement = $this->statementLine('2026-11-05', '60', $line);
        $otherStatement = $this->statementLine('2026-11-06', '40', $otherLine);
        $posting = app(PostingService::class);
        $user = $this->c['user'];
        $on = fn (string $id) => $this->owner()->table('bank_transactions')->where('id', $id)->first(['status', 'journal_line_id']);

        // Matched, not yet reconciled: refused without; with the acknowledgement the match follows the entry.
        $same = $this->draft($journal, '60', memo: 'Cash banked, slip 114');
        $this->assertStringContainsString('is matched to a bank statement line: undo the match on the statement first.', $this->refused(fn () => $posting->replace($journal, $same, $user)));
        $this->assertStringContainsString('matched to a bank statement line', $this->refused(fn () => $posting->replace($journal, $same, $user, $this->ack([Acknowledged::RECONCILED]))));
        $second = (string) $this->act(fn () => $posting->replace($journal, $same, $user, $this->ack([Acknowledged::MATCHED])))->entry->getKey();
        $this->assertSame(['matched', $this->bankLine($second)], [$on($statement)->status, (string) $on($statement)->journal_line_id]);
        $this->assertSame(0, $this->owner()->table('reconciliation_changes')->where('company_id', $this->c['company'])->count());

        $r = $this->reconcile();
        $head = $this->header($r);
        $cleared = $this->cleared($r);
        $this->assertSame(['reconciled', 'reconciled'], [$on($statement)->status, $on($otherStatement)->status]);

        // Reconciled and matched: each is asked for by name.
        $still = $this->draft($second, '60');
        $this->assertStringContainsString('matched to a bank statement line', $this->refused(fn () => $posting->replace($second, $still, $user, $this->ack([Acknowledged::RECONCILED]))));
        $this->assertStringContainsString('completed bank reconciliation', $this->refused(fn () => $posting->replace($second, $still, $user, $this->ack([Acknowledged::MATCHED]))));
        $both = [Acknowledged::RECONCILED, Acknowledged::MATCHED];
        // The bank's side unchanged: the tick and the match are carried, and the statement line stays reconciled.
        $third = (string) $this->act(fn () => $posting->replace($second, $still, $user, $this->ack($both)))->entry->getKey();
        $carried = $this->bankLine($third);
        $this->assertSame(['reconciled', $carried], [$on($statement)->status, (string) $on($statement)->journal_line_id]);
        $this->assertSame($r, (string) $this->owner()->table('reconciliation_lines')->where('journal_line_id', $carried)->value('reconciliation_id'));
        $this->assertSame($cleared, $this->cleared($r));
        $this->assertSame('carried', $this->owner()->table('reconciliation_changes')->where('reconciliation_id', $r)->sole()->kind);

        // The amount changed: the tick is released and the statement line goes back to review.
        $more = $this->draft($third, '70');
        $this->act(fn () => $posting->replace($third, $more, $user, $this->ack($both, 'The slip says 70')));
        $this->assertSame(['imported', null], [$on($statement)->status, $on($statement)->journal_line_id]);
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->where('journal_line_id', $carried)->count());
        $this->assertSame(['60.00', '70.00'], array_values((array) $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'kind' => 'released'])
            ->first(['old_amount', 'new_amount'])));
        $this->assertSame('The slip says 70', $this->owner()->table('audit_log')->where(['action' => 'statement_line_reopened', 'subject_id' => $statement])->value('reason'));

        // A reversal on the entry's own date, inside the reconciled days: refused without, and with it the reversal
        // posts, the tick is released with nothing in its place and the statement line goes back to review.
        $day = new DateTimeImmutable('2026-11-06');
        $this->assertStringContainsString('completed bank reconciliation', $this->refused(fn () => $posting->reverse($other, $day, $user)));
        $this->assertStringContainsString('matched to a bank statement line', $this->refused(fn () => $posting->reverse($other, $day, $user, false, $this->ack([Acknowledged::RECONCILED]))));
        $reversal = $this->act(fn () => $posting->reverse($other, $day, $user, false, $this->ack($both, 'Entered twice')));
        $this->assertSame(['reversed', '2026-11-06'], [$this->owner()->table('journal_entries')->where('id', $other)->value('status'),
            substr((string) $this->owner()->table('journal_entries')->where('id', $reversal->getKey())->value('entry_date'), 0, 10)]);
        $this->assertSame(['imported', null], [$on($otherStatement)->status, $on($otherStatement)->journal_line_id]);
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->where('journal_line_id', $otherLine)->count());
        $gone = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $otherLine])->sole();
        $this->assertSame(['released', '40.00', null, null, 'Entered twice'], [$gone->kind, $gone->old_amount, $gone->new_amount, $gone->new_journal_line_id, $gone->reason]);
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'reconciliation_changed'])->count());
        $this->assertSame(bcsub($cleared, '100.00', 2), $this->cleared($r));
        $this->assertEquals($head, $this->header($r), 'the completed reconciliation and its saved report are as they were');
        // Each acknowledgement is on record, for the entry it was given for.
        $this->assertSame(['{matched}', '{reconciled,matched}', '{reconciled,matched}', '{reconciled,matched}'], $this->owner()->table('edit_overrides')
            ->where('company_id', $this->c['company'])->orderBy('created_at')->orderBy('id')->pluck('kinds')->all());
    }

    public function test_the_guard_asks_before_it_lets_a_change_through(): void
    {
        [$journal, $line] = $this->journal('2026-11-05', '60', 'Cash banked');
        $this->statementLine('2026-11-05', '60', $line);
        $r = $this->reconcile();
        [$late] = $this->journal('2026-11-09', '15', 'Late cash');
        $guard = app(EditGuard::class);
        $user = $this->c['user'];
        $owner = Membership::on('owner')->where(['company_id' => $this->c['company'], 'user_id' => $user])->firstOrFail();
        $entry = fn (string $id) => JournalEntry::query()->with('lines')->findOrFail($id);
        $kinds = fn (array $warnings) => array_column($warnings, 'kind');
        $bank = $this->owner()->table('accounts')->where('id', $this->c['bank'])->first(['code', 'name']);

        // What the change touches, said plainly.
        $warnings = $this->act(fn () => $guard->warnings([$entry($journal)]));
        $this->assertSame([
            ['kind' => 'reconciled', 'account_code' => $bank->code, 'account_name' => $bank->name, 'reconciliation_id' => $r, 'statement_date' => '2026-11-08'],
            ['kind' => 'matched', 'account_code' => $bank->code, 'account_name' => $bank->name, 'reconciliation_id' => $r, 'statement_date' => '2026-11-05'],
        ], $warnings);
        $this->assertSame([], $this->act(fn () => $guard->warnings([$entry($late)])));
        $this->assertSame(['reconciled'], $kinds($this->act(fn () => $guard->warnings([$entry($late)], ['date' => '2026-11-06']))));
        $this->assertSame([], $this->act(fn () => $guard->warnings([$entry($late)], ['date' => '2026-11-10', 'account_ids' => [$this->c['bank'], $this->c['equity']]])));

        // Nothing confirmed, or not all of it: the question, with the warnings, and nothing else.
        foreach ([[], ['reconciled'], ['matched', 'closed_period']] as $acknowledge) {
            try {
                $this->act(fn () => $guard->confirm([$entry($journal)], $owner, $acknowledge, $user, 'The slip was read wrong'));
                $this->fail('a change went through without every warning confirmed');
            } catch (NeedsConfirmation $asked) {
                $this->assertSame($warnings, $asked->warnings);
            }
        }
        // Rendered as 409 with the warnings, for the client to show and send again.
        $response = app(ExceptionHandler::class)->render(Request::create('/api/v1/journal-entries/' . $journal, 'PUT'), $asked);
        $this->assertSame(409, $response->getStatusCode());
        $body = json_decode((string) $response->getContent(), true);
        $this->assertSame(['NeedsConfirmation', $warnings], [$body['type'], $body['warnings']]);
        $this->assertMatchesRegularExpression(self::THROUGH_8_NOV, $body['message']);

        // Every kind that applies confirmed (and whatever else the client sent): the acknowledgement names what applies.
        $ack = $this->act(fn () => $guard->confirm([$entry($journal)], $owner, ['matched', 'closed_period', 'reconciled', 'everything', 7], $user, ' The slip was read wrong '));
        $this->assertSame([['reconciled', 'matched'], 'The slip was read wrong', $user], [$ack->kinds, $ack->reason, $ack->userId]);
        // Nothing to warn about: nothing to confirm, and an acknowledgement of nothing.
        $none = $this->act(fn () => $guard->confirm([$entry($late)], $owner, [], $user));
        $this->assertSame([], $none->kinds);
        $this->assertSame(Acknowledged::DEFAULT_REASON, $this->act(fn () => $guard->confirm([$entry($journal)], $owner, ['matched', 'reconciled'], $user))->reason);

        // Closed books: an owner is asked, and confirms; anyone else is refused in the words the actions use, confirmed or not.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        try {
            $this->act(fn () => $guard->confirm([$entry($late)], $owner, [], $user));
            $this->fail('an edit in closed books went through unconfirmed');
        } catch (NeedsConfirmation $asked) {
            $this->assertSame([['kind' => 'closed_period', 'closed_until' => '2026-11-30']], $asked->warnings);
        }
        $this->assertSame(['closed_period'], $this->act(fn () => $guard->confirm([$entry($late)], $owner, ['closed_period'], $user, 'Dated a day late'))->kinds);
        $this->assertSame(['reconciled', 'matched', 'closed_period'], $kinds($this->act(fn () => $guard->warnings([$entry($journal)]))));
        $keeper = $this->createUser('Bookkeeper', 'bookkeeper-' . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $keeper->getKey(), 'role' => 'bookkeeper']);
        $bookkeeper = Membership::on('owner')->where(['company_id' => $this->c['company'], 'user_id' => $keeper->getKey()])->firstOrFail();
        foreach ([$bookkeeper, null] as $membership) {
            try {
                $this->act(fn () => $guard->confirm([$entry($late)], $membership, ['closed_period'], (string) $keeper->getKey(), 'Dated a day late', null, 'edit journal JV-9'));
                $this->fail('someone who is not an owner or admin edited inside closed books');
            } catch (PeriodLocked $locked) {
                $this->assertSame('Books are closed until 2026-11-30. Only an admin can edit journal JV-9.', $locked->getMessage());
            }
        }
        // The guard decides and changes nothing.
        $this->assertSame(0, $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count());
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $journal)->value('status'));
    }

    public function test_acknowledgements_and_changes_belong_to_their_company_and_are_never_rewritten(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        [$journal] = $this->journal('2026-11-05', '60', 'Cash banked');
        $r = $this->reconcile();
        $posting = app(PostingService::class);
        $same = $this->draft($journal, '60');
        $standing = (string) $this->act(fn () => $posting->replace($journal, $same, $this->c['user'], $this->ack([Acknowledged::RECONCILED])))->entry->getKey();
        $rows = fn () => [DB::table('edit_overrides')->count(), DB::table('reconciliation_changes')->count()];
        $asB = fn (callable $work) => $this->act($work, $b['user'], $b['company']);

        // Company B, as the application: it sees neither row, and cannot edit or reverse the entry.
        $this->assertSame([0, 0], $asB($rows));
        $again = $this->draft($standing, '60');
        foreach ([fn () => $posting->replace($standing, $again, $b['user'], new Acknowledged([Acknowledged::RECONCILED], 'Planted', $b['user'])),
            fn () => $posting->reverse($standing, new DateTimeImmutable('2026-11-05'), $b['user'], false, new Acknowledged([Acknowledged::RECONCILED], 'Planted', $b['user']))] as $attempt) {
            try {
                $asB($attempt);
                $this->fail("company B changed company A's reconciled entry");
            } catch (ModelNotFoundException) {
                // hidden by row-level security
            }
        }
        // Nor write an acknowledgement or a change against it, in its own company or in A's.
        $line = $this->bankLine($standing);
        foreach ([$b['company'], $this->c['company']] as $company) {
            foreach ([
                fn () => DB::table('edit_overrides')->insert(['company_id' => $company, 'journal_entry_id' => $standing, 'kinds' => '{reconciled}', 'reason' => 'Planted', 'user_id' => $b['user']]),
                fn () => DB::table('reconciliation_changes')->insert(['company_id' => $company, 'reconciliation_id' => $r, 'account_id' => $this->c['bank'], 'kind' => 'released',
                    'old_journal_line_id' => $line, 'reason' => 'Planted', 'user_id' => $b['user']]),
            ] as $attempt) {
                try {
                    $asB($attempt);
                    $this->fail("company B wrote against company A's entry or reconciliation");
                } catch (QueryException) {
                    // refused by the database
                }
            }
        }
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $standing)->value('status'));
        $this->assertSame([0, 0], [$this->owner()->table('edit_overrides')->where('company_id', $b['company'])->count(),
            $this->owner()->table('reconciliation_changes')->where('company_id', $b['company'])->count()]);

        // Control: company A reads its own one of each (so the nothing above is isolation), and rewrites or removes neither.
        $this->assertSame([1, 1], $this->act($rows));
        foreach ([fn () => DB::table('edit_overrides')->update(['reason' => 'Rewritten']), fn () => DB::table('edit_overrides')->delete(),
            fn () => DB::table('reconciliation_changes')->update(['reason' => 'Rewritten']), fn () => DB::table('reconciliation_changes')->delete(),
            // A tick does not come off, or move, on its own either.
            fn () => DB::table('reconciliation_lines')->where('journal_line_id', $line)->delete(),
            fn () => DB::table('reconciliation_lines')->where('journal_line_id', $line)->update(['journal_line_id' => $this->c['bank_line']])] as $attempt) {
            try {
                $this->act($attempt);
                $this->fail('the application rewrote history');
            } catch (QueryException) {
                // refused by the database
            }
        }
        $this->assertSame([1, 1, 1], [$this->owner()->table('edit_overrides')->count(), $this->owner()->table('reconciliation_changes')->count(),
            $this->owner()->table('reconciliation_lines')->where('journal_line_id', $line)->count()]);
    }

    // ---------------------------------------------------------------------------------------------------

    /** A cash journal into the bank, posted through the API. @return array{0: string, 1: string} the entry and its bank line */
    private function journal(string $date, string $amount, string $memo): array
    {
        $id = (string) $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => $memo, 'lines' => [
            ['account_id' => $this->c['bank'], 'debit' => $amount], ['account_id' => $this->c['equity'], 'credit' => $amount],
        ]], $this->h)->assertCreated()->json('id');

        return [$id, $this->bankLine($id)];
    }

    private function bankLine(string $entryId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entryId, 'account_id' => $this->c['bank']])->value('id');
    }

    /** A line of the bank's statement, matched to a journal line through the API. */
    private function statementLine(string $date, string $amount, string $journalLineId): string
    {
        $id = (string) Str::uuid();
        $this->owner()->table('bank_transactions')->insert(['id' => $id, 'company_id' => $this->c['company'], 'account_id' => $this->c['bank'],
            'posted_on' => $date, 'description' => 'Cash deposit', 'amount' => $amount, 'source' => 'statement']);
        $this->postJson("/api/v1/statement-lines/{$id}/match", ['journal_line_id' => $journalLineId], $this->h)->assertOk();

        return $id;
    }

    /** Finishes the fixture's reconciliation to 8 Nov with every entry ticked. */
    private function reconcile(): string
    {
        $r = $this->c['reconciliation'];
        $lines = collect($this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('lines'));
        $balance = (string) $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-01-01&to=2026-11-08", $this->h)->assertOk()->json('closing');
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed');

        return $r;
    }

    /** The entry as it would be saved again: the bank against equity for $amount, its kind, source and journal number kept. */
    private function draft(string $entryId, string $amount, ?string $date = null, ?string $memo = null): JournalDraft
    {
        $entry = $this->owner()->table('journal_entries')->where('id', $entryId)->sole();
        $draft = new JournalDraft((string) $entry->company_id, new DateTimeImmutable($date ?? substr((string) $entry->entry_date, 0, 10)), 'ETB', 'ETB', '1',
            $memo ?? $entry->memo, $entry->source_type, $entry->source_id, $entry->reference);

        return $draft->add(JournalLineDraft::debit($this->c['bank'], Money::of($amount, 'ETB')))->add(JournalLineDraft::credit($this->c['equity'], Money::of($amount, 'ETB')));
    }

    /** @param list<string> $kinds */
    private function ack(array $kinds, string $reason = 'The bank slip was read wrong'): Acknowledged
    {
        return new Acknowledged($kinds, $reason, $this->c['user']);
    }

    /** As an action runs it: the application role, in one transaction, inside the company (row-level security applies). */
    private function act(callable $work, ?string $userId = null, ?string $companyId = null): mixed
    {
        app(CurrentCompany::class)->forget();

        return DatabaseTenantContext::run($userId ?? $this->c['user'], $companyId ?? $this->c['company'], fn () => $work());
    }

    /** What the ledger said when it refused; fails when it did not refuse. */
    private function refused(callable $work): string
    {
        try {
            $this->act($work);
        } catch (LedgerException $e) {
            return $e->getMessage();
        }
        $this->fail('the ledger did not refuse');
    }

    /** What the reconciliation clears, summed from its ticks. */
    private function cleared(string $reconciliationId): string
    {
        return (string) $this->owner()->table('reconciliation_lines as rl')->join('journal_lines as jl', 'jl.id', '=', 'rl.journal_line_id')
            ->where('rl.reconciliation_id', $reconciliationId)->selectRaw('coalesce(sum(jl.debit - jl.credit), 0)::numeric(20,2)::text AS total')->value('total');
    }

    /** The completed reconciliation's own row. @return array<string, mixed> */
    private function header(string $reconciliationId): array
    {
        return (array) $this->owner()->table('reconciliations')->where('id', $reconciliationId)->sole();
    }
}
