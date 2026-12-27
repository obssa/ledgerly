<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Carbon;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Settling a withholding return pays only what is still owed (172). Tax withheld in November is paid to the authority
 * on a bill in December, in full or in part: settling November then pays what is left, or says it is already paid,
 * and withholding payable never goes past zero. Money paid after a period pays the oldest debt first, and returns
 * settled out of order each pay their own. A VAT return settles as it always has.
 */
final class WithholdingSettleTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $authority;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true, 'vat_number' => '0012345678']);
        $this->authority = $this->postJson('/api/v1/suppliers', ['name' => 'Ministry of Revenues', 'withholding_exempt' => true,
            'withholding_exempt_reason' => 'The tax authority'], $this->h)->assertCreated()->json('id');
        Carbon::setTestNow(Carbon::parse('2027-02-10 09:00:00', 'UTC'));   // every return here can be filed and settled
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_a_return_paid_in_full_on_a_bill_after_its_period_is_not_paid_again(): void
    {
        $this->withheld('2026-11-20', '60.00');
        $november = $this->file('2026-11-01', '2026-11-30')->assertJsonPath('due', '60.00')->assertJsonPath('settle_preview.paid', '60.00')->json('id');   // nothing paid yet
        $bill = $this->payAuthority('2026-12-10', '60', 'MOR-11');
        $this->assertSame('0.00', $this->balance());

        // Before Save: nothing left to pay, and the bill that paid it.
        $preview = $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2026-12-15", $this->h)->assertOk();
        $this->assertSame(['60.00', '60.00', '60.00', '0.00', '0.00'],
            [$preview->json('due'), $preview->json('held_at_end'), $preview->json('paid_after'), $preview->json('still_owed'), $preview->json('paid')]);
        $this->assertSame([['bill', $bill['id'], $bill['number'], '2026-12-10', '60.00']], collect($preview->json('payments'))
            ->map(fn ($p) => [$p['source']['type'], $p['source']['id'], $p['source']['number'], $p['date'], $p['amount']])->all());
        $this->assertSame("Already paid: 60.00 was paid to the tax authority after this period (bill {$bill['number']}), which covers this return.", $preview->json('covered'));

        // Settling is refused with the same words: a return is never marked settled without its entry (039).
        $refused = $this->postJson("/api/v1/tax-returns/{$november}/settle", ['date' => '2026-12-15', 'bank_account_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->assertSame($preview->json('covered'), $refused->json('errors.date.0'));
        $this->assertSame('0.00', $this->balance());
        $this->assertNull($this->owner()->table('tax_returns')->where('id', $november)->value('settled_on'));
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'tax_settlement'])->count());

        // On a day before the bill, the whole 60.00 is still owed.
        $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2026-12-09", $this->h)->assertOk()
            ->assertJsonPath('paid', '60.00')->assertJsonPath('payments', [])->assertJsonPath('covered', null);
        $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2026-11-30", $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2027-02-11", $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');
    }

    public function test_a_return_paid_in_part_on_a_bill_settles_what_is_left(): void
    {
        $this->withheld('2026-11-20', '60.00');
        $november = $this->file('2026-11-01', '2026-11-30')->json('id');
        $this->payAuthority('2026-12-10', '25', 'MOR-11');

        $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2026-12-15", $this->h)->assertOk()
            ->assertJsonPath('paid_after', '25.00')->assertJsonPath('still_owed', '35.00')->assertJsonPath('paid', '35.00')->assertJsonPath('covered', null);
        $this->assertSame([[$this->account('2310'), '35.00', '0.00'], [$this->c['bank'], '0.00', '35.00']], $this->settle($november, '2026-12-15'));
        $this->assertSame('0.00', $this->balance());
        $audit = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $november, 'action' => 'tax_return_settled'])->value('after'), true);
        $this->assertSame('35.00', $audit['paid']);
        // Settled once.
        $this->postJson("/api/v1/tax-returns/{$november}/settle", ['date' => '2026-12-16', 'bank_account_id' => $this->c['bank']], $this->h)->assertUnprocessable();
        $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2026-12-16", $this->h)->assertUnprocessable();
    }

    /**
     * November 60.00 and December 40.00, both unsettled; 60.00 paid on a bill in January pays November, the older.
     * December is settled first and pays its 40.00; November is then already paid. The December settlement is not
     * counted against November: it is a later period's.
     */
    public function test_two_unsettled_months_settled_out_of_order_each_pay_their_own(): void
    {
        $this->withheld('2026-11-20', '60.00');
        $this->withheld('2026-12-20', '40.00', 'R-0092');
        $november = $this->file('2026-11-01', '2026-11-30', '2027-01-05')->assertJsonPath('due', '60.00')->json('id');
        $december = $this->file('2026-12-01', '2026-12-31', '2027-01-05')->assertJsonPath('due', '40.00')->json('id');
        $bill = $this->payAuthority('2027-01-10', '60', 'MOR-12');

        $this->getJson("/api/v1/tax-returns/{$december}/settle-preview?date=2027-01-15", $this->h)->assertOk()
            ->assertJsonPath('held_at_end', '100.00')->assertJsonPath('paid_after', '60.00')->assertJsonPath('still_owed', '40.00')->assertJsonPath('paid', '40.00');
        $this->assertSame([[$this->account('2310'), '40.00', '0.00'], [$this->c['bank'], '0.00', '40.00']], $this->settle($december, '2027-01-15'));
        $this->assertSame('0.00', $this->balance());

        $preview = $this->getJson("/api/v1/tax-returns/{$november}/settle-preview?date=2027-01-20", $this->h)->assertOk()
            ->assertJsonPath('held_at_end', '60.00')->assertJsonPath('paid_after', '60.00')->assertJsonPath('paid', '0.00');
        $this->assertSame([$bill['id']], collect($preview->json('payments'))->pluck('source.id')->all());   // not December's settlement
        $this->postJson("/api/v1/tax-returns/{$november}/settle", ['date' => '2027-01-20', 'bank_account_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonPath('errors.date.0', "Already paid: 60.00 was paid to the tax authority after this period (bill {$bill['number']}), which covers this return.");
        $this->assertSame('0.00', $this->balance());
    }

    /** Settled in order instead: November is covered by the bill, December pays its 40.00. The same 100.00 in all. */
    public function test_two_unsettled_months_settled_in_order_pay_the_same(): void
    {
        $this->withheld('2026-11-20', '60.00');
        $this->withheld('2026-12-20', '40.00', 'R-0092');
        $november = $this->file('2026-11-01', '2026-11-30', '2027-01-05')->json('id');
        $december = $this->file('2026-12-01', '2026-12-31', '2027-01-05')->json('id');
        $this->payAuthority('2027-01-10', '60', 'MOR-12');

        $this->postJson("/api/v1/tax-returns/{$november}/settle", ['date' => '2027-01-15', 'bank_account_id' => $this->c['bank']], $this->h)->assertUnprocessable();
        $this->assertSame([[$this->account('2310'), '40.00', '0.00'], [$this->c['bank'], '0.00', '40.00']], $this->settle($december, '2027-01-15'));
        $this->assertSame('0.00', $this->balance());
    }

    /** An earlier return settled after a later period counts as paid for that period: the oldest debt first. */
    public function test_an_earlier_returns_settlement_counts_against_a_later_one(): void
    {
        $this->withheld('2026-11-20', '60.00');
        $this->withheld('2026-12-20', '40.00', 'R-0092');
        $november = $this->file('2026-11-01', '2026-11-30', '2026-12-05')->json('id');
        $december = $this->file('2026-12-01', '2026-12-31', '2027-01-05')->json('id');
        // November settled in January, for its 60.00: at the end of December 100.00 was owed, of which 40.00 is left.
        $this->settle($november, '2027-01-08');
        $preview = $this->getJson("/api/v1/tax-returns/{$december}/settle-preview?date=2027-01-15", $this->h)->assertOk()
            ->assertJsonPath('held_at_end', '100.00')->assertJsonPath('paid_after', '60.00')->assertJsonPath('paid', '40.00');
        $this->assertSame(['tax_settlement'], collect($preview->json('payments'))->pluck('source.type')->all());
        $this->assertSame([[$this->account('2310'), '40.00', '0.00'], [$this->c['bank'], '0.00', '40.00']], $this->settle($december, '2027-01-15'));
        $this->assertSame('0.00', $this->balance());
    }

    public function test_a_vat_return_settles_as_before(): void
    {
        // Output 300.00 on a cash sale, input 150.00 on an expense, on top of what the fixture already has in November.
        $sheet = $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30', $this->h)->assertOk();
        [$outputBefore, $inputBefore] = [(string) $sheet->json('output_tax'), (string) $sheet->json('input_tax')];
        $this->postJson('/api/v1/sales-receipts', ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'bank_transfer',
            'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->taxRate('VAT15')]]], $this->h)
            ->assertCreated();
        $this->withheld('2026-11-11', '0', 'R-0093', '1000');
        $output = bcadd($outputBefore, '300.00', 2);
        $input = bcadd($inputBefore, '150.00', 2);
        $due = bcsub($output, $input, 2);
        $this->assertSame(1, bccomp($due, '0', 2), 'the fixture leaves VAT due in November');
        $vat = $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-05'], $this->h)
            ->assertCreated()->assertJsonPath('output_tax', $output)->assertJsonPath('input_tax', $input)->assertJsonPath('due', $due)
            ->assertJsonPath('settle_preview.paid', $due)->json('id');
        $this->getJson("/api/v1/tax-returns/{$vat}/settle-preview?date=2026-12-15", $this->h)->assertOk()
            ->assertJsonPath('paid', $due)->assertJsonPath('payments', [])->assertJsonPath('covered', null);
        $payable = $this->account('2300');
        $before = $this->balance($payable);

        $this->assertSame([[$payable, $output, '0.00'], [$this->account('1350'), '0.00', $input], [$this->c['bank'], '0.00', $due]],
            $this->settle($vat, '2026-12-15'));
        $this->assertSame(bcadd($before, $output, 2), $this->balance($payable));
    }

    /** An expense dated $date with $withheld withheld from the fixture supplier (2,000.00 of cleaning, VAT 15%). */
    private function withheld(string $date, string $withheld, string $reference = 'R-0091', string $price = '2000'): void
    {
        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'reference' => $reference, 'issue_date' => $date, 'currency' => 'ETB', 'withholding' => $withheld,
            'lines' => [['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->account('6200'),
                'tax_rate_id' => $this->taxRate('VAT15')]]], $this->h)->assertCreated();
    }

    private function file(string $from, string $to, string $filedOn = '2026-12-05'): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/tax-returns', ['kind' => 'withholding', 'period_start' => $from, 'period_end' => $to, 'filed_on' => $filedOn], $this->h)
            ->assertCreated();
    }

    /** @return array{id: string, number: string} a bill from the authority with a line on withholding payable, approved */
    private function payAuthority(string $date, string $amount, string $reference): array
    {
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $this->authority, 'issue_date' => $date, 'due_date' => $date, 'currency' => 'ETB', 'reference' => $reference,
            'lines' => [['description' => 'Withholding tax', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account('2310')]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();

        return ['id' => $bill, 'number' => (string) $this->owner()->table('documents')->where('id', $bill)->value('number')];
    }

    /** @return list<array{0: string, 1: string, 2: string}> the settlement entry's lines: account, debit, credit */
    private function settle(string $id, string $date): array
    {
        $entry = $this->postJson("/api/v1/tax-returns/{$id}/settle", ['date' => $date, 'bank_account_id' => $this->c['bank']], $this->h)->assertOk()->json('settlement.id');

        return $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'journal_entry_id' => $entry])->orderBy('line_no')
            ->get(['account_id', 'debit', 'credit'])->map(fn ($l) => [$l->account_id, (string) $l->debit, (string) $l->credit])->all();
    }

    /** What an account holds, debit less credit; withholding payable by default (owed to the authority: below zero). */
    private function balance(?string $account = null): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account ?? $this->account('2310')])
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
