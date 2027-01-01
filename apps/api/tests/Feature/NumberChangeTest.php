<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1, numbering: a number changed after saving (177). A posted expense or cash sale takes another number as a
 * posted invoice does (RenumberDocument: each number once, the version as it stood and an audit record kept, the ledger
 * not moved). The edit form of a posted document carries its number: another one typed there is taken with the edit,
 * as a change of its own first, with the edit's reason. A bill changes its own number that way (Our no.), beside the
 * supplier's. A quote already sent, or an order already confirmed, takes a typed number when it is revised, where it
 * used to keep the old one without a word. Database rules: T234 to T236. Roles: PermissionMatrixTest.
 */
final class NumberChangeTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> */
    private function expense(array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => 'R-0091', 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Electricity, October', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200')]], ...$over];
    }

    /** @return array<string, mixed> */
    private function sale(array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'mobile_money',
            'reference' => 'TB-88231', 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '2', 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']]], ...$over];
    }

    public function test_a_posted_expense_takes_another_number_and_keeps_the_old_one_in_its_history(): void
    {
        $id = $this->c['expense'];   // posted by the fixture, numbered in sequence
        $old = $this->number($id);
        $entry = $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id');
        $lines = $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count();
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('can.renumber', true);

        $this->renumber($id, ['number' => 'PV-0007'])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->renumber($id, ['number' => 'PV-0007', 'reason' => 'Numbered from the voucher book'])->assertOk()->assertJsonPath('number', 'PV-0007');

        $doc = $this->owner()->table('documents')->where('id', $id)->first();
        $this->assertSame(['PV-0007', $entry], [$doc->number, $doc->journal_entry_id]);
        $this->assertSame($lines, $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count(), 'the ledger does not move');
        $version = $this->owner()->table('document_versions')->where('document_id', $id)->orderByDesc('version')->first();
        $this->assertSame([$old, 'Numbered from the voucher book'], [json_decode($version->snapshot, true)['number'], $version->reason]);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $id])->sole();
        $this->assertSame(['number' => $old], json_decode($audit->before, true));
        $this->assertSame('PV-0007', json_decode($audit->after, true)['number']);

        // Found by the new number; each number once, whatever its letter case; the number it has is no change.
        $this->getJson('/api/v1/expenses?search=PV-0007', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $other = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0008']), $this->h)->assertCreated()->json('id');
        $this->renumber($other, ['number' => 'pv-0007', 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->renumber($other, ['number' => 'PV-0008', 'reason' => 'Typo'])->assertUnprocessable()->assertJsonValidationErrors('number');

        // Void, it keeps its number; and where the company keeps to the sequence, none is typed.
        $this->postJson("/api/v1/expenses/{$other}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->getJson("/api/v1/expenses/{$other}", $this->h)->assertOk()->assertJsonPath('can.renumber', false);
        $this->renumber($other, ['number' => 'PV-0009', 'reason' => 'Try'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->putJson('/api/v1/numbering', ['doc_type' => 'expense', 'mode' => 'automatic', 'prefix' => 'EXP-', 'date_part' => 'month_year', 'padding' => 4, 'allow_custom' => false], $this->h)->assertOk();
        $this->renumber($id, ['number' => 'PV-0010', 'reason' => 'Try'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->assertSame('PV-0007', $this->number($id));
    }

    public function test_a_posted_cash_sale_takes_another_number(): void
    {
        $sale = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->assertJsonPath('status', 'posted')->json();
        $this->getJson("/api/v1/sales-receipts/{$sale['id']}", $this->h)->assertOk()->assertJsonPath('can.renumber', true);
        $this->renumber($sale['id'], ['number' => 'CS-0300', 'reason' => 'Matches the till roll'])->assertOk()->assertJsonPath('number', 'CS-0300');
        $this->getJson("/api/v1/sales-receipts/{$sale['id']}", $this->h)->assertOk()->assertJsonPath('number', 'CS-0300')->assertJsonPath('status', $sale['status']);
        $version = $this->owner()->table('document_versions')->where('document_id', $sale['id'])->sole();
        $this->assertSame($sale['number'], json_decode($version->snapshot, true)['number']);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $sale['id']])->count());
    }

    public function test_another_number_typed_on_the_edit_of_a_posted_document_is_taken_with_the_edit(): void
    {
        $expense = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0042']), $this->h)->assertCreated()->assertJsonPath('status', 'posted')->json();
        $id = $expense['id'];
        $taken = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0043', 'reference' => 'R-0095']), $this->h)->assertCreated()->json('number');

        // A number another expense has: refused under the field, and nothing of the edit is kept.
        $price = [['description' => 'Electricity, October', 'quantity' => '1', 'unit_price' => '2500', 'account_id' => $this->account('6200')]];
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['number' => strtolower($taken), 'reason' => 'The receipt says 2,500', 'lines' => $price]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->getJson("/api/v1/expenses/{$id}", $this->h)->assertOk()->assertJsonPath('number', 'PV-0042')->assertJsonPath('total', '2000.00');
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $id])->whereIn('action', ['document_renumbered', 'edited_after_posting'])->count());

        // A free one: the number and the figures change together, each with its own record and its own version.
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['number' => ' PV-0142 ', 'reason' => 'The receipt says 2,500', 'lines' => $price]), $this->h)
            ->assertOk()->assertJsonPath('number', 'PV-0142')->assertJsonPath('total', '2500.00');
        $versions = $this->owner()->table('document_versions')->where('document_id', $id)->orderBy('version')->get();
        $this->assertSame(['PV-0042', 'PV-0142'], $versions->map(fn ($v) => json_decode($v->snapshot, true)['number'])->all());
        $this->assertSame(['2000.00', '2000.00'], $versions->map(fn ($v) => json_decode($v->snapshot, true)['total'])->all());
        $this->assertSame(['The receipt says 2,500', 'The receipt says 2,500'], $versions->pluck('reason')->all());
        $renumbered = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $id])->sole();
        $this->assertSame(['number' => 'PV-0042'], json_decode($renumbered->before, true));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'edited_after_posting', 'subject_id' => $id])->count());
        // The books show it once, under the new number.
        $this->getJson('/api/v1/expenses?search=PV-0142', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $this->getJson('/api/v1/expenses?search=PV-0042', $this->h)->assertOk()->assertJsonCount(0, 'data');

        // A cash sale the same way.
        $sale = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();
        $this->putJson("/api/v1/sales-receipts/{$sale['id']}", $this->sale(['number' => 'CS-0500', 'reason' => 'Three bags were sold',
            'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '3', 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']]]]), $this->h)
            ->assertOk()->assertJsonPath('number', 'CS-0500');
        $this->assertSame(2, $this->owner()->table('document_versions')->where('document_id', $sale['id'])->count());

        // An invoice too: its number field is on the edit form now.
        $invoice = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Consulting', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json();
        $this->postJson("/api/v1/invoices/{$invoice['id']}/approve", [], $this->h)->assertOk();
        $this->putJson("/api/v1/invoices/{$invoice['id']}", ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'number' => 'INV-BOOK-77',
            'reason' => 'Two hours, not one', 'lines' => [['description' => 'Consulting', 'quantity' => '2', 'unit_price' => '1000', 'account_id' => $this->c['sales']]]], $this->h)
            ->assertOk()->assertJsonPath('number', 'INV-BOOK-77')->assertJsonPath('total', '2000.00');
    }

    public function test_a_posted_bill_changes_its_own_number_on_its_edit_and_the_suppliers_stays(): void
    {
        $body = fn (array $over = []) => ['contact_id' => $this->c['supplier'], 'reference' => 'SUP-77', 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Rent, November', 'quantity' => '1', 'unit_price' => '5000', 'account_id' => $this->c['rent']]], ...$over];
        $bill = $this->postJson('/api/v1/bills', $body(), $this->h)->assertCreated()->json();
        $this->postJson("/api/v1/bills/{$bill['id']}/approve", [], $this->h)->assertOk();
        $ours = $this->number($bill['id']);   // given from the sequence

        $this->putJson("/api/v1/bills/{$bill['id']}", $body(['number' => 'PB-0012', 'reason' => 'Filed under our own number']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PB-0012')->assertJsonPath('reference', 'SUP-77');
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'document_renumbered', 'subject_id' => $bill['id']])->sole();
        $this->assertSame(['number' => $ours], json_decode($audit->before, true));
        // The supplier's number still changes as before: with the edit itself, or from Change number.
        $this->putJson("/api/v1/bills/{$bill['id']}", $body(['number' => 'PB-0012', 'reference' => 'SUP-77-A', 'reason' => 'The supplier reissued it']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PB-0012')->assertJsonPath('reference', 'SUP-77-A');
    }

    public function test_a_sent_quote_and_a_confirmed_order_take_a_typed_number_when_revised(): void
    {
        $quote = fn (array $over = []) => ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'due_date' => '2026-11-30', 'currency' => 'ETB',
            'lines' => [['description' => 'Roasted beans', 'quantity' => '10', 'unit_price' => '500', 'account_id' => $this->c['sales']]], ...$over];
        $made = $this->postJson('/api/v1/quotes', $quote(), $this->h)->assertCreated()->json();
        $other = $this->postJson('/api/v1/quotes', $quote(), $this->h)->assertCreated()->json('number');
        $sent = $this->postJson("/api/v1/quotes/{$made['id']}/send", [], $this->h)->assertOk()->assertJsonPath('status', 'sent')->json();

        // Another quote's number: refused, and nothing of the revision is kept.
        $this->putJson("/api/v1/quotes/{$made['id']}", $quote(['number' => strtolower($other), 'reason' => 'Customer asked for 12 bags']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $made['id'])->count());

        // Its own typed number: taken, with the version the customer saw (and its number) kept, and the rest of the revision with it.
        $this->putJson("/api/v1/quotes/{$made['id']}", $quote(['number' => 'Q-2026-015', 'reason' => 'Customer asked for 12 bags',
            'lines' => [['description' => 'Roasted beans', 'quantity' => '12', 'unit_price' => '500', 'account_id' => $this->c['sales']]]]), $this->h)
            ->assertOk()->assertJsonPath('status', 'sent')->assertJsonPath('number', 'Q-2026-015')->assertJsonPath('versions', 1);
        $version = $this->owner()->table('document_versions')->where('document_id', $made['id'])->sole();
        $this->assertSame([$sent['number'], 'Customer asked for 12 bags'], [json_decode($version->snapshot, true)['number'], $version->reason]);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'quote_revised', 'subject_id' => $made['id']])->sole();
        $this->assertSame($sent['number'], json_decode($audit->before, true)['number']);
        $this->assertSame('Q-2026-015', json_decode($audit->after, true)['number']);
        // Sent back as it is, or not sent, it stays.
        $this->putJson("/api/v1/quotes/{$made['id']}", $quote(['number' => 'Q-2026-015']), $this->h)->assertOk()->assertJsonPath('number', 'Q-2026-015')->assertJsonPath('versions', 2);
        $this->putJson("/api/v1/quotes/{$made['id']}", $quote(), $this->h)->assertOk()->assertJsonPath('number', 'Q-2026-015');

        // A purchase order issued to the supplier, the same way.
        $order = ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->account('6300')]]];
        $po = $this->postJson('/api/v1/purchase-orders', $order, $this->h)->assertCreated()->json();
        $issued = $this->postJson("/api/v1/purchase-orders/{$po['id']}/issue", [], $this->h)->assertOk()->json('number');
        $this->putJson("/api/v1/purchase-orders/{$po['id']}", [...$order, 'number' => 'LPO-0031', 'reason' => 'Numbered from the order book'], $this->h)
            ->assertOk()->assertJsonPath('number', 'LPO-0031');
        $this->assertSame($issued, json_decode($this->owner()->table('document_versions')->where('document_id', $po['id'])->sole()->snapshot, true)['number']);
    }

    public function test_another_company_and_a_viewer_change_no_number(): void
    {
        $id = $this->c['expense'];
        $old = $this->number($id);
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer', 'status' => 'active']);
        $this->actingAs($viewer, 'sanctum');
        $this->renumber($id, ['number' => 'PV-VIEW-1', 'reason' => 'Try'])->assertForbidden();
        $this->putJson("/api/v1/expenses/{$id}", $this->expense(['number' => 'PV-VIEW-2', 'reason' => 'Try']), $this->h)->assertForbidden();

        // Another company's owner, with that company selected, does not reach this company's expense.
        $b = $this->companyWithRecords('other@example.test', 'Other Trading');
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->postJson("/api/v1/documents/{$id}/number", ['number' => 'PV-THEIRS-1', 'reason' => 'Try'], $hb)->assertNotFound();
        $this->putJson("/api/v1/expenses/{$id}", ['number' => 'PV-THEIRS-2', 'reason' => 'Try', 'contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'],
            'payment_method' => 'cash', 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '115', 'account_id' => $b['rent']]]], $hb)->assertNotFound();
        $this->assertSame($old, $this->number($id));
        // Numbers are each company's own: the other company's expense takes a number this company already uses.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->renumber($id, ['number' => 'PV-0700', 'reason' => 'Voucher book'])->assertOk()->assertJsonPath('number', 'PV-0700');
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson("/api/v1/documents/{$b['expense']}/number", ['number' => 'PV-0700', 'reason' => 'Voucher book'], $hb)->assertOk()->assertJsonPath('number', 'PV-0700');
    }

    private function renumber(string $id, array $body): \Illuminate\Testing\TestResponse
    {
        return $this->postJson("/api/v1/documents/{$id}/number", $body, $this->h);
    }

    private function number(string $id): string
    {
        return (string) $this->owner()->table('documents')->where('id', $id)->value('number');
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
