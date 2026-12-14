<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Schema 150 for the bank statement (step 3): a categorised line is undone even once it is reconciled or its day is in
 * closed books, after the person confirms what that touches. Without `acknowledge` the answer is 409 NeedsConfirmation
 * and nothing changes; with it the line's entry is reversed on its own date, the reconciliation keeps a record of the
 * line that came off it, and closed books are opened for the undo and closed again (owner or admin only). A reconciled
 * line matched to a transaction entered elsewhere stays: that transaction is what changes.
 */
final class ConfirmedStatementUndoTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    private User $ownerUser;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->ownerUser = $this->lastUser;
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_a_categorised_line_is_undone_once_confirmed_even_when_it_is_reconciled(): void
    {
        $sms = $this->c['statement_line'];
        // Not reconciled: undone at once, as before (its own match is what the undo takes back, so nothing is asked).
        $this->categorise();
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Wrong account'], $this->h)->assertOk()->assertJsonPath('status', 'imported');

        // Categorised again, the fuel line matched to the expense entered for it, then the bank reconciled to 8 Nov with
        // everything ticked.
        $entry = $this->categorise();
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_fuel']}/match", ['journal_line_id' => $this->c['bank_line']], $this->h)->assertOk();
        $line = $this->bankLine($entry);
        $r = $this->reconcile();
        $this->assertSame('reconciled', $this->line($sms)->status);

        // Asked first: the reconciliation and the statement match, and nothing changes.
        $asked = $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Bank refunded the charge'], $this->h)
            ->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->json('warnings');
        $this->assertEqualsCanonicalizing(['reconciled', 'matched'], array_column($asked, 'kind'));
        $this->assertSame(['reconciled', 'posted'], [$this->line($sms)->status, $this->entryStatus($entry)]);
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Bank refunded the charge', 'acknowledge' => ['reconciled']], $this->h)
            ->assertStatus(409);

        // Confirmed: the entry is reversed on its own date, the tick comes off on record, the line is back to review.
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Bank refunded the charge', 'acknowledge' => ['reconciled', 'matched']], $this->h)
            ->assertOk()->assertJsonPath('status', 'imported');
        $this->assertSame(['imported', null, 'reversed'], [$this->line($sms)->status, $this->line($sms)->journal_line_id, $this->entryStatus($entry)]);
        $change = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $line])->sole();
        $this->assertSame(['released', '-2.50', 'Bank refunded the charge'], [$change->kind, (string) $change->old_amount, $change->reason]);
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->where('journal_line_id', $line)->count());
        $reversal = $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'reversal', 'source_id' => $entry])->sole();
        $this->assertSame('2026-11-07', substr((string) $reversal->entry_date, 0, 10));
        $this->assertEqualsCanonicalizing(['reconciled', 'matched'], $this->reopenedAudit($sms)['acknowledged']);

        // The fuel line, matched to an expense entered elsewhere and reconciled, stays: that expense is what changes.
        $this->assertSame('reconciled', $this->line($this->c['statement_fuel'])->status);
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_fuel']}/undo", ['acknowledge' => ['reconciled', 'matched']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->assertSame('reconciled', $this->line($this->c['statement_fuel'])->status);
    }

    public function test_in_closed_books_only_an_owner_or_admin_undoes_it_and_the_books_close_again(): void
    {
        $sms = $this->c['statement_line'];
        $entry = $this->categorise();
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);

        // A bookkeeper reviews statements but does not reopen closed books, confirmed or not.
        $keeper = $this->createUser('Book Keeper', 'keeper@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $keeper->getKey(), 'role' => 'bookkeeper']);
        $this->as($keeper)->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Wrong account', 'acknowledge' => ['closed_period']], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');

        // The owner is asked first, then the entry is reversed on its own date inside the closed days.
        $this->as($this->ownerUser)->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Wrong account'], $this->h)
            ->assertStatus(409)->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-11-30');
        $this->assertSame(['categorised', 'posted'], [$this->line($sms)->status, $this->entryStatus($entry)]);
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['reason' => 'Wrong account', 'acknowledge' => ['closed_period']], $this->h)
            ->assertOk()->assertJsonPath('status', 'imported');
        $this->assertSame('reversed', $this->entryStatus($entry));
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'period_reopened'])->count());
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'period_relocked'])->count());
        $this->assertSame(['closed_period'], $this->reopenedAudit($sms)['acknowledged']);
    }

    public function test_a_confirmation_reaches_no_line_of_another_company(): void
    {
        $sms = $this->c['statement_line'];
        $entry = $this->categorise();
        $this->reconcile();
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->as($this->lastUser);
        $hb = ['X-Company-Id' => $b['company']];
        // In their own company this company's line is not found; in this company, where they are no member, nothing at all.
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['acknowledge' => ['reconciled', 'matched']], $hb)->assertNotFound();
        $this->postJson("/api/v1/statement-lines/{$sms}/undo", ['acknowledge' => ['reconciled', 'matched']], $this->h)->assertForbidden();
        $this->assertSame(['reconciled', 'posted', 0], [$this->line($sms)->status, $this->entryStatus($entry),
            $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count()]);
        // Their own line is theirs to categorise and undo.
        $theirs = $b['statement_line'];
        $this->postJson("/api/v1/statement-lines/{$theirs}/categorise", ['account_id' => $b['rent'], 'memo' => 'SMS alerts'], $hb)->assertOk();
        $this->postJson("/api/v1/statement-lines/{$theirs}/undo", [], $hb)->assertOk()->assertJsonPath('status', 'imported');
    }

    /** Categorises the fixture's 2.50 SMS charge of 7 Nov; the entry it posts. */
    private function categorise(): string
    {
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_line']}/categorise", ['account_id' => $this->c['rent'], 'memo' => 'SMS alerts'], $this->h)
            ->assertOk()->assertJsonPath('status', 'categorised');

        return (string) $this->owner()->table('journal_lines')->where('id', $this->line($this->c['statement_line'])->journal_line_id)->value('journal_entry_id');
    }

    private function line(string $id): object
    {
        return $this->owner()->table('bank_transactions')->where('id', $id)->first(['status', 'journal_line_id']);
    }

    private function entryStatus(string $id): string
    {
        return (string) $this->owner()->table('journal_entries')->where('id', $id)->value('status');
    }

    /** @return array<string, mixed> the `after` of the line's latest "back to review" record */
    private function reopenedAudit(string $line): array
    {
        return json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $line, 'action' => 'statement_line_reopened'])
            ->orderByDesc('id')->value('after'), true);
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }

    private function bankLine(string $entryId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entryId, 'account_id' => $this->c['bank']])->value('id');
    }

    /** Finishes the fixture's reconciliation of the bank to 8 Nov with every entry ticked. */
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
}
