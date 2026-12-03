<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Tenancy\Support\CountryPack;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1, company setup: the standard chart, or the company's own. A company bringing its own chart gets only the
 * system accounts (the ones invoices, bills, tax and stock post to), renames and re-codes them, and adds the rest
 * itself; sales, bills with VAT and opening stock post as in any company. It can add the standard accounts later, once:
 * never over an account on the same code, never a second receivables or payables account. Another company is untouched.
 */
final class ChartStartTest extends TestCase
{
    use RefreshLedgerDatabase;

    private function company(array $with = []): string
    {
        return $this->postJson('/api/v1/companies', ['legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7,
            'tin' => '0012345678', 'phone' => '+251 11 000 0000', ...$with])->assertCreated()->json('id');
    }

    /** @return \Illuminate\Support\Collection<int, object> */
    private function chart(string $company)
    {
        return $this->owner()->table('accounts')->where('company_id', $company)->get();
    }

    public function test_a_company_can_begin_with_its_own_chart_and_add_the_standard_accounts_later(): void
    {
        // Company B: the standard chart, as when nothing is chosen.
        $this->actingAs($this->createUser('Selam', 'selam@example.test'), 'sanctum');
        $other = $this->company(['legal_name' => 'Blue Nile Traders']);
        $theirs = $this->chart($other)->count();
        $this->assertNotNull($this->chart($other)->firstWhere('code', '1500'));
        $this->getJson('/api/v1/chart', ['X-Company-Id' => $other])->assertOk()->assertJsonPath('chart_start', 'standard');
        $this->getJson('/api/v1/chart/standard', ['X-Company-Id' => $other])->assertOk()->assertJsonPath('to_add', 0);

        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $this->postJson('/api/v1/companies', ['legal_name' => 'X', 'country_code' => 'ET', 'fiscal_year_start_month' => 7, 'tin' => '0012345678',
            'phone' => '+251 11 000 0000', 'chart' => 'mine'])->assertUnprocessable()->assertJsonValidationErrors('chart');
        $company = $this->company(['chart' => 'own', 'industry' => 'retail_wholesale', 'vat_registered' => true, 'vat_number' => '1234567890',
            'vat_registered_on' => '2026-07-08']);
        $h = ['X-Company-Id' => $company];

        // Only the system accounts: every one the posting code needs, nothing of the standard chart or the industry's.
        $system = array_filter(CountryPack::load('ET')->accounts, fn (array $a) => isset($a['system_key']));
        $chart = $this->chart($company);
        $this->assertCount(count($system), $chart);
        $this->assertSame([], $chart->whereNull('system_key')->pluck('code')->all());
        $this->assertSame([], array_values(array_diff(CountryPack::REQUIRED_SYSTEM_KEYS, $chart->pluck('system_key')->all())));
        $this->getJson('/api/v1/chart', $h)->assertOk()->assertJsonPath('chart_start', 'own');
        $created = $this->owner()->table('audit_log')->where(['company_id' => $company, 'action' => 'created', 'subject_type' => 'company'])->value('after');
        $this->assertSame('own', json_decode((string) $created, true)['chart']);

        // Its own numbering: receivables re-coded and renamed; its own rent account on 6100.
        $receivables = $chart->firstWhere('system_key', 'accounts_receivable')->id;
        $this->putJson("/api/v1/accounts/{$receivables}", ['code' => 'AR-01', 'name' => 'Trade debtors'], $h)->assertOk();
        $rent = $this->postJson('/api/v1/accounts', ['code' => '6100', 'name' => 'Shop rent', 'type' => 'expense', 'kind' => 'operating'], $h)->assertCreated()->json('id');

        // A sale with VAT, a bill with VAT and opening stock post as in any company.
        $vat = (string) $this->owner()->table('tax_rates')->where(['company_id' => $company, 'code' => 'VAT15'])->value('id');
        $sales = (string) $chart->firstWhere('system_key', 'sales')->id;
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Tomoca'], $h)->assertCreated()->json('id');
        $invoice = $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => '2026-11-02', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $sales, 'tax_rate_id' => $vat]]], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $h)->assertOk();
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Bole properties'], $h)->assertCreated()->json('id');
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'reference' => 'R-1',
            'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '4000', 'account_id' => $rent, 'tax_rate_id' => $vat]]], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $h)->assertOk();
        $store = $this->postJson('/api/v1/warehouses', ['name' => 'Main store'], $h)->assertCreated()->json('id');
        $item = $this->postJson('/api/v1/items', ['name' => 'Roasted coffee 1 kg', 'sku' => 'RC-1K', 'type' => 'inventory', 'unit' => 'bag', 'sale_price' => '1150'], $h)
            ->assertCreated()->json('id');
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item, 'warehouse_id' => $store, 'date' => '2026-11-02',
            'quantity' => '20', 'unit_cost' => '50', 'opening' => true, 'reason' => 'Opening count'], $h)->assertCreated();
        $posted = fn (string $key, string $side) => (string) $this->owner()->table('journal_lines')
            ->where(['company_id' => $company, 'account_id' => $chart->firstWhere('system_key', $key)->id])->sum($side);
        $this->assertEquals(1150, (float) $posted('accounts_receivable', 'debit'));
        $this->assertEquals(150, (float) $posted('vat_payable', 'credit'));
        $this->assertEquals(600, (float) $posted('vat_receivable', 'debit'));
        $this->assertEquals(1000, (float) $posted('inventory', 'debit'));

        // The standard accounts, later: never the system accounts again (receivables is there, renamed), never over 6100.
        $standard = collect($this->getJson('/api/v1/chart/standard', $h)->assertOk()->assertJsonPath('chart_start', 'own')
            ->assertJsonPath('can.manage', true)->json('accounts'));
        $this->assertNull($standard->firstWhere('name', 'Accounts receivable'));
        $this->assertSame('taken', $standard->firstWhere('code', '6100')['status']);
        $toAdd = $standard->where('status', 'add')->pluck('code')->sort()->values()->all();
        $this->assertContains('1500', $toAdd);
        $added = $this->postJson('/api/v1/chart/standard-accounts', [], $h)->assertCreated()->json('added');
        $this->assertSame($toAdd, collect($added)->pluck('code')->sort()->values()->all());
        $this->postJson('/api/v1/chart/standard-accounts', [], $h)->assertOk()->assertJsonPath('added', []);
        $this->getJson('/api/v1/chart/standard', $h)->assertOk()->assertJsonPath('to_add', 0);

        $after = $this->chart($company);
        $this->assertSame('Shop rent', $after->firstWhere('code', '6100')->name);
        $this->assertCount(1, $after->filter(fn ($a) => $a->subtype === 'receivable'));
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['company_id' => $company, 'action' => 'standard_accounts_added'])->count());
        $this->assertSame($theirs, $this->chart($other)->count());   // another company's chart is untouched
    }
}
