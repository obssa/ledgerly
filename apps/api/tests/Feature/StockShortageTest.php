<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 4: a sale of more than is on hand is said early. A quote and a sales order are warned about and still saved,
 * sent and confirmed (goods are often sold before they arrive); their delivery note, and an invoice, are refused and
 * say which product, where and how many. The forms read what is on hand in the warehouse chosen, the company's only.
 */
final class StockShortageTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_shortage_is_said_on_the_quote_and_the_order_and_refused_when_goods_leave(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags in the main store
        $this->useDeliveryNotes($c['company']);   // 153: off for a new company
        $h = ['X-Company-Id' => $c['company']];
        $body = fn (string $quantity, array $over = []) => ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Coffee bags', 'quantity' => $quantity, 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]], ...$over];

        // Enough: nothing to say.
        $this->postJson('/api/v1/quotes', $body('20'), $h)->assertCreated()->assertJsonPath('warnings', []);
        // Two lines of the same product count together.
        $two = $body('12');
        $two['lines'][] = $two['lines'][0];
        $this->assertStringContainsString('24.00 needed and 20.00 on hand', (string) $this->postJson('/api/v1/quotes', $two, $h)->assertCreated()->json('warnings.0.message'));

        // Too many: said, and still saved and sent.
        $quote = $this->postJson('/api/v1/quotes', $body('25'), $h)->assertCreated()->assertJsonPath('warnings.0.type', 'StockShort')->json();
        $this->assertStringContainsString('Not enough in Main store: Roasted coffee 1 kg, 25.00 needed and 20.00 on hand', $quote['warnings'][0]['message']);
        $this->postJson("/api/v1/quotes/{$quote['id']}/send", [], $h)->assertOk()->assertJsonPath('status', 'sent');

        // An order too, confirmed as a back-order.
        $order = $this->postJson('/api/v1/sales-orders', $body('25'), $h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$order['id']}/accept", [], $h)->assertOk()->assertJsonPath('status', 'accepted')->assertJsonPath('warnings.0.type', 'StockShort');

        // The goods do not leave; the refusal names the product, the warehouse and both quantities.
        $deliver = fn (string $q) => $this->postJson("/api/v1/sales-orders/{$order['id']}/deliver", ['delivered_on' => '2026-11-12', 'lines' => [['line_id' => $order['lines'][0]['id'], 'quantity' => $q]]], $h);
        $refused = (string) $deliver('25')->assertUnprocessable()->assertJsonValidationErrors('quantity')->json('errors.quantity.0');
        $this->assertStringContainsString('Not enough stock of Roasted coffee 1 kg in Main store: 20.00 on hand, 25.00 going out.', $refused);
        // A product never in stock says it in the same shape.
        $new = $this->postJson('/api/v1/items', ['name' => 'Laptop', 'type' => 'inventory'], $h)->assertCreated()->json('id');
        $none = $body('1');
        $none['lines'][0]['item_id'] = $new;
        $unsold = $this->postJson('/api/v1/invoices', $none, $h)->assertCreated()->json('id');
        $this->assertStringContainsString('Not enough stock of Laptop in Main store: 0.00 on hand, 1.00 going out.',
            (string) $this->postJson("/api/v1/invoices/{$unsold}/approve", [], $h)->assertUnprocessable()->json('errors.quantity.0'));
        // What there is can go. What is left of the order is then counted, not all of it: 5 to go, 0 on hand.
        $deliver('20')->assertCreated();
        $this->assertStringContainsString('5.00 needed and 0.00 on hand', (string) $this->getJson("/api/v1/sales-orders/{$order['id']}", $h)->assertOk()->json('warnings.0.message'));

        // A draft invoice says it before its approval is refused.
        $invoice = $this->postJson('/api/v1/invoices', $body('1'), $h)->assertCreated()->json('id');
        $this->assertContains('StockShort', array_column($this->getJson("/api/v1/invoices/{$invoice}", $h)->assertOk()->json('warnings'), 'type'));
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $h)->assertUnprocessable()->assertJsonValidationErrors('quantity');

        // The invoice of goods that already left on the note moves nothing, so wants nothing.
        $bill = $this->postJson("/api/v1/sales-orders/{$order['id']}/convert", ['to' => 'invoice', 'lines' => [['line_id' => $order['lines'][0]['id'], 'quantity' => '20']]], $h)->assertCreated()->json('id');
        $this->assertNotContains('StockShort', array_column($this->getJson("/api/v1/invoices/{$bill}", $h)->assertOk()->json('warnings'), 'type'));
    }

    public function test_a_form_reads_what_is_on_hand_in_the_warehouse_chosen(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $read = fn (string $warehouse, array $items, ?array $as = null) => $this->getJson('/api/v1/stock/on-hand?' . http_build_query(['warehouse_id' => $warehouse, 'item_ids' => $items]), $as ?? $h);
        $box = $this->postJson('/api/v1/items', ['name' => 'Gift box', 'type' => 'bundle', 'sale_price' => '1500', 'income_account_id' => $c['sales']], $h)->assertCreated()->json('id');
        $this->putJson("/api/v1/items/{$box}/components", ['components' => [['item_id' => $c['stock_item'], 'quantity' => '3']]], $h)->assertSuccessful();

        // 20 bags in the main store: 6 boxes of 3. A service has no stock and is left out.
        $read($c['store'], [$c['stock_item'], $box, $c['item']])->assertOk()->assertJsonPath('warehouse.name', 'Main store')->assertJsonCount(2, 'data')
            ->assertJsonPath("data.{$c['stock_item']}", ['on_hand' => '20.00', 'elsewhere' => '0.00', 'reserved' => '0.00'])
            ->assertJsonPath("data.{$box}", ['on_hand' => '6.00', 'elsewhere' => '0.00', 'reserved' => '0.00']);
        // Another warehouse of the company has none, and says where they are.
        $read($c['warehouse'], [$c['stock_item']])->assertOk()->assertJsonPath("data.{$c['stock_item']}.on_hand", '0.00')->assertJsonPath("data.{$c['stock_item']}.elsewhere", '20.00');

        // Another company's warehouse answers nothing and its product is left out, both ways.
        $read($b['store'], [$c['stock_item']])->assertOk()->assertJsonPath('warehouse', null)->assertJsonCount(0, 'data');
        $this->assertSame([], (array) $read($c['store'], [$b['stock_item']])->assertOk()->json('data'));
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->assertSame([], (array) $read($b['store'], [$c['stock_item'], $box], $hb)->assertOk()->json('data'));
        $read($c['store'], [$b['stock_item']], $hb)->assertOk()->assertJsonPath('warehouse', null)->assertJsonCount(0, 'data');
    }
}
