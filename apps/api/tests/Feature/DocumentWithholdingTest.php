<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Withholding tax on expenses and cash sales (172), its register and its clearing. An expense of 2,000.00 and VAT
 * 300.00 with 60.00 withheld from the supplier: Dr cost 2,000.00 and VAT receivable 300.00, Cr withholding payable
 * 60.00 and the cash it was paid from 2,240.00. A cash sale of the same with 60.00 withheld by the customer: Dr bank
 * 2,240.00 and withholding receivable 60.00, Cr sales 2,000.00 and VAT payable 300.00; its total stays 2,300.00.
 *
 * 179: the tax withheld is entered as lines, one for each tax (the withholding tax, what it was worked out on, the
 * amount); they add up to what posts. The whole amount sent alone is one line with no tax named.
 */
final class DocumentWithholdingTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // No e-invoicing: a registered cash sale is corrected by credit note, and these edit and void them.
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true, 'vat_number' => '0012345678']);
    }

    /** @return array<string, mixed> */
    private function expense(array $over = [], array $line = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => 'R-0091', 'issue_date' => '2026-12-02', 'currency' => 'ETB', 'withholding' => '60.00', 'withholding_certificate' => 'WHT-EXP-1',
            'lines' => [['description' => 'Cleaning, November', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200'),
                'tax_rate_id' => $this->taxRate('VAT15'), ...$line]], ...$over];
    }

    /** @return array<string, mixed> */
    private function cashSale(array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'bank_transfer',
            'issue_date' => '2026-12-03', 'currency' => 'ETB', 'withholding' => '60.00', 'withholding_certificate' => 'CUST-WHT-9',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->taxRate('VAT15')]],
            ...$over];
    }

    public function test_an_expense_posts_the_tax_withheld_to_withholding_payable_and_pays_the_supplier_the_rest(): void
    {
        $made = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonPath('withholding_certificate', 'WHT-EXP-1')
            ->assertJsonPath('withholding_base.base', '2000.00')->assertJsonPath('withholding_base.services', '2000.00')->json();

        $net = $this->net($made['journal_entry_id']);
        $this->assertSame('2000.00', $net($this->account('6200')));
        $this->assertSame('300.00', $net($this->account('1350')));
        $this->assertSame('-60.00', $net($this->account('2310')));
        $this->assertSame('-2240.00', $net($this->account('1000')));
        $this->assertSame($this->c['supplier'], $this->owner()->table('journal_lines')
            ->where(['journal_entry_id' => $made['journal_entry_id'], 'account_id' => $this->account('2310')])->value('contact_id'));
        // Who recorded it, and what was withheld, on the audit record.
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $made['id'], 'action' => 'created'])->value('after'), true);
        $this->assertSame(['60.00', 'WHT-EXP-1'], [$after['withholding'], $after['withholding_certificate']]);
        // No withholding, no certificate kept with it.
        $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '0', 'reference' => 'R-0092']), $this->h)->assertCreated()
            ->assertJsonPath('withholding', '0.00')->assertJsonPath('withholding_certificate', null);
    }

    public function test_a_cash_sale_posts_what_the_customer_withheld_to_withholding_receivable_and_keeps_its_total(): void
    {
        $made = $this->postJson('/api/v1/sales-receipts', $this->cashSale(), $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonPath('amount_due', '0.00')->json();
        $net = $this->net($made['journal_entry_id']);
        $this->assertSame('2240.00', $net($this->c['bank']));
        $this->assertSame('60.00', $net($this->account('1250')));
        $this->assertSame('-2000.00', $net($this->c['sales']));
        $this->assertSame('-300.00', $net($this->account('2300')));
        // The VAT return counts the sale whole: its total and its VAT do not change for what was withheld.
        $vat = $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame('300.00', $vat->json('output_tax'));
    }

    /**
     * A credit note on a cash sale the customer withheld tax on credits the sale's value, as on an invoice paid with tax
     * withheld. The customer's certificate stands, so the 60.00 stays in withholding receivable, a credit against profit
     * tax, and the whole 2,300.00 credited is the customer's, to refund or apply: they gave 2,240.00 and the 60.00 they
     * paid the authority on the company's account.
     */
    public function test_a_credit_note_on_a_cash_sale_with_tax_withheld_credits_its_value_and_keeps_the_tax_withheld(): void
    {
        $sale = $this->postJson('/api/v1/sales-receipts', $this->cashSale(), $this->h)->assertCreated()->json();
        $credit = $this->postJson("/api/v1/sales-receipts/{$sale['id']}/credit-notes", ['issue_date' => '2026-12-04', 'notes' => 'Four bags returned',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->taxRate('VAT15')]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $row = $this->owner()->table('documents')->where('id', $credit)->first(['journal_entry_id', 'total', 'amount_due', 'withholding']);
        $this->assertSame(['2300.00', '0.00'], [(string) $row->total, (string) $row->withholding]);   // a credit note withholds nothing of its own

        $net = $this->net((string) $row->journal_entry_id);
        $this->assertSame(['2000.00', '300.00', '-2300.00', '0.00', '0.00'],
            [$net($this->c['sales']), $net($this->account('2300')), $net($this->account('1200')), $net($this->account('1250')), $net($this->c['bank'])]);
        // The whole value is the customer's credit, to refund or apply; what they withheld is still to claim.
        $this->assertSame('2300.00', (string) $row->amount_due);
        $this->assertSame('60.00', $this->balance($this->account('1250')));
    }

    public function test_withholding_is_less_than_the_total_never_below_zero_and_never_from_an_exempt_supplier(): void
    {
        $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '-1']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '2300']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/sales-receipts', $this->cashSale(['withholding' => '2400']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/expenses', $this->expense(['withholding_certificate' => str_repeat('9', 61)]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('withholding_certificate');

        $exempt = $this->postJson('/api/v1/suppliers', ['name' => 'Exempt cooperative', 'withholding_exempt' => true, 'withholding_exempt_reason' => 'WHT-EX-2027-114'], $this->h)
            ->assertCreated()->json('id');
        $refused = $this->postJson('/api/v1/expenses', $this->expense(['contact_id' => $exempt]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->assertStringContainsString('exemption certificate', $refused->json('errors.withholding.0'));
        $this->postJson('/api/v1/expenses', $this->expense(['contact_id' => $exempt, 'withholding' => null]), $this->h)->assertCreated();
        $this->getJson("/api/v1/expenses/withholding/{$exempt}", $this->h)->assertOk()->assertJsonPath('applies', false);
        $this->assertSame(0, $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'contact_id' => $exempt])->where('withholding', '>', 0)->count());
    }

    public function test_an_edit_takes_the_withholding_with_it_and_a_void_takes_it_back(): void
    {
        $made = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->json();
        // Not sent: kept as it was.
        $kept = $this->putJson("/api/v1/expenses/{$made['id']}", [...array_diff_key($this->expense(), ['withholding' => 1, 'withholding_certificate' => 1]),
            'notes' => 'Receipt attached', 'reason' => 'Added the note', 'lock_version' => $made['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('withholding', '60.00')->assertJsonPath('withholding_certificate', 'WHT-EXP-1')->json();
        // Changed: 100.00 withheld now; the corrected entry says so, and the version saved keeps the 60.00.
        $edited = $this->putJson("/api/v1/expenses/{$made['id']}", [...$this->expense(['withholding' => '100.00', 'withholding_certificate' => 'WHT-EXP-2']),
            'reason' => 'The certificate said 100.00', 'lock_version' => $kept['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('withholding', '100.00')->json();
        $net = $this->net($edited['journal_entry_id']);
        $this->assertSame(['-100.00', '-2200.00'], [$net($this->account('2310')), $net($this->account('1000'))]);
        $snapshot = json_decode((string) $this->owner()->table('document_versions')->where('document_id', $made['id'])->orderByDesc('version')->value('snapshot'), true);
        $this->assertSame('60.00', $snapshot['withholding']);
        $this->assertSame('-100.00', $this->balance($this->account('2310')));

        $this->postJson("/api/v1/expenses/{$made['id']}/void", ['reason' => 'Entered twice'], $this->h)->assertOk()->assertJsonPath('status', 'void');
        $this->assertSame('0.00', $this->balance($this->account('2310')));
        $this->assertSame('100.00', $this->owner()->table('documents')->where('id', $made['id'])->value('withholding'));   // kept, as everything on it
    }

    public function test_a_filed_withholding_return_refuses_tax_withheld_inside_its_period(): void
    {
        $this->postJson('/api/v1/tax-returns', ['kind' => 'withholding', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-05'], $this->h)
            ->assertCreated();
        $refused = $this->postJson('/api/v1/expenses', $this->expense(['issue_date' => '2026-11-20']), $this->h)->assertUnprocessable();
        $this->assertStringContainsString('withholding tax return for 01/11/2026 to 30/11/2026 was filed', (string) $refused->json('message'));
        $this->postJson('/api/v1/expenses', $this->expense(['issue_date' => '2026-11-20', 'withholding' => '0']), $this->h)->assertCreated();   // nothing withheld: no tax account moves
        $this->postJson('/api/v1/sales-receipts', $this->cashSale(['issue_date' => '2026-11-20']), $this->h)->assertUnprocessable();
        $this->postJson('/api/v1/expenses', $this->expense(['issue_date' => '2026-12-01']), $this->h)->assertCreated();
    }

    public function test_a_foreign_expense_converts_the_tax_withheld_on_its_own_and_stays_balanced(): void
    {
        // 111.00 USD at 134.523333: 14,932.09 birr of cost; 3.33 USD withheld is 447.96 birr; the cash pays the rest.
        $made = $this->postJson('/api/v1/expenses', $this->expense(['currency' => 'USD', 'fx_rate' => '134.523333', 'withholding' => '3.33'],
            ['unit_price' => '111', 'tax_rate_id' => null]), $this->h)->assertCreated()->json();
        $net = $this->net($made['journal_entry_id']);
        $this->assertSame(['14932.09', '-447.96', '-14484.13'], [$net($this->account('6200')), $net($this->account('2310')), $net($this->account('1000'))]);
        $sheet = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $row = collect($sheet->json('withheld.payments'))->firstWhere('id', $made['id']);
        $this->assertSame(['expense', '14932.09', '14932.09', '447.96'], [$row['type'], $row['gross'], $row['base'], $row['withheld']]);
        $this->assertSame(['447.96', '0.00'], [$sheet->json('output_tax'), $sheet->json('other.output')]);
    }

    public function test_the_register_lists_expenses_cash_sales_what_was_paid_to_the_authority_and_each_balance(): void
    {
        $expense = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->json('id');
        $sale = $this->postJson('/api/v1/sales-receipts', $this->cashSale(), $this->h)->assertCreated()->json('id');
        // November's withholding paid to the authority on a bill line, and 3% paid in advance at customs on another.
        $authority = $this->postJson('/api/v1/suppliers', ['name' => 'Ministry of Revenues', 'withholding_exempt' => true, 'withholding_exempt_reason' => 'The tax authority'], $this->h)
            ->assertCreated()->json('id');
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $authority, 'issue_date' => '2026-12-10', 'due_date' => '2026-12-10', 'currency' => 'ETB', 'reference' => 'MOR-11',
            'lines' => [['description' => 'Withholding, November', 'quantity' => '1', 'unit_price' => '25', 'account_id' => $this->account('2310')],
                ['description' => 'Advance tax at customs', 'quantity' => '1', 'unit_price' => '40', 'account_id' => $this->account('1250')]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();

        $s = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        // The return: the 60.00 withheld from the supplier; the 25.00 paid to the authority is not a change to it.
        $this->assertSame(['60.00', '0.00', '60.00'], [$s->json('output_tax'), $s->json('other.output'), $s->json('due')]);
        $this->assertSame([[$expense, 'expense', 'WHT-EXP-1', '2300.00', '2000.00', '60.00']], collect($s->json('withheld.payments'))
            ->map(fn ($p) => [$p['id'], $p['type'], $p['certificate'], $p['gross'], $p['base'], $p['withheld']])->all());
        $this->assertSame([[$bill, 'bill', '25.00']], collect($s->json('withheld.paid_to_authority.lines'))->map(fn ($l) => [$l['id'], $l['type'], $l['amount']])->all());
        // The credits side: the cash sale with the customer's certificate, and the tax paid in advance.
        $this->assertSame([[$sale, 'sales_receipt', 'CUST-WHT-9', '60.00']], collect($s->json('withheld_by_customers.payments'))
            ->map(fn ($p) => [$p['id'], $p['type'], $p['certificate'], $p['withheld']])->all());
        $this->assertSame('40.00', $s->json('withheld_by_customers.paid_in_advance.total'));
        $this->assertSame([], $s->json('other.entries'));
        // What each account holds at the end of the period: 60.00 - 25.00 owed; 60.00 + 40.00 to claim.
        $this->assertSame(['35.00', '100.00'], [$s->json('balances.payable'), $s->json('balances.receivable')]);
    }

    public function test_an_expense_takes_the_tax_withheld_typed_as_a_line_below_zero_on_withholding_payable(): void
    {
        $line = fn (string $amount, string $says = 'Withheld, 3%') => ['description' => $says, 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account('2310')];
        $cost = $this->expense()['lines'][0];
        $send = $this->expense(['lines' => [$cost, $line('-60')]]);
        unset($send['withholding']);
        $made = $this->postJson('/api/v1/expenses', $send, $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonPath('withholding_certificate', 'WHT-EXP-1')
            ->assertJsonCount(1, 'lines')->assertJsonCount(1, 'withholdings')
            ->assertJsonPath('withholdings.0.name', 'Withheld, 3%')->assertJsonPath('withholdings.0.tax_rate_id', null)->assertJsonPath('withholdings.0.amount', '60.00')->json();
        // The same entry as with Add withholding: the supplier is paid the rest, and the VAT is on the whole price.
        $net = $this->net((string) $made['journal_entry_id']);
        $this->assertSame(['2000.00', '300.00', '-60.00', '-2240.00'],
            [$net($this->account('6200')), $net($this->account('1350')), $net($this->account('2310')), $net($this->account('1000'))]);
        // The withholding return has it as tax withheld, not as tax paid to the authority, on the price before VAT.
        $s = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame(['60.00', '0.00', '0.00'], [$s->json('output_tax'), $s->json('other.output'), $s->json('withheld.paid_to_authority.total')]);
        $this->assertSame([[$made['id'], '2300.00', '2000.00', '60.00']], collect($s->json('withheld.payments'))
            ->map(fn ($p) => [$p['id'], $p['gross'], $p['base'], $p['withheld']])->all());

        // Edited with the line changed: the new amount is withheld, and the earlier version keeps the old one.
        $this->putJson("/api/v1/expenses/{$made['id']}", [...$send, 'lines' => [$cost, $line('-100')], 'reason' => 'The receipt says 100.00'], $this->h)
            ->assertOk()->assertJsonPath('withholding', '100.00')->assertJsonCount(1, 'withholdings');
        $this->assertSame('-100.00', $this->balance($this->account('2310')));
        $version = json_decode((string) $this->owner()->table('document_versions')->where('document_id', $made['id'])->orderByDesc('version')->value('snapshot'), true);
        $this->assertSame([['Withheld, 3%', '60.00']], array_map(fn (array $w) => [$w['name'], $w['amount']], $version['withholdings']));

        // Beside a line added with Add withholding, both are withheld; a line with nothing said takes the account's name.
        $both = $this->postJson('/api/v1/expenses', $this->expense(['reference' => 'R-0092', 'lines' => [$cost, $line('-15.50', 'Tax withheld')]]), $this->h)->assertCreated()
            ->assertJsonPath('withholding', '75.50')->assertJsonCount(2, 'withholdings')->json();
        $this->assertSame([['Tax withheld', '60.00'], [(string) $this->owner()->table('accounts')->where('id', $this->account('2310'))->value('name'), '15.50']],
            array_map(fn (array $w) => [$w['name'], $w['amount']], $both['withholdings']));
    }

    public function test_tax_withheld_typed_as_a_line_keeps_the_rules_of_tax_withheld(): void
    {
        $cost = ['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200')];
        $withheld = ['description' => 'Withheld', 'quantity' => '1', 'unit_price' => '-60', 'account_id' => $this->account('2310')];
        $send = fn (array $lines, array $over = []) => $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '0', 'lines' => $lines, ...$over]), $this->h);
        // Something is bought, and something is left to pay.
        $send([$withheld])->assertUnprocessable()->assertJsonValidationErrors('lines');
        $send([$cost, [...$withheld, 'unit_price' => '-2000']])->assertUnprocessable()->assertJsonValidationErrors('withholding');
        // It carries no tax code, and none is withheld from a supplier who is exempt.
        $send([$cost, [...$withheld, 'tax_rate_id' => $this->taxRate('VAT15')]])->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        $this->owner()->table('contacts')->where('id', $this->c['supplier'])->update(['withholding_exempt' => true, 'withholding_exempt_reason' => 'Certificate 12']);
        $send([$cost, $withheld])->assertUnprocessable()->assertJsonValidationErrors('withholding');
        $this->owner()->table('contacts')->where('id', $this->c['supplier'])->update(['withholding_exempt' => false, 'withholding_exempt_reason' => null]);
        // Another company's withholding account is not found.
        $other = $this->companyWithRecords('other@example.test', 'Other Trading');
        $theirs = (string) $this->owner()->table('accounts')->where(['company_id' => $other['company'], 'code' => '2310'])->value('id');
        $this->actingAs(\App\Models\User::query()->findOrFail($this->c['user']), 'sanctum');
        $send([$cost, [...$withheld, 'account_id' => $theirs]])->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        // None of them was kept, in any part.
        $this->assertSame(0, $this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'type' => 'expense', 'reference' => 'R-0091'])->count());
    }

    public function test_tax_paid_in_advance_is_never_below_zero_and_a_supplier_credit_refuses_both_accounts(): void
    {
        $refused = $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '0', 'lines' => [
            ['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->account('6200')],
            ['description' => 'Withheld', 'quantity' => '1', 'unit_price' => '-50', 'account_id' => $this->account('1250')]]]), $this->h);
        $refused->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        $this->assertStringContainsString('goes on the withholding tax payable account', $refused->json('errors')['lines.1.account_id'][0]);
        // A line above zero on either account is fine on a bill and an expense (without a tax code: it is not a purchase).
        $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '0', 'lines' => [
            ['description' => 'Withholding, November', 'quantity' => '1', 'unit_price' => '75', 'account_id' => $this->account('2310')]]]), $this->h)->assertCreated();
        $this->postJson('/api/v1/expenses', $this->expense(['withholding' => '0', 'reference' => 'R-2', 'lines' => [
            ['description' => 'Advance tax', 'quantity' => '1', 'unit_price' => '75', 'account_id' => $this->account('1250'), 'tax_rate_id' => $this->taxRate('VAT15')]]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        // A supplier credit and a supplier's usual account keep refusing both.
        $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/credits", ['issue_date' => '2026-12-06', 'reference' => 'RC-2', 'notes' => 'Correction',
            'lines' => [['description' => 'Withholding', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->account('2310')]]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/suppliers/{$this->c['supplier']}", ['default_expense_account_id' => $this->account('1250')], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
    }

    public function test_a_sale_line_refuses_a_withholding_code(): void
    {
        $line = ['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->taxRate('WHT3')];
        foreach (['/api/v1/invoices', '/api/v1/quotes'] as $uri) {
            $refused = $this->postJson($uri, ['contact_id' => $this->c['contact'], 'issue_date' => '2026-12-02', 'currency' => 'ETB', 'lines' => [$line]], $this->h)
                ->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
            $this->assertStringContainsString('Receive payment', $refused->json('errors')['lines.0.tax_rate_id'][0], $uri);
        }
        $this->postJson('/api/v1/sales-receipts', $this->cashSale(['lines' => [$line]]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
    }

    public function test_the_usual_rate_is_suggested_for_an_expense_and_for_what_a_customer_withholds(): void
    {
        // The fixture supplier has no TIN: the higher rate. The company has one: customers withhold the usual 3%.
        $this->getJson("/api/v1/expenses/withholding/{$this->c['supplier']}", $this->h)->assertOk()->assertJsonPath('applies', true)->assertJsonPath('code', 'WHT30')
            ->assertJsonPath('goods_above', '20000.00')->assertJsonPath('services_above', '10000.00');
        $this->getJson('/api/v1/payments-received/withholding', $this->h)->assertOk()->assertJsonPath('applies', true)->assertJsonPath('code', 'WHT3');
        $this->getJson("/api/v1/expenses/withholding/{$this->c['contact']}", $this->h)->assertNotFound();   // a customer, not a supplier
    }

    public function test_tax_customers_withheld_is_used_against_profit_tax_or_written_off_and_a_clearing_is_undone(): void
    {
        $this->postJson('/api/v1/sales-receipts', $this->cashSale(), $this->h)->assertCreated();   // 60.00 to claim
        $clear = fn (array $over = []) => $this->postJson('/api/v1/tax/withholding/clear', [...['how' => 'use', 'date' => '2026-12-20', 'amount' => '50.00',
            'account_id' => $this->account('2600'), 'note' => 'Set against the 2025/26 profit tax'], ...$over], $this->h);

        $clear(['amount' => '60.01'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        $clear(['account_id' => $this->account('2300')])->assertUnprocessable()->assertJsonValidationErrors('account_id');   // VAT is not the profit tax
        $clear(['how' => 'write_off', 'account_id' => $this->account('2600')])->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $clear(['note' => ''])->assertUnprocessable()->assertJsonValidationErrors('note');
        $used = $clear()->assertCreated()->assertJsonPath('balance', '10.00')->json();
        $net = $this->net($used['entry']['id']);
        $this->assertSame(['50.00', '-50.00'], [$net($this->account('2600')), $net($this->account('1250'))]);
        $this->assertSame('withholding_cleared', $this->owner()->table('journal_entries')->where('id', $used['entry']['id'])->value('source_type'));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $used['entry']['id'], 'action' => 'withholding_receivable_cleared'])->count());

        $clear(['how' => 'write_off', 'amount' => '10.00', 'account_id' => $this->account('7100'), 'note' => 'Certificate lost'])->assertCreated()->assertJsonPath('balance', '0.00');
        $clear(['amount' => '0.01'])->assertUnprocessable()->assertJsonValidationErrors('amount');

        $s = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame('60.00', $s->json('withheld_by_customers.cleared.total'));
        $this->assertSame(['0.00', '0.00'], [$s->json('balances.receivable'), $s->json('output_tax')]);
        $this->assertSame([], $s->json('other.entries'));

        // Undone: reversed with a reason, the 50.00 is back to claim; undone once.
        $this->postJson("/api/v1/tax/withholding/cleared/{$used['entry']['id']}/reverse", ['date' => '2026-12-21'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson("/api/v1/tax/withholding/cleared/{$used['entry']['id']}/reverse", ['date' => '2026-12-21', 'reason' => 'Used against the wrong year'], $this->h)->assertOk();
        $this->assertSame('50.00', $this->balance($this->account('1250')));
        $this->postJson("/api/v1/tax/withholding/cleared/{$used['entry']['id']}/reverse", ['date' => '2026-12-21', 'reason' => 'Again'], $this->h)->assertUnprocessable();
        $this->postJson("/api/v1/tax/withholding/cleared/{$this->c['entry']}/reverse", ['date' => '2026-12-21', 'reason' => 'Not a clearing'], $this->h)->assertUnprocessable();
        $after = $this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-12-01&to=2026-12-31', $this->h)->assertOk();
        $this->assertSame(['10.00', '50.00'], [$after->json('withheld_by_customers.cleared.total'), $after->json('balances.receivable')]);
        $this->assertSame([], $after->json('other.entries'));
    }

    /** The expense with its tax withheld as lines (179), and nothing sent as one amount. @return array<string, mixed> */
    private function lined(array $lines, array $over = []): array
    {
        return [...array_diff_key($this->expense($over), ['withholding' => 1]), 'withholdings' => $lines];
    }

    public function test_an_expense_keeps_the_tax_withheld_line_by_line(): void
    {
        $wht = $this->taxRate('WHT3');
        $tax = $this->owner()->table('tax_rates')->where('id', $wht)->first(['name', 'rate']);
        $made = $this->postJson('/api/v1/expenses', $this->lined([['tax_rate_id' => $wht, 'base' => '2000.00', 'amount' => '60.00'], ['amount' => '40']]), $this->h)
            ->assertCreated()->assertJsonPath('withholding', '100.00')->assertJsonPath('withholding_certificate', 'WHT-EXP-1')->assertJsonCount(2, 'withholdings')
            ->assertJsonPath('withholdings.0.tax_rate_id', $wht)->assertJsonPath('withholdings.0.name', (string) $tax->name)
            ->assertJsonPath('withholdings.0.base', '2000.00')->assertJsonPath('withholdings.0.amount', '60.00')
            ->assertJsonPath('withholdings.1.tax_rate_id', null)->assertJsonPath('withholdings.1.name', 'Tax withheld')
            ->assertJsonPath('withholdings.1.rate', null)->assertJsonPath('withholdings.1.amount', '40.00')->json();
        $this->assertSame((string) $tax->rate, (string) $made['withholdings'][0]['rate']);   // the rate as it was when saved

        // What posts is what the lines add up to: one amount to withholding payable, the rest from the cash.
        $net = $this->net($made['journal_entry_id']);
        $this->assertSame(['-100.00', '-2200.00'], [$net($this->account('2310')), $net($this->account('1000'))]);
        $rows = $this->owner()->table('document_withholdings')->where('document_id', $made['id'])->orderBy('line_no')->get();
        $this->assertSame([$this->c['company'], $this->c['company']], $rows->pluck('company_id')->all());
        $this->assertSame('100.00', $rows->reduce(fn (string $s, $r) => bcadd($s, (string) $r->amount, 2), '0.00'));
        // Each line in a few words on the audit record, and the same lines when it is read again.
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $made['id'], 'action' => 'created'])->value('after'), true);
        $this->assertSame(["{$tax->name} on 2000.00: 60.00", 'Tax withheld: 40.00'], $after['withholdings']);
        $this->getJson("/api/v1/expenses/{$made['id']}", $this->h)->assertOk()->assertJsonCount(2, 'withholdings')->assertJsonPath('withholdings.1.amount', '40.00');
    }

    public function test_a_cash_sale_keeps_what_the_customer_withheld_line_by_line(): void
    {
        $wht = $this->taxRate('WHT3');
        $made = $this->postJson('/api/v1/sales-receipts', [...array_diff_key($this->cashSale(), ['withholding' => 1]),
            'withholdings' => [['tax_rate_id' => $wht, 'base' => '2000', 'amount' => '60']]], $this->h)->assertCreated()
            ->assertJsonPath('total', '2300.00')->assertJsonPath('withholding', '60.00')->assertJsonCount(1, 'withholdings')
            ->assertJsonPath('withholdings.0.tax_rate_id', $wht)->assertJsonPath('withholdings.0.base', '2000.00')->json();
        $net = $this->net($made['journal_entry_id']);
        $this->assertSame(['2240.00', '60.00'], [$net($this->c['bank']), $net($this->account('1250'))]);
        $this->getJson("/api/v1/sales-receipts/{$made['id']}", $this->h)->assertOk()->assertJsonCount(1, 'withholdings');
    }

    public function test_a_withholding_line_names_a_withholding_tax_and_the_lines_add_up_to_less_than_the_total(): void
    {
        $wht = $this->taxRate('WHT3');
        $refused = fn (array $lines, array $over = []) => $this->postJson('/api/v1/expenses', $this->lined($lines, $over), $this->h)->assertUnprocessable();
        $refused([['tax_rate_id' => $this->taxRate('VAT15'), 'amount' => '60']])->assertJsonValidationErrors('withholdings.0.tax_rate_id');   // VAT is not withheld
        $refused([['tax_rate_id' => $wht, 'amount' => '0']])->assertJsonValidationErrors('withholdings.0.amount');
        $refused([['tax_rate_id' => $wht]])->assertJsonValidationErrors('withholdings.0.amount');
        $refused([['tax_rate_id' => $wht, 'base' => '50', 'amount' => '60']])->assertJsonValidationErrors('withholdings.0.amount');   // more than what it is on
        $refused([['tax_rate_id' => $wht, 'amount' => '2000'], ['amount' => '300']])->assertJsonValidationErrors('withholding');   // the whole total
        $refused(array_fill(0, 11, ['amount' => '1']))->assertJsonValidationErrors('withholdings');

        $exempt = $this->postJson('/api/v1/suppliers', ['name' => 'Exempt cooperative', 'withholding_exempt' => true, 'withholding_exempt_reason' => 'WHT-EX-2027-114'], $this->h)
            ->assertCreated()->json('id');
        $refused([['tax_rate_id' => $wht, 'amount' => '60']], ['contact_id' => $exempt])->assertJsonValidationErrors('withholding');
        $this->postJson('/api/v1/expenses', $this->lined([], ['contact_id' => $exempt]), $this->h)->assertCreated()->assertJsonPath('withholding', '0.00')->assertJsonCount(0, 'withholdings');
        $this->assertSame(0, $this->owner()->table('document_withholdings')->where('company_id', $this->c['company'])->count());
    }

    public function test_an_edit_replaces_the_lines_and_the_version_saved_keeps_them_as_they_were(): void
    {
        $wht = $this->taxRate('WHT3');
        $uri = fn (string $id) => "/api/v1/expenses/{$id}";
        // The whole amount alone, as before lines were kept: one line with no tax named.
        $made = $this->postJson('/api/v1/expenses', $this->expense(), $this->h)->assertCreated()->assertJsonCount(1, 'withholdings')
            ->assertJsonPath('withholdings.0.name', 'Tax withheld')->assertJsonPath('withholdings.0.tax_rate_id', null)->assertJsonPath('withholdings.0.amount', '60.00')->json();

        // Edited to two lines: the corrected entry takes what they add up to, and the version saved keeps the line as it was.
        $edited = $this->putJson($uri($made['id']), [...$this->lined([['tax_rate_id' => $wht, 'base' => '2000', 'amount' => '60'], ['amount' => '15.50']]),
            'reason' => 'Two taxes were withheld', 'lock_version' => $made['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('withholding', '75.50')->assertJsonCount(2, 'withholdings')->json();
        $net = $this->net($edited['journal_entry_id']);
        $this->assertSame(['-75.50', '-2224.50'], [$net($this->account('2310')), $net($this->account('1000'))]);
        $snapshot = json_decode((string) $this->owner()->table('document_versions')->where('document_id', $made['id'])->orderByDesc('version')->value('snapshot'), true);
        $this->assertSame([['Tax withheld', '60.00']], array_map(fn (array $l) => [$l['name'], $l['amount']], $snapshot['withholdings']));
        $audit = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $made['id'], 'action' => 'edited_after_posting'])->value('after'), true);
        $this->assertArrayHasKey('withholdings', $audit['changes']);

        // Not sent: the lines stand. The same amount sent alone: they stand too.
        $kept = $this->putJson($uri($made['id']), [...array_diff_key($this->expense(), ['withholding' => 1, 'withholding_certificate' => 1]),
            'notes' => 'Receipt attached', 'reason' => 'Added the note', 'lock_version' => $edited['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('withholding', '75.50')->assertJsonCount(2, 'withholdings')->json();
        $same = $this->putJson($uri($made['id']), [...$this->expense(['withholding' => '75.50']), 'notes' => 'Checked against the certificate',
            'reason' => 'Checked the amount', 'lock_version' => $kept['lock_version']], $this->h)->assertOk()
            ->assertJsonCount(2, 'withholdings')->assertJsonPath('withholdings.0.tax_rate_id', $wht)->json();

        // No lines: nothing withheld, no certificate kept with it, and the supplier was paid the whole total.
        $none = $this->putJson($uri($made['id']), [...$this->lined([]), 'reason' => 'Nothing was withheld', 'lock_version' => $same['lock_version']], $this->h)->assertOk()
            ->assertJsonPath('withholding', '0.00')->assertJsonPath('withholding_certificate', null)->assertJsonCount(0, 'withholdings')->json();
        $this->assertSame(0, $this->owner()->table('document_withholdings')->where('document_id', $made['id'])->count());
        $this->assertSame('-2300.00', $this->net($none['journal_entry_id'])($this->account('1000')));
    }

    public function test_another_company_reads_no_withholding_line_and_names_no_tax_of_the_first(): void
    {
        $wht = $this->taxRate('WHT3');
        $mine = $this->postJson('/api/v1/expenses', $this->lined([['tax_rate_id' => $wht, 'base' => '2000', 'amount' => '60']]), $this->h)->assertCreated()->json('id');

        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $h = ['X-Company-Id' => $other['company']];
        $cleaning = (string) $this->owner()->table('accounts')->where(['company_id' => $other['company'], 'code' => '6200'])->value('id');
        $theirs = fn (array $lines) => ['contact_id' => $other['supplier'], 'paid_from_account_id' => $other['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-12-02', 'currency' => 'ETB', 'withholdings' => $lines,
            'lines' => [['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $cleaning]]];

        $this->getJson("/api/v1/expenses/{$mine}", $h)->assertNotFound();
        // The first company's withholding tax is not one of theirs: refused, and nothing is written.
        $this->postJson('/api/v1/expenses', $theirs([['tax_rate_id' => $wht, 'amount' => '60']]), $h)->assertUnprocessable()->assertJsonValidationErrors('withholdings.0.tax_rate_id');
        $this->assertSame(0, $this->owner()->table('document_withholdings')->where('company_id', $other['company'])->count());
        // Its own is taken, and the line is its own company's; the first company's line is untouched.
        $own = (string) $this->owner()->table('tax_rates')->where(['company_id' => $other['company'], 'code' => 'WHT3'])->value('id');
        $made = $this->postJson('/api/v1/expenses', $theirs([['tax_rate_id' => $own, 'amount' => '60']]), $h)->assertCreated()->json('id');
        $this->assertSame([$other['company']], $this->owner()->table('document_withholdings')->where('document_id', $made)->pluck('company_id')->all());
        $this->assertSame([$mine], $this->owner()->table('document_withholdings')->where('company_id', $this->c['company'])->pluck('document_id')->all());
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

    private function taxRate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
