<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 180: withholding as lines of a bill, an invoice and their credits, on the document's date.
 *
 * A bill of 2,000.00 and VAT 300.00 with 60.00 withheld from the supplier: Dr cost 2,000.00 and VAT receivable 300.00,
 * Cr withholding payable 60.00 and accounts payable 2,240.00, which is what is due on it. An invoice of the same with
 * 60.00 the customer will withhold: Dr accounts receivable 2,240.00 and withholding receivable 60.00, Cr sales 2,000.00
 * and VAT payable 300.00. The total of each stays 2,300.00. A credit gives back its part of what was withheld.
 */
final class WithholdingOnDocumentsTest extends TestCase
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
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true, 'vat_number' => '0012345678']);
    }

    /** @return array<string, mixed> */
    private function bill(array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'reference' => 'SUP-0451', 'issue_date' => '2026-12-02', 'due_date' => '2026-12-31', 'currency' => 'ETB',
            'withholdings' => [['tax_rate_id' => $this->taxRate('WHT3'), 'base' => '2000.00', 'amount' => '60.00']], 'withholding_certificate' => 'WHT-BILL-1',
            'lines' => [['description' => 'Office rent, December', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->c['rent'],
                'tax_rate_id' => $this->taxRate('VAT15')]], ...$over];
    }

    /** @return array<string, mixed> */
    private function invoice(array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'issue_date' => '2026-12-03', 'due_date' => '2026-12-31', 'currency' => 'ETB',
            'withholdings' => [['tax_rate_id' => $this->taxRate('WHT3'), 'base' => '2000.00', 'amount' => '60.00']], 'withholding_certificate' => 'CUST-WHT-7',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'],
                'tax_rate_id' => $this->taxRate('VAT15')]], ...$over];
    }

    /** Saved and put in the books; its id. */
    private function posted(string $uri, array $payload): string
    {
        $id = (string) $this->postJson("/api/v1/{$uri}", $payload, $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/{$uri}/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    public function test_a_bill_posts_the_tax_withheld_to_withholding_payable_and_owes_the_supplier_the_rest(): void
    {
        $wht = $this->taxRate('WHT3');
        $draft = $this->postJson('/api/v1/bills', $this->bill(), $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonPath('withholding_certificate', 'WHT-BILL-1')
            ->assertJsonCount(1, 'withholdings')->assertJsonPath('withholdings.0.tax_rate_id', $wht)
            ->assertJsonPath('withholdings.0.base', '2000.00')->assertJsonPath('withholdings.0.amount', '60.00')->json();
        // A draft already says what will be due: the total less the tax withheld.
        $this->assertSame('2240.00', (string) $this->row($draft['id'])->amount_due);
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $draft['id'], 'action' => 'created'])->value('after'), true);
        $this->assertSame(['60.00', 'WHT-BILL-1'], [$after['withholding'], $after['withholding_certificate']]);

        $this->postJson("/api/v1/bills/{$draft['id']}/approve", [], $this->h)->assertOk();
        $row = $this->row($draft['id']);
        // All of what is due is still due: posted, not part paid.
        $this->assertSame(['posted', '2300.00', '60.00', '2240.00'], [$row->status, (string) $row->total, (string) $row->withholding, (string) $row->amount_due]);
        $net = $this->net((string) $row->journal_entry_id);
        $this->assertSame(['2000.00', '300.00', '-60.00', '-2240.00'],
            [$net($this->c['rent']), $net($this->account('1350')), $net($this->account('2310')), $net($this->system('accounts_payable'))]);
        $this->assertSame($this->c['supplier'], $this->owner()->table('journal_lines')
            ->where(['journal_entry_id' => $row->journal_entry_id, 'account_id' => $this->account('2310')])->value('contact_id'));
        $this->getJson("/api/v1/bills/{$draft['id']}", $this->h)->assertOk()->assertJsonCount(1, 'withholdings')->assertJsonPath('withholding', '60.00');

        // A bill with nothing withheld is due in full, as before.
        $plain = $this->posted('bills', $this->bill(['reference' => 'SUP-0452', 'withholdings' => []]));
        $this->assertSame(['posted', '0.00', '2300.00'], [$this->row($plain)->status, (string) $this->row($plain)->withholding, (string) $this->row($plain)->amount_due]);
    }

    /** The owner's own example (2 Jan 2027): goods of 10,000.00 and VAT 1,500.00, with 300.00 typed below zero on 2310. */
    public function test_a_bill_takes_the_tax_withheld_typed_as_a_line_below_zero_on_withholding_payable(): void
    {
        $vat = $this->taxRate('VAT15');
        $goods = ['description' => 'book', 'quantity' => '1', 'unit_price' => '10000', 'account_id' => $this->account('5000'), 'tax_rate_id' => $vat];
        $withheld = ['description' => 'withholding payable', 'quantity' => '1', 'unit_price' => '-300', 'account_id' => $this->account('2310')];
        $send = $this->bill(['lines' => [$goods, $withheld], 'withholdings' => [], 'withholding_certificate' => null]);
        $draft = $this->postJson('/api/v1/bills', $send, $this->h)->assertCreated()
            ->assertJsonPath('total', '11500.00')->assertJsonPath('withholding', '300.00')->assertJsonCount(1, 'lines')
            ->assertJsonPath('withholdings.0.name', 'withholding payable')->assertJsonPath('withholdings.0.amount', '300.00')->json('id');
        $this->assertSame('11200.00', (string) $this->row($draft)->amount_due);

        // The draft saved again with the lines alone: what was typed as a line follows the lines, and nothing is doubled.
        unset($send['withholdings']);
        $this->putJson("/api/v1/bills/{$draft}", $send, $this->h)->assertOk()->assertJsonPath('withholding', '300.00')->assertJsonCount(1, 'withholdings');

        $this->postJson("/api/v1/bills/{$draft}/approve", [], $this->h)->assertOk();
        $row = $this->row($draft);
        $net = $this->net((string) $row->journal_entry_id);
        $this->assertSame(['10000.00', '1500.00', '-300.00', '-11200.00'],
            [$net($this->account('5000')), $net($this->account('1350')), $net($this->account('2310')), $net($this->system('accounts_payable'))]);
        $this->assertSame(['posted', '11200.00'], [$row->status, (string) $row->amount_due]);

        // Half of the bill credited gives half of it back, as any tax withheld on a bill.
        $this->postJson("/api/v1/bills/{$draft}/credits", ['issue_date' => '2026-12-08', 'reference' => 'RC-0490', 'notes' => 'Half returned',
            'lines' => [[...$goods, 'unit_price' => '5000']]], $this->h)->assertCreated()->assertJsonPath('withholding', '150.00');

        // Edited without the line: nothing is withheld any more, and the supplier is owed the whole.
        $this->putJson("/api/v1/bills/{$draft}", [...$send, 'lines' => [$goods], 'withholdings' => [], 'reason' => 'Nothing was withheld'], $this->h)
            ->assertOk()->assertJsonPath('withholding', '0.00')->assertJsonCount(0, 'withholdings');
        $this->assertSame(['11500.00', '0.00'], [(string) $this->row($draft)->amount_due, $this->balance($this->account('2310'))]);
    }

    public function test_an_invoice_posts_what_the_customer_will_withhold_and_is_paid_in_full_by_the_rest(): void
    {
        $draft = $this->postJson('/api/v1/invoices', $this->invoice(), $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonPath('withholding_certificate', 'CUST-WHT-7')
            ->assertJsonCount(1, 'withholdings')->json();
        $this->postJson("/api/v1/invoices/{$draft['id']}/approve", [], $this->h)->assertOk();
        $row = $this->row($draft['id']);
        $this->assertSame(['posted', '2300.00', '2240.00'], [$row->status, (string) $row->total, (string) $row->amount_due]);
        $net = $this->net((string) $row->journal_entry_id);
        $this->assertSame(['2240.00', '60.00', '-2000.00', '-300.00'],
            [$net($this->account('1200')), $net($this->account('1250')), $net($this->c['sales']), $net($this->account('2300'))]);

        // The customer pays the rest: the invoice is paid in full, and the tax withheld stays to claim.
        $this->postJson('/api/v1/payments-received', ['contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-12-05',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '2240', 'allocations' => [['invoice_id' => $draft['id'], 'amount' => '2240']]], $this->h)->assertCreated();
        $paid = $this->row($draft['id']);
        $this->assertSame(['paid', '0.00'], [$paid->status, (string) $paid->amount_due]);
        $this->assertSame('60.00', $this->balance($this->account('1250')));
    }

    public function test_a_credit_note_gives_back_its_part_of_the_tax_withheld_and_leaves_it_when_told_to(): void
    {
        $invoice = $this->posted('invoices', $this->invoice());
        $half = ['issue_date' => '2026-12-04', 'notes' => 'Two bags returned',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->taxRate('VAT15')]]];

        // Half of it credited while it is still owed: half of the 60.00 goes back with it, worked out from the invoice's line.
        $credit = (string) $this->postJson("/api/v1/invoices/{$invoice}/credit-notes", $half, $this->h)->assertCreated()
            ->assertJsonPath('total', '1150.00')->assertJsonPath('withholding', '30.00')->assertJsonCount(1, 'withholdings')
            ->assertJsonPath('withholdings.0.tax_rate_id', $this->taxRate('WHT3'))
            ->assertJsonPath('withholdings.0.base', '1000.00')->assertJsonPath('withholdings.0.amount', '30.00')->json('id');
        $this->assertSame('1120.00', (string) $this->row($credit)->amount_due);
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $net = $this->net((string) $this->row($credit)->journal_entry_id);
        $this->assertSame(['-1120.00', '-30.00', '1000.00', '150.00'],
            [$net($this->account('1200')), $net($this->account('1250')), $net($this->c['sales']), $net($this->account('2300'))]);
        // Its 1,120.00 settled as much of the invoice; half of the tax withheld is still to claim.
        $this->assertSame(['paid', '0.00'], [$this->row($credit)->status, (string) $this->row($credit)->amount_due]);
        $this->assertSame(['part_paid', '1120.00'], [$this->row($invoice)->status, (string) $this->row($invoice)->amount_due]);
        $this->assertSame('30.00', $this->balance($this->account('1250')));
        $this->getJson("/api/v1/invoices/{$invoice}", $this->h)->assertOk()->assertJsonPath('withholding_credited.withholding', '30.00')->assertJsonPath('withholding_credited.total', '1150.00')
            ->assertJsonPath('withholding_credited.without', '0.00');

        // The rest credited with the tax left where it is (the customer's certificate stands): nothing more goes back.
        $rest = (string) $this->postJson("/api/v1/invoices/{$invoice}/credit-notes", [...$half, 'notes' => 'The other two bags', 'reverse_withholding' => false], $this->h)
            ->assertCreated()->assertJsonPath('withholding', '0.00')->assertJsonCount(0, 'withholdings')->json('id');
        $this->postJson("/api/v1/invoices/{$rest}/approve", [], $this->h)->assertOk();
        // 1,120.00 of its 1,150.00 settled the invoice; the 30.00 left is the customer's credit.
        $this->assertSame(['paid', '0.00'], [$this->row($invoice)->status, (string) $this->row($invoice)->amount_due]);
        $this->assertSame('30.00', (string) $this->row($rest)->amount_due);
        $this->assertSame('30.00', $this->balance($this->account('1250')));
    }

    public function test_a_supplier_credit_of_the_whole_bill_gives_back_all_that_was_withheld(): void
    {
        $bill = $this->posted('bills', $this->bill());
        $credit = (string) $this->postJson("/api/v1/bills/{$bill}/credits", ['issue_date' => '2026-12-06', 'reference' => 'RC-0451', 'notes' => 'Billed twice',
            'lines' => [['description' => 'Office rent, December', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $this->taxRate('VAT15')]]],
            $this->h)->assertCreated()->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonCount(1, 'withholdings')->json('id');
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk();
        $net = $this->net((string) $this->row($credit)->journal_entry_id);
        $this->assertSame(['2240.00', '60.00', '-2000.00', '-300.00'],
            [$net($this->system('accounts_payable')), $net($this->account('2310')), $net($this->c['rent']), $net($this->account('1350'))]);
        // Nothing is due on the bill and nothing is owed to the authority for it.
        $this->assertSame(['paid', '0.00'], [$this->row($bill)->status, (string) $this->row($bill)->amount_due]);
        $this->assertSame(['0.00', '0.00'], [$this->balance($this->account('2310')), (string) $this->row($credit)->amount_due]);
    }

    public function test_a_later_credit_gives_back_only_its_own_part_after_one_that_left_the_tax_in_place(): void
    {
        $bill = $this->posted('bills', $this->bill());
        $half = fn (string $reference, bool $reverse) => ['issue_date' => '2026-12-06', 'reference' => $reference, 'notes' => 'Half of the rent credited', 'reverse_withholding' => $reverse,
            'lines' => [['description' => 'Office rent, December', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $this->taxRate('VAT15')]]];

        // The first half with the tax left where it is: the receipt given for it stands.
        $first = (string) $this->postJson("/api/v1/bills/{$bill}/credits", $half('RC-0460', false), $this->h)->assertCreated()->assertJsonPath('withholding', '0.00')->json('id');
        $this->postJson("/api/v1/bills/{$first}/approve", [], $this->h)->assertOk();
        $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->assertJsonPath('withholding_credited.withholding', '0.00')
            ->assertJsonPath('withholding_credited.total', '1150.00')->assertJsonPath('withholding_credited.without', '1150.00');

        // The other half takes back its own 30.00, not the 60.00 still on the bill, though it credits the last of the total.
        $this->postJson("/api/v1/bills/{$bill}/credits", $half('RC-0461', true), $this->h)->assertCreated()
            ->assertJsonPath('withholding', '30.00')->assertJsonCount(1, 'withholdings')->assertJsonPath('withholdings.0.amount', '30.00');
    }

    public function test_the_tax_withheld_on_a_bill_is_less_than_its_total_and_never_from_an_exempt_supplier(): void
    {
        $this->postJson('/api/v1/bills', $this->bill(['withholdings' => [['amount' => '2300']]]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/invoices', $this->invoice(['withholdings' => [['amount' => '2300']]]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/bills', $this->bill(['withholdings' => [['base' => '50', 'amount' => '60']]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('withholdings.0.amount');

        $exempt = $this->postJson('/api/v1/suppliers', ['name' => 'Exempt cooperative', 'withholding_exempt' => true, 'withholding_exempt_reason' => 'WHT-EX-2027-114'], $this->h)
            ->assertCreated()->json('id');
        $refused = $this->postJson('/api/v1/bills', $this->bill(['contact_id' => $exempt]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->assertStringContainsString('exemption certificate', $refused->json('errors.withholding.0'));
        $this->postJson('/api/v1/bills', $this->bill(['contact_id' => $exempt, 'withholdings' => []]), $this->h)->assertCreated()->assertJsonPath('withholding', '0.00');
        $this->assertSame(0, $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'contact_id' => $exempt])->where('withholding', '>', 0)->count());
    }

    public function test_an_edit_of_a_posted_bill_takes_the_withholding_with_it(): void
    {
        $bill = $this->posted('bills', $this->bill());
        $version = fn () => $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->json('lock_version');

        // Two taxes were withheld: the corrected entry takes what they add up to, and what is due follows.
        $this->putJson("/api/v1/bills/{$bill}", [...$this->bill(['withholdings' => [['tax_rate_id' => $this->taxRate('WHT3'), 'base' => '2000', 'amount' => '60'], ['amount' => '40']]]),
            'reason' => 'Two taxes were withheld', 'lock_version' => $version()], $this->h)->assertOk()
            ->assertJsonPath('withholding', '100.00')->assertJsonCount(2, 'withholdings');
        $row = $this->row($bill);
        $this->assertSame(['posted', '2200.00'], [$row->status, (string) $row->amount_due]);
        $net = $this->net((string) $row->journal_entry_id);
        $this->assertSame(['-100.00', '-2200.00'], [$net($this->account('2310')), $net($this->system('accounts_payable'))]);
        $snapshot = json_decode((string) $this->owner()->table('document_versions')->where('document_id', $bill)->orderByDesc('version')->value('snapshot'), true);
        $this->assertSame(['60.00'], array_map(fn (array $l) => $l['amount'], $snapshot['withholdings']));

        // Nothing was withheld after all: the whole total is due, and no certificate is kept with it.
        $this->putJson("/api/v1/bills/{$bill}", [...$this->bill(['withholdings' => []]), 'reason' => 'Nothing was withheld', 'lock_version' => $version()], $this->h)->assertOk()
            ->assertJsonPath('withholding', '0.00')->assertJsonPath('withholding_certificate', null)->assertJsonCount(0, 'withholdings');
        $this->assertSame(['posted', '2300.00'], [$this->row($bill)->status, (string) $this->row($bill)->amount_due]);
        $this->assertSame('0.00', $this->balance($this->account('2310')));
    }

    public function test_the_register_lists_bills_and_invoices_that_carry_their_withholding(): void
    {
        $bill = $this->posted('bills', $this->bill());
        $invoice = $this->posted('invoices', $this->invoice());

        $s = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame([[$bill, 'bill', 'WHT-BILL-1', '2300.00', '2000.00', '60.00']], collect($s->json('withheld.payments'))
            ->map(fn ($p) => [$p['id'], $p['type'], $p['certificate'], $p['gross'], $p['base'], $p['withheld']])->all());
        $this->assertSame([[$invoice, 'invoice', 'CUST-WHT-7', '60.00']], collect($s->json('withheld_by_customers.payments'))
            ->map(fn ($p) => [$p['id'], $p['type'], $p['certificate'], $p['withheld']])->all());
        // Both are explained by the register: nothing is left over as another movement on the two accounts.
        $this->assertSame(['60.00', '0.00', []], [$s->json('output_tax'), $s->json('other.output'), $s->json('other.entries')]);
        $this->assertSame(['60.00', '60.00'], [$s->json('balances.payable'), $s->json('balances.receivable')]);
        // Each row says its tax withheld by tax, so the register splits by tax: the one line of each, on 2,000.00.
        $wht = $this->taxRate('WHT3');
        foreach (['withheld.payments.0.taxes', 'withheld_by_customers.payments.0.taxes'] as $taxes) {
            $this->assertSame([[$wht, '0.030000', '2000.00', '60.00']], collect($s->json($taxes))->map(fn ($t) => [$t['tax_rate_id'], $t['rate'], $t['base'], $t['withheld']])->all());
        }

        // A supplier credit of half the bill is a row below zero, its line too; the return owes the 30.00 left.
        $credit = (string) $this->postJson("/api/v1/bills/{$bill}/credits", ['issue_date' => '2026-12-08', 'reference' => 'RC-0470', 'notes' => 'Half of the rent credited',
            'lines' => [['description' => 'Office rent, December', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $this->taxRate('VAT15')]]],
            $this->h)->assertCreated()->assertJsonPath('withholding', '30.00')->json('id');
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk();
        $after = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $row = collect($after->json('withheld.payments'))->firstWhere('id', $credit);
        $this->assertSame(['vendor_credit', '-1150.00', '-30.00', [[$wht, '-1000.00', '-30.00']]],
            [$row['type'], $row['gross'], $row['withheld'], collect($row['taxes'])->map(fn ($t) => [$t['tax_rate_id'], $t['base'], $t['withheld']])->all()]);
        $this->assertSame(['30.00', '30.00', '0.00'], [$after->json('withheld.tax'), $after->json('output_tax'), $after->json('other.output')]);

        // The bill says what its tax was worked out on, for its certificate.
        $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->assertJsonPath('withholding_base.base', '2000.00');
    }

    public function test_another_company_reads_no_withholding_of_a_bill_and_names_no_tax_of_the_first(): void
    {
        $wht = $this->taxRate('WHT3');
        $mine = (string) $this->postJson('/api/v1/bills', $this->bill(), $this->h)->assertCreated()->json('id');

        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $h = ['X-Company-Id' => $other['company']];
        $theirs = fn (array $lines) => ['contact_id' => $other['supplier'], 'reference' => 'OTH-1', 'issue_date' => '2026-12-02', 'currency' => 'ETB', 'withholdings' => $lines,
            'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $other['rent']]]];

        $this->getJson("/api/v1/bills/{$mine}", $h)->assertNotFound();
        // Nor is the first company's supplier one to ask the rule of; its own is.
        $this->getJson("/api/v1/bills/withholding/{$this->c['supplier']}", $h)->assertNotFound();
        $this->getJson("/api/v1/bills/withholding/{$other['supplier']}", $h)->assertOk()->assertJsonPath('applies', true);
        $this->getJson('/api/v1/invoices/withholding', $h)->assertOk()->assertJsonStructure(['applies', 'note']);
        // The first company's bill is not one of theirs to credit, and its withholding tax is not one of theirs to name.
        $this->postJson("/api/v1/bills/{$mine}/credits", ['issue_date' => '2026-12-06', 'notes' => 'Not ours',
            'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $other['rent']]]], $h)->assertNotFound();
        $this->postJson('/api/v1/bills', $theirs([['tax_rate_id' => $wht, 'amount' => '60']]), $h)->assertUnprocessable()->assertJsonValidationErrors('withholdings.0.tax_rate_id');
        $this->assertSame(0, $this->owner()->table('document_withholdings')->where('company_id', $other['company'])->count());
        // Its own is taken, and the line is its own company's; the first company's line is untouched.
        $own = (string) $this->owner()->table('tax_rates')->where(['company_id' => $other['company'], 'code' => 'WHT3'])->value('id');
        $made = (string) $this->postJson('/api/v1/bills', $theirs([['tax_rate_id' => $own, 'amount' => '60']]), $h)->assertCreated()->json('id');
        $this->assertSame([$other['company']], $this->owner()->table('document_withholdings')->where('document_id', $made)->pluck('company_id')->all());
        $this->assertSame([$mine], $this->owner()->table('document_withholdings')->where('company_id', $this->c['company'])->pluck('document_id')->all());
    }

    public function test_a_paid_invoice_takes_its_certificate_number_when_the_certificate_arrives(): void
    {
        // Invoiced with the tax the customer will withhold and no certificate yet; then the customer pays the rest.
        $payload = $this->invoice();
        unset($payload['withholding_certificate']);
        $invoice = $this->posted('invoices', $payload);
        $this->postJson('/api/v1/payments-received', ['contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-12-10', 'method' => 'cash',
            'currency' => 'ETB', 'amount' => '2240', 'allocations' => [['invoice_id' => $invoice, 'amount' => '2240']]], $this->h)->assertCreated();
        $this->assertSame(['paid', '0.00'], [$this->row($invoice)->status, (string) $this->row($invoice)->amount_due]);
        $entry = $this->row($invoice)->journal_entry_id;
        $lines = $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count();
        $this->getJson("/api/v1/invoices/{$invoice}", $this->h)->assertOk()->assertJsonPath('withholding_certificate', null)->assertJsonPath('can.certificate', true);

        // The certificate arrives: its number goes on the paid invoice, and nothing else moves.
        $this->certificate($invoice, ['certificate' => str_repeat('9', 61)])->assertUnprocessable()->assertJsonValidationErrors('certificate');
        $this->certificate($invoice, ['certificate' => '  CUST-WHT-88 '])->assertOk()->assertJsonPath('withholding_certificate', 'CUST-WHT-88');
        $doc = $this->owner()->table('documents')->where('id', $invoice)->first();
        $this->assertSame(['CUST-WHT-88', 'paid', $entry, '60.00', '0.00'],
            [$doc->withholding_certificate, $doc->status, $doc->journal_entry_id, (string) $doc->withholding, (string) $doc->amount_due]);
        $this->assertSame($lines, $this->owner()->table('journal_lines')->where('company_id', $this->c['company'])->count(), 'the ledger does not move');

        // The invoice as it was is in its history, the audit record says from and to, and the register shows the number.
        $version = $this->owner()->table('document_versions')->where('document_id', $invoice)->orderByDesc('version')->first();
        $this->assertNull(json_decode($version->snapshot, true)['withholding_certificate']);
        $this->assertSame('Certificate number entered', $version->reason);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'withholding_certificate_changed', 'subject_id' => $invoice])->sole();
        $this->assertSame('CUST-WHT-88', json_decode($audit->after, true)['withholding_certificate']);
        $s = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame('CUST-WHT-88', collect($s->json('withheld_by_customers.payments'))->firstWhere('id', $invoice)['certificate']);

        // The same number again changes nothing; a misread one is corrected with a reason, and the one before is kept.
        $this->certificate($invoice, ['certificate' => 'CUST-WHT-88'])->assertUnprocessable()->assertJsonValidationErrors('certificate');
        $this->certificate($invoice, ['certificate' => 'CUST-WHT-89', 'reason' => 'Misread the certificate'])->assertOk()->assertJsonPath('withholding_certificate', 'CUST-WHT-89');
        $latest = $this->owner()->table('document_versions')->where('document_id', $invoice)->orderByDesc('version')->first();
        $this->assertSame(['CUST-WHT-88', 'Misread the certificate'], [json_decode($latest->snapshot, true)['withholding_certificate'], $latest->reason]);
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'withholding_certificate_changed', 'subject_id' => $invoice])->count());
    }

    public function test_a_certificate_number_is_kept_only_in_the_books_and_only_where_tax_was_withheld(): void
    {
        // Nothing withheld: no certificate to number.
        $plain = $this->posted('bills', $this->bill(['reference' => 'SUP-0480', 'withholdings' => []]));
        $this->certificate($plain, ['certificate' => 'WHT-9'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->getJson("/api/v1/bills/{$plain}", $this->h)->assertOk()->assertJsonPath('can.certificate', false);
        // A draft takes it where it is edited.
        $draft = (string) $this->postJson('/api/v1/bills', $this->bill(['reference' => 'SUP-0481']), $this->h)->assertCreated()->json('id');
        $this->certificate($draft, ['certificate' => 'WHT-9'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->getJson("/api/v1/bills/{$draft}", $this->h)->assertOk()->assertJsonPath('can.certificate', false);
        // A supplier credit keeps none: what it gives back is under the bill's.
        $bill = $this->posted('bills', $this->bill());
        $credit = (string) $this->postJson("/api/v1/bills/{$bill}/credits", ['issue_date' => '2026-12-08', 'reference' => 'RC-0482', 'notes' => 'Half of the rent credited',
            'lines' => [['description' => 'Office rent, December', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $this->taxRate('VAT15')]]],
            $this->h)->assertCreated()->assertJsonPath('withholding', '30.00')->json('id');
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk();
        $this->certificate($credit, ['certificate' => 'WHT-9'])->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->assertSame([null, null], $this->owner()->table('documents')->whereIn('id', [$plain, $credit])->orderBy('id')->pluck('withholding_certificate')->all());

        // The bill's own receipt number is corrected, and taken away when the receipt was never given.
        $this->certificate($bill, ['certificate' => 'WHT-BILL-2'])->assertOk()->assertJsonPath('withholding_certificate', 'WHT-BILL-2');
        $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->assertJsonPath('withholding_certificate', 'WHT-BILL-2')->assertJsonPath('can.certificate', true);
        $this->certificate($bill, ['certificate' => null, 'reason' => 'No receipt was given'])->assertOk()->assertJsonPath('withholding_certificate', null);
        $this->certificate($bill, ['certificate' => ''])->assertUnprocessable()->assertJsonValidationErrors('certificate');
        $this->certificate($bill, [])->assertUnprocessable()->assertJsonValidationErrors('certificate');
    }

    public function test_a_viewer_and_another_company_enter_no_certificate_number(): void
    {
        $bill = $this->posted('bills', $this->bill());
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer', 'status' => 'active']);
        $this->actingAs($viewer, 'sanctum');
        $this->certificate($bill, ['certificate' => 'WHT-VIEW'])->assertForbidden();

        // Another company's owner, with that company selected, cannot reach this company's bill; nor by naming this company.
        $b = $this->companyWithRecords('other@example.test', 'Other Trading');
        $h = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson("/api/v1/documents/{$bill}/withholding-certificate", ['certificate' => 'WHT-THEIRS'], $h)->assertNotFound();
        $this->postJson("/api/v1/documents/{$bill}/withholding-certificate", ['certificate' => 'WHT-THEIRS'], $this->h)->assertForbidden();
        $this->assertSame('WHT-BILL-1', (string) $this->owner()->table('documents')->where('id', $bill)->value('withholding_certificate'));
        // Their own bill takes theirs, and the first company's is untouched by it.
        $own = (string) $this->owner()->table('tax_rates')->where(['company_id' => $b['company'], 'code' => 'WHT3'])->value('id');
        $theirs = (string) $this->postJson('/api/v1/bills', ['contact_id' => $b['supplier'], 'reference' => 'OTH-1', 'issue_date' => '2026-12-02', 'due_date' => '2026-12-31', 'currency' => 'ETB',
            'withholdings' => [['tax_rate_id' => $own, 'amount' => '60']],
            'lines' => [['description' => 'Rent', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $b['rent']]]], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$theirs}/approve", [], $h)->assertOk();
        $this->postJson("/api/v1/documents/{$theirs}/withholding-certificate", ['certificate' => 'OTH-WHT-1'], $h)->assertOk()->assertJsonPath('withholding_certificate', 'OTH-WHT-1');
        $this->assertSame(['WHT-BILL-1', 'OTH-WHT-1'], [(string) $this->owner()->table('documents')->where('id', $bill)->value('withholding_certificate'),
            (string) $this->owner()->table('documents')->where('id', $theirs)->value('withholding_certificate')]);
    }

    private function certificate(string $id, array $body): \Illuminate\Testing\TestResponse
    {
        return $this->postJson("/api/v1/documents/{$id}/withholding-certificate", $body, $this->h);
    }

    private function row(string $id): object
    {
        return $this->owner()->table('documents')->where('id', $id)->first(['status', 'total', 'withholding', 'amount_due', 'journal_entry_id']);
    }

    /** @return \Closure(string): string what an entry moved on an account: debit less credit */
    private function net(string $entryId): \Closure
    {
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $entryId)->get(['account_id', 'debit', 'credit']);

        return fn (string $account) => $lines->where('account_id', $account)
            ->reduce(fn (string $s, $l) => bcadd($s, bcsub((string) $l->debit, (string) $l->credit, 2), 2), '0.00');
    }

    /** What an account holds, debit less credit (a liability's balance is below zero). */
    private function balance(string $account): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    private function taxRate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
