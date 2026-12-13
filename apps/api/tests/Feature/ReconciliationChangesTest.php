<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Schema 150, step 4: what confirmed changes did to a completed reconciliation is shown with it. Its report lists each
 * change (carried: the bank side stayed as it was; released: the tick came off) with the old and new amount, the
 * difference, who, when and why; the lists carry a mark with the net difference; the next reconciliation lists the
 * lines that came off until they are ticked again; and a report lists the changes across accounts. Another company's
 * member finds none of it.
 */
final class ReconciliationChangesTest extends TestCase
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

    public function test_a_changed_reconciliation_shows_its_changes_and_the_next_one_lists_what_came_off(): void
    {
        // Two journals into the bank, reconciled to 8 Nov with everything ticked.
        [$first, $firstLine] = $this->journal('2026-11-05', '60', 'Cash banked');
        [$second, $secondLine] = $this->journal('2026-11-06', '40', 'More cash banked');
        $r = $this->reconcile();
        $this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->assertJsonPath('changes', [])->assertJsonPath('changed', null);
        $yes = ['acknowledge' => ['reconciled']];
        $edit = fn (string $amount) => ['date' => '2026-11-05', 'memo' => 'Cash banked, slip 114', 'reason' => 'The slip says so', ...$yes,
            'lines' => [['account_id' => $this->c['bank'], 'debit' => $amount], ['account_id' => $this->c['equity'], 'credit' => $amount]]];

        // Carried (the bank side as it was), then released (65.00 now), then the other one reversed (released, nothing in its place).
        $edited = (string) $this->putJson("/api/v1/journal-entries/{$first}", $edit('60'), $this->h)->assertOk()->json('id');
        $again = (string) $this->putJson("/api/v1/journal-entries/{$edited}", $edit('65'), $this->h)->assertOk()->json('id');
        $this->postJson("/api/v1/journal-entries/{$second}/reverse", ['date' => '2026-11-10', 'reason' => 'Banked once only', ...$yes], $this->h)->assertCreated();

        // The report: every change, oldest first, linked to the transaction as it stands; the saved figures unchanged.
        $report = $this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()
            ->assertJsonPath('changed', ['count' => 3, 'released' => 2, 'difference' => '-35.00'])
            ->assertJsonCount(3, 'changes')
            ->assertJsonPath('changes.0.kind', 'carried')->assertJsonPath('changes.0.old.amount', '60.00')->assertJsonPath('changes.0.new.amount', '60.00')
            ->assertJsonPath('changes.0.difference', '0.00')->assertJsonPath('changes.0.reason', 'The slip says so')
            ->assertJsonPath('changes.1.kind', 'released')->assertJsonPath('changes.1.new.amount', '65.00')->assertJsonPath('changes.1.difference', '5.00')
            ->assertJsonPath('changes.1.entry_id', $again)->assertJsonPath('changes.1.memo', 'Cash banked, slip 114')
            ->assertJsonPath('changes.2.kind', 'released')->assertJsonPath('changes.2.old.amount', '40.00')->assertJsonPath('changes.2.new', null)
            ->assertJsonPath('changes.2.difference', '-40.00')->assertJsonPath('changes.2.entry_id', $second)->assertJsonPath('changes.2.reason', 'Banked once only')
            ->assertJsonPath('changes.2.account.id', $this->c['bank'])->assertJsonPath('changes.2.reconciliation.statement_date', '2026-11-08');
        $this->assertNotNull($report->json('changes.2.by'));
        $this->assertNotNull($report->json('changes.2.at'));
        $this->assertSame('manual', $report->json('changes.1.source.type'));

        // The lists carry the mark; the account's page lists the two lines that came off.
        $row = collect($this->getJson('/api/v1/reconciliations', $this->h)->assertOk()->json('data'))->firstWhere('id', $r);
        $this->assertSame(['count' => 3, 'released' => 2, 'difference' => '-35.00'], $row['changed']);
        $account = $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", $this->h)->assertOk()
            ->assertJsonPath('data.0.changed.difference', '-35.00')->assertJsonCount(2, 'came_off');
        $this->assertEqualsCanonicalizing([$this->bankLine($again), $secondLine],
            array_map(fn ($c) => $c['new']['journal_line_id'] ?? $c['old']['journal_line_id'], $account->json('came_off')));

        // The next reconciliation says so, and flags those lines; once they are ticked in it and it is completed, nothing is left.
        $next = $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", ['statement_date' => '2026-11-12', 'ending_balance' => '0'], $this->h)
            ->assertCreated()->assertJsonCount(2, 'came_off');
        $flagged = collect($next->json('lines'))->where('came_off', true)->pluck('journal_line_id')->all();
        $this->assertEqualsCanonicalizing([$this->bankLine($again), $secondLine], $flagged);
        $all = collect($next->json('lines'))->pluck('journal_line_id')->all();
        $balance = (string) $this->putJson("/api/v1/reconciliations/{$next->json('id')}", ['cleared' => $all], $this->h)->assertOk()->json('cleared_balance');
        $this->putJson("/api/v1/reconciliations/{$next->json('id')}", ['ending_balance' => $balance], $this->h)->assertOk()->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$next->json('id')}/complete", [], $this->h)->assertOk();
        $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/reconciliations", $this->h)->assertOk()->assertJsonPath('came_off', [])
            ->assertJsonPath('data.0.changed', null)->assertJsonPath('data.1.changed.count', 3);

        // Across accounts: newest first, with the net difference of all of them; narrowed by kind and by day.
        $this->getJson('/api/v1/reconciliation-changes', $this->h)->assertOk()->assertJsonCount(3, 'data')->assertJsonPath('difference', '-35.00')
            ->assertJsonPath('data.0.entry_id', $second)->assertJsonPath('more', false);
        $this->getJson('/api/v1/reconciliation-changes?kind=carried', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('difference', '0.00');
        $this->getJson("/api/v1/reconciliation-changes?bank_account_id={$this->c['bank']}&from=2020-01-01&to=2020-01-31", $this->h)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/reconciliation-changes?kind=moved', $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->getJson('/api/v1/reconciliation-changes?from=2026-12-02&to=2026-12-01', $this->h)->assertUnprocessable()->assertJsonValidationErrors('to');
    }

    public function test_another_company_finds_none_of_the_changes(): void
    {
        [$first] = $this->journal('2026-11-05', '60', 'Cash banked');
        $r = $this->reconcile();
        $this->postJson("/api/v1/journal-entries/{$first}/reverse", ['date' => '2026-11-10', 'reason' => 'Not banked', 'acknowledge' => ['reconciled']], $this->h)->assertCreated();
        $this->getJson('/api/v1/reconciliation-changes', $this->h)->assertOk()->assertJsonCount(1, 'data');

        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        // In their own company: none of these, and this company's account and reconciliation are not found.
        $this->getJson('/api/v1/reconciliation-changes', $hb)->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('difference', '0.00');
        $this->getJson("/api/v1/reconciliation-changes?bank_account_id={$this->c['bank']}", $hb)->assertNotFound();
        $this->getJson("/api/v1/reconciliations/{$r}", $hb)->assertNotFound();
        $this->assertSame([], $this->getJson("/api/v1/bank-accounts/{$b['bank']}/reconciliations", $hb)->assertOk()->json('came_off'));
        // In this company, where they are no member: nothing.
        $this->getJson('/api/v1/reconciliation-changes', $this->h)->assertForbidden();
    }

    /** @return array{0: string, 1: string} the entry and its bank line */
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
