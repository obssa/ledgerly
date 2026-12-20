<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * SECURITY.md S7, Module 3: a receipt attached to a bill (063). Its type comes from its content (a page named .pdf is
 * refused, a PDF with a script is refused, a photo named .exe is kept as a .jpg); it is sent only by the API, after the
 * bill's permission, as a download that is never sniffed, cached or run; it is removed, not deleted; another company
 * never reaches it.
 */
final class AttachmentTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const PDF = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";

    public function test_a_receipt_is_kept_by_its_content_and_sent_only_after_the_bills_permission(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company'], 'Accept' => 'application/json'];
        $attach = fn (string $name, string $bytes, ?string $bill = null) => $this->post('/api/v1/bills/' . ($bill ?? $c['bill']) . '/attachments',
            ['file' => UploadedFile::fake()->createWithContent($name, $bytes)], $h);

        $attach('receipt.pdf', '<html><script>alert(1)</script></html>')->assertUnprocessable()->assertJsonValidationErrors('file');
        $attach('receipt.pdf', str_replace('/Catalog', '/Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>', self::PDF))
            ->assertUnprocessable()->assertJsonValidationErrors('file');
        $id = $attach('Receipt R-101.pdf', self::PDF)->assertCreated()->assertJsonPath('content_type', 'application/pdf')
            ->assertJsonPath('file_name', 'Receipt R-101.pdf')->json('id');
        $photo = $attach('photo.exe', "\xFF\xD8\xFF\xE0" . str_repeat('x', 40))->assertCreated()->assertJsonPath('content_type', 'image/jpeg')
            ->assertJsonPath('file_name', 'photo.jpg');
        $this->getJson("/api/v1/bills/{$c['bill']}/attachments", $h)->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('data.0.added_by', 'Abyssinia Coffee')
            ->assertJsonPath('can.add', true);

        // Kept outside the web root under a random name; sent back exactly, as a download that does not run.
        $key = (string) $this->owner()->table('attachments')->where('id', $id)->value('storage_key');
        $this->assertFileExists(config('attachments.root') . DIRECTORY_SEPARATOR . $c['company'] . DIRECTORY_SEPARATOR . $key);
        $this->assertStringNotContainsString(base_path('public'), (string) config('attachments.root'));
        $file = $this->get("/api/v1/attachments/{$id}", $h)->assertOk();
        $this->assertSame(self::PDF, $file->streamedContent());
        $this->assertSame('application/pdf', $file->headers->get('Content-Type'));
        $this->assertSame('nosniff', $file->headers->get('X-Content-Type-Options'));
        $this->assertStringContainsString("default-src 'none'", (string) $file->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString('attachment', (string) $file->headers->get('Content-Disposition'));
        $this->assertStringContainsString('no-store', (string) $file->headers->get('Cache-Control'));

        // Another company: not its bill, not its file.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->get("/api/v1/attachments/{$id}", $hb)->assertNotFound();
        $this->getJson("/api/v1/bills/{$c['bill']}/attachments", $hb)->assertNotFound();
        $this->post("/api/v1/bills/{$c['bill']}/attachments", ['file' => UploadedFile::fake()->createWithContent('x.pdf', self::PDF)], $hb)->assertNotFound();
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');

        // Removed, not deleted: no longer listed or sent, the file and its record kept.
        $this->postJson("/api/v1/attachments/{$id}/remove", [], $h)->assertOk();
        $this->getJson("/api/v1/bills/{$c['bill']}/attachments", $h)->assertJsonCount(1, 'data');
        $this->get("/api/v1/attachments/{$id}", $h)->assertNotFound();
        $this->assertNotNull($this->owner()->table('attachments')->where('id', $id)->value('removed_at'));
        $this->assertSame(['attachment_added', 'attachment_added', 'attachment_removed'], $this->owner()->table('audit_log')
            ->where(['company_id' => $c['company'], 'subject_id' => $c['bill']])->where('action', 'like', 'attachment_%')->orderBy('id')->pluck('action')->all());
        $this->assertNotEmpty($photo->json('id'));
    }

    /**
     * The customer's signed quote or order, the supplier's confirmation of a purchase order, the till slip of a cash sale:
     * kept with the document as a bill's receipt is, seen with the document's permission, added with the one that writes
     * it, audited, and out of reach of another company.
     */
    public function test_quotes_orders_and_cash_sales_keep_files_as_bills_do(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company'], 'Accept' => 'application/json'];
        $supplier = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $supplier, 'company_id' => $c['company'], 'name' => 'Sidama Growers', 'is_vendor' => true]);
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'type' => 'expense'])->orderBy('code')->value('id');
        $lines = [['description' => 'Cupping session', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['sales']]];
        $docs = [
            'quotes' => $c['quote'],
            'sales-orders' => $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'lines' => $lines], $h)
                ->assertCreated()->json('id'),
            'purchase-orders' => $this->postJson('/api/v1/purchase-orders', ['contact_id' => $supplier, 'issue_date' => '2026-11-10', 'currency' => 'ETB',
                'lines' => [['description' => 'Coffee bags', 'quantity' => '5', 'unit_price' => '50', 'account_id' => $expense]]], $h)->assertCreated()->json('id'),
            'sales-receipts' => $this->postJson('/api/v1/sales-receipts', ['contact_id' => $c['contact'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
                'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => $lines], $h)->assertCreated()->json('id'),
        ];
        $pdf = fn () => ['file' => UploadedFile::fake()->createWithContent('Signed copy.pdf', self::PDF)];

        $kept = [];
        foreach ($docs as $path => $id) {
            $kept[$path] = $this->post("/api/v1/{$path}/{$id}/attachments", $pdf(), $h)->assertCreated()->assertJsonPath('content_type', 'application/pdf')->json('id');
            $this->getJson("/api/v1/{$path}/{$id}/attachments", $h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.file_name', 'Signed copy.pdf')
                ->assertJsonPath('can.add', true);
            $this->assertSame(self::PDF, $this->get("/api/v1/attachments/{$kept[$path]}", $h)->assertOk()->streamedContent());
            $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => 'attachment_added'])->count());
        }
        // Each kind through its own address only: a quote is not found as a purchase order.
        $this->getJson("/api/v1/purchase-orders/{$docs['quotes']}/attachments", $h)->assertNotFound();
        $this->post("/api/v1/sales-receipts/{$docs['sales-orders']}/attachments", $pdf(), $h)->assertNotFound();

        // A viewer sees the files and adds none; nor removes one.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['company_id' => $c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer', 'status' => 'active']);
        $this->actingAs($viewer, 'sanctum');
        foreach ($docs as $path => $id) {
            $this->getJson("/api/v1/{$path}/{$id}/attachments", $h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('can.add', false);
            $this->post("/api/v1/{$path}/{$id}/attachments", $pdf(), $h)->assertForbidden();
        }
        $this->postJson("/api/v1/attachments/{$kept['purchase-orders']}/remove", [], $h)->assertForbidden();

        // Another company: not its documents, not their files.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        foreach ($docs as $path => $id) {
            $this->getJson("/api/v1/{$path}/{$id}/attachments", $hb)->assertNotFound();
            $this->post("/api/v1/{$path}/{$id}/attachments", $pdf(), $hb)->assertNotFound();
            $this->get("/api/v1/attachments/{$kept[$path]}", $hb)->assertNotFound();
        }

        // The owner takes the purchase order's file off: removed, not deleted, and audited.
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');
        $this->postJson("/api/v1/attachments/{$kept['purchase-orders']}/remove", [], $h)->assertOk();
        $this->getJson("/api/v1/purchase-orders/{$docs['purchase-orders']}/attachments", $h)->assertJsonCount(0, 'data');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $docs['purchase-orders'], 'action' => 'attachment_removed'])->count());
    }
}
