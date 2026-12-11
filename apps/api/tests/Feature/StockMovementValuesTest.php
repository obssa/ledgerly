<?php

declare(strict_types=1);

namespace Tests\Feature;

use Brick\Math\BigDecimal;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 4/10: the stock movement counts a move of value alone. A landed cost spread onto goods and a price difference
 * on billed goods change what stock is worth without moving a quantity: each counts in (or out) by the sign of its
 * value, so the closing value of a period is the inventory valuation at its end, where the bin card ends, and the
 * opening value of the next period. The fixture holds 20 bags at 50.00 in the main store (2 Nov); here 4 more are
 * bought at 50.00 with 100.00 of freight spread onto them, and 6 received on an order at 40.00 are billed at 42.00.
 */
final class StockMovementValuesTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_move_of_value_alone_counts_so_the_closing_value_is_the_valuation(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $item = $c['stock_item'];
        $bill = fn (array $lines, string $ref, ?string $warehouse = null) => $this->postJson('/api/v1/bills', ['contact_id' => $c['supplier'], 'issue_date' => '2026-11-05',
            'reference' => $ref, 'currency' => 'ETB', 'warehouse_id' => $warehouse, 'lines' => $lines], $h)->assertCreated()->json('id');

        // A landed cost: 4 bags at 50.00, then 100.00 of freight spread onto them (all still on hand).
        $goods = $bill([['description' => 'Beans', 'quantity' => '4', 'unit_price' => '50', 'account_id' => $c['rent'], 'item_id' => $item]], 'G-1', $c['store']);
        $this->postJson("/api/v1/bills/{$goods}/approve", [], $h)->assertOk();
        $freight = $bill([['description' => 'Freight from Djibouti', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['rent']]], 'FR-7');
        $this->postJson("/api/v1/bills/{$freight}/approve", [], $h)->assertOk();
        $this->postJson("/api/v1/bills/{$freight}/landed-costs", ['goods_bill_id' => $goods, 'method' => 'value', 'date' => '2026-11-07'], $h)->assertCreated();

        // A price adjustment: 6 bags received on an order at 40.00, billed at 42.00.
        $po = $this->postJson('/api/v1/purchase-orders', ['contact_id' => $c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Green beans, bag', 'quantity' => '6', 'unit_price' => '40', 'account_id' => $c['rent'], 'item_id' => $item]]], $h)->assertCreated()->json();
        $line = $po['lines'][0]['id'];
        $this->postJson("/api/v1/purchase-orders/{$po['id']}/issue", [], $h)->assertOk();
        $this->postJson("/api/v1/purchase-orders/{$po['id']}/receive", ['received_on' => '2026-11-12', 'reference' => 'DN-55', 'lines' => [['line_id' => $line, 'quantity' => '6']]], $h)->assertCreated();
        $made = $this->postJson("/api/v1/purchase-orders/{$po['id']}/bill", [], $h)->assertCreated()->json('id');
        $draft = $this->getJson("/api/v1/bills/{$made}", $h)->assertOk()->json();
        $this->putJson("/api/v1/bills/{$made}", ['contact_id' => $c['supplier'], 'reference' => 'SUP-77', 'issue_date' => '2026-11-14', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lock_version' => $draft['lock_version'], 'lines' => [
                ['description' => 'Green beans, bag', 'quantity' => '6', 'unit_price' => '42', 'account_id' => $c['rent'], 'item_id' => $item, 'source_line_id' => $line],
            ]], $h)->assertOk();
        $this->postJson("/api/v1/bills/{$made}/approve", [], $h)->assertOk();

        // Both are in the stock ledger as moves of value alone, in November.
        $valueOnly = $this->owner()->table('stock_moves')->where(['company_id' => $c['company'], 'item_id' => $item])->where('quantity', 0)->whereNull('undoes_id')
            ->whereBetween('moved_on', ['2026-11-01', '2026-11-30'])->pluck('kind')->all();
        $this->assertContains('landed_cost', $valueOnly);
        $this->assertContains('price_adjustment', $valueOnly);
        $all = (string) $this->owner()->table('stock_moves')->where(['company_id' => $c['company'], 'item_id' => $item])->where('moved_on', '<=', '2026-11-30')
            ->selectRaw('coalesce(sum(amount), 0)::numeric(20,2)::text AS v')->value('v');

        $movement = fn (string $from, string $to, ?string $warehouse = null) => collect($this->getJson('/api/v1/reports/stock-movement?' . http_build_query(
            ['from' => $from, 'to' => $to, ...($warehouse ? ['warehouse_id' => $warehouse] : [])]), $h)->assertOk()->json('rows'))->firstWhere('item.id', $item);
        $valuation = collect($this->getJson('/api/v1/reports/inventory-valuation?as_of=2026-11-30', $h)->assertOk()->json('rows'))->where('item_id', $item);
        $card = $this->getJson('/api/v1/reports/bin-card?' . http_build_query(['item_id' => $item, 'warehouse_id' => $c['store'], 'from' => '2026-11-01', 'to' => '2026-11-30']), $h)->assertOk()->json('moves');

        foreach ([null, $c['store']] as $warehouse) {
            $november = $movement('2026-11-01', '2026-11-30', $warehouse);
            $what = $warehouse ? 'the main store' : 'all warehouses';
            // The closing value is every amount up to the end of the month: opening, plus in, less out.
            $this->assertSame($all, $november['closing_value'], $what);
            $this->assertSame($november['closing_value'], (string) BigDecimal::of($november['opening_value'])->plus($november['in_value'])->minus($november['out_value'])->toScale(2), $what);
            // It is the inventory valuation at the month end, where the bin card ends, and what December opens with.
            $this->assertSame($november['closing_value'], (string) $valuation->reduce(fn (BigDecimal $t, $r) => $t->plus($r['value']), BigDecimal::zero())->toScale(2), $what);
            $this->assertSame($november['closing_value'], end($card)['balance_value'], $what);
            $this->assertSame($november['closing_value'], $movement('2026-12-01', '2026-12-31', $warehouse)['opening_value'], $what);
            // The quantities are as they were: value alone moves no bag.
            $this->assertSame((string) BigDecimal::of($november['opening_qty'])->plus($november['in_qty'])->minus($november['out_qty'])->toScale(2), $november['closing_qty'], $what);
            $this->assertSame('30.00', $november['closing_qty'], $what);
        }
    }
}
