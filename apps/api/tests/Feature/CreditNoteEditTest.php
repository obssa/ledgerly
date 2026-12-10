<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A posted credit note is edited in place like an invoice (EditPostedInvoice), and stays the credit note of its
 * invoice: the rules it was drafted under hold. It needs its printed reason, a date on or after its invoice's and
 * lines above zero; it keeps its customer, currency, rate, tax mode and whether the goods came back, whatever is sent;
 * with the other credit notes of its invoice it never adds up to more than the invoice. While its credit is applied it
 * is not edited: the reason says to un-apply it first. Its goods: StockEditInPlaceTest.
 * The fixture invoice is 1,050.00 with 50.00 paid, so 1,000.00 is due.
 */
final class CreditNoteEditTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // No sandbox connector: a credit note registered with the tax authority is not edited.
        config(['einvoicing.force_sandbox' => false, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @param array<string, mixed> $with @return array<string, mixed> */
    private function body(string $amount, array $with = []): array
    {
        return ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'notes' => 'Two bags returned, damaged in transit',
            'lines' => [['description' => 'Coffee returned', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales']]], ...$with];
    }

    /** A posted credit note of the fixture invoice; approving applies it to the invoice. */
    private function posted(string $amount): string
    {
        $id = $this->postJson("/api/v1/invoices/{$this->c['invoice']}/credit-notes", $this->body($amount), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function unapply(string $creditNote): void
    {
        $applied = $this->owner()->table('credit_applications')->where(['credit_note_id' => $creditNote, 'invoice_id' => $this->c['invoice']])->sole();
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $applied->id], $this->h)->assertOk();
    }

    /** @param array<string, mixed> $with */
    private function edit(string $creditNote, string $amount, array $with = []): \Illuminate\Testing\TestResponse
    {
        $version = $this->getJson("/api/v1/invoices/{$creditNote}", $this->h)->assertOk()->json('lock_version');

        return $this->putJson("/api/v1/invoices/{$creditNote}", ['reason' => 'The amount was written wrong', 'lock_version' => $version, ...$this->body($amount, $with)], $this->h);
    }

    public function test_an_applied_credit_note_is_unapplied_first_and_then_edited_in_place(): void
    {
        $id = $this->posted('200');
        $number = $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->json('number');

        // Applied to its invoice: not offered, the reason says what to do, and the API refuses.
        $shown = $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', false);
        $this->assertStringContainsString('un-apply it', (string) $shown->json('correct_blocked'));
        $this->assertStringNotContainsString('payment against it', (string) $shown->json('correct_blocked'));
        $this->edit($id, '300')->assertStatus(422);

        // Un-applied: offered, and edited. It keeps its number, its invoice and its kind; the version before is kept.
        $this->unapply($id);
        $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null);
        $this->edit($id, '300')->assertOk()
            ->assertJsonPath('type', 'credit_note')->assertJsonPath('number', $number)->assertJsonPath('status', 'posted')
            ->assertJsonPath('original_document_id', $this->c['invoice'])
            ->assertJsonPath('total', '300.00')->assertJsonPath('amount_due', '300.00');

        $history = $this->getJson("/api/v1/invoices/{$id}/history", $this->h)->assertOk();
        $this->assertSame('The amount was written wrong', $history->json('versions.0.reason'));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'edited_after_posting', 'subject_id' => $id])->count());
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_an_edit_keeps_the_customer_currency_tax_mode_and_restock_whatever_is_sent(): void
    {
        $id = $this->posted('200');
        $this->unapply($id);
        $other = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $other, 'company_id' => $this->c['company'], 'name' => 'Another customer', 'is_customer' => true]);

        $this->edit($id, '150', ['contact_id' => $other, 'currency' => 'USD', 'fx_rate' => '140', 'tax_mode' => 'inclusive', 'restock' => true,
            'discount_type' => 'percent', 'discount_value' => '10', 'due_date' => '2026-12-31'])->assertOk()
            ->assertJsonPath('contact_id', $this->c['contact'])->assertJsonPath('currency', 'ETB')
            ->assertJsonPath('tax_mode', 'exclusive')->assertJsonPath('restock', false)
            ->assertJsonPath('due_date', null)->assertJsonPath('total', '150.00');
        $row = $this->owner()->table('documents')->where('id', $id)->first();
        $this->assertSame([$this->c['contact'], 'ETB', '1.000000', '0.00'], [(string) $row->contact_id, trim((string) $row->currency), (string) $row->fx_rate, (string) $row->discount_total]);
    }

    public function test_an_edit_follows_the_rules_a_credit_note_is_drafted_under(): void
    {
        $id = $this->posted('200');
        $this->unapply($id);

        // The reason printed on it, a date on or after the invoice's (2 Nov), and lines above zero.
        $this->edit($id, '200', ['notes' => ''])->assertUnprocessable()->assertJsonValidationErrors('notes');
        $this->edit($id, '200', ['issue_date' => '2026-11-01'])->assertUnprocessable()->assertJsonValidationErrors('issue_date');
        $this->edit($id, '0')->assertUnprocessable()->assertJsonValidationErrors('lines.0.unit_price');
        $this->edit($id, '200', ['lines' => [['description' => 'Coffee returned', 'quantity' => '-1', 'unit_price' => '200', 'account_id' => $this->c['sales']]]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.quantity');

        // With the invoice's other credit note (800.00), no more than the invoice (1,050.00): 250.00 at most.
        $this->posted('800');
        $refused = $this->edit($id, '250.01')->assertUnprocessable()->assertJsonValidationErrors('lines');
        $this->assertStringContainsString('can be credited by 250.00 at most', (string) $refused->json('errors.lines.0'));
        $this->edit($id, '250')->assertOk()->assertJsonPath('total', '250.00');

        // Nothing refused left a trace: one edit, one version.
        $this->assertSame(1, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_another_company_cannot_edit_this_credit_note(): void
    {
        $id = $this->posted('200');
        $this->unapply($id);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];

        $this->getJson("/api/v1/invoices/{$id}", $hb)->assertNotFound();
        $this->putJson("/api/v1/invoices/{$id}", ['reason' => 'Taking it', 'contact_id' => $b['contact'], 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'notes' => 'Taking it',
            'lines' => [['description' => 'Planted', 'quantity' => '1', 'unit_price' => '1', 'account_id' => $b['sales']]]], $hb)->assertNotFound();
        $row = $this->owner()->table('documents')->where('id', $id)->first();
        $this->assertSame(['200.00', $this->c['contact']], [(string) $row->total, (string) $row->contact_id]);
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
    }
}
