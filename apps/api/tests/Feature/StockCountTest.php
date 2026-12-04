<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** Module 4: a stock count brings each item's quantity in a warehouse to what was counted, at cost, in one entry. */
final class StockCountTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_count_adjusts_shortages_and_surpluses_at_cost_and_posts_the_net_once(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags at 50.00 in the main store, 2 Nov
        $h = ['X-Company-Id' => $c['company']];
        $cups = $this->postJson('/api/v1/items', ['name' => 'Paper cups', 'sku' => 'CUP-1', 'type' => 'inventory', 'unit' => 'box', 'purchase_price' => '30'], $h)
            ->assertCreated()->json('id');
        $count = fn (array $lines, string $date = '2026-11-15') => $this->postJson('/api/v1/stock/counts',
            ['warehouse_id' => $c['store'], 'date' => $date, 'counted' => $lines, 'note' => 'Month-end count'], $h);

        $count([['item_id' => $b['stock_item'], 'quantity' => '1']])->assertUnprocessable()->assertJsonValidationErrors('counted.0.item_id');
        $count([['item_id' => $c['stock_item'], 'quantity' => '20']], '2026-11-01')->assertUnprocessable()->assertJsonValidationErrors('date');   // moves after it

        // Two bags short (2 x 50.00 out), five boxes of cups found (5 x 30.00 in, at the purchase price: none on hand): 50.00 net in.
        $done = $count([['item_id' => $c['stock_item'], 'quantity' => '18'], ['item_id' => $cups, 'quantity' => '5']])->assertCreated()
            ->assertJsonPath('net', '50.00')->assertJsonPath('differences.0.value', '-100.00')->assertJsonPath('differences.1.value', '150.00');
        $balance = fn (string $item) => $this->owner()->table('stock_balances')->where(['company_id' => $c['company'], 'item_id' => $item, 'warehouse_id' => $c['store']])->first();
        $this->assertSame(['18.00', '900.00'], [number_format((float) $balance($c['stock_item'])->quantity, 2, '.', ''), number_format((float) $balance($c['stock_item'])->value, 2, '.', '')]);
        $this->assertSame('150.00', number_format((float) $balance($cups)->value, 2, '.', ''));

        $lines = $this->owner()->table('journal_lines')->where(['company_id' => $c['company'], 'journal_entry_id' => $done->json('journal_entry_id')])->get();
        $inventory = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'inventory'])->value('id');
        $this->assertSame('50.00', (string) $lines->firstWhere('account_id', $inventory)->debit);
        $this->assertCount(2, $lines);

        // Counting again what the books now say changes nothing and posts nothing.
        $count([['item_id' => $c['stock_item'], 'quantity' => '18']])->assertCreated()->assertJsonPath('net', '0.00')->assertJsonPath('journal_entry_id', null);
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'stock_counted'])->count());
    }

    /** 074, 096: a count of stock tracked by batch or serial number names the batch, or the serial numbers, of what it finds over or short. */
    public function test_a_count_names_the_batches_and_serial_numbers_of_tracked_stock(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $milk = $this->postJson('/api/v1/items', ['name' => 'Milk powder', 'type' => 'inventory', 'unit' => 'tin', 'tracking' => 'batch'], $h)->assertCreated()->json('id');
        $phone = $this->postJson('/api/v1/items', ['name' => 'Feature phone', 'type' => 'inventory', 'unit' => 'piece', 'tracking' => 'serial'], $h)->assertCreated()->json('id');
        $opening = fn (string $item, string $quantity, string $cost, string $batch, ?string $expires = null) => $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item,
            'warehouse_id' => $c['store'], 'date' => '2026-11-03', 'quantity' => $quantity, 'unit_cost' => $cost, 'opening' => true, 'reason' => 'Opening stock',
            'batch' => $batch, 'expires_on' => $expires], $h)->assertCreated();
        $opening($milk, '10', '200', 'MP-1', '2027-03-31');
        $opening($phone, '2', '300', 'IMEI-1, IMEI-2');
        $count = fn (array $line) => $this->postJson('/api/v1/stock/counts', ['warehouse_id' => $c['store'], 'date' => '2026-11-15', 'counted' => [$line]], $h);
        $held = fn (string $item) => $this->owner()->table('batch_balances as bb')->join('stock_batches as s', 's.id', '=', 'bb.batch_id')
            ->where(['bb.company_id' => $c['company'], 'bb.item_id' => $item, 'bb.warehouse_id' => $c['store']])->where('bb.quantity', '>', 0)
            ->orderBy('s.number')->get(['s.number', 'bb.quantity'])->mapWithKeys(fn ($r) => [$r->number => number_format((float) $r->quantity, 2, '.', '')])->all();

        // Found over: the count names the batch it is in, or is refused with a message asking for it.
        $count(['item_id' => $milk, 'quantity' => '12'])->assertUnprocessable()->assertJsonValidationErrors('batch');
        $count(['item_id' => $milk, 'quantity' => '12', 'batch' => 'MP-2', 'expires_on' => '2027-06-30'])->assertCreated()
            ->assertJsonPath('net', '400.00');   // two tins at the average of 200.00
        $this->assertSame(['MP-1' => '10.00', 'MP-2' => '2.00'], $held($milk));
        $this->assertSame('2027-06-30', (string) $this->owner()->table('stock_batches')->where(['company_id' => $c['company'], 'number' => 'MP-2'])->value('expires_on'));
        // Short: from the batch named, or else the first to expire.
        $count(['item_id' => $milk, 'quantity' => '11', 'batch' => 'MP-2'])->assertCreated();
        $this->assertSame(['MP-1' => '10.00', 'MP-2' => '1.00'], $held($milk));
        $count(['item_id' => $milk, 'quantity' => '8'])->assertCreated();
        $this->assertSame(['MP-1' => '7.00', 'MP-2' => '1.00'], $held($milk));

        // Serial numbers: each unit found over names its own; a missing one may be named.
        $count(['item_id' => $phone, 'quantity' => '3'])->assertUnprocessable()->assertJsonValidationErrors('batch');
        $count(['item_id' => $phone, 'quantity' => '3', 'batch' => 'IMEI-3'])->assertCreated()->assertJsonPath('net', '300.00');
        $count(['item_id' => $phone, 'quantity' => '2', 'batch' => 'IMEI-1'])->assertCreated();
        $this->assertSame(['IMEI-2' => '1.00', 'IMEI-3' => '1.00'], $held($phone));

        // Another company's count does not reach these items.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson('/api/v1/stock/counts', ['warehouse_id' => $b['store'], 'date' => '2026-11-15', 'counted' => [['item_id' => $milk, 'quantity' => '20', 'batch' => 'MP-1']]],
            ['X-Company-Id' => $b['company']])->assertUnprocessable()->assertJsonValidationErrors('counted.0.item_id');
    }
}
