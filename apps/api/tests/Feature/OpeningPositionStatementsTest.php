<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 10: the opening position is where the company stood when it started on Evenbooks, not a flow of the period.
 * A company converts on 1 January 2025: 50,000.00 in the bank against 30,000.00 of capital (the rest to opening balance
 * equity) and 1,000.00 of opening stock, then makes a 10,000.00 cash sale. Over 2025 the cash flow statement starts
 * from 50,000.00 of cash and shows only the sale (no opening balance equity raised, no stock bought); the statement of
 * changes in equity starts from 51,000.00 and moves by the profit alone. A manual journal is never taken for the
 * opening position.
 */
final class OpeningPositionStatementsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_the_opening_position_is_the_start_of_the_statements_not_a_flow(): void
    {
        $this->actingAs($this->createUser('Owner', 'owner@example.test'), 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Converted Trading', 'country_code' => 'ET', 'fiscal_year_start_month' => 1,
            'conversion_date' => '2025-01-01'])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $company];
        $a = fn (string $code) => $this->owner()->table('accounts')->where(['company_id' => $company, 'code' => $code])->value('id');

        $this->putJson('/api/v1/opening-balances', ['lines' => [
            ['account_id' => $a('1100'), 'debit' => '50000'],
            ['account_id' => $a('3000'), 'credit' => '30000'],
        ]], $h)->assertOk();
        $item = $this->postJson('/api/v1/items', ['name' => 'Coffee', 'type' => 'inventory', 'unit' => 'kg'], $h)->assertCreated()->json('id');
        $store = $this->postJson('/api/v1/warehouses', ['name' => 'Store'], $h)->assertCreated()->json('id');
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item, 'warehouse_id' => $store, 'date' => '2025-01-01', 'quantity' => '10',
            'unit_cost' => '100', 'reason' => 'Stock on the conversion date', 'opening' => true], $h)->assertCreated();
        $this->postJson('/api/v1/journal-entries', ['date' => '2025-03-10', 'memo' => 'Cash sale', 'lines' => [
            ['account_id' => $a('1100'), 'debit' => '10000'], ['account_id' => $a('4000'), 'credit' => '10000']]], $h)->assertCreated();

        $cf = $this->getJson('/api/v1/reports/cash-flow?from=2025-01-01&to=2025-12-31', $h)->assertOk()
            ->assertJsonPath('balanced', true)->assertJsonPath('net_profit', '10000.00')
            ->assertJsonPath('opening_cash', '50000.00')->assertJsonPath('net_change', '10000.00')->assertJsonPath('closing_cash', '60000.00');
        $this->assertSame(['operating' => '10000.00', 'investing' => '0.00', 'financing' => '0.00'], $cf->json('totals'));
        $this->assertSame([], $cf->json('sections.financing'), 'no capital or opening balance equity raised in the year');
        $this->assertSame([], $cf->json('sections.operating'), 'no stock bought in the year');

        $direct = $this->getJson('/api/v1/reports/cash-flow?from=2025-01-01&to=2025-12-31&method=direct', $h)->assertOk()
            ->assertJsonPath('balanced', true)->assertJsonPath('opening_cash', '50000.00')->assertJsonPath('closing_cash', '60000.00');
        $this->assertSame('0.00', $direct->json('totals.financing'));

        $soce = $this->getJson('/api/v1/reports/changes-in-equity?from=2025-01-01&to=2025-12-31', $h)->assertOk()
            ->assertJsonPath('opening', '51000.00')->assertJsonPath('movement', '10000.00')->assertJsonPath('closing', '61000.00');
        foreach ($soce->json('lines') as $line) {
            if ($line['code'] !== null) {
                $this->assertSame('0.00', $line['movement'], "{$line['name']} did not move in the year");
            }
        }

        // A manual journal that moves opening balance equity is a movement of the year.
        $obe = $this->owner()->table('accounts')->where(['company_id' => $company, 'system_key' => 'opening_balance_equity'])->value('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2025-12-31', 'memo' => 'Opening balance equity to capital', 'lines' => [
            ['account_id' => $obe, 'debit' => '21000'], ['account_id' => $a('3000'), 'credit' => '21000']]], $h)->assertCreated();
        $this->getJson('/api/v1/reports/changes-in-equity?from=2025-01-01&to=2025-12-31', $h)->assertOk()
            ->assertJsonPath('opening', '51000.00')->assertJsonPath('closing', '61000.00');
        $lines = collect($this->getJson('/api/v1/reports/changes-in-equity?from=2025-01-01&to=2025-12-31', $h)->json('lines'))->keyBy('code');
        $this->assertSame('21000.00', $lines['3000']['movement']);
    }
}
