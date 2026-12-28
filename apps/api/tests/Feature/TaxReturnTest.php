<?php

declare(strict_types=1);

namespace Tests\Feature;

use Brick\Math\BigDecimal;
use Illuminate\Support\Carbon;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 7: VAT and withholding returns, built from the ledger. November 2026 of the fixture company, plus a sale of
 * 2,000.00 and a bill of 1,000.00 both at VAT 15%: the return is filed in December, locks November's VAT, and is paid.
 */
final class TaxReturnTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $sale;

    private string $bill;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
        $vat15 = $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
        $this->sale = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $vat15]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$this->sale}/approve", [], $this->h)->assertOk();
        $this->bill = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-13', 'currency' => 'ETB', 'reference' => 'GEN-9',
            'lines' => [['description' => 'Generator service', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $vat15]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$this->bill}/approve", [], $this->h)->assertOk();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function sheet(string $kind = 'vat', string $from = '2026-11-01', string $to = '2026-11-30'): \Illuminate\Testing\TestResponse
    {
        return $this->getJson("/api/v1/tax/worksheet?kind={$kind}&from={$from}&to={$to}", $this->h)->assertOk();
    }

    public function test_the_vat_worksheet_is_the_ledger_explained_document_by_document(): void
    {
        $s = $this->sheet();
        // What is filed is what the VAT accounts moved; every bit of it is explained by a document.
        $this->assertSame($s->json('sales.tax'), $s->json('output_tax'));
        $this->assertSame($s->json('purchases.tax'), $s->json('input_tax'));
        $this->assertSame(['0.00', '0.00'], [$s->json('other.output'), $s->json('other.input')]);
        $this->assertSame((string) BigDecimal::of($s->json('output_tax'))->minus($s->json('input_tax'))->toScale(2), $s->json('net'));
        $sale = collect($s->json('sales.documents'))->firstWhere('id', $this->sale);
        $this->assertSame(['2000.00', '300.00'], [$sale['taxable'], $sale['tax']]);
        $bill = collect($s->json('purchases.documents'))->firstWhere('id', $this->bill);
        $this->assertSame(['1000.00', '150.00'], [$bill['taxable'], $bill['tax']]);
        // Each document as a tax register lists it: its own reference, due date, currency and rate.
        foreach (['reference', 'due_date', 'currency', 'exchange_rate'] as $field) {
            $this->assertArrayHasKey($field, $bill);
        }
        $this->assertSame('ETB', $bill['currency']);
        $vat = collect($s->json('sales.rates'))->firstWhere('code', 'VAT15');
        $this->assertSame('300.00', $vat['tax']);

        // A manual journal on VAT payable moves the figure, and is listed as not explained by a document.
        $entry = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-14', 'memo' => 'VAT on a sale entered short', 'lines' => [
            ['account_id' => $this->c['equity'], 'debit' => '10'],
            ['account_id' => $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'vat_payable'])->value('id'), 'credit' => '10'],
        ]], $this->h)->assertCreated()->json('id');
        $after = $this->sheet();
        $this->assertSame('10.00', $after->json('other.output'));
        $this->assertSame([$entry], collect($after->json('other.entries'))->pluck('id')->all());
        $this->assertSame((string) BigDecimal::of($s->json('output_tax'))->plus(10)->toScale(2), $after->json('output_tax'));
    }

    public function test_a_bank_deposit_with_vat_on_its_other_money_is_on_the_worksheet_as_the_deposit(): void
    {
        $s = $this->sheet();
        $vat15 = $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
        // 171: takings of ETB 1,150.00 including VAT 15%, banked with no invoice behind them: 1,000.00 and 150.00 of VAT.
        $deposit = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-14', 'bank_account_id' => $this->c['bank'], 'amounts_are' => 'inclusive',
            'lines' => [['account_id' => $this->c['sales'], 'amount' => '1150', 'description' => 'Market takings', 'tax_rate_id' => $vat15]]], $this->h)
            ->assertCreated()->json();
        $after = $this->sheet();
        $row = collect($after->json('sales.documents'))->firstWhere('type', 'deposit');
        $this->assertSame([$deposit['id'], 'DEP-' . $deposit['number'], '2026-11-14', '1000.00', '150.00'], [$row['id'], $row['number'], $row['date'], $row['taxable'], $row['tax']]);
        // VAT payable moved by 150.00, and the deposit explains all of it.
        $this->assertSame((string) BigDecimal::of($s->json('output_tax'))->plus(150)->toScale(2), $after->json('output_tax'));
        $this->assertSame($after->json('sales.tax'), $after->json('output_tax'));
        $this->assertSame('0.00', $after->json('other.output'));
        $was = collect($s->json('sales.rates'))->firstWhere('code', 'VAT15');
        $now = collect($after->json('sales.rates'))->firstWhere('code', 'VAT15');
        $this->assertSame([(string) BigDecimal::of($was['taxable'])->plus(1000)->toScale(2), (string) BigDecimal::of($was['tax'])->plus(150)->toScale(2)], [$now['taxable'], $now['tax']]);
    }

    public function test_a_filed_return_locks_its_period_for_vat_and_is_settled_once(): void
    {
        $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-11-17'], $this->h)
            ->assertUnprocessable();   // November has not ended yet
        Carbon::setTestNow(Carbon::parse('2026-12-05 09:00:00', 'UTC'));
        $s = $this->sheet();
        $filed = $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-04',
            'reference' => 'MOR-2026-11'], $this->h)->assertCreated()
            ->assertJsonPath('output_tax', $s->json('output_tax'))->assertJsonPath('net', $s->json('net'))->assertJsonPath('can.settle', true);
        $id = $filed->json('id');
        $this->assertSame($s->json('sales.tax'), $filed->json('figures.sales.tax'));
        $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-15', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-04'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('period_start');

        // November's VAT is closed; other accounts and later dates are not.
        $vatPayable = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'vat_payable'])->value('id');
        $journal = fn (string $date, string $credit) => $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Late correction', 'lines' => [
            ['account_id' => $this->c['equity'], 'debit' => '10'], ['account_id' => $credit, 'credit' => '10']]], $this->h);
        $this->assertStringContainsString('VAT return for 01/11/2026 to 30/11/2026', (string) $journal('2026-11-20', $vatPayable)->assertUnprocessable()->json('message'));
        $journal('2026-11-20', $this->c['rent'])->assertCreated();
        $journal('2026-12-02', $vatPayable)->assertCreated();

        // Settled after the period, from the bank: VAT payable against VAT receivable and the bank.
        $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => '2026-11-30', 'bank_account_id' => $this->c['bank']], $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => '2026-12-05'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('bank_account_id');
        $settled = $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => '2026-12-05', 'bank_account_id' => $this->c['bank']], $this->h)->assertOk()
            ->assertJsonPath('settled_on', '2026-12-05')->assertJsonPath('can.settle', false);
        $lines = collect($this->getJson("/api/v1/journal-entries/{$settled->json('settlement.id')}", $this->h)->assertOk()->assertJsonPath('source_type', 'tax_settlement')->json('lines'));
        $this->assertSame($s->json('output_tax'), $lines->firstWhere('account_id', $vatPayable)['debit']);
        $this->assertSame($s->json('net'), $lines->firstWhere('account_id', $this->c['bank'])['credit']);
        $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => '2026-12-05', 'bank_account_id' => $this->c['bank']], $this->h)->assertUnprocessable();

        // December's worksheet leaves the settlement out: it is November's tax being paid, not December's.
        $december = $this->sheet('vat', '2026-12-01', '2026-12-31');
        $this->assertSame([], collect($december->json('other.entries'))->where('source_type', 'tax_settlement')->values()->all());
        $this->assertSame(['tax_return_filed', 'tax_return_settled'], $this->owner()->table('audit_log')->where('subject_id', $id)->orderBy('id')->pluck('action')->all());
        $this->assertCount(2, $this->getJson('/api/v1/tax-returns', $this->h)->assertOk()->json('data'));   // with the fixture's September return
    }

    public function test_the_withholding_return_lists_what_was_withheld_from_suppliers(): void
    {
        $this->postJson('/api/v1/payments-made', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-14',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '1130', 'withholding' => '20', 'reference' => 'TT-55', 'withholding_certificate' => 'WHT-0091',
            'allocations' => [['bill_id' => $this->bill, 'amount' => '1150']]], $this->h)->assertCreated();
        $s = $this->sheet('withholding');
        $this->assertSame(['20.00', '0.00', '20.00'], [$s->json('output_tax'), $s->json('input_tax'), $s->json('net')]);
        $this->assertSame([['1150.00', '20.00', 'TT-55']], collect($s->json('withheld.payments'))->map(fn ($p) => [$p['gross'], $p['withheld'], $p['reference']])->all());
        // Withholding is on the price before VAT: the 1,150.00 paid is 1,000.00 and its VAT.
        $this->assertSame(['1000.00', '1000.00'], [$s->json('withheld.payments.0.base'), $s->json('withheld.base')]);
        $this->assertSame('0.00', $s->json('other.output'));
        $this->assertSame('WHT-0091', $s->json('withheld.payments.0.certificate'));

        // A customer who withheld tax from a payment: listed with their certificate, not part of the return.
        $this->postJson('/api/v1/payments-received', ['contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-15',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '2240', 'withholding' => '60', 'withholding_certificate' => 'CUST-WHT-7',
            'allocations' => [['invoice_id' => $this->sale, 'amount' => '2300']]], $this->h)->assertCreated();
        $after = $this->sheet('withholding');
        $this->assertSame('20.00', $after->json('output_tax'));
        $this->assertSame([['CUST-WHT-7', '2300.00', '2000.00', '60.00']], collect($after->json('withheld_by_customers.payments'))
            ->map(fn ($p) => [$p['certificate'], $p['gross'], $p['base'], $p['withheld']])->all());
    }

    /**
     * A VAT credit carries forward until it is used. December: a credit of 1,800.00 (VAT 1,200.00 on sales, 3,000.00 on
     * purchases). January: 1,200.00 owed, all of it covered by the credit, 600.00 left. February: 2,100.00 owed, 600.00 of
     * it covered, 1,500.00 paid. Each settlement sets the input VAT and the credit used against the output.
     */
    public function test_a_vat_credit_carries_forward_until_it_is_used(): void
    {
        Carbon::setTestNow(Carbon::parse('2027-03-05 09:00:00', 'UTC'));
        $this->sale('2026-12-10', '8000');
        $this->purchase('2026-12-11', '20000');
        $this->sale('2027-01-10', '10000');
        $this->purchase('2027-01-11', '2000');
        $this->sale('2027-02-10', '20000');
        $this->purchase('2027-02-11', '6000');
        $figures = fn ($s) => [$s->json('output_tax'), $s->json('input_tax'), $s->json('net'), $s->json('credit_brought_forward'), $s->json('due'), $s->json('credit_carried_forward')];
        $payable = $this->systemAccount('vat_payable');
        $receivable = $this->systemAccount('vat_receivable');

        // December: a credit month. Settling it sets 1,200.00 of input VAT against the output; 1,800.00 stays receivable.
        $this->assertSame(['1200.00', '3000.00', '-1800.00', '0.00', '0.00', '1800.00'], $figures($this->sheet('vat', '2026-12-01', '2026-12-31')));
        $december = $this->file('2026-12-01', '2026-12-31', '2027-01-05')->assertJsonPath('due', '0.00')->json('id');
        $this->assertSame([[$payable, '1200.00', '0.00'], [$receivable, '0.00', '1200.00']], $this->settle($december, '2027-01-10'));

        // January: the credit is brought forward and covers all of it; 600.00 of it is left.
        $january = $this->sheet('vat', '2027-01-01', '2027-01-31');
        $this->assertSame(['1500.00', '300.00', '1200.00', '1800.00', '0.00', '600.00'], $figures($january));
        $this->assertSame($december, $january->json('brought_forward_from.id'));
        $january = $this->file('2027-01-01', '2027-01-31', '2027-02-05')->assertJsonPath('figures.credit_brought_forward', '1800.00')->json('id');
        $this->assertSame([[$payable, '1500.00', '0.00'], [$receivable, '0.00', '1500.00']], $this->settle($january, '2027-02-10'));

        // February: what is left of the credit is used, and the rest is paid from the bank.
        $february = $this->sheet('vat', '2027-02-01', '2027-02-28');
        $this->assertSame(['3000.00', '900.00', '2100.00', '600.00', '1500.00', '0.00'], $figures($february));
        $this->assertSame($january, $february->json('brought_forward_from.id'));
        $february = $this->file('2027-02-01', '2027-02-28', '2027-03-02')->json('id');
        $this->postJson("/api/v1/tax-returns/{$february}/settle", ['date' => '2027-03-05'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('bank_account_id');
        $this->assertSame([[$payable, '3000.00', '0.00'], [$receivable, '0.00', '1500.00'], [$this->c['bank'], '0.00', '1500.00']],
            $this->settle($february, '2027-03-05', $this->c['bank']));

        // All the input VAT of the three months has been set against output: none of it is left in VAT receivable.
        $left = $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $receivable])->where('entry_date', '>=', '2026-12-01')
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS remaining')->value('remaining');
        $this->assertSame('0.00', $left);
        $due = collect($this->getJson('/api/v1/tax-returns', $this->h)->assertOk()->json('data'))->pluck('due', 'id');
        $this->assertSame(['0.00', '0.00', '1500.00'], [$due[$december], $due[$january], $due[$february]]);
    }

    /** A credit is brought forward once: a return filed for a later period that used it leaves none for a period before it. */
    public function test_a_vat_credit_is_brought_forward_once(): void
    {
        Carbon::setTestNow(Carbon::parse('2027-03-05 09:00:00', 'UTC'));
        $this->sale('2026-12-10', '8000');
        $this->purchase('2026-12-11', '20000');
        $this->file('2026-12-01', '2026-12-31', '2027-01-05');
        $this->sale('2027-02-10', '20000');
        $this->file('2027-02-01', '2027-02-28', '2027-03-02')->assertJsonPath('figures.credit_brought_forward', '1800.00')->assertJsonPath('due', '1200.00');

        // January, filed late: February's return already used December's credit.
        $this->sale('2027-01-10', '10000');
        $january = $this->sheet('vat', '2027-01-01', '2027-01-31');
        $this->assertSame(['0.00', '1500.00', null], [$january->json('credit_brought_forward'), $january->json('due'), $january->json('brought_forward_from')]);
    }

    /** A sale of $amount at VAT 15%, posted. */
    private function sale(string $date, string $amount): void
    {
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => $date, 'currency' => 'ETB',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->vat15()]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();
    }

    /** A bill of $amount at VAT 15%, posted. */
    private function purchase(string $date, string $amount): void
    {
        $id = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => $date, 'currency' => 'ETB', 'reference' => "B-{$date}",
            'lines' => [['description' => 'Generator service', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['rent'], 'tax_rate_id' => $this->vat15()]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();
    }

    private function file(string $from, string $to, string $filedOn): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => $from, 'period_end' => $to, 'filed_on' => $filedOn], $this->h)->assertCreated();
    }

    /** @return list<array{0: string, 1: string, 2: string}> the settlement entry's lines: account, debit, credit */
    private function settle(string $id, string $date, ?string $bank = null): array
    {
        $entry = $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => $date, 'bank_account_id' => $bank], $this->h)->assertOk()->json('settlement.id');

        return $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'journal_entry_id' => $entry])->orderBy('line_no')
            ->get(['account_id', 'debit', 'credit'])->map(fn ($l) => [$l->account_id, (string) $l->debit, (string) $l->credit])->all();
    }

    private function vat15(): string
    {
        return $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
    }

    private function systemAccount(string $key): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }
}
