<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1: bank and cash accounts, stock on hand and the fixed asset register from a spreadsheet. Each row goes
 * through the endpoint that adds one by hand (POST bank-accounts, stock/adjustments as opening stock, fixed-assets),
 * so the same rules and audit apply. A check keeps nothing; one bad row and nothing is added. Another company's
 * items, warehouses and accounts are never found.
 */
final class ImportBanksStockAssetsTest extends TestCase
{
    use RefreshLedgerDatabase;

    private string $company;

    private string $other;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['queue.default' => 'sync']);
        // Company B first: an item code, a warehouse and an account code A's files will name.
        $this->actingAs($this->createUser('Selam', 'selam@example.test'), 'sanctum');
        $this->other = $this->postJson('/api/v1/companies', ['legal_name' => 'Blue Nile Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7,
            'tin' => '0098765432', 'phone' => '+251 11 111 1111'])->assertCreated()->json('id');
        $b = ['X-Company-Id' => $this->other];
        $this->postJson('/api/v1/imports/items', ['csv' => "Name,Code,Type\nB only beans,B-ONLY,inventory\n"], $b)->assertCreated();
        $this->postJson('/api/v1/warehouses', ['name' => 'Bole roastery'], $b)->assertCreated();
        $this->postJson('/api/v1/accounts', ['code' => '7777', 'name' => 'B only', 'type' => 'expense', 'kind' => 'operating'], $b)->assertCreated();

        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $this->company = $this->postJson('/api/v1/companies', ['legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7,
            'tin' => '0012345678', 'phone' => '+251 11 000 0000'])->assertCreated()->json('id');
        $this->h = ['X-Company-Id' => $this->company];
        $version = $this->getJson('/api/v1/company', $this->h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-10-31'], $this->h)->assertOk();
    }

    private function audits(string $action): int
    {
        return $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => $action])->count();
    }

    public function test_bank_cash_and_wallet_accounts_are_opened_with_their_details(): void
    {
        $file = "Name,Kind,Bank name,Account number,Wallet number,Float\n"
            . "Dashen current,Current account,Dashen Bank,0123456789012,,\n"
            . "Telebirr,wallet,,,0911 000 000,\n"
            . "Petty cash,cash,,,,\n"
            . "Till,cash,,,,abc\n";
        $bad = $this->postJson('/api/v1/imports/bank-accounts', ['csv' => $file], $this->h)->assertOk()->assertJsonPath('added', 0)->json();
        $this->assertSame([5], array_column($bad['errors'], 'row'));   // the float is not an amount
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'subject_type' => 'bank_account'])->count());

        $good = preg_replace('/Till,[^\n]*\n$/', '', $file);
        $this->postJson('/api/v1/imports/bank-accounts', ['csv' => $good, 'check' => true], $this->h)->assertOk()
            ->assertJsonPath('errors', [])->assertJsonPath('added', 0)->assertJsonPath('skipped', ['Petty cash']);
        $this->postJson('/api/v1/imports/bank-accounts', ['csv' => $good], $this->h)->assertCreated()
            ->assertJsonPath('added', 2)->assertJsonPath('skipped', ['Petty cash']);   // already in the chart: left as it is

        $accounts = $this->owner()->table('accounts')->where('company_id', $this->company)->whereIn('name', ['Dashen current', 'Telebirr'])->get()->keyBy('name');
        $this->assertSame('bank', $accounts['Dashen current']->subtype);
        $this->assertSame('0123456789012', json_decode($accounts['Dashen current']->bank_details, true)['account_number']);
        $this->assertSame('mobile_money', $accounts['Telebirr']->subtype);
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'created', 'subject_type' => 'bank_account'])->count());
    }

    public function test_stock_on_hand_comes_in_as_opening_stock_per_item_and_warehouse(): void
    {
        $this->postJson('/api/v1/imports/items', ['csv' => "Name,Code,Type\nGreen beans,GB-60,inventory\nRoasting service,RS-1,service\n"], $this->h)->assertCreated();

        $bad = "Item,Warehouse,Quantity,Unit cost\nGB-60,Bole roastery,40,9800\nRoasting service,Bole roastery,1,1\nB-ONLY,Bole roastery,5,100\nGreen beans,Bole roastery,-3,9800\n";
        $errors = $this->postJson('/api/v1/imports/stock-on-hand', ['csv' => $bad], $this->h)->assertOk()->assertJsonPath('added', 0)->json('errors');
        $this->assertSame([3, 4, 5], array_column($errors, 'row'));
        $this->assertSame('Roasting service is not a stock item: only inventory items have stock on hand.', $errors[0]['messages'][0]);
        $this->assertSame('No product with the code or name "B-ONLY": import the products first.', $errors[1]['messages'][0]);   // company B's item
        $this->assertSame('Opening stock is a quantity on hand: more than zero.', $errors[2]['messages'][0]);

        $good = "Item,Warehouse,Quantity,Unit cost\nGB-60,Bole roastery,40,\"9,800.00\"\nGreen beans,Hawassa shop,10,9800\n";
        $this->postJson('/api/v1/imports/stock-on-hand', ['csv' => $good, 'check' => true], $this->h)->assertOk()->assertJsonPath('errors', []);
        $warehouses = fn (string $company) => $this->owner()->table('warehouses')->where('company_id', $company)->pluck('name')->sort()->values()->all();
        $this->assertSame(['Main warehouse'], $warehouses($this->company));   // a check adds no warehouse either (its main one is there from the start, 151)
        $this->postJson('/api/v1/imports/stock-on-hand', ['csv' => $good], $this->h)->assertCreated()->assertJsonPath('added', 2);

        $this->assertSame(['Bole roastery', 'Hawassa shop', 'Main warehouse'], $warehouses($this->company));   // its own, not company B's
        $this->assertSame(['Bole roastery', 'Main warehouse'], $warehouses($this->other));
        $this->assertSame(2, $this->audits('opening_stock'));
        $inventory = (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => 'inventory'])->value('id');
        $value = $this->owner()->table('journal_lines')->where(['company_id' => $this->company, 'account_id' => $inventory])->sum('debit');
        $this->assertSame('490000.00', number_format((float) $value, 2, '.', ''));
        $this->assertSame(['2026-10-31'], $this->owner()->table('journal_entries')->where(['company_id' => $this->company, 'source_type' => 'stock_adjustment'])
            ->pluck('entry_date')->map(fn ($d) => substr((string) $d, 0, 10))->unique()->values()->all());   // at the conversion date

        // With two warehouses, a row names its own.
        $this->postJson('/api/v1/imports/stock-on-hand', ['csv' => "Item,Quantity,Unit cost\nGB-60,1,9800\n"], $this->h)->assertOk()
            ->assertJsonPath('errors.0.messages.0', 'Name the warehouse: the company keeps stock in more than one.');
    }

    public function test_the_fixed_asset_register_comes_in_with_its_depreciation_to_date(): void
    {
        $file = "Code,Name,Acquired on,Cost,Method,Useful life (years),Annual rate,Depreciation to date,Expense account\n"
            . "FA-1,Coffee roaster,01/07/2025,\"320,000\",Straight line,10,,37500,\n"
            . "FA-2,Delivery motorbike,2025-11-01,80000,Declining balance,,20%,14666.67,\n"
            . "FA-3,Laptop,2025-01-01,50000,straight line,3,,,7777\n";
        $errors = $this->postJson('/api/v1/imports/fixed-assets', ['csv' => $file], $this->h)->assertOk()->assertJsonPath('added', 0)->json('errors');
        $this->assertSame([4], array_column($errors, 'row'));
        $this->assertSame('Account 7777 is not in the chart.', $errors[0]['messages'][0]);   // company B's account

        $good = preg_replace('/FA-3,[^\n]*\n$/', '', $file);
        $this->postJson('/api/v1/imports/fixed-assets', ['csv' => $good, 'check' => true], $this->h)->assertOk()->assertJsonPath('errors', []);
        $this->assertSame(0, $this->owner()->table('fixed_assets')->where('company_id', $this->company)->count());
        $this->postJson('/api/v1/imports/fixed-assets', ['csv' => $good], $this->h)->assertCreated()->assertJsonPath('added', 2);

        $assets = $this->owner()->table('fixed_assets')->where('company_id', $this->company)->get()->keyBy('code');
        $this->assertSame('2025-07-01', substr((string) $assets['FA-1']->acquired_on, 0, 10));
        $this->assertSame(120, (int) $assets['FA-1']->useful_life_months);
        $this->assertSame('37500.00', (string) $assets['FA-1']->opening_depreciation);
        $this->assertSame('reducing_balance', $assets['FA-2']->method);
        $this->assertEqualsWithDelta(0.2, (float) $assets['FA-2']->annual_rate, 0.000001);
        // Depreciation before the conversion date is the old books'; the monthly run starts after it.
        $this->assertSame('2026-11-01', substr((string) $assets['FA-1']->depreciation_starts_on, 0, 10));
        $code = fn (string $id) => (string) $this->owner()->table('accounts')->where('id', $id)->value('code');
        $this->assertSame(['1500', '1590', '6700'], [$code($assets['FA-1']->asset_account_id), $code($assets['FA-1']->depreciation_account_id), $code($assets['FA-1']->expense_account_id)]);
        $this->assertSame(2, $this->audits('asset_registered'));
    }
}
