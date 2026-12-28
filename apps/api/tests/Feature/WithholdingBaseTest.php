<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * What withholding tax is worked out on (WithholdingBase): the price before VAT, as goods and services, since the
 * country pack has a threshold for each (Ethiopia: goods above 20,000.00, services above 10,000.00). A bill of
 * 22,000.00 + VAT 3,300.00: 15,000.00 to cost of goods sold and 2,000.00 of a non-stock product are goods; 4,000.00 of a
 * service product and 1,000.00 of rent are services.
 */
final class WithholdingBaseTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $bill;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $goods = (string) Str::uuid();
        $this->owner()->table('items')->insert(['id' => $goods, 'company_id' => $this->c['company'], 'name' => 'Jute bags', 'type' => 'non_inventory']);
        $vat = $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
        $account = fn (string $code) => $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
        $this->bill = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'reference' => 'MIX-1', 'lines' => [
            ['description' => 'Green coffee', 'quantity' => '1', 'unit_price' => '15000', 'account_id' => $account('5000'), 'tax_rate_id' => $vat],
            ['description' => 'Roasting service', 'quantity' => '1', 'unit_price' => '4000', 'account_id' => $this->c['rent'], 'item_id' => $this->c['item'], 'tax_rate_id' => $vat],
            ['description' => 'Store rent', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $vat],
            ['description' => 'Jute bags', 'quantity' => '100', 'unit_price' => '20', 'account_id' => $account('6800'), 'item_id' => $goods, 'tax_rate_id' => $vat],
        ]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$this->bill}/approve", [], $this->h)->assertOk();
    }

    public function test_an_open_bill_says_how_much_of_it_is_goods(): void
    {
        $row = collect($this->getJson("/api/v1/bills?contact_id={$this->c['supplier']}&open=1", $this->h)->assertOk()->json('data'))->firstWhere('id', $this->bill);
        $this->assertSame(['22000.00', '17000.00', '25300.00'], [$row['subtotal'], $row['goods_subtotal'], $row['total']]);
        // The fixture's rent bill is a service, all of it.
        $rent = collect($this->getJson('/api/v1/bills', $this->h)->assertOk()->json('data'))->firstWhere('id', $this->c['posted_bill']);
        $this->assertSame('0.00', $rent['goods_subtotal']);
    }

    public function test_a_payment_says_what_its_tax_was_withheld_on(): void
    {
        $pay = fn (array $over) => $this->postJson('/api/v1/payments-made', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'acknowledge' => ['unallocated'], ...$over], $this->h)->assertCreated()->json('id');
        $base = fn (string $id) => $this->getJson("/api/v1/payments-made/{$id}", $this->h)->assertOk()->json('withholding_base');

        // 10,000.00 of the 25,300.00: 8,695.65 before VAT, 6,719.36 of it goods (each share cut to the cent).
        $part = $pay(['amount' => '10000', 'allocations' => [['bill_id' => $this->bill, 'amount' => '10000']]]);
        $this->assertSame(['base' => '8695.65', 'goods' => '6719.36', 'services' => '1976.29'], $base($part));

        // The rest, 3% withheld on its price before VAT (13,304.34): the base is that, not the 15,300.00 with VAT.
        $rest = $pay(['amount' => '14900.87', 'withholding' => '399.13', 'withholding_certificate' => 'WHT-77',
            'allocations' => [['bill_id' => $this->bill, 'amount' => '15300']]]);
        $this->assertSame(['base' => '13304.34', 'goods' => '10280.63', 'services' => '3023.71'], $base($rest));

        // An advance is on no bill: no VAT to take out, all of it counts.
        $advance = $pay(['amount' => '500']);
        $this->assertSame(['base' => '500.00', 'goods' => '0.00', 'services' => '500.00'], $base($advance));
    }
}
