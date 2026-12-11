<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 5: reconciliation. The fixtures leave a reconciliation of the bank to 8 Nov in progress (ending balance 1.00,
 * so not yet agreed). The bank's entries up to then: the opening cash, a payment received, the advance paid, the fuel
 * expense and the advance given back.
 */
final class ReconciliationTest extends TestCase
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

    private function bookBalanceOn(string $date): string
    {
        return $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-01-01&to={$date}", $this->h)->assertOk()->json('closing');
    }

    public function test_a_statement_is_reconciled_at_a_zero_difference_and_locks_the_period(): void
    {
        $index = $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", $this->h)->assertOk()
            ->assertJsonPath('draft_id', $this->c['reconciliation'])->assertJsonPath('next_opening', '0.00')->assertJsonPath('reconciled_through', null);
        $r = $this->c['reconciliation'];
        $work = $this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->assertJsonPath('status', 'draft');
        $lines = collect($work->json('lines'));
        $this->assertGreaterThanOrEqual(4, $lines->count());
        $this->assertTrue($lines->every(fn ($l) => $l['date'] <= '2026-11-08'));

        // The fuel line on the statement is matched first: it is reconciled with the entry.
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_fuel']}/match", ['journal_line_id' => $this->c['bank_line']], $this->h)->assertOk();

        // Every entry ticked but one: the difference is that entry.
        $balance = $this->bookBalanceOn('2026-11-08');
        $refund = $lines->firstWhere('amount', '10.00');
        $this->assertNotNull($refund);
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance,
            'cleared' => $lines->pluck('journal_line_id')->reject(fn ($id) => $id === $refund['journal_line_id'])->values()->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '10.00')->assertJsonPath('outstanding_total', '10.00');
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('difference');

        $done = $this->putJson("/api/v1/reconciliations/{$r}", ['cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00')->assertJsonPath('book_balance', $balance);
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed')
            ->assertJsonPath('ending', $balance)->assertJsonCount($lines->count(), 'cleared')->assertJsonCount(0, 'outstanding');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $this->c['bank'], 'action' => 'reconciliation_completed'])->count());
        $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", $this->h)->assertOk()
            ->assertJsonPath('reconciled_through', '2026-11-08')->assertJsonPath('next_opening', $balance)->assertJsonPath('draft_id', null)
            ->assertJsonPath('account.kind', 'bank');   // the web app's account tabs
        $this->assertSame('reconciled', $this->owner()->table('bank_transactions')->where('id', $this->c['statement_fuel'])->value('status'));

        // Protected: nothing new on the bank on or before 8 Nov, no undo of its statement match, and no void of what was
        // reconciled until the person confirms it (150: 409 with the warnings, nothing changed).
        $entry = fn (string $date) => $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Late cash', 'lines' => [
            ['account_id' => $this->c['bank'], 'debit' => '5'], ['account_id' => $this->c['equity'], 'credit' => '5']]], $this->h);
        $this->assertStringContainsString('reconciled through 2026-11-08', (string) $entry('2026-11-05')->assertUnprocessable()->json('message'));
        $this->assertStringContainsString('reconcil', (string) $this->postJson("/api/v1/expenses/{$this->c['expense']}/void", ['reason' => 'Entered twice'], $this->h)
            ->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->json('message'));
        $this->assertNotSame('void', $this->owner()->table('documents')->where('id', $this->c['expense'])->value('status'));
        $this->postJson("/api/v1/statement-lines/{$this->c['statement_fuel']}/undo", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('status');
        $entry('2026-11-09')->assertCreated();
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => '2'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('status');

        // The next statement starts from this one and ends after it.
        $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-08', 'ending_balance' => '1'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('statement_date');
        $next = $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-10', 'ending_balance' => $balance], $this->h)
            ->assertCreated()->assertJsonPath('opening_balance', $balance)->assertJsonPath('difference', '0.00');
        $this->assertCount(1, $next->json('lines'), 'only the 9 Nov entry is left to tick');

        // Undo: not while the next one is in progress, never without a reason.
        $this->postJson("/api/v1/reconciliations/{$r}/undo", ['reason' => 'Wrong statement'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->deleteJson("/api/v1/reconciliations/{$next->json('id')}", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->deleteJson("/api/v1/reconciliations/{$next->json('id')}", ['reason' => 'Started too early'], $this->h)->assertOk();
        $this->postJson("/api/v1/reconciliations/{$r}/undo", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson("/api/v1/reconciliations/{$r}/undo", ['reason' => 'The bank sent a corrected statement'], $this->h)->assertOk()
            ->assertJsonPath('status', 'undone')->assertJsonPath('undo_reason', 'The bank sent a corrected statement');
        $this->assertSame('matched', $this->owner()->table('bank_transactions')->where('id', $this->c['statement_fuel'])->value('status'));
        $this->assertSame(0, $this->owner()->table('reconciliation_lines')->where('reconciliation_id', $r)->count());
        $entry('2026-11-05')->assertCreated();   // the period is open again
        $this->assertSame('The bank sent a corrected statement', $this->owner()->table('audit_log')
            ->where(['subject_id' => $this->c['bank'], 'action' => 'reconciliation_undone'])->value('reason'));
    }

    public function test_what_can_be_ticked_and_started(): void
    {
        $r = $this->c['reconciliation'];
        $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-09', 'ending_balance' => '1'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('statement_date');   // one in progress already
        $this->putJson("/api/v1/reconciliations/{$r}", ['statement_date' => '2026-11-05'], $this->h)->assertOk();
        $late = $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['bank']])->where('entry_date', '>', '2026-11-05')->value('id');
        $this->putJson("/api/v1/reconciliations/{$r}", ['cleared' => [$late]], $this->h)->assertUnprocessable()->assertJsonValidationErrors('cleared');
        $rent = $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['rent']])->value('id');
        $this->putJson("/api/v1/reconciliations/{$r}", ['cleared' => [$rent]], $this->h)->assertUnprocessable()->assertJsonValidationErrors('cleared');
        $this->putJson("/api/v1/reconciliations/{$r}", ['statement_date' => '2099-01-01'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('statement_date');

        $undeposited = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'undeposited_funds'])->value('id');
        $this->postJson("/api/v1/bank-accounts/{$undeposited}/reconciliations", ['statement_date' => '2026-11-09', 'ending_balance' => '1'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('statement_date');
    }

    /** Tick every entry the fixtures' reconciliation offers and finish it at the balance in the books. */
    private function finish(string $reconciliation, array $h, string $bank): string
    {
        $balance = $this->getJson("/api/v1/bank-accounts/{$bank}/register?from=2026-01-01&to=2026-11-08", $h)->assertOk()->json('closing');
        $lines = collect($this->getJson("/api/v1/reconciliations/{$reconciliation}", $h)->assertOk()->json('lines'));
        $this->putJson("/api/v1/reconciliations/{$reconciliation}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $h)
            ->assertOk()->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$reconciliation}/complete", [], $h)->assertOk()->assertJsonPath('status', 'completed');

        return $balance;
    }

    public function test_every_accounts_reconciliations_are_listed_newest_first_and_filtered(): void
    {
        $r = $this->c['reconciliation'];
        // In progress: listed with its account, no report totals yet, nobody has completed it.
        $this->getJson('/api/v1/reconciliations', $this->h)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $r)->assertJsonPath('data.0.status', 'draft')->assertJsonPath('data.0.statement_date', '2026-11-08')
            ->assertJsonPath('data.0.account.id', $this->c['bank'])->assertJsonPath('data.0.opening_balance', '0.00')->assertJsonPath('data.0.ending_balance', '1.00')
            ->assertJsonPath('data.0.cleared_in', null)->assertJsonPath('data.0.outstanding_total', null)->assertJsonPath('data.0.completed_by', null)
            ->assertJsonPath('page', 1)->assertJsonPath('more', false)->assertJsonPath('can.reconcile', true);
        $bankRow = fn () => collect($this->getJson('/api/v1/bank-accounts', $this->h)->assertOk()->json('data'))->firstWhere('id', $this->c['bank']);
        $this->assertNull($bankRow()['reconciled_through']);
        $this->assertNull($bankRow()['last_reconciliation_id']);

        // Finished: the totals of its saved report, as text with two decimals, and who completed it.
        $balance = $this->finish($r, $this->h, $this->c['bank']);
        $row = $this->getJson('/api/v1/reconciliations', $this->h)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.status', 'completed')->assertJsonPath('data.0.ending_balance', $balance)->assertJsonPath('data.0.book_balance', $balance)
            ->assertJsonPath('data.0.outstanding_total', '0.00')->assertJsonPath('data.0.completed_by', 'Abyssinia Coffee')
            ->assertJsonPath('data.0.account.currency', 'ETB')->json('data.0');
        $this->assertMatchesRegularExpression('/^\d+\.\d{2}$/', $row['cleared_in']);
        $this->assertMatchesRegularExpression('/^\d+\.\d{2}$/', $row['cleared_out']);
        $this->assertNotNull($row['completed_at']);
        $this->assertArrayNotHasKey('report', $row);
        $this->assertArrayNotHasKey('company_id', $row);
        $this->assertSame('2026-11-08', $bankRow()['reconciled_through']);
        $this->assertSame($r, $bankRow()['last_reconciliation_id']);

        // Filters: status (a fixed list), account (the company's own), statement date.
        $count = fn (string $query, int $n) => $this->getJson("/api/v1/reconciliations?{$query}", $this->h)->assertOk()->assertJsonCount($n, 'data');
        $count('status=completed', 1);
        $count('status=draft', 0);
        $count('status=undone', 0);
        $count("bank_account_id={$this->c['bank']}", 1);
        $count("bank_account_id={$this->c['rent']}", 0);   // an account of the company that is never reconciled
        $count('from=2026-11-08&to=2026-11-08', 1);
        $count('from=2026-11-09', 0);
        $count('to=2026-11-07', 0);
        $this->getJson('/api/v1/reconciliations?page=2', $this->h)->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('page', 2)->assertJsonPath('more', false);
        foreach (['status=anything', 'bank_account_id=1', "status=completed'--", 'from=08/11/2026', 'page=0'] as $bad) {
            $this->getJson("/api/v1/reconciliations?{$bad}", $this->h)->assertUnprocessable();
        }

        // Undone: still listed, with the reason.
        $this->postJson("/api/v1/reconciliations/{$r}/undo", ['reason' => 'Wrong statement'], $this->h)->assertOk();
        $this->getJson('/api/v1/reconciliations?status=undone', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.undo_reason', 'Wrong statement');
        $this->assertNull($bankRow()['reconciled_through']);
    }

    public function test_the_list_is_one_companys_and_asks_for_banking_view(): void
    {
        $owner = $this->lastUser;
        $this->finish($this->c['reconciliation'], $this->h, $this->c['bank']);
        $other = $this->companyWithRecords('other@example.test', 'Other Trading');
        $otherH = ['X-Company-Id' => $other['company']];
        $this->finish($other['reconciliation'], $otherH, $other['bank']);

        // Each company lists its own, and only its own.
        $this->getJson('/api/v1/reconciliations', $otherH)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $other['reconciliation'])
            ->assertJsonPath('data.0.account.id', $other['bank']);
        $this->actingAs($owner, 'sanctum');
        $mine = $this->getJson('/api/v1/reconciliations', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->c['reconciliation']);
        $this->assertStringNotContainsString($other['reconciliation'], (string) $mine->getContent());
        $this->assertStringNotContainsString($other['bank'], (string) $mine->getContent());
        // Another company's account as the filter is not found: no rows, not theirs and not everyone's.
        $this->getJson("/api/v1/reconciliations?bank_account_id={$other['bank']}", $this->h)->assertNotFound();
        // Another company's header is refused.
        $this->getJson('/api/v1/reconciliations', $otherH)->assertForbidden();
        $banks = $this->getJson('/api/v1/bank-accounts', $this->h)->assertOk();
        $this->assertStringNotContainsString($other['reconciliation'], (string) $banks->getContent());

        // A member whose role lacks banking.view is refused; a viewer reads the list and cannot reconcile.
        $member = function (string $role, string $email) {
            $user = $this->createUser(ucfirst($role), $email);
            $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);
            $this->actingAs($user, 'sanctum');
        };
        $member('sales', 'nobank@example.test');
        $this->getJson('/api/v1/reconciliations', $this->h)->assertForbidden();
        $member('viewer', 'viewer@example.test');
        $this->getJson('/api/v1/reconciliations', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('can.reconcile', false);
    }

    public function test_viewers_read_reconciliations_and_cannot_reconcile(): void
    {
        $user = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => 'viewer']);
        $this->actingAs($user, 'sanctum');
        $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", $this->h)->assertOk()->assertJsonPath('can.reconcile', false);
        $this->getJson("/api/v1/reconciliations/{$this->c['reconciliation']}", $this->h)->assertOk();
        $this->postJson("/api/v1/reconciliations/{$this->c['reconciliation']}/complete", [], $this->h)->assertForbidden();
    }
}
