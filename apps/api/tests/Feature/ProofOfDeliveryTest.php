<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Sales\Delivering;
use App\Domain\Sales\DeliveryNotePdf;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Proof of delivery (162): who received a delivery note's goods, when and a note, recorded and corrected while the note
 * stands, each change in its history; the signed copy kept with the note; the printed note says who received it. Someone
 * who records deliveries records it, a viewer only sees it, and another company finds none of it. Database rules: T204.
 */
final class ProofOfDeliveryTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const JPEG = "\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xFF\xD9";

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags in the main store
        $this->useDeliveryNotes($this->c['company']);
        $this->h = ['X-Company-Id' => $this->c['company'], 'Accept' => 'application/json'];
    }

    /** A confirmed order of 10 bags, 4 of them out on a delivery note on 12 Nov. @return array{0: string, 1: string} order and note */
    private function note(): array
    {
        $so = $this->postJson('/api/v1/sales-orders', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'warehouse_id' => $this->c['store'], 'lines' => [
                ['description' => 'Coffee bags', 'quantity' => '10', 'unit_price' => '120', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']],
            ]], $this->h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$so['id']}/accept", [], $this->h)->assertOk();
        $note = $this->postJson("/api/v1/sales-orders/{$so['id']}/deliver", ['delivered_on' => '2026-11-12',
            'lines' => [['line_id' => $so['lines'][0]['id'], 'quantity' => '4']]], $this->h)->assertCreated()
            ->assertJsonPath('received_by', null)->assertJsonPath('can.receive', true)->json('id');

        return [$so['id'], $note];
    }

    public function test_who_received_the_goods_is_recorded_corrected_and_printed(): void
    {
        [$order, $note] = $this->note();
        $this->getJson('/api/v1/delivery-notes?proof=awaiting', $this->h)->assertOk()->assertJsonPath('data.0.id', $note);

        $receive = fn (array $body) => $this->postJson("/api/v1/delivery-notes/{$note}/received", $body, $this->h);
        $receive(['received_at' => '2026-11-12T15:30'])->assertUnprocessable()->assertJsonValidationErrors('received_by');
        $receive(['received_by' => 'Almaz Tesfaye', 'received_at' => '2026-11-12 15:30'])->assertUnprocessable()->assertJsonValidationErrors('received_at');
        $receive(['received_by' => 'Almaz Tesfaye', 'received_at' => '2026-11-11T09:00'])->assertUnprocessable()->assertJsonValidationErrors('received_at');   // before it left
        $receive(['received_by' => 'Almaz Tesfaye', 'received_at' => '2999-01-01T09:00'])->assertUnprocessable()->assertJsonValidationErrors('received_at');

        $receive(['received_by' => ' Almaz Tesfaye ', 'received_at' => '2026-11-12T15:30', 'received_note' => 'Two bags torn'])->assertOk()
            ->assertJsonPath('received_by', 'Almaz Tesfaye')->assertJsonPath('received_note', 'Two bags torn')
            ->assertJsonPath('received_recorded_by', 'Abyssinia Coffee');
        $receive(['received_by' => 'Almaz T.', 'received_at' => '2026-11-12T16:00'])->assertOk()->assertJsonPath('received_by', 'Almaz T.')
            ->assertJsonPath('received_note', null);
        $this->getJson('/api/v1/delivery-notes?proof=received', $this->h)->assertOk()->assertJsonPath('data.0.received_by', 'Almaz T.');
        // No longer awaiting proof (the fixture's own note, never received, still is).
        $this->assertNotContains($note, collect($this->getJson('/api/v1/delivery-notes?proof=awaiting', $this->h)->assertOk()->json('data'))->pluck('id')->all());
        $this->getJson("/api/v1/sales-orders/{$order}", $this->h)->assertOk()->assertJsonPath('delivery_notes.0.received_by', 'Almaz T.');

        // Both changes are in the note's history, the correction with what it replaced.
        $actions = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $order])
            ->whereIn('action', ['delivery_received', 'delivery_receipt_corrected'])->orderBy('id')->get(['action', 'before']);
        $this->assertSame(['delivery_received', 'delivery_receipt_corrected'], $actions->pluck('action')->all());
        $this->assertSame('Almaz Tesfaye', json_decode((string) $actions[1]->before, true)['received_by']);
        $this->getJson("/api/v1/delivery-notes/{$note}/history", $this->h)->assertOk();

        // The printed note names who received it.
        $this->get("/api/v1/delivery-notes/{$note}/pdf", $this->h)->assertOk();
        $html = DatabaseTenantContext::run($this->c['user'], $this->c['company'], function () use ($note) {
            $company = Company::query()->findOrFail($this->c['company']);
            $pdf = app(DeliveryNotePdf::class);

            return $pdf->html($company, $pdf->ofNote($company, app(Delivering::class)->find($note)));
        });
        $this->assertStringContainsString('Almaz T.', $html);

        // A void note takes no proof, and keeps what was recorded.
        $this->postJson("/api/v1/delivery-notes/{$note}/void", ['reason' => 'Wrong warehouse'], $this->h)->assertOk()
            ->assertJsonPath('received_by', 'Almaz T.')->assertJsonPath('can.receive', false);
        $receive(['received_by' => 'Late', 'received_at' => '2026-11-13T09:00'])->assertUnprocessable();
    }

    public function test_the_signed_copy_is_kept_with_the_note(): void
    {
        [, $note] = $this->note();
        $attach = fn (array $headers) => $this->post("/api/v1/delivery-notes/{$note}/attachments",
            ['file' => UploadedFile::fake()->createWithContent('signed copy.jpg', self::JPEG)], $headers);
        $this->post("/api/v1/delivery-notes/{$note}/attachments", ['file' => UploadedFile::fake()->createWithContent('run.exe', "MZ\x90\x00binary")], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('file');
        $id = $attach($this->h)->assertCreated()->assertJsonPath('content_type', 'image/jpeg')->json('id');
        $this->getJson("/api/v1/delivery-notes/{$note}/attachments", $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('can.add', true);
        $this->getJson("/api/v1/delivery-notes/{$note}", $this->h)->assertOk()->assertJsonPath('attachments', 1);
        $this->get("/api/v1/attachments/{$id}", $this->h)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'attachment_added'])
            ->where('after->delivery_note_id', $note)->exists());

        // A viewer sees and downloads it; does not add, remove or record the receipt.
        $viewer = $this->createUser('Vera Viewer', 'vera@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->actingAs($viewer, 'sanctum');
        $this->getJson("/api/v1/delivery-notes/{$note}/attachments", $this->h)->assertOk()->assertJsonPath('can.add', false);
        $this->getJson("/api/v1/delivery-notes/{$note}", $this->h)->assertOk()->assertJsonPath('can.receive', false);
        $this->get("/api/v1/attachments/{$id}", $this->h)->assertOk();
        $attach($this->h)->assertForbidden();
        $this->postJson("/api/v1/attachments/{$id}/remove", [], $this->h)->assertForbidden();
        $this->postJson("/api/v1/delivery-notes/{$note}/received", ['received_by' => 'Vera', 'received_at' => '2026-11-12T10:00'], $this->h)->assertForbidden();

        // Whoever records deliveries removes it; the note's history keeps that too.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->postJson("/api/v1/attachments/{$id}/remove", [], $this->h)->assertOk();
        $this->getJson("/api/v1/delivery-notes/{$note}/attachments", $this->h)->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_another_company_finds_none_of_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        [, $note] = $this->note();
        $id = $this->post("/api/v1/delivery-notes/{$note}/attachments", ['file' => UploadedFile::fake()->createWithContent('signed.jpg', self::JPEG)], $this->h)
            ->assertCreated()->json('id');

        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->postJson("/api/v1/delivery-notes/{$note}/received", ['received_by' => 'B', 'received_at' => '2026-11-12T10:00'], $hb)->assertNotFound();
        $this->getJson("/api/v1/delivery-notes/{$note}/attachments", $hb)->assertNotFound();
        $this->post("/api/v1/delivery-notes/{$note}/attachments", ['file' => UploadedFile::fake()->createWithContent('signed.jpg', self::JPEG)], $hb)->assertNotFound();
        $this->get("/api/v1/attachments/{$id}", $hb)->assertNotFound();
        $this->assertNull($this->owner()->table('delivery_notes')->where('id', $note)->value('received_by'));
    }
}
