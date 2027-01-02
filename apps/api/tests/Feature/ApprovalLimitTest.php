<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The one optional approval step on documents (ApproveInvoice): above the company's limit, a document is not posted by
 * the person who made it. Sales documents are held by approval.invoice_above; what is bought (a bill, a supplier
 * credit, an expense) by approval.bill_above. An expense used to be checked against the sales limit. The refusal has
 * its own type, AboveApprovalLimit, so a form can send the draft for approval in the same step; the draft is kept, and
 * someone else posts it. A cash sale records money already received and is never held.
 * Roles: PermissionMatrixTest. Another company's ids in every route: TenantIsolationTest.
 */
final class ApprovalLimitTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $b;

    private array $h;

    private User $ownerUser;

    private User $accountant;

    protected function setUp(): void
    {
        parent::setUp();
        // No e-invoicing: these documents are only posted; the registration has its own tests.
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->ownerUser = $this->lastUser;
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->accountant = $this->createUser('Accountant', 'acc@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $this->accountant->getKey(), 'role' => 'accountant']);

        // Sales above 1,000.00 and purchases above 5,000.00 need someone else.
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'approval' => ['invoice_above' => '1000', 'bill_above' => '5000']], $this->h)->assertOk()
            ->assertJsonPath('approval.invoice_above', '1000')->assertJsonPath('approval.bill_above', '5000');
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    /** @return array<string, mixed> */
    private function expense(string $amount, array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => "R-{$amount}", 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Electricity, October', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account('6200')]], ...$over];
    }

    /** @return array<string, mixed> */
    private function invoice(string $amount): array
    {
        return ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Catering', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales']]]];
    }

    /** @return array<string, mixed> */
    private function bill(string $amount): array
    {
        return ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'reference' => "SB-{$amount}",
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['rent']]]];
    }

    private function entries(): int
    {
        return $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->count();
    }

    public function test_an_expense_is_held_by_the_purchases_limit_and_its_draft_is_kept_for_someone_else(): void
    {
        $this->as($this->ownerUser);
        // 2,000.00 is above the sales limit and under the purchases one: an expense is a purchase, so it posts.
        $this->postJson('/api/v1/expenses', $this->expense('2000'), $this->h)->assertCreated()->assertJsonPath('status', 'posted');

        // 6,000.00 is above the purchases limit. Saved as a draft first, as the form does: the posting is refused with
        // its own type, and the draft stays with nothing in the books.
        $draft = $this->postJson('/api/v1/expenses', $this->expense('6000', ['intent' => 'draft']), $this->h)->assertCreated()->assertJsonPath('status', 'draft')->json();
        $before = $this->entries();
        $this->postJson("/api/v1/expenses/{$draft['id']}/post", [], $this->h)->assertUnprocessable()->assertJsonPath('type', 'AboveApprovalLimit')
            ->assertJsonPath('message', "{$draft['number']} is above the approval limit; someone other than its creator must post it.");
        $this->assertSame($before, $this->entries());
        $this->assertSame('draft', $this->owner()->table('documents')->where('id', $draft['id'])->value('status'));

        // Saved and posted in one request, the refusal leaves nothing behind (the request is one transaction).
        $count = fn () => $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'type' => 'expense'])->count();
        $had = $count();
        $this->postJson('/api/v1/expenses', $this->expense('7000'), $this->h)->assertUnprocessable()->assertJsonPath('type', 'AboveApprovalLimit');
        $this->assertSame($had, $count());

        // Someone else who records expenses posts the draft, under the number it was saved with.
        $this->as($this->accountant)->postJson("/api/v1/expenses/{$draft['id']}/post", [], $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', $draft['number']);
        $this->assertSame($before + 1, $this->entries());

        // Another company neither sees nor posts it.
        $mine = $this->as($this->ownerUser)->postJson('/api/v1/expenses', $this->expense('6500', ['intent' => 'draft']), $this->h)->assertCreated()->json('id');
        $hb = ['X-Company-Id' => $this->b['company']];
        $this->as(User::query()->findOrFail($this->b['user']))->getJson("/api/v1/expenses/{$mine}", $hb)->assertNotFound();
        $this->postJson("/api/v1/expenses/{$mine}/post", [], $hb)->assertNotFound();
        $this->assertSame('draft', $this->owner()->table('documents')->where('id', $mine)->value('status'));
    }

    public function test_an_invoice_above_the_limit_is_sent_for_approval_by_who_made_it_and_posted_by_someone_else(): void
    {
        $this->as($this->ownerUser);
        // Under the limit the person who made it posts it.
        $small = $this->postJson('/api/v1/invoices', $this->invoice('800'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$small}/approve", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');

        // Above it the approval is refused with its own type, and the draft is sent for approval instead.
        $id = $this->postJson('/api/v1/invoices', $this->invoice('1500'), $this->h)->assertCreated()->json('id');
        $before = $this->entries();
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertUnprocessable()->assertJsonPath('type', 'AboveApprovalLimit');
        $this->postJson("/api/v1/invoices/{$id}/submit", [], $this->h)->assertOk()->assertJsonPath('status', 'awaiting_approval');
        // Waiting, it is still not theirs to post.
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertUnprocessable()->assertJsonPath('type', 'AboveApprovalLimit');
        $this->assertSame($before, $this->entries());

        $this->as($this->accountant)->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');
        $this->assertSame($before + 1, $this->entries());
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $id, 'action' => 'submitted_for_approval'])->count());

        // Another company cannot approve it or send it.
        $other = $this->as($this->ownerUser)->postJson('/api/v1/invoices', $this->invoice('1600'), $this->h)->assertCreated()->json('id');
        $hb = ['X-Company-Id' => $this->b['company']];
        $this->as(User::query()->findOrFail($this->b['user']))->postJson("/api/v1/invoices/{$other}/approve", [], $hb)->assertNotFound();
        $this->postJson("/api/v1/invoices/{$other}/submit", [], $hb)->assertNotFound();
    }

    public function test_a_bill_is_held_by_the_purchases_limit_and_a_cash_sale_by_none(): void
    {
        $this->as($this->ownerUser);
        // A bill of 2,000.00: above the sales limit, under its own.
        $bill = $this->postJson('/api/v1/bills', $this->bill('2000'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');
        $large = $this->postJson('/api/v1/bills', $this->bill('6000'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$large}/approve", [], $this->h)->assertUnprocessable()->assertJsonPath('type', 'AboveApprovalLimit');
        $this->postJson("/api/v1/bills/{$large}/submit", [], $this->h)->assertOk()->assertJsonPath('status', 'awaiting_approval');
        $this->as($this->accountant)->postJson("/api/v1/bills/{$large}/approve", [], $this->h)->assertOk()->assertJsonPath('status', 'posted');

        // A cash sale of 2,300.00, above the sales limit: the money is already in, so it posts.
        $this->as($this->ownerUser)->postJson('/api/v1/sales-receipts', ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'],
            'payment_method' => 'mobile_money', 'reference' => 'TB-88231', 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '2', 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']]],
        ], $this->h)->assertCreated()->assertJsonPath('status', 'posted');
    }
}
