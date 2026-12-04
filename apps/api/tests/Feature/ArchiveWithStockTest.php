<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 4: a product, or a warehouse, is archived only once nothing of it is on hand (batches included), so no stock
 * is left where no screen can reach it. Restoring is always allowed; another company reaches neither.
 */
final class ArchiveWithStockTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_product_or_warehouse_with_stock_on_hand_is_archived_only_once_empty(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags of coffee in the main store
        $h = ['X-Company-Id' => $c['company']];
        $van = $this->postJson('/api/v1/warehouses', ['name' => 'Delivery van'], $h)->assertCreated()->json('id');
        $milk = $this->postJson('/api/v1/items', ['name' => 'Milk powder', 'type' => 'inventory', 'unit' => 'tin', 'tracking' => 'batch'], $h)->assertCreated()->json('id');
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $milk, 'warehouse_id' => $van, 'date' => '2026-11-03', 'quantity' => '5', 'unit_cost' => '200',
            'opening' => true, 'reason' => 'Opening stock', 'batch' => 'MP-1', 'expires_on' => '2027-03-31'], $h)->assertCreated();
        $archive = fn (string $what, string $id, bool $active = false) => $this->putJson("/api/v1/{$what}/{$id}", ['is_active' => $active], $h);
        $active = fn (string $table, string $id) => (bool) $this->owner()->table($table)->where(['company_id' => $c['company'], 'id' => $id])->value('is_active');
        $audits = fn (string $id) => $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => 'updated'])->count();

        // Stock on hand: refused, saying how much is left and what it is worth; nothing changes and nothing is recorded.
        $archive('items', $milk)->assertUnprocessable()->assertJsonValidationErrors('is_active')
            ->assertJsonPath('errors.is_active.0', 'Milk powder still has 5.00 tin in stock in 1 warehouse, worth ETB 1,000.00: sell, move or adjust it to zero first, then archive it.');
        $archive('items', $c['stock_item'])->assertUnprocessable()->assertJsonValidationErrors('is_active');
        $archive('warehouses', $van)->assertUnprocessable()->assertJsonValidationErrors('is_active')
            ->assertJsonPath('errors.is_active.0', 'Delivery van still holds 1 product in stock, worth ETB 1,000.00: move, sell or adjust it to zero first, then archive it.');
        $archive('warehouses', $c['store'])->assertUnprocessable()->assertJsonValidationErrors('is_active');
        $this->assertTrue($active('items', $milk) && $active('warehouses', $van));
        $this->assertSame([0, 0], [$audits($milk), $audits($van)]);
        // A rename of a warehouse with stock still goes through.
        $this->putJson("/api/v1/warehouses/{$van}", ['name' => 'Van 1'], $h)->assertOk()->assertJsonPath('name', 'Van 1');

        // Brought to zero: archived, with the change in the audit log; and restored whenever asked.
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $milk, 'warehouse_id' => $van, 'date' => '2026-11-10', 'quantity' => '-5',
            'reason' => 'Written off'], $h)->assertCreated();
        $archive('items', $milk)->assertOk()->assertJsonPath('is_active', false);
        $archive('warehouses', $van)->assertOk()->assertJsonPath('is_active', false);
        $this->assertSame(1, $audits($milk));
        $this->assertSame(2, $audits($van));   // the rename and the archive
        $archive('items', $milk, true)->assertOk()->assertJsonPath('is_active', true);
        $archive('warehouses', $van, true)->assertOk()->assertJsonPath('is_active', true);

        // Another company reaches neither the product nor the warehouse.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->putJson("/api/v1/items/{$c['stock_item']}", ['is_active' => false], $hb)->assertNotFound();
        $this->putJson("/api/v1/warehouses/{$c['store']}", ['is_active' => false], $hb)->assertNotFound();
        $this->assertTrue($active('items', $c['stock_item']) && $active('warehouses', $c['store']));
    }
}
