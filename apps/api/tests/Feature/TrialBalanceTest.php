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
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6900', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $child = $this->postJson('/api/v1/accounts', ['code' => '6910', 'name' => 'Printing', 'type' => 'expense', 'parent_id' => $parent], $this->h)->assertCreated()->json('id');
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
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6900', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $child = $this->postJson('/api/v1/accounts', ['code' => '6910', 'name' => 'Printing', 'type' => 'expense', 'parent_id' => $parent], $this->h)->assertCreated()->json('id');
        $grandchild = $this->postJson('/api/v1/accounts', ['code' => '6911', 'name' => 'Toner', 'type' => 'expense', 'parent_id' => $child], $this->h)->assertCreated()->json('id');
        foreach ([[$parent, '5'], [$child, '40'], [$grandchild, '12']] as [$account, $amount]) {
            $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Office', 'lines' => [
                ['account_id' => $account, 'debit' => $amount], ['account_id' => $this->c['bank'], 'credit' => $amount]]], $this->h)->assertCreated();
        }

        $own = $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}", $this->h)->assertOk();
        $this->assertSame(['6900'], collect($own->json('accounts'))->pluck('code')->all());
        $subs = $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=1", $this->h)->assertOk();
        $this->assertSame(['6900', '6910', '6911'], collect($subs->json('accounts'))->pluck('code')->all());
        $this->assertSame('57.00', number_format(collect($subs->json('accounts'))->sum(fn ($a) => (float) $a['closing']), 2, '.', ''));
        // From the sub-account: it and its own sub-account, never its parent.
        $this->assertSame(['6910', '6911'], collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$child}&subs=1", $this->h)
            ->assertOk()->json('accounts'))->pluck('code')->all());
        $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=yes", $this->h)->assertStatus(422);
    }

    public function test_another_company_reads_neither_the_rows_nor_a_parent_ledger(): void
    {
        $parent = $this->postJson('/api/v1/accounts', ['code' => '6900', 'name' => 'Office costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $h = ['X-Company-Id' => $other['company']];

        $rows = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-12-31&rows=all', $h)->assertOk()->json('data'));
        $this->assertFalse($rows->contains('account_id', $parent), 'one company never lists another\'s accounts');
        $this->assertFalse($rows->contains('account_id', $this->c['bank']));
        $this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$parent}&subs=1", $h)
            ->assertStatus(422)->assertJsonValidationErrors('account_id');
    }
}
