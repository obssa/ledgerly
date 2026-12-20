<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Notifications\InvoiceSent;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 6: every sales document prints in one layout (DocumentPdf): invoices, credit notes, quotes and sales orders.
 * The page carries tax for each rate, the total in words, the customer's PO number, the terms for its kind and a place
 * to sign; a draft is marked DRAFT and a cancelled one VOID. Only the document's own company gets the file.
 */
final class DocumentPdfTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private function html(array $c, string $id): string
    {
        return DatabaseTenantContext::run($c['user'], $c['company'], fn () => app(DocumentPdf::class)->html(
            Company::query()->findOrFail($c['company']), Document::query()->findOrFail($id)));
    }

    public function test_every_sales_document_prints_in_one_layout_with_its_figures_in_words(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];

        // A posted invoice: tax for its rate by name, the balance due, the total in words.
        $invoice = $this->html($c, $c['invoice']);
        $this->assertStringContainsString('<h1>Invoice ', $invoice);
        $this->assertStringContainsString('<td>Local levy</td>', $invoice);
        $this->assertStringContainsString('Balance due', $invoice);
        $this->assertStringContainsString('One thousand and fifty birr only', $invoice);
        $this->assertStringContainsString('<span class="label">Bill to</span>', $invoice);
        $this->assertStringNotContainsString('class="mark"', $invoice, 'a posted invoice is live: no mark across it');
        $this->assertStringNotContainsString('Accepted by', $invoice);

        // A draft invoice prints too, marked DRAFT: Print opens the PDF in every state.
        $file = $this->get("/api/v1/invoices/{$c['draft']}/pdf", $h)->assertOk();
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertStringContainsString('<div class="mark">DRAFT</div>', $this->html($c, $c['draft']));

        // The customer's PO number, saved on the quote, printed on it and carried to the invoice made from it.
        $quote = $this->getJson("/api/v1/quotes/{$c['quote']}", $h)->assertOk()->json();
        $this->putJson("/api/v1/quotes/{$c['quote']}", ['contact_id' => $c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'ETB', 'reference' => 'PO-7781',
            'lock_version' => $quote['lock_version'] ?? null,
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $c['sales'], 'tax_rate_id' => $c['tax_rate']]]], $h)
            ->assertOk()->assertJsonPath('reference', 'PO-7781');

        // Terms for each kind, from the company's template: the quote's on the quote only.
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'invoice_template' => ['terms_quote' => "Valid for 30 days.\nPrices in birr.", 'terms_invoice' => 'Pay within 30 days.']], $h)
            ->assertOk()->assertJsonPath('invoice_template.terms_quote', "Valid for 30 days.\nPrices in birr.");

        $quoteHtml = $this->html($c, $c['quote']);
        $this->assertStringContainsString('<h1>Quote', $quoteHtml);
        $this->assertStringContainsString("Customer's PO no. PO-7781", str_replace('&#039;', "'", $quoteHtml));
        $this->assertStringContainsString('Valid for 30 days.<br />', $quoteHtml);
        $this->assertStringNotContainsString('Pay within 30 days.', $quoteHtml);
        $this->assertStringContainsString('Accepted by', $quoteHtml);
        $this->assertStringContainsString('<div class="mark">DRAFT</div>', $quoteHtml);
        $this->assertStringContainsString('Pay within 30 days.', $this->html($c, $c['invoice']));
        $this->assertStringContainsString('Authorised by', $this->html($c, $c['sales_order']));

        $file = $this->get("/api/v1/quotes/{$c['quote']}/pdf", $h)->assertOk();
        $this->assertSame('application/pdf', $file->headers->get('Content-Type'));
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertStringStartsWith('%PDF-', (string) $this->get("/api/v1/sales-orders/{$c['sales_order']}/pdf", $h)->assertOk()->getContent());
        // Each route finds only its own kind.
        $this->get("/api/v1/sales-orders/{$c['quote']}/pdf", [...$h, 'Accept' => 'application/json'])->assertNotFound();

        // Converted, the invoice keeps the customer's PO number.
        $made = $this->postJson("/api/v1/quotes/{$c['quote']}/convert", ['to' => 'invoice'], $h)->assertSuccessful()->json();
        $this->assertSame('PO-7781', $this->owner()->table('documents')->where('id', $made['id'])->value('reference'));

        // A cancelled sales order prints marked VOID.
        $this->postJson("/api/v1/sales-orders/{$c['sales_order']}/cancel", ['note' => 'Customer withdrew'], $h)->assertOk();
        $this->assertStringContainsString('<div class="mark">VOID</div>', $this->html($c, $c['sales_order']));
    }

    public function test_a_foreign_document_shows_its_total_in_the_companys_currency_and_the_quote_email_carries_the_pdf(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $id = $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'USD',
            'lines' => [['description' => 'Green coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['sales']]]], $h)->assertCreated()->json('id');
        $html = $this->html($c, $id);
        $this->assertStringContainsString('USD 100.00', $html);
        $this->assertStringContainsString('Total in ETB', $html);
        $this->assertStringContainsString('ETB 13,452.33', $html);   // 100 × 134.523333, to the cent
        $this->assertStringContainsString('One hundred US dollars only', $html);

        Notification::fake();
        $this->owner()->table('contacts')->where('id', $c['contact'])->update(['email' => 'buyer@example.test']);
        $this->postJson("/api/v1/quotes/{$id}/email", [], $h)->assertOk();
        $sent = null;
        Notification::assertSentOnDemand(InvoiceSent::class, function (InvoiceSent $n) use (&$sent) {
            $sent = $n;

            return true;
        });
        $mail = $sent->toMail(new AnonymousNotifiable());
        $this->assertCount(1, $mail->rawAttachments);
        $this->assertStringStartsWith('%PDF-', $mail->rawAttachments[0]['data']);
    }

    public function test_only_the_documents_own_company_and_its_members_get_the_file(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');

        // A viewer of the company reads it: printing changes nothing.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['company_id' => $c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer', 'status' => 'active']);
        $this->actingAs($viewer, 'sanctum');
        $this->get("/api/v1/quotes/{$c['quote']}/pdf", ['X-Company-Id' => $c['company']])->assertOk();

        // The other company finds none of them.
        $this->actingAs(\App\Models\User::query()->findOrFail($b['user']), 'sanctum');
        $other = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->get("/api/v1/quotes/{$c['quote']}/pdf", $other)->assertNotFound();
        $this->get("/api/v1/sales-orders/{$c['sales_order']}/pdf", $other)->assertNotFound();
        $this->get("/api/v1/invoices/{$c['draft']}/pdf", $other)->assertNotFound();
    }
}
