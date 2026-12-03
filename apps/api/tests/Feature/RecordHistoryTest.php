<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Audit\RecordHistory;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Created by / last modified by, and the history, on every kind of transaction (QuickBooks' "Created by … / Last
 * modified by …" and its audit history): who made it and when, who changed it last and when (sending it is not a
 * change), and the payments and credits applied to a document shown in its own history.
 */
final class RecordHistoryTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    private User $me;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->me = $this->lastUser;
    }

    public function test_an_invoice_says_who_created_and_last_changed_it_and_shows_the_payment_applied_to_it(): void
    {
        $history = $this->getJson("/api/v1/invoices/{$this->c['invoice']}/history", $this->h)->assertOk();
        $this->assertSame($this->me->name, $history->json('created.by'));
        $this->assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/', (string) $history->json('created.at'), 'ISO 8601, to the second');
        $this->assertSame('posted', $history->json('modified.action'));
        $this->assertSame($this->me->name, $history->json('modified.by'));
        $this->assertGreaterThanOrEqual($history->json('created.at'), $history->json('modified.at'));

        // The payment of 50.00 that settled part of it is in its history, marked with the payment it came from.
        $paid = collect($history->json('audit'))->firstWhere('action', 'payment_received');
        $this->assertNotNull($paid, 'the payment applied to the invoice is in its history');
        $this->assertSame(['type' => 'payment', 'id' => $this->c['payment']], $paid['via']);
        $this->assertSame($this->me->name, $paid['user_name']);
        // A payment does not change the invoice itself: it is still last modified when it was posted.
        $this->assertSame('posted', $history->json('modified.action'));
    }

    public function test_sending_a_document_is_not_a_change_but_editing_it_is(): void
    {
        $this->assertFalse(RecordHistory::isChange('invoice_emailed'));
        $this->assertFalse(RecordHistory::isChange('quote_shared'));
        $this->assertFalse(RecordHistory::isChange('invoice_reminder_sent'));
        $this->assertTrue(RecordHistory::isChange('edited_after_posting'));
        $this->assertTrue(RecordHistory::isChange('quote_sent'), 'sending a quote moves it to Sent: a change');

        // Someone else edits the draft: they are now its last modifier, the owner still its creator.
        $selam = $this->member('Selam Bekele', 'accountant');
        $this->actingAs($selam, 'sanctum');
        $draft = $this->getJson("/api/v1/invoices/{$this->c['draft']}", $this->h)->assertOk();
        $this->putJson("/api/v1/invoices/{$this->c['draft']}", ['contact_id' => $this->c['contact'], 'issue_date' => $draft->json('issue_date'), 'currency' => 'ETB',
            'lock_version' => $draft->json('lock_version'),
            'lines' => [['description' => 'Roasting', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->c['sales']]]], $this->h)->assertOk();
        $history = $this->getJson("/api/v1/invoices/{$this->c['draft']}/history", $this->h)->assertOk();
        $this->assertSame($this->me->name, $history->json('created.by'));
        $this->assertSame('Selam Bekele', $history->json('modified.by'));
        $this->assertSame('draft_saved', $history->json('modified.action'));

        // Reports read the same last change, for many records at once.
        $last = DatabaseTenantContext::run($this->me->getKey(), $this->c['company'],
            fn () => RecordHistory::lastChanges($this->c['company'], [$this->c['draft'], $this->c['invoice'], (string) Str::uuid()]));
        $this->assertSame('Selam Bekele', $last[$this->c['draft']]['by']);
        $this->assertSame($this->me->name, $last[$this->c['invoice']]['by']);
        $this->assertCount(2, $last, 'an id with no record is left out');
    }

    public function test_every_kind_of_transaction_has_its_history(): void
    {
        // A cash sale entered the way people enter one (the fixture's is written straight to the table).
        $sale = $this->postJson('/api/v1/sales-receipts', ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '300', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $routes = [
            "quotes/{$this->c['quote']}", "sales-orders/{$this->c['sales_order']}", "purchase-orders/{$this->c['purchase_order']}",
            "bills/{$this->c['posted_bill']}", "sales-receipts/{$sale}", "expenses/{$this->c['expense']}",
            "payments-received/{$this->c['payment']}", "payments-made/{$this->c['payment_made']}", "refunds/{$this->c['refund']}",
            "journal-entries/{$this->c['entry']}",
        ];
        foreach ($routes as $route) {
            $r = $this->getJson("/api/v1/{$route}/history", $this->h)->assertOk();
            $this->assertSame($this->me->name, $r->json('created.by'), "{$route}: created by");
            $this->assertNotNull($r->json('created.at'), "{$route}: created at");
            $this->assertNotNull($r->json('modified.at'), "{$route}: last modified at");
            $this->assertNotEmpty($r->json('audit'), "{$route}: has records");
        }

        // A manual journal now records being posted.
        $entry = $this->getJson("/api/v1/journal-entries/{$this->c['entry']}/history", $this->h)->json('audit');
        $this->assertContains('journal_posted', array_column($entry, 'action'));
        // Delivery notes and goods receipts: who made them and when (their records are tested with real deliveries).
        foreach (["delivery-notes/{$this->c['delivery_note']}", "goods-receipts/{$this->c['goods_receipt']}"] as $route) {
            $r = $this->getJson("/api/v1/{$route}/history", $this->h)->assertOk();
            $this->assertSame($this->me->name, $r->json('created.by'), "{$route}: created by");
            $this->assertSame([], $r->json('audit'), "{$route}: nothing of its order's that is not about it");
        }
    }

    public function test_created_is_the_same_moment_whatever_zone_the_database_writes_in(): void
    {
        // The live database writes its times in Addis Ababa (+03:00). A time read through a model keeps that offset only
        // while it is a date: written as a string and read back as UTC, it came out three hours late.
        DB::statement("SET TIME ZONE 'Africa/Addis_Ababa'");
        $utc = fn (string $table, string $column, string $id) => $this->owner()->table($table)->where('id', $id)
            ->selectRaw("to_char({$column} AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at")->value('at');

        $this->assertSame($utc('journal_entries', 'posted_at', $this->c['entry']),
            $this->getJson("/api/v1/journal-entries/{$this->c['entry']}/history", $this->h)->assertOk()->json('created.at'));
        $this->assertSame($utc('documents', 'created_at', $this->c['invoice']),
            $this->getJson("/api/v1/invoices/{$this->c['invoice']}/history", $this->h)->assertOk()->json('created.at'));
    }

    public function test_a_viewer_without_the_permission_cannot_read_a_history(): void
    {
        $clerk = $this->member('Clerk Person', 'purchasing');
        $this->actingAs($clerk, 'sanctum');
        $this->getJson("/api/v1/journal-entries/{$this->c['entry']}/history", $this->h)->assertForbidden();
        $this->getJson("/api/v1/payments-made/{$this->c['payment_made']}/history", $this->h)->assertForbidden();
    }

    private function member(string $name, string $role): User
    {
        $user = $this->createUser($name, Str::slug($name).'@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role,
            'status' => 'active']);
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->me, 'sanctum');

        return $user;
    }
}
