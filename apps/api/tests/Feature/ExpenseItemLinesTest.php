<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 10: an expense paid on the spot takes item lines as a bill does. A stock item's line goes to the inventory
 * account and brings the goods into the warehouse at that cost; an edit moves them to the new quantity, a void takes
 * them out again. Another company's item, warehouse or expense is never reached. The fixture company has 20 bags of
 * coffee at 50.00 in its main store.
 */
final class ExpenseItemLinesTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_an_expense_brings_stock_in_and_its_edit_and_void_follow(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $inventory = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'inventory'])->value('id');
        $stock = fn () => $this->owner()->table('stock_balances')->where(['company_id' => $c['company'], 'item_id' => $c['stock_item'], 'warehouse_id' => $c['store']])
            ->selectRaw('quantity::numeric(18,2)::text AS q, value::numeric(20,2)::text AS v')->first();
        $before = $stock();
        $this->assertSame('20.00', $before->q);
        $expense = fn (string $qty, array $over = []) => ['contact_id' => $c['supplier'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
            'reference' => 'R-77', 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [
                ['description' => 'Roasted coffee 1 kg', 'item_id' => $c['stock_item'], 'quantity' => $qty, 'unit_price' => '60', 'account_id' => $c['rent'], 'batch_number' => null],
                ['description' => 'Delivery', 'quantity' => '1', 'unit_price' => '15', 'account_id' => $c['rent']],
            ], ...$over];

        $first = $this->postJson('/api/v1/expenses', $expense('4'), $h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('total', '255.00')
            ->assertJsonPath('lines.0.item_id', $c['stock_item'])->assertJsonPath('lines.0.account_id', $inventory)
            ->assertJsonPath('lines.1.account_id', $c['rent'])->json();
        $now = $stock();
        $this->assertSame('24.00', $now->q);
        $this->assertSame(bcadd($before->v, '240', 2), $now->v, 'the goods come in at what the expense paid');
        $this->assertTrue($this->owner()->table('journal_lines')->where(['company_id' => $c['company'], 'journal_entry_id' => $first['journal_entry_id'], 'account_id' => $inventory])
            ->where('debit', '240.00')->exists(), 'the entry debits inventory, not the cost account');

        // Edited to 5 bags: the stock follows.
        $edited = $this->putJson("/api/v1/expenses/{$first['id']}", $expense('5', ['lock_version' => $first['lock_version'], 'reason' => 'Five bags on the receipt']), $h)
            ->assertOk()->assertJsonPath('total', '315.00')->json();
        // As for a bill: the 4 bags go back out at the day's average (the database values every move out), marked as
        // the edit's taking-back (158), and the 5 come in at what was paid.
        $back = $this->owner()->table('stock_moves')->where(['company_id' => $c['company'], 'document_id' => $first['id'], 'kind' => 'purchase_return'])
            ->whereNotNull('undoes_id')->selectRaw('quantity::numeric(18,2)::text AS q, abs(amount)::numeric(20,2)::text AS v')->first();
        $this->assertNotNull($back, 'the edit takes the goods bought back, marked as an edit');
        $this->assertSame('-4.00', $back->q);
        $edit = $stock();
        $this->assertSame('25.00', $edit->q);
        $this->assertSame(bcadd(bcsub($now->v, $back->v, 2), '300', 2), $edit->v);

        // Voided: the goods go out again.
        $this->postJson("/api/v1/expenses/{$edited['id']}/void", ['reason' => 'Returned to the shop'], $h)->assertOk()->assertJsonPath('status', 'void');
        $out = $this->owner()->table('stock_moves')->where(['company_id' => $c['company'], 'document_id' => $first['id'], 'kind' => 'purchase_return'])
            ->whereNull('undoes_id')->selectRaw('quantity::numeric(18,2)::text AS q, abs(amount)::numeric(20,2)::text AS v')->first();
        $this->assertSame('-5.00', $out->q, 'a void is not an edit: its goods go out unmarked');
        $this->assertSame('20.00', $stock()->q);
        $this->assertSame(bcsub($edit->v, $out->v, 2), $stock()->v);
    }

    public function test_a_bundle_is_not_bought_on_an_expense(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $bundle = $this->postJson('/api/v1/items', ['name' => 'Gift set', 'type' => 'bundle', 'sale_price' => '150', 'income_account_id' => $c['sales']], $h)->assertCreated();
        $this->postJson('/api/v1/expenses', ['contact_id' => $c['supplier'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Gift set', 'item_id' => $bundle->json('id'), 'quantity' => '1', 'unit_price' => '60', 'account_id' => $c['rent']]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.item_id');
    }

    public function test_another_companys_item_warehouse_and_expense_are_out_of_reach(): void
    {
        $a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        $ha = ['X-Company-Id' => $a['company']];
        $line = fn (array $c, array $over = []) => [['description' => 'Coffee', 'item_id' => $c['stock_item'], 'quantity' => '1', 'unit_price' => '60', 'account_id' => $c['rent'], ...$over]];
        $mine = $this->postJson('/api/v1/expenses', ['contact_id' => $a['supplier'], 'paid_from_account_id' => $a['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $a['store'], 'lines' => $line($a)], $ha)->assertCreated()->json('id');

        $b = $this->companyWithRecords('b@example.test', 'Bole Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $payload = fn (array $lines, string $store) => ['contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $store, 'lines' => $lines];
        $this->postJson('/api/v1/expenses', $payload($line($b, ['item_id' => $a['stock_item']]), $b['store']), $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.item_id');
        $this->postJson('/api/v1/expenses', $payload($line($b), $a['store']), $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('warehouse_id');
        $this->getJson("/api/v1/expenses/{$mine}", $hb)->assertNotFound();
        $this->postJson("/api/v1/expenses/{$mine}/void", ['reason' => 'Not ours'], $hb)->assertNotFound();
        $this->assertSame('21.00', (string) $this->owner()->table('stock_balances')->where(['company_id' => $a['company'], 'item_id' => $a['stock_item'], 'warehouse_id' => $a['store']])
            ->selectRaw('quantity::numeric(18,2)::text AS q')->value('q'));
    }
}
