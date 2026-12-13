<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 4: a document with stock lines always has a warehouse (151). Every company has a main warehouse from the
 * start; a quote, order, invoice or bill with a stock line saved without a warehouse takes it, so nothing reaches a
 * delivery note with nowhere for its goods to leave from (the report of 11 Dec 2026). The delivery note and the goods
 * received note name their own warehouse; an archived one is refused by name; the main warehouse is not archived; and
 * another company's warehouse is never taken.
 */
final class DocumentWarehouseTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_new_company_has_a_main_warehouse_and_the_mark_moves(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $list = fn () => collect($this->getJson('/api/v1/warehouses', $h)->assertOk()->json('data'));

        $main = $list()->firstWhere('is_default', true);
        $this->assertSame('Main warehouse', $main['name']);
        $this->assertSame(1, $list()->where('is_default', true)->count());
        $this->assertSame($main['id'], $list()->first()['id'], 'the main warehouse is listed first');

        // The main warehouse is not archived; the mark moves to another, and then it can be.
        $this->putJson("/api/v1/warehouses/{$main['id']}", ['is_active' => false], $h)->assertUnprocessable()->assertJsonValidationErrors('is_active');
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => true], $h)->assertOk()->assertJsonPath('is_default', true);
        $this->assertSame([$c['store']], $list()->where('is_default', true)->pluck('id')->all());
        $this->putJson("/api/v1/warehouses/{$main['id']}", ['is_active' => false], $h)->assertOk()->assertJsonPath('is_active', false);
        // An archived warehouse does not take the mark, and the mark is never just taken off.
        $this->putJson("/api/v1/warehouses/{$main['id']}", ['is_default' => true], $h)->assertUnprocessable()->assertJsonValidationErrors('is_default');
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => false], $h)->assertUnprocessable()->assertJsonValidationErrors('is_default');

        // Each change is in the audit log.
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_type' => 'warehouse', 'subject_id' => $c['store'], 'action' => 'updated'])->exists());

        // Another company neither sees nor marks it.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => true], $hb)->assertNotFound();
        $this->assertSame(1, collect($this->getJson('/api/v1/warehouses', $hb)->assertOk()->json('data'))->where('is_default', true)->count());
    }

    public function test_the_only_warehouse_in_use_is_not_archived(): void
    {
        $user = $this->createUser('Solo', 'solo@example.test');
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Solo Trading', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $company];
        $only = $this->getJson('/api/v1/warehouses', $h)->assertOk()->assertJsonCount(1, 'data')->json('data.0');
        $this->assertTrue($only['is_default']);
        $this->putJson("/api/v1/warehouses/{$only['id']}", ['is_active' => false], $h)->assertUnprocessable()->assertJsonValidationErrors('is_active');
    }

    public function test_a_quote_with_stock_goods_and_no_warehouse_reaches_its_delivery_note(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags in the main store
        $this->useDeliveryNotes($c['company']);   // 153: off for a new company
        $h = ['X-Company-Id' => $c['company']];
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => true], $h)->assertOk();
        $lines = [['description' => 'Coffee bags', 'quantity' => '4', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]];

        // No warehouse sent, as from a form with none to choose: the main one is taken, and named on the quote.
        $quote = $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'lines' => $lines], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', $c['store'])->assertJsonPath('warehouse.name', 'Main store')->json('id');
        $made = $this->postJson("/api/v1/quotes/{$quote}/convert", ['to' => 'sales_order'], $h)->assertCreated()->json('id');
        $order = $this->getJson("/api/v1/sales-orders/{$made}", $h)->assertOk()->assertJsonPath('warehouse_id', $c['store'])->json();
        $this->postJson("/api/v1/sales-orders/{$order['id']}/accept", [], $h)->assertOk();
        $note = $this->postJson("/api/v1/sales-orders/{$order['id']}/deliver", ['delivered_on' => substr((string) $order['issue_date'], 0, 10), 'lines' => [['line_id' => $order['lines'][0]['id'], 'quantity' => '4']]], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', $c['store'])->json();
        $this->assertSame('posted', $note['status']);

        // A service alone needs no warehouse and gets none.
        $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Cupping', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['sales'], 'item_id' => $c['item']]]], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', null);

        // An invoice and a bill with a stock line take it too.
        $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'lines' => $lines], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', $c['store']);
    }

    public function test_an_order_saved_before_with_no_warehouse_is_delivered_and_the_note_names_its_own(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->useDeliveryNotes($c['company']);   // 153: off for a new company
        $h = ['X-Company-Id' => $c['company']];
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => true], $h)->assertOk();
        $order = fn () => $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Coffee bags', 'quantity' => '3', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]]], $h)->assertCreated()->json();
        $deliver = fn (array $o, array $over = []) => $this->postJson("/api/v1/sales-orders/{$o['id']}/deliver",
            ['delivered_on' => '2026-11-12', 'lines' => [['line_id' => $o['lines'][0]['id'], 'quantity' => '1']], ...$over], $h);

        // As saved before 151: a draft order with a stock line and no warehouse. Confirming it gives it the main one.
        $old = $order();
        $this->owner()->table('documents')->where('id', $old['id'])->update(['warehouse_id' => null]);
        $this->postJson("/api/v1/sales-orders/{$old['id']}/accept", [], $h)->assertOk()->assertJsonPath('warehouse_id', $c['store']);

        // As confirmed before 151 with none: the delivery note takes the main warehouse.
        $older = $order();
        $this->postJson("/api/v1/sales-orders/{$older['id']}/accept", [], $h)->assertOk();
        $this->owner()->table('documents')->where('id', $older['id'])->update(['warehouse_id' => null]);
        $deliver($older)->assertCreated()->assertJsonPath('warehouse_id', $c['store']);

        // The note names its own warehouse: one with nothing in it is refused for the stock, not for the warehouse.
        $van = $this->postJson('/api/v1/warehouses', ['name' => 'Van'], $h)->assertCreated()->json('id');
        $deliver($older, ['warehouse_id' => $van])->assertUnprocessable()->assertJsonValidationErrors('quantity');
        // An archived warehouse, and another company's, are not taken.
        $this->putJson("/api/v1/warehouses/{$van}", ['is_active' => false], $h)->assertOk();
        $deliver($older, ['warehouse_id' => $van])->assertUnprocessable()->assertJsonValidationErrors('warehouse_id');
        $deliver($older, ['warehouse_id' => $b['store']])->assertUnprocessable()->assertJsonValidationErrors('warehouse_id');

        // An order whose warehouse was archived since is delivered from the main one.
        $moved = $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['warehouse'],
            'lines' => [['description' => 'Coffee bags', 'quantity' => '1', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]]], $h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$moved['id']}/accept", [], $h)->assertOk();
        $this->putJson("/api/v1/warehouses/{$c['warehouse']}", ['is_active' => false], $h)->assertOk();
        $this->getJson("/api/v1/sales-orders/{$moved['id']}", $h)->assertOk()->assertJsonPath('warehouse.is_active', false);
        $deliver($moved)->assertCreated()->assertJsonPath('warehouse_id', $c['store']);

        // Saving a document with an archived warehouse, or another company's, is refused by name or as not found.
        $save = fn (string $warehouse) => $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $warehouse,
            'lines' => [['description' => 'Coffee bags', 'quantity' => '1', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]]], $h);
        $save($c['warehouse'])->assertUnprocessable()->assertJsonValidationErrors('warehouse_id');
        $save($b['store'])->assertUnprocessable()->assertJsonValidationErrors('warehouse_id');

        // Company B has none of it.
        $hb = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->getJson("/api/v1/sales-orders/{$moved['id']}", $hb)->assertNotFound();
        $this->assertFalse($this->owner()->table('documents')->where('company_id', $b['company'])->whereIn('warehouse_id', [$c['store'], $c['warehouse'], $van])->exists());
    }

    public function test_a_purchase_order_with_no_warehouse_receives_into_the_main_one(): void
    {
        config(['queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_default' => true], $h)->assertOk();
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'type' => 'expense'])->orderBy('code')->value('id');

        $po = $this->postJson('/api/v1/purchase-orders', ['contact_id' => $c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee bags', 'quantity' => '5', 'unit_price' => '50', 'account_id' => $expense, 'item_id' => $c['stock_item']]]], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', $c['store'])->assertJsonPath('warehouse.name', 'Main store')->json();
        $this->postJson("/api/v1/purchase-orders/{$po['id']}/issue", [], $h)->assertOk();
        $this->postJson("/api/v1/purchase-orders/{$po['id']}/receive", ['received_on' => '2026-11-12', 'lines' => [['line_id' => $po['lines'][0]['id'], 'quantity' => '5']]], $h)
            ->assertCreated()->assertJsonPath('warehouse_id', $c['store']);
    }
}
