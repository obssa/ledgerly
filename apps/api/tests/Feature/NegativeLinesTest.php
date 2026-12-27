<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Sales\LineSigns;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Negative lines (27 Dec 2026, step 2 of the money plan). A line below zero counts in the totals and posts on the other
 * side of its account; a total below zero, and a stock item's quantity below zero, are refused in words (422) where
 * they were a server error. The web form says the same while typing (lib/lineSigns.ts). The figures themselves:
 * Unit\TaxCalculatorTest and tests/fixtures/document-totals.json, shared with the web app.
 */
final class NegativeLinesTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $vat;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
        $this->vat = $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
    }

    /** @param list<array{0: string, 1: string, 2?: string, 3?: ?string}> $lines quantity, price, account, item */
    private function sale(array $lines, array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', ...$over,
            'lines' => array_map(fn (array $l) => ['description' => 'Roasted coffee', 'quantity' => $l[0], 'unit_price' => $l[1], 'account_id' => $l[2] ?? $this->c['sales'],
                'tax_rate_id' => $this->vat, 'item_id' => $l[3] ?? null], $lines)];
    }

    /** @param list<array{0: string, 1: string, 2?: ?string}> $lines quantity, price, item */
    private function purchase(array $lines, array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'reference' => 'NEG-' . count($lines) . '-' . $lines[0][1], ...$over,
            'lines' => array_map(fn (array $l) => ['description' => 'Office rent', 'quantity' => $l[0], 'unit_price' => $l[1], 'account_id' => $this->c['rent'], 'item_id' => $l[2] ?? null], $lines)];
    }

    /** @return array<string, array{0: string, 1: string}> each account's debit and credit on an entry, by system key or code */
    private function entry(string $id): array
    {
        return $this->owner()->table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')->where('l.journal_entry_id', $id)
            ->get(['a.code', 'a.system_key', 'l.debit', 'l.credit'])->mapWithKeys(fn ($l) => [$l->system_key ?? $l->code => [(string) $l->debit, (string) $l->credit]])->all();
    }

    public function test_a_negative_line_counts_in_the_totals_and_posts_on_the_other_side_of_its_account(): void
    {
        // 2 × 1,000.00 and a line of −500.00, both at VAT 15%: the figures the form shows while it is typed.
        $returns = (string) $this->postJson('/api/v1/accounts', ['code' => '4986', 'name' => 'Returnable bottles', 'type' => 'income'], $this->h)->assertCreated()->json('id');
        $id = $this->postJson('/api/v1/invoices', $this->sale([['2', '1000'], ['1', '-500', $returns]]), $this->h)->assertCreated()
            ->assertJsonPath('subtotal', '1500.00')->assertJsonPath('tax_total', '225.00')->assertJsonPath('total', '1725.00')->assertJsonPath('amount_due', '1725.00')
            ->assertJsonPath('lines.1.line_subtotal', '-500.00')->assertJsonPath('lines.1.line_tax', '-75.00')->json('id');
        $posted = $this->entry($this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk()->json('journal_entry_id'));
        $this->assertSame(['1725.00', '0.00'], $posted['accounts_receivable']);
        $this->assertSame(['0.00', '2000.00'], $posted['sales']);
        $this->assertSame(['500.00', '0.00'], $posted['4986'], 'the negative line is a debit on its income account');
        $this->assertSame(['0.00', '225.00'], $posted['vat_payable'], 'its VAT comes off the VAT charged');

        // An expense takes a negative price as a bill does; the bank pays what is left.
        $expense = $this->postJson('/api/v1/expenses', [...$this->purchase([['1', '1000'], ['1', '-200']]), 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash'], $this->h)
            ->assertCreated()->assertJsonPath('total', '800.00')->json('journal_entry_id');
        $this->assertSame(['0.00', '800.00'], $this->entry((string) $expense)['bank']);

        // A cash sale takes a negative quantity of a service, as an invoice does.
        $sale = $this->postJson('/api/v1/sales-receipts', [...$this->sale([['2', '500'], ['-1', '100']]), 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash'], $this->h)
            ->assertCreated()->assertJsonPath('subtotal', '900.00')->assertJsonPath('total', '1035.00')->json('journal_entry_id');
        $this->assertSame(['1035.00', '0.00'], $this->entry((string) $sale)['bank']);
    }

    public function test_a_total_below_zero_is_refused_in_words_and_never_reaches_the_database(): void
    {
        $refused = fn ($r) => (string) $r->assertUnprocessable()->assertJsonValidationErrors('lines')->json('errors.lines.0');

        $this->assertSame('The total is −230.00. Record a credit note instead.', $refused($this->postJson('/api/v1/invoices', $this->sale([['1', '100'], ['1', '-300']]), $this->h)));
        $this->assertSame('The total is −200.00. Record a supplier credit instead.', $refused($this->postJson('/api/v1/bills', $this->purchase([['1', '100'], ['1', '-300']]), $this->h)));
        $this->assertSame('The total is −230.00. It cannot be below zero.', $refused($this->postJson('/api/v1/quotes', $this->sale([['1', '100'], ['1', '-300']]), $this->h)));
        $this->assertSame('The total is 0.00. An expense is money paid, so its total is above zero.', $refused($this->postJson('/api/v1/expenses',
            [...$this->purchase([['1', '100'], ['1', '-100']]), 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash'], $this->h)));
        $this->assertSame('The total is −1,150.00. Record a credit note instead.', $refused($this->postJson('/api/v1/sales-receipts',
            [...$this->sale([['-1', '1000']]), 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash'], $this->h)));

        // A posted bill corrected in place below zero (EditPostedInvoice): refused the same way, and it stays as it was.
        $id = $this->postJson('/api/v1/bills', $this->purchase([['1', '1000']], ['reference' => 'NEG-EDIT']), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();
        $version = $this->getJson("/api/v1/bills/{$id}", $this->h)->assertOk()->json('lock_version');
        $this->assertSame('The total is −1,000.00. Record a supplier credit instead.', $refused($this->putJson("/api/v1/bills/{$id}",
            ['reason' => 'The price was written wrong', 'lock_version' => $version, ...$this->purchase([['1', '-1000']], ['reference' => 'NEG-EDIT'])], $this->h)));
        $this->getJson("/api/v1/bills/{$id}", $this->h)->assertOk()->assertJsonPath('total', '1000.00');
    }

    public function test_a_stock_item_never_takes_a_negative_quantity(): void
    {
        $stock = $this->c['stock_item'];
        $this->postJson('/api/v1/invoices', $this->sale([['2', '500', null, $stock], ['-1', '500', null, $stock]]), $this->h)
            ->assertUnprocessable()->assertJsonPath('errors', ['lines.1.quantity' => [LineSigns::stockMessage('invoice')]]);
        $this->assertSame('Goods coming back go on a credit note, so stock and cost stay right.', LineSigns::stockMessage('invoice'));
        $this->postJson('/api/v1/sales-orders', $this->sale([['-1', '500', null, $stock]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.quantity');
        $this->postJson('/api/v1/bills', $this->purchase([['3', '100', $stock], ['-1', '100', $stock]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors(['lines.1.quantity' => 'Goods going back go on a supplier credit, so stock and cost stay right.']);
        // A service at a negative quantity, and a stock item at a negative price (a price corrected), are lines like any other.
        $this->postJson('/api/v1/invoices', $this->sale([['3', '500', null, $stock], ['1', '-100', null, $stock], ['-1', '50', null, $this->c['item']]]), $this->h)
            ->assertCreated()->assertJsonPath('subtotal', '1350.00');

        // Another company does not find this one's stock item, so its kind is never told there.
        $other = $this->companyWithRecords('other@example.test', 'Selam Bakery');
        $this->postJson('/api/v1/invoices', ['contact_id' => $other['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [
            ['description' => 'Coffee', 'quantity' => '-1', 'unit_price' => '500', 'account_id' => $other['sales'], 'item_id' => $stock],
            ['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $other['sales']],
        ]], ['X-Company-Id' => $other['company']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.item_id')->assertJsonMissingValidationErrors('lines.0.quantity');
    }

    public function test_a_credit_and_a_requisition_say_why_their_lines_are_above_zero(): void
    {
        $line = fn (string $q, string $p, string $account) => [['description' => 'Coffee returned', 'quantity' => $q, 'unit_price' => $p, 'account_id' => $account]];
        $this->postJson("/api/v1/invoices/{$this->c['invoice']}/credit-notes", ['issue_date' => '2026-11-12', 'notes' => 'One bag returned', 'lines' => $line('-1', '100', $this->c['sales'])], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors(['lines.0.quantity' => LineSigns::CREDIT_LINE]);
        $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/credits", ['issue_date' => '2026-11-12', 'reference' => 'RC-9', 'notes' => 'Price corrected', 'lines' => $line('1', '-5', $this->c['rent'])], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors(['lines.0.unit_price' => LineSigns::CREDIT_LINE]);
        $this->postJson('/api/v1/purchase-requisitions', ['reason' => 'Office supplies', 'currency' => 'ETB', 'lines' => $line('1', '-5', $this->c['rent'])], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors(['lines.0.unit_price' => LineSigns::REQUISITION_LINE]);
    }
}
