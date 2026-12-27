<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Documents\PaymentReceiptPdf;
use App\Domain\Sales\Delivering;
use App\Domain\Sales\DeliveryNotePdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use App\Notifications\DocumentEmailed;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 7: the purchase order, the cash sale's receipt and the payment receipt print in the one layout, and a delivery
 * note to the usual standard. A purchase order is emailed to the supplier and a delivery note to the customer, each
 * with the PDF attached, to the address typed or else the one on record, and audited. A delivery note keeps its
 * address, packages, weight, driver and vehicle (156) and shows ordered, delivered and outstanding for each line.
 * Each file needs its module's view right; another company finds none of them.
 */
final class PurchaseAndReceiptPdfTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private function html(array $c, string $id): string
    {
        return DatabaseTenantContext::run($c['user'], $c['company'], fn () => app(DocumentPdf::class)->html(
            Company::query()->findOrFail($c['company']), Document::query()->findOrFail($id)));
    }

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    /** @return DocumentEmailed the one email sent */
    private function sentEmail(): DocumentEmailed
    {
        $sent = null;
        Notification::assertSentOnDemand(DocumentEmailed::class, function (DocumentEmailed $n, array $channels, AnonymousNotifiable $to) use (&$sent) {
            $sent = [$n, $to];

            return true;
        });

        return $sent[0];
    }

    public function test_a_purchase_order_prints_for_the_supplier_and_is_emailed_with_its_pdf(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'type' => 'expense'])->orderBy('code')->value('id');
        $version = fn () => $this->getJson('/api/v1/company', $h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version(), 'invoice_template' => ['terms_purchase_order' => 'Quote our order number on your invoice.']], $h)
            ->assertOk()->assertJsonPath('invoice_template.terms_purchase_order', 'Quote our order number on your invoice.');

        $po = $this->postJson('/api/v1/purchase-orders', ['contact_id' => $c['supplier'], 'issue_date' => '2026-11-10', 'due_date' => '2026-11-20', 'currency' => 'ETB',
            'warehouse_id' => $c['store'], 'reference' => 'Q-118',
            'lines' => [['description' => 'Jute bags', 'quantity' => '40', 'unit_price' => '25', 'account_id' => $expense]]], $h)->assertCreated()->json('id');

        // The page: to the supplier, delivered to the company's warehouse, its terms, a place to authorise it, DRAFT.
        $html = $this->html($c, $po);
        foreach (['<h1>Purchase order', '<span class="label">Supplier</span>', 'Abyssinia Coffee supplier', '<span class="label">Deliver to</span>', 'Main store',
            'Expected date', 'Reference Q-118', 'Quote our order number on your invoice.', 'Authorised by', 'One thousand birr only', '<div class="mark">DRAFT</div>'] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        $this->assertStringNotContainsString("Customer's PO no.", $html);
        $this->assertStringNotContainsString('Balance due', $html);
        $file = $this->get("/api/v1/purchase-orders/{$po}/pdf", $h)->assertOk();
        $this->assertSame('application/pdf', $file->headers->get('Content-Type'));
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());

        // Emailed: the supplier has no address, so one is typed. A draft is issued first, so it goes with its number.
        Notification::fake();
        $this->postJson("/api/v1/purchase-orders/{$po}/email", [], $h)->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->assertSame('draft', $this->getJson("/api/v1/purchase-orders/{$po}", $h)->json('status'), 'nothing is issued when it cannot be sent');
        $sent = $this->postJson("/api/v1/purchase-orders/{$po}/email", ['to' => 'orders@sidama.example', 'note' => 'Please confirm the date.'], $h)
            ->assertOk()->assertJsonPath('status', 'accepted')->json();
        $this->assertNotNull($sent['number']);
        $mail = $this->sentEmail()->toMail(new AnonymousNotifiable());
        $this->assertSame("Purchase order {$sent['number']} from Abyssinia Coffee", $mail->subject);
        $this->assertCount(1, $mail->rawAttachments);
        $this->assertSame("{$sent['number']}.pdf", $mail->rawAttachments[0]['name']);
        $this->assertStringStartsWith('%PDF-', $mail->rawAttachments[0]['data']);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'purchase_order_emailed', 'subject_id' => $po])->first();
        $this->assertNotNull($audit);
        $this->assertSame('orders@sidama.example', json_decode((string) $audit->after, true)['sent_to']);
        $this->assertStringNotContainsString('DRAFT', $this->html($c, $po), 'an issued order is live');

        // A cancelled order is not sent, and prints VOID.
        $this->postJson("/api/v1/purchase-orders/{$po}/cancel", [], $h)->assertOk();
        $this->postJson("/api/v1/purchase-orders/{$po}/email", ['to' => 'orders@sidama.example'], $h)->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->assertStringContainsString('<div class="mark">VOID</div>', $this->html($c, $po));

        // A sales role (no bills.view) may not print it nor send it; another company finds neither.
        $this->actingAs($this->member($c['company'], 'sales'), 'sanctum');
        $this->get("/api/v1/purchase-orders/{$po}/pdf", [...$h, 'Accept' => 'application/json'])->assertForbidden();
        $this->postJson("/api/v1/purchase-orders/{$po}/email", ['to' => 'orders@sidama.example'], $h)->assertForbidden();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->get("/api/v1/purchase-orders/{$po}/pdf", $hb)->assertNotFound();
        $this->postJson("/api/v1/purchase-orders/{$po}/email", ['to' => 'orders@sidama.example'], $hb)->assertNotFound();
    }

    public function test_a_cash_sale_and_a_payment_received_print_as_receipts(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];

        // A cash sale: a sales receipt, paid in full and how, with the amount in words and a place to sign.
        $sale = $this->postJson('/api/v1/sales-receipts', ['contact_id' => $c['contact'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'mobile_money',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'reference' => 'TB-55102',
            'lines' => [['description' => 'Cupping session', 'quantity' => '1', 'unit_price' => '300', 'account_id' => $c['sales']]]], $h)->assertCreated()->json();
        $html = $this->html($c, $sale['id']);
        foreach (['<h1>Sales receipt ' . $sale['number'], '<span class="label">Sold to</span>', 'Payment method Mobile money', 'Reference TB-55102',
            'Paid by mobile money', 'Balance due', 'Three hundred birr only', 'Received by'] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        $this->assertStringNotContainsString('class="mark"', $html);
        $file = $this->get("/api/v1/sales-receipts/{$sale['id']}/pdf", $h)->assertOk();
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertStringContainsString('filename="' . $sale['number'] . '.pdf"', (string) $file->headers->get('Content-Disposition'));
        $this->get("/api/v1/sales-receipts/{$c['invoice']}/pdf", [...$h, 'Accept' => 'application/json'])->assertNotFound();   // an invoice is not a cash sale

        // A payment received: from whom, how, what it paid, the amount in words.
        $page = fn (string $id) => DatabaseTenantContext::run($c['user'], $c['company'], fn () => app(PaymentReceiptPdf::class)->html(
            Company::query()->findOrFail($c['company']), Payment::query()->findOrFail($id)));
        $invoice = $this->getJson("/api/v1/invoices/{$c['invoice']}", $h)->assertOk()->json();
        $html = $page($c['payment']);
        foreach (['<h1>Payment receipt</h1>', '<span class="label">Received from</span>', 'Payment method Cash', 'Invoice ' . $invoice['number'],
            'Amount received', 'ETB 50.00', 'Fifty birr only', 'Received by'] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        $this->assertStringNotContainsString('VOID', $html);
        $file = $this->get("/api/v1/payments-received/{$c['payment']}/pdf", $h)->assertOk();
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertStringContainsString('filename="Receipt-2026-11-03-', (string) $file->headers->get('Content-Disposition'));

        // What is not applied is the customer's credit; a reversed payment prints VOID.
        $credit = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $c['contact'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-14', 'method' => 'bank_transfer',
            'currency' => 'ETB', 'amount' => '75', 'reference' => 'CBE-889'], $h)->assertCreated()->json('id');
        $html = $page($credit);
        $this->assertStringContainsString("Not applied to an invoice: it is the customer&#039;s credit.", $html);
        $this->assertStringContainsString('Not applied yet (credit)', $html);
        $this->assertStringContainsString('Reference CBE-889', $html);
        $this->postJson("/api/v1/payments-received/{$credit}/reverse", ['date' => '2026-11-15', 'reason' => 'Transfer came back'], $h)->assertOk();
        $html = $page($credit);
        $this->assertStringContainsString('<div class="mark">VOID</div>', $html);
        $this->assertStringContainsString('VOID: this payment was reversed', $html);

        // A purchasing role (no invoices.view, no payments.view) may not print them; another company finds neither.
        $this->actingAs($this->member($c['company'], 'purchasing'), 'sanctum');
        $json = [...$h, 'Accept' => 'application/json'];
        $this->get("/api/v1/sales-receipts/{$sale['id']}/pdf", $json)->assertForbidden();
        $this->get("/api/v1/payments-received/{$c['payment']}/pdf", $json)->assertForbidden();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->get("/api/v1/sales-receipts/{$sale['id']}/pdf", $hb)->assertNotFound();
        $this->get("/api/v1/payments-received/{$c['payment']}/pdf", $hb)->assertNotFound();
    }

    public function test_a_delivery_note_keeps_its_load_and_shows_what_is_outstanding_and_is_emailed(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags of RC-1K in the main store
        $h = ['X-Company-Id' => $c['company']];
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $h)->json('version'), 'delivery_notes' => true], $h)->assertOk();
        $so = $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'shipping_address' => "Kaldi's, Bole\nAddis Ababa", 'email_to' => 'stores@kaldis.example', 'reference' => 'KC-2207', 'lines' => [
                ['description' => 'Coffee bags', 'quantity' => '10', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']],
            ]], $h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$so['id']}/accept", [], $h)->assertOk();
        $deliver = fn (string $qty, array $more = []) => $this->postJson("/api/v1/sales-orders/{$so['id']}/deliver",
            ['delivered_on' => '2026-11-12', 'reference' => 'WB-12', 'lines' => [['line_id' => $so['lines'][0]['id'], 'quantity' => $qty]], ...$more], $h);

        // The details are checked, then kept: the address is the order's unless typed.
        $deliver('6', ['packages' => 0])->assertUnprocessable()->assertJsonValidationErrors('packages');
        $deliver('6', ['weight_kg' => '0'])->assertUnprocessable()->assertJsonValidationErrors('weight_kg');
        $deliver('6', ['vehicle' => str_repeat('A', 41)])->assertUnprocessable()->assertJsonValidationErrors('vehicle');
        $first = $deliver('6', ['packages' => 3, 'weight_kg' => '120.5', 'driver' => 'Abebe Kebede', 'vehicle' => '3-A12345'])->assertCreated()
            ->assertJsonPath('driver', 'Abebe Kebede')->assertJsonPath('vehicle', '3-A12345')->assertJsonPath('delivery_address', "Kaldi's, Bole\nAddis Ababa")->json();
        $this->assertSame(3, (int) $first['packages']);
        $this->assertSame('120.500', number_format((float) $first['weight_kg'], 3, '.', ''));
        $second = $deliver('3', ['delivery_address' => "Kaldi's, Piassa\nAddis Ababa"])->assertCreated()->assertJsonPath('delivery_address', "Kaldi's, Piassa\nAddis Ababa")->json();
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'goods_delivered'])->orderBy('id')->first();
        $this->assertSame('3-A12345', json_decode((string) $audit->after, true)['vehicle']);

        // The page: item code, ordered, delivered, outstanding after it, the total quantity, the load; no prices.
        $page = fn (string $note) => DatabaseTenantContext::run($c['user'], $c['company'], function () use ($c, $note) {
            $company = Company::query()->findOrFail($c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofNote($company, app(Delivering::class)->find($note)));
        });
        $html = $page($first['id']);
        foreach (['Item code', 'RC-1K', '<th class="n">Ordered</th>', '<th class="n">Delivered</th>', '<th class="n">Outstanding</th>',
            '<td class="n">10</td><td class="n">6</td><td class="n">4</td>', 'Total quantity', "Customer&#039;s PO no. KC-2207",
            'Packages 3', 'Gross weight 120.5 kg', 'Driver Abebe Kebede', 'Vehicle 3-A12345', "Kaldi&#039;s, Bole<br />"] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        foreach (['120.00', '1,200.00', '720.00'] as $hidden) {
            $this->assertStringNotContainsString($hidden, $html);
        }
        // The second note: what is outstanding after both, and its own address.
        $html = $page($second['id']);
        $this->assertStringContainsString('<td class="n">10</td><td class="n">3</td><td class="n">1</td>', $html);
        $this->assertStringContainsString("Kaldi&#039;s, Piassa<br />", $html);
        $this->assertStringNotContainsString('Packages', $html);

        // Emailed to the order's Customer email, the note attached, audited against the order naming the note.
        Notification::fake();
        $this->postJson("/api/v1/delivery-notes/{$first['id']}/email", ['note' => 'The goods left this morning.'], $h)
            ->assertOk()->assertJsonPath('sent_to', 'stores@kaldis.example');
        $mail = $this->sentEmail()->toMail(new AnonymousNotifiable());
        $this->assertSame('Delivery note DN-00001 from Abyssinia Coffee', $mail->subject);
        $this->assertSame('DN-00001.pdf', $mail->rawAttachments[0]['name']);
        $this->assertStringStartsWith('%PDF-', $mail->rawAttachments[0]['data']);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'delivery_note_emailed'])->first();
        $this->assertSame($first['id'], json_decode((string) $audit->after, true)['delivery_note_id']);
        $this->postJson("/api/v1/delivery-notes/{$first['id']}/email", [], $h)->assertUnprocessable()->assertJsonValidationErrors('to');   // a moment ago
        $this->assertContains('delivery_note_emailed', array_column($this->getJson("/api/v1/delivery-notes/{$first['id']}/history", $h)->assertOk()->json('audit') ?? [], 'action'));

        // A void note is not sent.
        $this->postJson("/api/v1/delivery-notes/{$second['id']}/void", ['reason' => 'Lorry turned back'], $h)->assertOk();
        $this->postJson("/api/v1/delivery-notes/{$second['id']}/email", ['to' => 'stores@kaldis.example'], $h)->assertUnprocessable()->assertJsonValidationErrors('to');

        // A purchasing role may not send it; another company does not find it.
        $this->actingAs($this->member($c['company'], 'purchasing'), 'sanctum');
        $this->postJson("/api/v1/delivery-notes/{$first['id']}/email", ['to' => 'stores@kaldis.example'], $h)->assertForbidden();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson("/api/v1/delivery-notes/{$first['id']}/email", ['to' => 'stores@kaldis.example'], ['X-Company-Id' => $b['company']])->assertNotFound();
    }
}
