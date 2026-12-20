<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Notifications\InvoiceReminder;
use App\Notifications\InvoiceSent;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Who a document is emailed to, the same for a quote, a sales order, an invoice and a reminder: the address typed
 * when sending, else the document's own Customer email, else the one saved on the customer (DocumentRecipients).
 * An address typed for a document never changes the customer's record.
 */
final class DocumentEmailRecipientsTest extends TestCase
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
        Notification::fake();
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->owner()->table('contacts')->where('id', $this->c['contact'])->update(['email' => 'saved@customer.example']);
    }

    private function document(array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'due_date' => '2026-11-30', 'currency' => 'ETB', ...$over,
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '1', 'unit_price' => '500', 'account_id' => $this->c['sales']]]];
    }

    /** @return list<string> the addresses the last email of this kind went to */
    private function mailedTo(string $notification): array
    {
        $keys = [];
        Notification::assertSentOnDemand($notification, function ($n, array $channels, AnonymousNotifiable $to) use (&$keys) {
            $keys = array_keys((array) $to->routes['mail']);

            return true;
        });

        return $keys;
    }

    public function test_a_quote_goes_to_its_own_customer_email_with_its_cc_and_bcc(): void
    {
        $id = $this->postJson('/api/v1/quotes', $this->document(['email_to' => 'buyer.new@customer.example', 'email_cc' => 'boss@customer.example',
            'email_bcc' => 'books@abyssinia.example']), $this->h)->assertCreated()->assertJsonPath('email_to', 'buyer.new@customer.example')->json('id');

        $this->postJson("/api/v1/quotes/{$id}/email", [], $this->h)->assertOk()->assertJsonPath('sent_to', 'buyer.new@customer.example');
        $this->assertSame(['buyer.new@customer.example'], $this->mailedTo(InvoiceSent::class));
        Notification::assertSentOnDemand(InvoiceSent::class, fn (InvoiceSent $n) => $n->cc === ['boss@customer.example'] && $n->bcc === ['books@abyssinia.example']);

        // The customer's record keeps its own address, and the audit record shows both.
        $this->assertSame('saved@customer.example', $this->owner()->table('contacts')->where('id', $this->c['contact'])->value('email'));
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'quote_emailed'])->first();
        $this->assertNotNull($audit);
        $after = json_decode((string) $audit->after, true);
        $this->assertSame('buyer.new@customer.example', $after['sent_to']);
        $this->assertSame('saved@customer.example', $after['saved_email']);
        $this->assertSame('boss@customer.example', $after['cc']);
    }

    public function test_a_sales_order_goes_to_its_own_customer_email(): void
    {
        $id = $this->postJson('/api/v1/sales-orders', $this->document(['email_to' => 'orders@customer.example']), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/sales-orders/{$id}/accept", [], $this->h)->assertOk();

        $this->postJson("/api/v1/sales-orders/{$id}/email", [], $this->h)->assertOk()->assertJsonPath('sent_to', 'orders@customer.example');
        $this->assertSame(['orders@customer.example'], $this->mailedTo(InvoiceSent::class));
    }

    public function test_without_its_own_email_a_document_goes_to_the_saved_address_and_an_address_typed_when_sending_is_for_that_email_only(): void
    {
        $first = $this->postJson('/api/v1/quotes', $this->document(), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/quotes/{$first}/email", [], $this->h)->assertOk()->assertJsonPath('sent_to', 'saved@customer.example');
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $first, 'action' => 'quote_emailed'])->first();
        $this->assertArrayNotHasKey('saved_email', json_decode((string) $audit->after, true));

        $second = $this->postJson('/api/v1/quotes', $this->document(), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/quotes/{$second}/email", ['to' => 'not an address'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->postJson("/api/v1/quotes/{$second}/email", ['to' => 'once@customer.example; second@customer.example'], $this->h)->assertOk()
            ->assertJsonPath('sent_to', 'once@customer.example, second@customer.example');
        $this->assertNull($this->owner()->table('documents')->where('id', $second)->value('email_to'));
        $this->assertSame('saved@customer.example', $this->owner()->table('contacts')->where('id', $this->c['contact'])->value('email'));

        // A posted invoice the same: sent where it is typed, and the invoice itself stays as it was posted.
        $this->postJson("/api/v1/invoices/{$this->c['invoice']}/email", ['to' => 'ap@customer.example'], $this->h)->assertOk()->assertJsonPath('sent_to', 'ap@customer.example');
        $this->assertNull($this->owner()->table('documents')->where('id', $this->c['invoice'])->value('email_to'));
        $sent = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $this->c['invoice'], 'action' => 'invoice_emailed'])->value('after'), true);
        $this->assertSame('ap@customer.example', $sent['sent_to']);
        $this->assertSame('saved@customer.example', $sent['saved_email']);
    }

    public function test_a_reminder_follows_the_invoices_own_email(): void
    {
        $id = $this->postJson('/api/v1/invoices', $this->document(['email_to' => 'ap@hotel.example, manager@hotel.example']), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        $this->postJson("/api/v1/invoices/{$id}/remind", [], $this->h)->assertOk()->assertJsonPath('reminders.0.sent_to', 'ap@hotel.example, manager@hotel.example');
        $this->assertSame(['ap@hotel.example', 'manager@hotel.example'], $this->mailedTo(InvoiceReminder::class));
    }

    public function test_another_company_cannot_send_this_companys_documents(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs($this->userOf($this->c), 'sanctum');
        $id = $this->postJson('/api/v1/quotes', $this->document(['email_to' => 'buyer.new@customer.example']), $this->h)->assertCreated()->json('id');

        $this->actingAs($this->userOf($b), 'sanctum');
        $this->postJson("/api/v1/quotes/{$id}/email", ['to' => 'elsewhere@example.test'], ['X-Company-Id' => $b['company']])->assertNotFound();
        Notification::assertSentOnDemandTimes(InvoiceSent::class, 0);
    }

    private function userOf(array $company): \App\Models\User
    {
        return \App\Models\User::query()->findOrFail($company['user']);
    }
}
