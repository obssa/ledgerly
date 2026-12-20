<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** The trial balance: which accounts it lists, sub-accounts under their parent, and a parent's ledger with its sub-accounts. */
final class TrialBalanceTest extends TestCase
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

    public function test_rows_choose_the_accounts_and_a_listed_sub_account_brings_its_parent(): void
    {
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6970', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $child = $this->postJson('/api/v1/accounts', ['code' => '6971', 'name' => 'Printing', 'type' => 'expense', 'parent_id' => $parent], $this->h)->assertCreated()->json('id');
        $tb = fn (string $rows = '') => collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-12-31'.($rows ? "&rows={$rows}" : ''), $this->h)->assertOk()->json('data'))->keyBy('account_id');

        // Nothing posted to either: listed only when every account is asked for, at nil, the sub-account under its parent.
        $this->assertFalse($tb()->has($parent), 'the default lists the accounts with a balance');
        $this->assertFalse($tb('non_zero')->has($child));
        $this->assertFalse($tb('active')->has($child), 'no posting yet');
        $all = $tb('all');
        $this->assertSame(['0.00', '0.00', false], [$all[$child]['debit'], $all[$child]['credit'], $all[$child]['has_activity']]);
        $this->assertSame($parent, $all[$child]['parent_id']);
        $this->assertNull($all[$parent]['parent_id']);
        $this->assertTrue($all->has($this->c['bank']) && $all->has($this->c['sales']));

        // Printing bought: the sub-account has a balance, and its parent is listed to head it (at nil of its own).
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Printing', 'lines' => [
            ['account_id' => $child, 'debit' => '40'], ['account_id' => $this->c['bank'], 'credit' => '40']]], $this->h)->assertCreated();
        $rows = $tb();
        $this->assertSame(['40.00', '0.00', true], [$rows[$child]['debit'], $rows[$child]['credit'], $rows[$child]['has_activity']]);
        $this->assertSame(['0.00', '0.00', $parent], [$rows[$parent]['debit'], $rows[$parent]['credit'], $rows[$child]['parent_id']]);
        $this->assertTrue($tb('active')->has($child));
        $sum = fn ($c, string $k) => number_format($c->sum(fn ($r) => (float) $r[$k]), 2, '.', '');
        $this->assertSame($sum($rows, 'debit'), $sum($rows, 'credit'), 'the listed rows still balance');
        $this->assertSame($sum($rows, 'debit'), $sum($tb('all'), 'debit'), 'nil rows add nothing');

        // A date before the posting: the sub-account had nothing then.
        $this->assertFalse(collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-19', $this->h)->assertOk()->json('data'))->contains('account_id', $child));

        $this->getJson('/api/v1/reports/trial-balance?as_of=2026-12-31&rows=everything', $this->h)->assertStatus(422)->assertJsonValidationErrors('rows');
    }

    public function test_a_parent_ledger_with_its_sub_accounts(): void
    {
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6970', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $child = $this->postJson('/api/v1/accounts', ['code' => '6971', 'name' => 'Printing', 'type' => 'expense', 'parent_id' => $parent], $this->h)->assertCreated()->json('id');
        $grandchild = $this->postJson('/api/v1/accounts', ['code' => '6972', 'name' => 'Toner', 'type' => 'expense', 'parent_id' => $child], $this->h)->assertCreated()->json('id');
        foreach ([[$parent, '5'], [$child, '40'], [$grandchild, '12']] as [$account, $amount]) {
            $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Office', 'lines' => [
                ['account_id' => $account, 'debit' => $amount], ['account_id' => $this->c['bank'], 'credit' => $amount]]], $this->h)->assertCreated();
        }

        $own = $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}", $this->h)->assertOk();
        $this->assertSame(['6970'], collect($own->json('accounts'))->pluck('code')->all());
        $subs = $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=1", $this->h)->assertOk();
        $this->assertSame(['6970', '6971', '6972'], collect($subs->json('accounts'))->pluck('code')->all());
        $this->assertSame('57.00', number_format(collect($subs->json('accounts'))->sum(fn ($a) => (float) $a['closing']), 2, '.', ''));
        // From the sub-account: it and its own sub-account, never its parent.
        $this->assertSame(['6971', '6972'], collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$child}&subs=1", $this->h)
            ->assertOk()->json('accounts'))->pluck('code')->all());
        $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=yes", $this->h)->assertStatus(422);
    }

    public function test_a_period_gives_the_balance_brought_forward_the_debits_the_credits_and_the_balance_at_the_end(): void
    {
        $store = $this->postJson('/api/v1/accounts', ['code' => '6980', 'name' => 'Storage', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $journal = fn (string $date, string $debit, string $credit, string $amount) => $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Storage',
            'lines' => [['account_id' => $debit, 'debit' => $amount], ['account_id' => $credit, 'credit' => $amount]]], $this->h)->assertCreated()->json('id');
        $journal('2026-10-10', $store, $this->c['bank'], '100');   // before the period
        $paid = $journal('2026-11-05', $store, $this->c['bank'], '60');
        $journal('2026-11-20', $this->c['bank'], $store, '15');    // part given back
        $journal('2026-12-02', $store, $this->c['bank'], '30');    // after the period

        $period = fn (string $more = '') => $this->getJson('/api/v1/reports/trial-balance?from=2026-11-01&to=2026-11-30' . $more, $this->h)->assertOk()
            ->assertJsonPath('from', '2026-11-01')->assertJsonPath('to', '2026-11-30');
        $figures = fn (array $r) => [$r['opening_debit'], $r['opening_credit'], $r['period_debit'], $r['period_credit'], $r['debit'], $r['credit']];
        $rows = collect($period()->json('data'))->keyBy('account_id');
        $this->assertSame(['100.00', '0.00', '60.00', '15.00', '145.00', '0.00'], $figures($rows[$store]));

        // The same account in the general ledger of the same period, figure for figure.
        $gl = $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$store}", $this->h)->assertOk()->json('accounts.0');
        $this->assertSame(['100.00', '60.00', '15.00', '145.00'], [$gl['opening'], $gl['debits'], $gl['credits'], $gl['closing']]);

        // Every pair of columns balances, and the period's debits and credits are the whole ledger's for the period.
        $sum = fn ($c, string $k) => number_format($c->sum(fn ($r) => (float) $r[$k]), 2, '.', '');
        $this->assertSame($sum($rows, 'opening_debit'), $sum($rows, 'opening_credit'));
        $this->assertSame($sum($rows, 'period_debit'), $sum($rows, 'period_credit'));
        $this->assertSame($sum($rows, 'debit'), $sum($rows, 'credit'));
        $all = $this->getJson('/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30', $this->h)->assertOk()->json('totals');
        $this->assertSame([$all['debits'], $all['credits']], [$sum($rows, 'period_debit'), $sum($rows, 'period_credit')]);

        // The balance at the end is the trial balance at that date, account by account.
        $atEnd = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-30', $this->h)->assertOk()->json('data'))->keyBy('account_id');
        foreach ($rows as $id => $r) {
            $this->assertSame([$atEnd[$id]['debit'] ?? '0.00', $atEnd[$id]['credit'] ?? '0.00'], [$r['debit'], $r['credit']], $r['code']);
        }
        $this->assertArrayNotHasKey('period_debit', $atEnd[$store], 'at a date there is no period');

        // An edited entry counts once: the entry it replaced and the entry that cancels it are left out of the debits and credits.
        $this->putJson("/api/v1/journal-entries/{$paid}", ['date' => '2026-11-05', 'memo' => 'Storage, corrected', 'reason' => 'The invoice said 70',
            'lines' => [['account_id' => $store, 'debit' => '70'], ['account_id' => $this->c['bank'], 'credit' => '70']]], $this->h)->assertOk();
        $rows = collect($period()->json('data'))->keyBy('account_id');
        $this->assertSame(['100.00', '0.00', '70.00', '15.00', '155.00', '0.00'], $figures($rows[$store]));
        $this->assertSame($sum($rows, 'period_debit'), $sum($rows, 'period_credit'));

        // Rows: an account with nothing at either end but postings in the period is listed; one with nothing at all only under "all".
        $through = $this->postJson('/api/v1/accounts', ['code' => '6981', 'name' => 'Passed on', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $idle = $this->postJson('/api/v1/accounts', ['code' => '6982', 'name' => 'Never used', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $journal('2026-11-10', $through, $this->c['bank'], '25');
        $journal('2026-11-11', $this->c['bank'], $through, '25');
        $listed = collect($period()->json('data'))->keyBy('account_id');
        $this->assertSame(['0.00', '0.00', '25.00', '25.00', '0.00', '0.00'], $figures($listed[$through]));
        $this->assertFalse($listed->has($idle));
        $this->assertTrue(collect($period('&rows=all')->json('data'))->contains('account_id', $idle));

        // One location only: the lines that carry it, as at a date.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Storage at head office', 'lines' => [
            ['account_id' => $store, 'debit' => '8', 'location_id' => $this->c['dimension']], ['account_id' => $this->c['bank'], 'credit' => '8', 'location_id' => $this->c['dimension']]]], $this->h)->assertCreated();
        $here = collect($period("&location_id={$this->c['dimension']}")->json('data'))->keyBy('account_id');
        $this->assertSame(['0.00', '0.00', '8.00', '0.00', '8.00', '0.00'], $figures($here[$store]));

        // A date or a period, never both; a period has both its days, in order.
        $this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-30&from=2026-11-01&to=2026-11-30', $this->h)->assertStatus(422);
        $this->getJson('/api/v1/reports/trial-balance?from=2026-11-01', $this->h)->assertStatus(422)->assertJsonValidationErrors('to');
        $this->getJson('/api/v1/reports/trial-balance?from=2026-11-30&to=2026-11-01', $this->h)->assertStatus(422)->assertJsonValidationErrors('to');
        $this->getJson('/api/v1/reports/trial-balance', $this->h)->assertStatus(422)->assertJsonValidationErrors('as_of');
    }

    public function test_another_company_reads_neither_the_rows_nor_a_parent_ledger(): void
    {
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6970', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $h = ['X-Company-Id' => $other['company']];

        $rows = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-12-31&rows=all', $h)->assertOk()->json('data'));
        $this->assertFalse($rows->contains('account_id', $parent), 'one company never lists another\'s accounts');
        $this->assertFalse($rows->contains('account_id', $this->c['bank']));
        $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=1", $h)
            ->assertStatus(422)->assertJsonValidationErrors('account_id');

        // For a period too: its own accounts and its own figures, and never the first company's location.
        $period = collect($this->getJson('/api/v1/reports/trial-balance?from=2026-11-01&to=2026-11-30&rows=all', $h)->assertOk()->json('data'));
        $this->assertFalse($period->contains('account_id', $parent));
        $this->assertFalse($period->contains('account_id', $this->c['bank']));
        $this->assertTrue($period->contains('account_id', $other['bank']), 'its own bank account is there');
        $this->getJson("/api/v1/reports/trial-balance?from=2026-11-01&to=2026-11-30&location_id={$this->c['dimension']}", $h)
            ->assertStatus(422)->assertJsonValidationErrors('location_id');
    }
}
