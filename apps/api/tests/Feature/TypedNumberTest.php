<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1, numbering: the number a person types is the number saved, on every kind of document. An expense and a
 * cash sale showed a number field but their requests had no rule for it, so the number typed never reached
 * SaveInvoiceDraft::draftNumber and the next in the sequence was taken instead, without a word. Here: the typed number
 * is kept on a draft and on one posted at once, each number once whatever its letter case, a book (manual numbering)
 * works for them, a supplier credit takes its own too, and a posted one takes another number on an edit as well
 * (NumberChangeTest has the terms of that).
 *
 * While a form is filled in (DocumentNumberController): the next number for the date typed, whether a number typed is
 * free, and a warning when the other party's number is already on another document of theirs.
 * Roles: PermissionMatrixTest. Another company's ids in every route: TenantIsolationTest.
 */
final class TypedNumberTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // No e-invoicing: these cash sales are only numbered; CashSaleEInvoiceTest covers registration.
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

    public function test_an_expense_keeps_the_number_typed(): void
    {
        // On a draft, and on one posted at once.
        $draft = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0041', 'intent' => 'draft']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'draft')->assertJsonPath('number', 'PV-0041')->json();
        $posted = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0042', 'reference' => 'R-0092']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', 'PV-0042')->json();

        // Each number once, whatever its letter case; nothing is saved when it is refused.
        $before = $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'type' => 'expense'])->count();
        $this->postJson('/api/v1/expenses', $this->expense(['number' => 'pv-0042']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number')
            ->assertJsonPath('errors.number.0', 'pv-0042 is already used by another expense: every expense number is different.');
        $this->assertSame($before, $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'type' => 'expense'])->count());

        // None typed: the next in the sequence, as before (the fixture's own expense took the first).
        $this->postJson('/api/v1/expenses', $this->expense(['reference' => 'R-0093']), $this->h)->assertCreated()->assertJsonPath('number', 'EXP-11-2026-0002');

        // A draft takes another number until it is posted, keeps it when none is sent, and posts with it.
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['number' => 'PV-0050']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PV-0050')->assertJsonPath('status', 'draft');
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(['number' => 'PV-0042']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->putJson("/api/v1/expenses/{$draft['id']}", $this->expense(), $this->h)->assertOk()->assertJsonPath('number', 'PV-0050');
        $this->postJson("/api/v1/expenses/{$draft['id']}/post", [], $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', 'PV-0050');

        // It is the number the list shows and the one its search finds.
        $this->getJson('/api/v1/expenses?search=PV-0042', $this->h)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $posted['id'])->assertJsonPath('data.0.number', 'PV-0042');

        // Posted, it keeps its number when the edit sends it back or sends none, and takes another one typed.
        $this->putJson("/api/v1/expenses/{$posted['id']}", $this->expense(['number' => 'PV-0042', 'reference' => 'R-0092', 'reason' => 'Wrong receipt number']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PV-0042');
        $this->putJson("/api/v1/expenses/{$posted['id']}", $this->expense(['reference' => 'R-0092', 'reason' => 'Wrong receipt number']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PV-0042');
        $this->putJson("/api/v1/expenses/{$posted['id']}", $this->expense(['number' => 'PV-9999', 'reference' => 'R-0092', 'reason' => 'Numbered from the voucher book']), $this->h)
            ->assertOk()->assertJsonPath('number', 'PV-9999');
    }

    public function test_a_cash_sale_keeps_the_number_typed(): void
    {
        $draft = $this->postJson('/api/v1/sales-receipts', $this->sale(['number' => 'CS-0041', 'intent' => 'draft']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'draft')->assertJsonPath('number', 'CS-0041')->json();
        $this->postJson('/api/v1/sales-receipts', $this->sale(['number' => 'CS-0042']), $this->h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', 'CS-0042');
        $this->postJson('/api/v1/sales-receipts', $this->sale(['number' => 'cs-0042']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number')
            ->assertJsonPath('errors.number.0', 'cs-0042 is already used by another cash sale: every cash sale number is different.');
        // An expense's numbers are its own: the same number on another kind is free.
        $this->postJson('/api/v1/expenses', $this->expense(['number' => 'CS-0042']), $this->h)->assertCreated()->assertJsonPath('number', 'CS-0042');

        $this->putJson("/api/v1/sales-receipts/{$draft['id']}", $this->sale(['number' => 'CS-0050', 'intent' => 'post']), $this->h)->assertOk()
            ->assertJsonPath('status', 'posted')->assertJsonPath('number', 'CS-0050');
        $this->getJson('/api/v1/sales-receipts?search=CS-0050', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.number', 'CS-0050');
    }

    public function test_numbers_from_a_book_work_for_an_expense_and_a_cash_sale(): void
    {
        foreach (['expense' => 'EXP-', 'sales_receipt' => 'SR-'] as $type => $prefix) {
            $this->putJson('/api/v1/numbering', ['doc_type' => $type, 'mode' => 'manual', 'prefix' => $prefix, 'date_part' => 'month_year', 'padding' => 4], $this->h)
                ->assertOk()->assertJsonPath('mode', 'manual');
        }
        // Manual numbering: a number is typed, and it is the one saved.
        $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number')
            ->assertJsonPath('errors.number.0', 'Type the expense number.');
        $this->postJson('/api/v1/expenses', $this->expense(['number' => 'BOOK-17']), $this->h)->assertCreated()->assertJsonPath('number', 'BOOK-17');
        $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->postJson('/api/v1/sales-receipts', $this->sale(['number' => 'BOOK-17']), $this->h)->assertCreated()->assertJsonPath('number', 'BOOK-17');

        // The check while typing offers no next number for a book.
        $this->getJson('/api/v1/numbering/check?type=expense', $this->h)->assertOk()->assertJsonPath('next_number', null);
    }

    public function test_a_supplier_credit_takes_its_own_number_too(): void
    {
        $body = ['issue_date' => '2026-11-07', 'reference' => 'RC-2', 'notes' => 'Rent overcharged again',
            'lines' => [['description' => 'Rent correction', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->c['rent']]]];
        $credit = $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/credits", [...$body, 'number' => 'DN-0007'], $this->h)->assertCreated()
            ->assertJsonPath('number', 'DN-0007')->json();
        $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/credits", [...$body, 'number' => 'dn-0007'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->putJson("/api/v1/supplier-credits/{$credit['id']}", [...$body, 'number' => 'DN-0008'], $this->h)->assertOk()->assertJsonPath('number', 'DN-0008');
    }

    public function test_a_number_is_checked_while_it_is_typed(): void
    {
        $check = fn (array $q, ?array $h = null) => $this->getJson('/api/v1/numbering/check?' . http_build_query($q), $h ?? $this->h);
        $theirs = fn (array $q, ?array $h = null) => $this->getJson('/api/v1/numbering/reference-check?' . http_build_query($q), $h ?? $this->h);

        // The next number carries the document's month and year, so it moves with the date typed.
        $check(['type' => 'expense', 'date' => '2026-11-12'])->assertOk()->assertJsonPath('next_number', 'EXP-11-2026-0002')->assertJsonPath('free', null)->assertJsonPath('message', null);
        $check(['type' => 'expense', 'date' => '2026-12-03'])->assertOk()->assertJsonPath('next_number', 'EXP-12-2026-0002');

        $made = $this->postJson('/api/v1/expenses', $this->expense(['number' => 'PV-0042', 'reference' => 'R-0092']), $this->h)->assertCreated()->json();

        // A number already used is said so, whatever its letter case; the document itself may keep its own.
        $check(['type' => 'expense', 'number' => 'pv-0042'])->assertOk()->assertJsonPath('free', false)
            ->assertJsonPath('message', 'pv-0042 is already used by another expense: every expense number is different.');
        $check(['type' => 'expense', 'number' => 'pv-0042', 'except' => $made['id']])->assertOk()->assertJsonPath('free', true)->assertJsonPath('message', null);
        $check(['type' => 'expense', 'number' => 'PV-0043'])->assertOk()->assertJsonPath('free', true);
        $check(['type' => 'sales_receipt', 'number' => 'PV-0042'])->assertOk()->assertJsonPath('free', true);   // each kind has its own numbers
        $check(['type' => 'nothing'])->assertUnprocessable()->assertJsonValidationErrors('type');
        $check(['type' => 'expense', 'date' => '12/11/2026'])->assertUnprocessable()->assertJsonValidationErrors('date');

        // The receipt's number: a warning, never a refusal, when this supplier already has an expense with it.
        $mine = ['type' => 'expense', 'contact_id' => $this->c['supplier']];
        $theirs([...$mine, 'reference' => 'r-0092'])->assertOk()->assertJsonPath('clash.number', 'PV-0042')->assertJsonPath('clash.id', $made['id'])
            ->assertJsonPath('message', 'Receipt number r-0092 is already on PV-0042 for this supplier. Check it is not entered twice.');
        $theirs([...$mine, 'reference' => 'R-0092', 'except' => $made['id']])->assertOk()->assertJsonPath('clash', null)->assertJsonPath('message', null);
        $theirs([...$mine, 'reference' => 'R-7777'])->assertOk()->assertJsonPath('clash', null);
        $theirs([...$mine, 'reference' => 'R-00%'])->assertOk()->assertJsonPath('clash', null);   // the text itself, not a pattern
        $theirs(['type' => 'invoice', 'contact_id' => $this->c['supplier'], 'reference' => 'R-0092'])->assertUnprocessable()->assertJsonValidationErrors('type');
        // Saving is not refused for it.
        $this->postJson('/api/v1/expenses', $this->expense(['reference' => 'R-0092']), $this->h)->assertCreated();

        // Another company: our numbers are not its own, and our supplier's documents are not among its documents.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');   // signs its owner in
        $hb = ['X-Company-Id' => $b['company']];
        $check(['type' => 'expense', 'number' => 'PV-0042'], $hb)->assertOk()->assertJsonPath('free', true);
        $theirs(['type' => 'expense', 'contact_id' => $this->c['supplier'], 'reference' => 'R-0092'], $hb)->assertOk()->assertJsonPath('clash', null)->assertJsonPath('message', null);
        $theirs(['type' => 'expense', 'contact_id' => 'not-an-id', 'reference' => 'R-0092'], $hb)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $theirs(['type' => 'expense', 'contact_id' => $b['supplier'], 'reference' => 'R-0092'], $hb)->assertOk()->assertJsonPath('clash', null);
        $this->assertContains($check(['type' => 'expense'], $this->h)->status(), [403, 404]);   // and it is not a member of ours
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
