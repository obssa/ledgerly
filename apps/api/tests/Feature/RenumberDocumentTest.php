<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Another number for a posted document (117, RenumberDocument): invoices and credit notes change
 * our number (expenses and cash sales too: 177, NumberChangeTest), bills and supplier credits the supplier's (a bill's
 * Bill no.). The old number stays in the document's
 * history and the audit log; the ledger does not move; a void document, a number registered with the tax authority,
 * and a number already used are refused. Roles: PermissionMatrixTest. Database rules: T152.
 */
final class RenumberDocumentTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // Ethiopia's connector keeps submissions queued until the Ministry's spec exists: the invoice is not registered.
        config(['einvoicing.force_sandbox' => false, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_a_posted_invoice_takes_another_number_and_keeps_the_old_one_in_its_history(): void
    {
        $id = $this->c['invoice'];   // posted, part paid
        $old = $this->number($id);
        $entry = $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id');
        $lines = $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count();

        $this->renumber($id, ['number' => 'INV-11-2026-0100'])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->renumber($id, ['number' => 'INV-11-2026-0100', 'reason' => 'Matches the printed copy'])->assertOk()
            ->assertJsonPath('number', 'INV-11-2026-0100');

        $doc = $this->owner()->table('documents')->where('id', $id)->first();
        $this->assertSame(['INV-11-2026-0100', 'part_paid', $entry], [$doc->number, $doc->status, $doc->journal_entry_id]);
        $this->assertSame($lines, $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count(), 'the ledger does not move');

        // The version as it was, the audit record from and to, and the document's history shows both.
        $version = $this->owner()->table('document_versions')->where('document_id', $id)->orderByDesc('version')->first();
        $this->assertSame([$old, 'Matches the printed copy'], [json_decode($version->snapshot, true)['number'], $version->reason]);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $id])->sole();
        $this->assertSame(['number' => $old], json_decode($audit->before, true));
        $this->assertSame('INV-11-2026-0100', json_decode($audit->after, true)['number']);
        $this->assertSame('Matches the printed copy', $audit->reason);
        $history = json_encode($this->getJson("/api/v1/invoices/{$id}/history", $this->h)->assertOk()->json());
        $this->assertStringContainsString('document_renumbered', $history);

        // Reports read the number from the document.
        $ar = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'accounts_receivable'])->value('id');
        $gl = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$ar}", $this->h)->assertOk()->json('accounts.0.lines'));
        $this->assertSame('INV-11-2026-0100', $gl->firstWhere('type', 'invoice')['number']);
    }

    public function test_a_number_in_use_the_same_number_and_custom_numbers_off_are_refused(): void
    {
        $id = $this->c['invoice'];
        $other = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('number');

        $this->renumber($id, ['number' => strtolower($other), 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->renumber($id, ['number' => $this->number($id), 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->renumber($id, ['number' => str_repeat('9', 41), 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');

        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'INV-', 'date_part' => 'month_year', 'padding' => 4, 'allow_custom' => false], $this->h)->assertOk();
        $this->renumber($id, ['number' => 'INV-OWN-1', 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered'])->count());
    }

    public function test_a_bill_changes_the_suppliers_number_and_a_supplier_credit_its_own(): void
    {
        $bill = $this->c['posted_bill'];
        $ours = $this->number($bill);
        $this->renumber($bill, ['number' => 'ET-55821-A', 'reason' => 'Supplier reissued the invoice'])->assertOk()
            ->assertJsonPath('reference', 'ET-55821-A')->assertJsonPath('number', $ours);
        $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->assertJsonPath('reference', 'ET-55821-A');
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $bill])->sole();
        $this->assertSame(['reference' => 'R-100'], json_decode($audit->before, true));

        $credit = $this->c['supplier_credit'];   // the fixture's is a draft: posted first, as a supplier credit is
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk();
        $this->renumber($credit, ['number' => 'RC-1-B', 'reason' => 'Supplier credit note renumbered'])->assertOk()->assertJsonPath('reference', 'RC-1-B');
    }

    public function test_void_draft_and_other_types_keep_their_numbers(): void
    {
        $this->renumber($this->c['draft'], ['number' => 'X-1', 'reason' => 'Try'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        // A quote or an order takes another number where it is revised, not here.
        $this->renumber($this->c['quote'], ['number' => 'X-2', 'reason' => 'Try'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->postJson("/api/v1/invoices/{$this->c['draft']}/approve", [], $this->h)->assertOk();
        $this->postJson("/api/v1/invoices/{$this->c['draft']}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->renumber($this->c['draft'], ['number' => 'X-3', 'reason' => 'Try'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
    }

    public function test_a_number_being_registered_with_the_tax_authority_does_not_change(): void
    {
        $id = $this->c['invoice'];   // queued for the tax authority (setUp): open to a renumber, as shown by can.renumber
        $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->assertJsonPath('can.renumber', true);

        // Sent and waiting for the authority's answer: the number it was sent under stays.
        $this->owner()->table('einvoice_submissions')->where('document_id', $id)->update(['status' => 'submitted']);
        $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->assertJsonPath('can.renumber', false);
        $this->renumber($id, ['number' => 'INV-REG-1', 'reason' => 'Try'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->assertNotSame('INV-REG-1', $this->number($id));
    }

    public function test_a_viewer_cannot_and_another_company_cannot_see_the_document(): void
    {
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer', 'status' => 'active']);
        $this->actingAs($viewer, 'sanctum');
        $this->renumber($this->c['invoice'], ['number' => 'INV-VIEW-1', 'reason' => 'Try'])->assertForbidden();

        // Another company's owner, with that company selected, cannot reach this company's invoice.
        $b = $this->companyWithRecords('other@example.test', 'Other Trading');
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson("/api/v1/documents/{$this->c['invoice']}/number", ['number' => 'INV-THEIRS-1', 'reason' => 'Try'], ['X-Company-Id' => $b['company']])->assertNotFound();
        $this->postJson("/api/v1/documents/{$this->c['invoice']}/number", ['number' => 'INV-THEIRS-1', 'reason' => 'Try'], $this->h)->assertForbidden();
        $this->assertNotSame('INV-THEIRS-1', $this->number($this->c['invoice']));
    }

    private function renumber(string $id, array $body): \Illuminate\Testing\TestResponse
    {
        return $this->postJson("/api/v1/documents/{$id}/number", $body, $this->h);
    }

    private function number(string $id): string
    {
        return (string) $this->owner()->table('documents')->where('id', $id)->value('number');
    }
}
