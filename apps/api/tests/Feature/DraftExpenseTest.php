<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Save as draft (E1): an expense or a cash sale saved with intent=draft is kept unposted, as a bill draft is. It touches
 * no ledger and moves no stock; it is changed (with its lock_version), posted later with the number it was saved with,
 * or voided as it is. Posted, it is never saved back as a draft. Sent without intent, both still record and post at once.
 */
final class DraftExpenseTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // No e-invoicing: a registered cash sale is not voided (082); CashSaleEInvoiceTest covers registration.
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> */
    private function expense(array $over = [], array $line = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => 'R-0091', 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Electricity, October', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200'), ...$line]], ...$over];
    }

    /** @return array<string, mixed> */
    private function sale(array $over = [], array $line = []): array
    {
        return ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'mobile_money',
            'reference' => 'TB-88231', 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '2', 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item'], ...$line]], ...$over];
    }

    public function test_an_expense_saved_as_a_draft_posts_nothing_until_it_is_posted(): void
    {
        $entries = $this->entries();

        $draft = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'draft')->assertJsonPath('journal_entry_id', null)->assertJsonPath('total', '2000.00')
            ->assertJsonPath('can.edit', true)->assertJsonPath('can.post', true)->json();
        // Numbered as a direct post is: the next in the sequence (the fixture's expense took the first).
        $this->assertSame('EXP-11-2026-0002', $draft['number']);
        $this->assertSame($entries, $this->entries(), 'a draft touches no ledger');
        $this->assertSame(1, $this->audits($draft['id'], 'created'));
        $this->assertContains($draft['id'], array_column($this->getJson('/api/v1/expenses?status=draft', $this->h)->assertOk()->json('data'), 'id'));
        $this->assertNotContains($draft['id'], array_column($this->getJson('/api/v1/expenses?status=posted', $this->h)->assertOk()->json('data'), 'id'));

        // Changed, with the version it was read at; a second save from the old version is refused.
        $changed = $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['lock_version' => $draft['lock_version']], ['unit_price' => '2500']), $this->h)
            ->assertOk()->assertJsonPath('status', 'draft')->assertJsonPath('total', '2500.00')->assertJsonPath('number', 'EXP-11-2026-0002')->json();
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['lock_version' => $draft['lock_version']]), $this->h)->assertStatus(409);
        $this->assertSame(1, $this->audits($draft['id'], 'draft_saved'));
        $this->assertSame($entries, $this->entries());

        // Posted: the entry recording it would have made, under the number it was saved with.
        $posted = $this->postJson("/api/v1/expenses/{$draft['id']}/post", ['lock_version' => $changed['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', 'EXP-11-2026-0002')->assertJsonPath('amount_due', '0.00')
            ->assertJsonPath('can.edit', false)->assertJsonPath('can.post', false)->json();
        $this->assertNotNull($posted['journal_entry_id']);
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $posted['journal_entry_id'])->get()->keyBy('account_id');
        $this->assertSame('2500.00', $lines[$this->account('6200')]->debit);
        $this->assertSame('2500.00', $lines[$this->account('1000')]->credit);
        $this->assertSame(1, $this->audits($draft['id'], 'posted'));

        // A direct post still records and posts at once, and takes the next number.
        $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->assertJsonPath('status', 'posted')->assertJsonPath('number', 'EXP-11-2026-0003');

        // Posted, it is never saved back as a draft, nor posted twice.
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['intent' => 'draft']), $this->h)->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->postJson("/api/v1/expenses/{$draft['id']}/post", [], $this->h)->assertUnprocessable();
        $this->getJson("/api/v1/expenses/{$draft['id']}", $this->h)->assertOk()->assertJsonPath('status', 'posted')->assertJsonPath('total', '2500.00');
    }

    public function test_a_draft_expense_is_saved_and_posted_in_one_step_or_voided_as_it_is(): void
    {
        $entries = $this->entries();
        $one = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/expenses/{$one}", $this->expense(['intent' => 'post'], ['unit_price' => '300']), $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('total', '300.00');
        $this->assertSame($entries + 1, $this->entries());

        $two = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/expenses/{$two}/void", ['reason' => 'Entered twice'], $this->h)->assertOk()->assertJsonPath('status', 'void');
        $this->assertSame($entries + 1, $this->entries(), 'nothing was posted, so nothing is reversed');
        $this->putJson("/api/v1/expenses/{$two}", $this->expense(), $this->h)->assertUnprocessable();
        $this->postJson("/api/v1/expenses/{$two}/post", [], $this->h)->assertUnprocessable();

        // A draft is checked as a posted expense is.
        $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft', 'paid_from_account_id' => $this->account('6200')]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'later']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('intent');
    }

    public function test_a_cash_sale_saved_as_a_draft_moves_no_money_or_stock_until_it_is_posted(): void
    {
        $entries = $this->entries();
        $onHand = $this->onHand();

        $draft = $this->postJson('/api/v1/sales-receipts', $this->sale(['intent' => 'draft']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'draft')->assertJsonPath('journal_entry_id', null)->assertJsonPath('total', '2300.00')
            ->assertJsonPath('can.edit', true)->assertJsonPath('can.post', true)->json();
        $this->assertMatchesRegularExpression('/^SR-/', (string) $draft['number']);
        $this->assertSame($entries, $this->entries());
        $this->assertSame($onHand, $this->onHand(), 'a draft moves no stock');
        $this->assertSame(1, $this->audits($draft['id'], 'created'));
        $this->assertContains($draft['id'], array_column($this->getJson('/api/v1/sales-receipts?status=draft', $this->h)->assertOk()->json('data'), 'id'));

        $changed = $this->putJson("/api/v1/sales-receipts/{$draft['id']}", $this->sale(['lock_version' => $draft['lock_version']], ['quantity' => '3']), $this->h)
            ->assertOk()->assertJsonPath('status', 'draft')->assertJsonPath('total', '3450.00')->assertJsonPath('number', $draft['number'])->json();
        $this->assertSame(1, $this->audits($draft['id'], 'draft_saved'));

        $posted = $this->postJson("/api/v1/sales-receipts/{$draft['id']}/post", ['lock_version' => $changed['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', $draft['number'])->assertJsonPath('amount_due', '0.00')->json();
        $this->assertSame($entries + 1, $this->entries());
        $this->assertSame(bcsub($onHand, '3', 2), $this->onHand(), 'posted, the goods leave');
        $net = $this->owner()->table('journal_lines')->where(['journal_entry_id' => $posted['journal_entry_id'], 'account_id' => $this->c['bank']])
            ->selectRaw('coalesce(sum(debit - credit), 0)::text AS n')->value('n');
        $this->assertSame('3450.00', $net);
        $this->assertSame(1, $this->audits($draft['id'], 'posted'));

        $this->putJson("/api/v1/sales-receipts/{$draft['id']}", $this->sale(['intent' => 'draft']), $this->h)->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->postJson("/api/v1/sales-receipts/{$draft['id']}/post", [], $this->h)->assertUnprocessable();

        // Without intent, a cash sale is still recorded and posted at once.
        $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->assertJsonPath('status', 'posted');
        // A draft with nothing on it (the fixture's) is not posted.
        $this->postJson("/api/v1/sales-receipts/{$this->c['sales_receipt']}/post", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines');
    }

    public function test_another_company_cannot_see_change_post_or_void_a_draft(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $expense = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertCreated()->json();
        $sale = $this->postJson('/api/v1/sales-receipts', $this->sale(['intent' => 'draft']), $this->h)->assertCreated()->json();

        // A's own draft cannot be moved onto B's money account.
        $this->putJson("/api/v1/expenses/{$expense['id']}", $this->expense(['paid_from_account_id' => $b['bank']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->putJson("/api/v1/sales-receipts/{$sale['id']}", $this->sale(['paid_from_account_id' => $b['bank']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->assertSame($this->c['bank'], $this->owner()->table('documents')->where('id', $sale['id'])->value('paid_from_account_id'));

        // B's owner finds neither, whatever they try.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        foreach ([['expenses', $expense['id']], ['sales-receipts', $sale['id']]] as [$path, $id]) {
            $this->getJson("/api/v1/{$path}/{$id}", $hb)->assertNotFound();
            $this->putJson("/api/v1/{$path}/{$id}", [], $hb)->assertNotFound();
            $this->postJson("/api/v1/{$path}/{$id}/post", [], $hb)->assertNotFound();
            $this->postJson("/api/v1/{$path}/{$id}/void", ['reason' => 'Not ours'], $hb)->assertNotFound();
            $this->assertNotContains($id, array_column($this->getJson("/api/v1/{$path}?status=draft", $hb)->assertOk()->json('data'), 'id'));
        }
        $this->assertSame('draft', $this->owner()->table('documents')->where('id', $expense['id'])->value('status'));
        $this->assertSame('draft', $this->owner()->table('documents')->where('id', $sale['id'])->value('status'));
    }

    public function test_who_may_save_change_and_post_a_draft(): void
    {
        $id = $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertCreated()->json('id');
        $saleId = $this->postJson('/api/v1/sales-receipts', $this->sale(['intent' => 'draft']), $this->h)->assertCreated()->json('id');

        // An approver reads expenses but does not record them: no draft, no change, no posting.
        $this->actingAs($this->member('approver'), 'sanctum');
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('can.edit', false)->assertJsonPath('can.post', false);
        $this->postJson('/api/v1/expenses', $this->expense(['intent' => 'draft']), $this->h)->assertForbidden();
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(), $this->h)->assertForbidden();
        $this->postJson("/api/v1/expenses/{$id}/post", [], $this->h)->assertForbidden();
        $this->postJson("/api/v1/sales-receipts/{$saleId}/post", [], $this->h)->assertForbidden();

        // Sales staff record cash sales (invoices.create and payments.receive): their drafts too.
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->postJson('/api/v1/sales-receipts', $this->sale(['intent' => 'draft']), $this->h)->assertCreated()->assertJsonPath('status', 'draft');
        $this->postJson("/api/v1/sales-receipts/{$saleId}/post", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');
        $this->postJson("/api/v1/expenses/{$id}/post", [], $this->h)->assertForbidden();

        // A bookkeeper records expenses: changes and posts the draft.
        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        $this->putJson("/api/v1/expenses/{$id}", $this->expense([], ['unit_price' => '150']), $this->h)->assertOk()->assertJsonPath('total', '150.00');
        $this->postJson("/api/v1/expenses/{$id}/post", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');
    }

    private function entries(): int
    {
        return $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->count();
    }

    private function audits(string $id, string $action): int
    {
        return $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => $action])->count();
    }

    private function onHand(): string
    {
        return (string) collect($this->getJson('/api/v1/items', $this->h)->assertOk()->json('data'))->firstWhere('id', $this->c['stock_item'])['on_hand'];
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
