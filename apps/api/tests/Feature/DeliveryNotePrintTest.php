<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Sales\Delivering;
use App\Domain\Sales\DeliveryNotePdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use App\Support\SchemaSql;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 153: a delivery note on paper, and stock-moving delivery notes made optional.
 *
 * Any posted invoice or cash sale prints a delivery note: its goods (not its services), no price, amount, tax or total,
 * and two signatures. It moves and posts nothing. A stock-moving delivery note (071) prints the same way, a void one
 * marked VOID. Recording new stock-moving notes is a company setting, off for a new company and switched on by an
 * owner or admin (audited); schema 153 switched it on for every company that already had a note. Off, the notes there
 * are stay readable, printable and voidable. Every file needs invoices.view, and another company's is not found.
 */
final class DeliveryNotePrintTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** What changes the books or the stock: a print must leave each count as it was. */
    private function written(string $company): array
    {
        return array_map(fn (string $t) => $this->owner()->table($t)->where('company_id', $company)->count(),
            ['journal_entries' => 'journal_entries', 'stock_moves' => 'stock_moves', 'audit_log' => 'audit_log', 'documents' => 'documents', 'delivery_notes' => 'delivery_notes']);
    }

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    public function test_a_posted_invoice_and_cash_sale_print_a_delivery_note_without_prices_that_moves_nothing(): void
    {
        // No e-invoicing: a registered invoice is not voided, and this voids one.
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags at 50.00 in the main store
        $h = ['X-Company-Id' => $c['company']];
        $pdf = fn (string $path, array $hh = []) => $this->get("/api/v1/{$path}", [...($hh ?: $h), 'Accept' => 'application/json']);

        // Goods (a stock product, a line with no product) and a service, shipped by waybill.
        $lines = [
            ['description' => 'Roasted coffee, Yirgacheffe', 'quantity' => '3', 'unit_price' => '1150', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']],
            ['description' => 'Roasting workshop for the staff', 'quantity' => '1', 'unit_price' => '2500', 'account_id' => $c['sales'], 'item_id' => $c['item']],
            ['description' => 'Gift wrapping paper', 'quantity' => '2', 'unit_price' => '35', 'account_id' => $c['sales']],
        ];
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'shipping_address' => "Warehouse 4\nAdama", 'tracking_number' => 'WB-0412', 'notes' => 'Keep dry', 'lines' => $lines], $h)->assertCreated()->json('id');
        $pdf("invoices/{$id}/delivery-note.pdf")->assertUnprocessable()->assertJsonValidationErrors('invoice');   // a draft prints none
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $h)->assertOk()->assertJsonPath('status', 'posted');
        $invoice = $this->getJson("/api/v1/invoices/{$id}", $h)->assertOk()->assertJsonCount(3, 'lines')->json();

        $before = $this->written($c['company']);
        $file = $pdf("invoices/{$id}/delivery-note.pdf")->assertOk();
        $this->assertSame('application/pdf', $file->headers->get('Content-Type'));
        $this->assertStringContainsString('filename="Delivery-note-' . $invoice['number'] . '.pdf"', (string) $file->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertSame($before, $this->written($c['company']), 'printing a delivery note posts, moves and records nothing');

        // The page: the goods and their quantities in their units, the reference and how it ships, the notes, the signatures.
        $html = DatabaseTenantContext::run($c['user'], $c['company'], function () use ($c, $id) {
            $company = Company::query()->findOrFail($c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofDocument($company, Document::query()->findOrFail($id)));
        });
        foreach (['Delivery note', 'Invoice ' . $invoice['number'], 'Roasted coffee 1 kg', 'Roasted coffee, Yirgacheffe', 'bag', 'Gift wrapping paper',
            'Warehouse 4<br />', 'Tracking no. WB-0412', 'Keep dry', 'Delivered by', 'Received by', 'Received in good condition', 'Signature'] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        $this->assertStringNotContainsString('Roasting workshop', $html, 'a service is not handed over');
        $this->assertStringNotContainsString('VOID', $html);
        // No price, amount, tax or total: none of the invoice's figures, as stored or as printed on the invoice.
        $figures = [$invoice['subtotal'], $invoice['tax_total'], $invoice['total'], ...array_merge(...array_map(fn (array $l) => [$l['unit_price'], $l['line_subtotal'], $l['line_tax']], $invoice['lines']))];
        foreach (array_filter($figures, fn ($f) => bccomp((string) $f, '0', 2) !== 0) as $figure) {
            $this->assertStringNotContainsString((string) $figure, $html, "the delivery note shows the figure {$figure}");
            $this->assertStringNotContainsString(number_format((float) $figure, 2), $html, "the delivery note shows the figure {$figure}");
        }
        $this->assertStringContainsString('Total quantity', $html);   // the goods counted, not priced
        foreach (['Unit price', 'Amount', 'Subtotal', 'Total in', 'Tax', 'Still due', 'How to pay', 'Balance due'] as $word) {
            $this->assertStringNotContainsString($word, $html);
        }

        // Only services: they are listed, and it says so.
        $workshop = $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [$lines[1]]], $h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$workshop}/approve", [], $h)->assertOk();
        $this->assertStringStartsWith('%PDF-', (string) $pdf("invoices/{$workshop}/delivery-note.pdf")->assertOk()->getContent());
        $html = DatabaseTenantContext::run($c['user'], $c['company'], function () use ($c, $workshop) {
            $company = Company::query()->findOrFail($c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofDocument($company, Document::query()->findOrFail($workshop)));
        });
        $this->assertStringContainsString('Roasting workshop for the staff', $html);
        $this->assertStringContainsString('Only services are on it', $html);

        // A void invoice prints none; a credit note has none.
        $this->postJson("/api/v1/invoices/{$workshop}/void", ['reason' => 'Raised in error'], $h)->assertOk()->assertJsonPath('status', 'void');
        $pdf("invoices/{$workshop}/delivery-note.pdf")->assertUnprocessable()->assertJsonPath('errors.invoice.0', 'A void invoice has no delivery note.');
        $pdf("invoices/{$c['credit_note']}/delivery-note.pdf")->assertNotFound();

        // A cash sale, the same way.
        $sale = $this->postJson('/api/v1/sales-receipts', ['contact_id' => $c['contact'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $c['store'], 'lines' => [$lines[0]]], $h)->assertCreated()->json();
        $pdf("sales-receipts/{$c['sales_receipt']}/delivery-note.pdf")->assertUnprocessable()->assertJsonValidationErrors('sales_receipt');   // a draft
        $before = $this->written($c['company']);
        $file = $pdf("sales-receipts/{$sale['id']}/delivery-note.pdf")->assertOk();
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertSame($before, $this->written($c['company']));
        $html = DatabaseTenantContext::run($c['user'], $c['company'], function () use ($c, $sale) {
            $company = Company::query()->findOrFail($c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofDocument($company, Document::query()->findOrFail($sale['id'])));
        });
        $this->assertStringContainsString('Cash sale ' . $sale['number'], $html);
        $this->assertStringNotContainsString('3,450.00', $html);
        $this->assertStringNotContainsString('1,150.00', $html);
        // An invoice's id on the cash sale route is not found, nor the other way round.
        $pdf("sales-receipts/{$id}/delivery-note.pdf")->assertNotFound();
        $pdf("invoices/{$sale['id']}/delivery-note.pdf")->assertNotFound();

        // A role without invoices.view (purchasing) may not print it.
        $this->actingAs($this->member($c['company'], 'purchasing'), 'sanctum');
        $pdf("invoices/{$id}/delivery-note.pdf")->assertForbidden();
        $pdf("sales-receipts/{$sale['id']}/delivery-note.pdf")->assertForbidden();

        // Another company finds neither.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $pdf("invoices/{$id}/delivery-note.pdf", $hb)->assertNotFound();
        $pdf("sales-receipts/{$sale['id']}/delivery-note.pdf", $hb)->assertNotFound();
    }

    public function test_a_stock_moving_delivery_note_prints_and_new_ones_need_the_setting(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags at 50.00 in the main store
        $h = ['X-Company-Id' => $c['company']];
        $version = fn () => $this->getJson('/api/v1/company', $h)->assertOk()->json('version');

        $so = $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'shipping_address' => "Kaldi's, Bole\nAddis Ababa", 'lines' => [
                ['description' => 'Coffee bags', 'quantity' => '10', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']],
            ]], $h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$so['id']}/accept", [], $h)->assertOk();
        $deliver = fn (string $qty, string $ref) => $this->postJson("/api/v1/sales-orders/{$so['id']}/deliver",
            ['delivered_on' => '2026-11-12', 'reference' => $ref, 'note' => 'Leave at the back door', 'lines' => [['line_id' => $so['lines'][0]['id'], 'quantity' => $qty]]], $h);

        // Off for a new company: no "Goods leaving?", and the API says where to switch it on.
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('delivery_notes', false);
        $this->getJson("/api/v1/sales-orders/{$so['id']}", $h)->assertOk()->assertJsonPath('can.deliver', false);
        $deliver('6', 'WB-12')->assertUnprocessable()->assertJsonValidationErrors('delivery_notes');
        $this->assertStringContainsString('Settings, Sales', (string) $deliver('6', 'WB-12')->json('errors.delivery_notes.0'));

        // Switched on by the owner: checked, kept and audited. Another role may not.
        $this->putJson('/api/v1/company', ['version' => $version(), 'delivery_notes' => 'sometimes'], $h)->assertUnprocessable()->assertJsonValidationErrors('delivery_notes');
        $this->putJson('/api/v1/company', ['version' => $version(), 'delivery_notes' => true], $h)->assertOk()->assertJsonPath('delivery_notes', true);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame(['delivery_notes' => false], json_decode((string) $audit->before, true));
        $this->assertSame(['delivery_notes' => true], json_decode((string) $audit->after, true));
        $sales = $this->member($c['company'], 'sales');
        $this->actingAs($sales, 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $version(), 'delivery_notes' => false], $h)->assertForbidden();
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');

        // On: as before.
        $this->getJson("/api/v1/sales-orders/{$so['id']}", $h)->assertOk()->assertJsonPath('can.deliver', true);
        $first = $deliver('6', 'WB-12')->assertCreated()->json();
        $second = $deliver('4', 'WB-13')->assertCreated()->json();

        // Its PDF: the note's number, order, waybill, warehouse and date, what left in its unit; no price or cost.
        $before = $this->written($c['company']);
        $file = $this->get("/api/v1/delivery-notes/{$first['id']}/pdf", $h)->assertOk();
        $this->assertSame('application/pdf', $file->headers->get('Content-Type'));
        $this->assertStringContainsString('filename="DN-00001.pdf"', (string) $file->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('%PDF-', (string) $file->getContent());
        $this->assertSame($before, $this->written($c['company']));
        $page = fn (string $note) => DatabaseTenantContext::run($c['user'], $c['company'], function () use ($c, $note) {
            $company = Company::query()->findOrFail($c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofNote($company, app(Delivering::class)->find($note)));
        });
        $html = $page($first['id']);
        foreach (['Delivery note DN-00001', 'Sales order ' . $so['number'], 'Waybill or their order WB-12', 'From Main store', 'Roasted coffee 1 kg', 'Coffee bags',
            '>6<', 'bag', "Kaldi&#039;s, Bole<br />", 'Leave at the back door', 'Delivered by', 'Received by', 'Received in good condition'] as $shown) {
            $this->assertStringContainsString($shown, $html);
        }
        foreach (['120.00', '300.00', '1,200.00', '720.00', 'VOID'] as $hidden) {
            $this->assertStringNotContainsString($hidden, $html);
        }

        // Switched off again: no new note, and none of the notes there disappears: shown, printed and voided as before.
        $this->putJson('/api/v1/company', ['version' => $version(), 'delivery_notes' => false], $h)->assertOk()->assertJsonPath('delivery_notes', false);
        $deliver('0', 'WB-14')->assertUnprocessable()->assertJsonValidationErrors('delivery_notes');
        $this->getJson("/api/v1/sales-orders/{$so['id']}", $h)->assertOk()->assertJsonPath('can.deliver', false)->assertJsonCount(2, 'delivery_notes');
        $this->getJson("/api/v1/delivery-notes/{$second['id']}", $h)->assertOk()->assertJsonPath('can.void', true);
        $this->assertCount(2, $this->getJson("/api/v1/delivery-notes?sales_order_id={$so['id']}", $h)->assertOk()->json('data'));
        $this->postJson("/api/v1/delivery-notes/{$second['id']}/void", ['reason' => 'Lorry turned back'], $h)->assertOk()->assertJsonPath('status', 'void');

        // A void note still prints, marked VOID with its reason.
        $this->assertStringStartsWith('%PDF-', (string) $this->get("/api/v1/delivery-notes/{$second['id']}/pdf", $h)->assertOk()->getContent());
        $html = $page($second['id']);
        $this->assertStringContainsString('<div class="mark">VOID</div>', $html);
        $this->assertStringContainsString('Lorry turned back', $html);

        // A role without invoices.view may not print it; another company does not find it.
        $this->actingAs($this->member($c['company'], 'purchasing'), 'sanctum');
        $this->get("/api/v1/delivery-notes/{$first['id']}/pdf", [...$h, 'Accept' => 'application/json'])->assertForbidden();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->get("/api/v1/delivery-notes/{$first['id']}/pdf", ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'])->assertNotFound();
    }

    public function test_schema_153_switches_delivery_notes_on_where_a_company_already_has_one(): void
    {
        // Two companies with a delivery note each (the fixture's DN-FIXTURE-1), and one without.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $none = $this->createUser('New owner', 'new@example.test');
        $this->actingAs($none, 'sanctum');
        $fresh = $this->postJson('/api/v1/companies', ['tin' => '0012345679', 'phone' => '+251 11 000 0001', 'legal_name' => 'Fresh Start PLC', 'country_code' => 'ET',
            'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $this->getJson('/api/v1/company', ['X-Company-Id' => $fresh])->assertOk()->assertJsonPath('delivery_notes', false);

        // Company B chose: on, then off. Its choice is stored and kept. (Saving off on its own changes nothing,
        // because off is already what an unset company reads, so nothing would be stored.)
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        foreach ([true, false] as $on) {
            $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $hb)->json('version'), 'delivery_notes' => $on], $hb)
                ->assertOk()->assertJsonPath('delivery_notes', $on);
        }

        $this->owner()->unprepared(SchemaSql::load('153_delivery_notes_optional.sql'));
        $setting = fn (string $company) => json_decode((string) $this->owner()->table('companies')->where('id', $company)->value('settings'), true)['delivery_notes'] ?? null;
        $this->assertTrue($setting($c['company']), 'a company with a delivery note keeps using them');
        $this->assertFalse($setting($b['company']), 'a company that chose keeps its choice');
        $this->assertNull($setting($fresh), 'a company without one is left off');

        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');
        $this->getJson('/api/v1/company', ['X-Company-Id' => $c['company']])->assertOk()->assertJsonPath('delivery_notes', true);
        $this->getJson("/api/v1/delivery-notes/{$c['delivery_note']}", ['X-Company-Id' => $c['company']])->assertOk();
    }
}
