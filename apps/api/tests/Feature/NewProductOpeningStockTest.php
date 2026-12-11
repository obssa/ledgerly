<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 4: a new stock product starts with what is on hand. The product, its stock move and its ledger entry are saved
 * together or not at all; it posts as opening stock does (Dr Inventory, Cr Opening balance equity).
 */
final class NewProductOpeningStockTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_a_new_stock_product_is_on_hand_and_in_the_ledger_at_once(): void
    {
        $before = $this->balance('inventory');
        $equity = $this->balance('opening_balance_equity');
        $laptop = $this->add(['quantity' => '4', 'unit_cost' => '45000.50', 'warehouse_id' => $this->c['store'], 'date' => '2026-11-10'])->assertCreated()
            ->assertJsonPath('balances.0.quantity', '4.00')->assertJsonPath('balances.0.value', '180002.00')
            ->assertJsonPath('balances.0.warehouse.id', $this->c['store'])->json('id');

        // The ledger's inventory grew by exactly the bin card's value, against opening balance equity.
        $this->assertSame('180002.00', bcsub($this->balance('inventory'), $before, 2));
        $this->assertSame('-180002.00', bcsub($this->balance('opening_balance_equity'), $equity, 2));
        $move = $this->owner()->table('stock_moves')->where('item_id', $laptop)->get();
        $this->assertCount(1, $move);
        $this->assertSame(['opening', '2026-11-10'], [$move[0]->kind, (string) $move[0]->moved_on]);

        // Both are in the audit log.
        $said = $this->owner()->table('audit_log')->where('subject_id', $laptop)->orderBy('id')->pluck('action')->all();
        $this->assertEqualsCanonicalizing(['created', 'opening_stock'], $said);

        // It can be sold and delivered straight away.
        $invoice = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-11', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'lines' => [['description' => 'Laptop', 'quantity' => '1', 'unit_price' => '60000', 'account_id' => $this->c['sales'], 'item_id' => $laptop]]], $this->h)
            ->assertCreated()->assertJsonPath('warnings', [])->json('id');
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $this->h)->assertOk();
    }

    public function test_it_takes_the_main_warehouse_and_the_purchase_price_and_may_be_left_out(): void
    {
        $main = $this->owner()->table('warehouses')->where(['company_id' => $this->c['company'], 'is_default' => true])->value('id');
        $this->add(['quantity' => '2', 'date' => '2026-11-10'], ['purchase_price' => '300'])->assertCreated()
            ->assertJsonPath('balances.0.value', '600.00')->assertJsonPath('balances.0.warehouse.id', $main);
        $this->add(null, ['name' => 'Mouse'])->assertCreated()->assertJsonPath('balances', []);
        // A cost of nothing (samples, a gift) is stock without a value: no entry to post.
        $this->add(['quantity' => '2', 'unit_cost' => '0', 'date' => '2026-11-10'], ['name' => 'Sample'])->assertCreated()->assertJsonPath('balances.0.value', '0.00');
    }

    public function test_what_is_wrong_is_said_on_its_field_and_nothing_is_saved(): void
    {
        $good = ['quantity' => '4', 'unit_cost' => '10', 'warehouse_id' => $this->c['store'], 'date' => '2026-11-10'];
        foreach ([
            [['quantity' => '0'], 'opening.quantity'], [['quantity' => '-1'], 'opening.quantity'], [['quantity' => null], 'opening.quantity'], [['quantity' => '1.234'], 'opening.quantity'],
            [['unit_cost' => null], 'opening.unit_cost'], [['unit_cost' => '-5'], 'opening.unit_cost'],
            [['date' => '2099-01-01'], 'opening.date'], [['date' => null], 'opening.date'],
            [['reason' => 'mine'], 'opening'],   // only what the form has
        ] as [$wrong, $field]) {
            $this->add([...$good, ...$wrong])->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $this->add($good, ['type' => 'service'])->assertUnprocessable()->assertJsonValidationErrors('opening.quantity');
        // Said by the stock ledger after the product was written: the product goes with it.
        $this->add($good, ['tracking' => 'batch'])->assertUnprocessable()->assertJsonValidationErrors('opening.batch');
        $this->add([...$good, 'batch' => 'SN-1, SN-2'], ['tracking' => 'serial'])->assertUnprocessable()->assertJsonValidationErrors('opening.batch');
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-15']);
        $refused = $this->add($good);
        $this->assertContains($refused->status(), [409, 422]);
        $this->assertSame(0, $this->owner()->table('items')->where('name', 'Laptop')->count());

        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => null]);
        $this->add([...$good, 'quantity' => '2', 'batch' => 'SN-1, SN-2'], ['tracking' => 'serial'])->assertCreated()->assertJsonPath('balances.0.quantity', '2.00');

        // Stock of a product that exists is recorded on its Stock tab, not by changing the product.
        $this->putJson("/api/v1/items/{$this->c['stock_item']}", ['name' => 'Coffee', 'opening' => $good], $this->h)->assertUnprocessable()->assertJsonValidationErrors('opening');
    }

    public function test_only_who_may_adjust_stock_and_only_in_the_companys_own_warehouse(): void
    {
        $other = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->where('email', 'owner@example.test')->firstOrFail(), 'sanctum');
        $good = ['quantity' => '4', 'unit_cost' => '10', 'date' => '2026-11-10'];
        $this->add([...$good, 'warehouse_id' => $other['store']])->assertUnprocessable()->assertJsonValidationErrors('opening.warehouse_id');

        // Purchasing may add products; what posts to the ledger it may not.
        $this->actingAs($this->member('purchasing'), 'sanctum');
        $this->add($good)->assertForbidden();
        $this->add(null)->assertCreated();
        $this->assertSame(0, $this->owner()->table('stock_moves')->where(['company_id' => $other['company'], 'quantity' => '4'])->count());
    }

    /** @param array<string, mixed>|null $opening */
    private function add(?array $opening, array $over = []): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/items', ['name' => 'Laptop', 'type' => 'inventory', ...$over, ...($opening === null ? [] : ['opening' => $opening])], $this->h);
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test");
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    private function balance(string $key): string
    {
        $account = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');

        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }
}
