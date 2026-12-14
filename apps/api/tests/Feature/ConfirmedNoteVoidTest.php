<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Schema 150 for stock notes (step 3): a delivery note or a goods received note dated in closed books is voided by an
 * owner or admin once they confirm it. Its page says so first; without `acknowledge` the answer is 409 and nothing
 * changes; with it the reversal is dated the first open day (the closed figures stay as reported) and the audit record
 * says what was confirmed. A bookkeeper is refused. Two companies: TenantIsolationTest and the note tests.
 */
final class ConfirmedNoteVoidTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_notes_in_closed_books_are_voided_by_an_owner_once_confirmed(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags at 50.00 in the main store
        $owner = $this->lastUser;
        $h = ['X-Company-Id' => $c['company']];
        $this->useDeliveryNotes($c['company']);

        // 6 bags leave on a delivery note and 6 arrive on a goods received note, both on 12 Nov.
        $so = $this->postJson('/api/v1/sales-orders', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Coffee bags', 'quantity' => '10', 'unit_price' => '120', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]]], $h)
            ->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$so['id']}/accept", [], $h)->assertOk();
        $note = $this->postJson("/api/v1/sales-orders/{$so['id']}/deliver", ['delivered_on' => '2026-11-12', 'lines' => [['line_id' => $so['lines'][0]['id'], 'quantity' => '6']]], $h)
            ->assertCreated()->json('id');
        $po = $this->postJson('/api/v1/purchase-orders', ['contact_id' => $c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Green beans, bag', 'quantity' => '10', 'unit_price' => '40', 'account_id' => $c['rent'], 'item_id' => $c['stock_item']]]], $h)
            ->assertCreated()->json();
        $this->postJson("/api/v1/purchase-orders/{$po['id']}/issue", [], $h)->assertOk();
        $receipt = $this->postJson("/api/v1/purchase-orders/{$po['id']}/receive", ['received_on' => '2026-11-12', 'reference' => 'DN-55',
            'lines' => [['line_id' => $po['lines'][0]['id'], 'quantity' => '6']]], $h)->assertCreated()->json('id');
        $this->owner()->table('companies')->where('id', $c['company'])->update(['books_closed_until' => '2026-11-30']);

        // A bookkeeper sees the warning they cannot go past, and is refused even when confirming.
        $keeper = $this->createUser('Book Keeper', 'keeper@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $keeper->getKey(), 'role' => 'bookkeeper']);
        $this->as($keeper)->getJson("/api/v1/delivery-notes/{$note}", $h)->assertOk()
            ->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', false);
        $this->postJson("/api/v1/delivery-notes/{$note}/void", ['reason' => 'Lorry turned back', 'acknowledge' => ['closed_period']], $h)
            ->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');

        foreach ([['delivery-notes', $note, 'delivery_note_voided'], ['goods-receipts', $receipt, 'goods_receipt_voided']] as [$path, $id, $action]) {
            // The owner's page says it; unconfirmed, nothing changes.
            $this->as($owner)->getJson("/api/v1/{$path}/{$id}", $h)->assertOk()->assertJsonPath('status', 'posted')
                ->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.closed_until', '2026-11-30')
                ->assertJsonPath('edit_warnings.0.can_proceed', true);
            $this->postJson("/api/v1/{$path}/{$id}/void", ['reason' => 'Recorded twice'], $h)->assertStatus(409)
                ->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'closed_period');
            $this->getJson("/api/v1/{$path}/{$id}", $h)->assertOk()->assertJsonPath('status', 'posted');

            // Confirmed: void, the reversal on the first open day, the confirmation on record.
            $entry = (string) $this->getJson("/api/v1/{$path}/{$id}", $h)->json('journal_entry_id');
            $this->postJson("/api/v1/{$path}/{$id}/void", ['reason' => 'Recorded twice', 'acknowledge' => ['closed_period']], $h)->assertOk()
                ->assertJsonPath('status', 'void')->assertJsonPath('edit_warnings', []);
            $reversal = $this->owner()->table('journal_entries')->where(['company_id' => $c['company'], 'source_type' => 'reversal', 'source_id' => $entry])->sole();
            $this->assertSame('2026-12-01', substr((string) $reversal->entry_date, 0, 10));
            $after = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => $action])->value('after'), true);
            $this->assertSame(['closed_period'], $after['acknowledged']);
        }
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $c['company'])->value('books_closed_until'), 0, 10));
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }
}
