<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** The balance sheet: its groups in the standard order, which accounts it lists, and sub-accounts with their parent. */
final class BalanceSheetTest extends TestCase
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

    private function key(string $systemKey): ?string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $systemKey])->value('id');
    }

    public function test_the_groups_come_in_the_standard_order(): void
    {
        $bs = $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31', $this->h)->assertOk();
        $layout = $bs->json('layout');
        $this->assertSame(['assets', 'liabilities', 'equity'], array_column($layout, 'key'));
        $this->assertSame(['current_assets', 'fixed_assets', 'other_assets'], array_column($layout[0]['children'], 'key'));
        $this->assertSame(['bank_and_cash', 'accounts_receivable', 'other_current_assets'], array_column($layout[0]['children'][0]['children'], 'key'));
        $this->assertSame(['current_liabilities', 'long_term_liabilities'], array_column($layout[1]['children'], 'key'));
        $this->assertSame(['accounts_payable', 'other_current_liabilities'], array_column($layout[1]['children'][0]['children'], 'key'));
        $this->assertSame([], $layout[2]['children']);
        $bs->assertJsonPath('equation.balanced', true);
    }

    public function test_each_account_is_in_its_group_and_every_account_is_listed_when_asked(): void
    {
        $loan = $this->postJson('/api/v1/accounts', ['code' => '2510', 'name' => 'Bank loan', 'type' => 'liability', 'kind' => 'loan'], $this->h)->assertCreated()->json('id');
        $deposit = $this->postJson('/api/v1/accounts', ['code' => '1610', 'name' => 'Rent deposit', 'type' => 'asset', 'kind' => 'deposit'], $this->h)->assertCreated()->json('id');
        $all = collect($this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31&rows=all', $this->h)->assertOk()->json('accounts'))->keyBy('account_id');

        $expect = [
            $this->c['bank'] => 'bank_and_cash', $this->key('accounts_receivable') => 'accounts_receivable',
            $this->key('accounts_payable') => 'accounts_payable', $this->key('vat_payable') => 'other_current_liabilities',
            $this->key('retained_earnings') => 'equity', $loan => 'long_term_liabilities', $deposit => 'other_assets',
        ];
        foreach (['doubtful_debts_allowance' => 'accounts_receivable', 'inventory' => 'other_current_assets'] as $systemKey => $group) {
            if ($id = $this->key($systemKey)) {
                $expect[$id] = $group;
            }
        }
        foreach ($expect as $id => $group) {
            $this->assertSame($group, $all[$id]['group'] ?? null, "account {$id} goes in {$group}");
        }
        // Nil accounts are listed when every account is asked for, never income or expenses.
        $this->assertSame(['0.00', false], [$all[$loan]['amount'], $all[$loan]['has_activity']]);
        $this->assertSame([], $all->whereIn('type', ['income', 'expense'])->all());

        // The default lists the accounts with a balance, as `sections` does.
        $rows = collect($this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31', $this->h)->assertOk()->json('accounts'));
        $this->assertFalse($rows->contains('account_id', $loan));
        $this->assertTrue($rows->contains('account_id', $this->c['bank']));
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31&rows=some', $this->h)->assertStatus(422)->assertJsonValidationErrors('rows');
    }

    public function test_a_sub_account_stays_in_its_parents_group_with_its_parent(): void
    {
        $equipment = $this->postJson('/api/v1/accounts', ['code' => '1520', 'name' => 'Equipment', 'type' => 'asset', 'kind' => 'fixed_asset'], $this->h)->assertCreated()->json('id');
        // A sub-account of a fixed asset is a fixed asset (135): it sits under Equipment, in Fixed assets.
        $sub = $this->postJson('/api/v1/accounts', ['code' => '1521', 'name' => 'Equipment on order', 'type' => 'asset', 'parent_id' => $equipment], $this->h)
            ->assertCreated()->assertJsonPath('kind', 'fixed_asset')->json('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Deposit on a roaster', 'lines' => [
            ['account_id' => $sub, 'debit' => '250'], ['account_id' => $this->c['bank'], 'credit' => '250']]], $this->h)->assertCreated();

        $rows = collect($this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31', $this->h)->assertOk()->json('accounts'))->keyBy('account_id');
        $this->assertSame(['fixed_assets', $equipment, '250.00'], [$rows[$sub]['group'], $rows[$sub]['parent_id'], $rows[$sub]['amount']]);
        $this->assertSame(['fixed_assets', '0.00'], [$rows[$equipment]['group'], $rows[$equipment]['amount']], 'the parent heads its sub-account');
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31', $this->h)->assertJsonPath('equation.balanced', true);
    }

    public function test_another_company_never_lists_these_accounts(): void
    {
        $equipment = $this->postJson('/api/v1/accounts', ['code' => '1520', 'name' => 'Equipment', 'type' => 'asset', 'kind' => 'fixed_asset'], $this->h)->assertCreated()->json('id');
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $rows = collect($this->getJson('/api/v1/reports/balance-sheet?as_of=2026-12-31&rows=all', ['X-Company-Id' => $other['company']])->assertOk()->json('accounts'));
        $this->assertFalse($rows->contains('account_id', $equipment));
        $this->assertFalse($rows->contains('account_id', $this->c['bank']));
    }
}
