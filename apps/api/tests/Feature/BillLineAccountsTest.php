<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Bills on any account (25 Dec 2026, App\Domain\Purchases\LineAccounts): a bill's line clears an accrual, repays a
 * loan or records drawings; the accounts the documents, money and tax returns keep are refused, each saying why; an
 * order stays costs only; the VAT return, withholding and the purchases report count only what was bought.
 */
final class BillLineAccountsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true]);
    }

    /** @param list<array<string, mixed>> $lines */
    private function bill(string $reference, array $lines): array
    {
        return ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-20', 'due_date' => '2026-11-30', 'currency' => 'ETB', 'reference' => $reference,
            'lines' => array_map(fn (array $l) => ['description' => 'Line', 'quantity' => '1', ...$l], $lines)];
    }

    private function balance(string $account): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(credit - debit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    public function test_a_bill_clears_accrued_expenses_and_claims_its_vat_once(): void
    {
        $accrued = $this->account('2100');
        // October's cleaning, accrued at the month end.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-05', 'memo' => 'Cleaning accrued', 'lines' => [
            ['account_id' => $this->account('6300'), 'debit' => '25000'], ['account_id' => $accrued, 'credit' => '25000'],
        ]], $this->h)->assertCreated();
        $this->assertSame('25000.00', $this->balance($accrued));

        // The cleaner's invoice arrives: the bill's line goes to Accrued expenses, with VAT.
        $id = $this->postJson('/api/v1/bills', $this->bill('CLN-1031', [['unit_price' => '25000', 'account_id' => $accrued, 'tax_rate_id' => $this->taxRate('VAT15')]]), $this->h)
            ->assertCreated()->assertJsonPath('total', '28750.00')->json('id');
        $entry = $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk()->assertJsonPath('status', 'posted')->json('journal_entry_id');

        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $entry)->get()->mapWithKeys(fn ($l) => [$l->account_id => [$l->debit, $l->credit]]);
        $this->assertEquals(['25000.00', '0.00'], $lines[$accrued]);
        $this->assertEquals(['3750.00', '0.00'], $lines[$this->account('1350')], 'the VAT is claimed on the bill');
        $this->assertEquals(['0.00', '28750.00'], $lines[$this->account('2000')]);
        $this->assertSame('0.00', $this->balance($accrued), 'the accrual is cleared');

        // Counted once on the VAT return, as a purchase.
        $sheet = $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30', $this->h)->assertOk();
        $row = collect($sheet->json('purchases.documents'))->firstWhere('id', $id);
        $this->assertSame(['25000.00', '3750.00'], [$row['taxable'], $row['tax']]);
    }

    public function test_a_bill_repays_a_loan_and_records_drawings_which_are_not_purchases(): void
    {
        $loan = $this->account('2500');
        $drawings = $this->account('3300');
        $lines = [['unit_price' => '1000', 'account_id' => $this->account('6300'), 'tax_rate_id' => $this->taxRate('VAT15')],
            ['unit_price' => '5000', 'account_id' => $loan], ['unit_price' => '300', 'account_id' => $drawings]];

        // A tax code on a line that is not a purchase is refused, and says why.
        $bad = $lines;
        $bad[1]['tax_rate_id'] = $this->taxRate('VAT15');
        $refused = $this->postJson('/api/v1/bills', $this->bill('LN-1', $bad), $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        $this->assertStringContainsString('carries no tax', $refused->json('errors')['lines.1.account_id'][0]);

        $id = $this->postJson('/api/v1/bills', $this->bill('LN-1', $lines), $this->h)->assertCreated()->assertJsonPath('total', '6450.00')->json('id');
        $entry = $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk()->json('journal_entry_id');
        $posted = $this->owner()->table('journal_lines')->where('journal_entry_id', $entry)->get()->mapWithKeys(fn ($l) => [$l->account_id => [$l->debit, $l->credit]]);
        $this->assertEquals(['5000.00', '0.00'], $posted[$loan], 'the loan goes down');
        $this->assertEquals(['300.00', '0.00'], $posted[$drawings]);
        $this->assertEquals(['0.00', '6450.00'], $posted[$this->account('2000')], 'the supplier is owed the whole bill');

        // The VAT return and the purchases report count what was bought; withholding is worked out on it too.
        $sheet = $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30', $this->h)->assertOk();
        $this->assertSame('1000.00', collect($sheet->json('purchases.documents'))->firstWhere('id', $id)['taxable']);
        $report = $this->getJson('/api/v1/reports/purchases?group=contact&from=2026-11-20&to=2026-11-20', $this->h)->assertOk();
        $this->assertSame('1000.00', collect($report->json('rows'))->firstWhere('key', $this->c['supplier'])['amount']);
        $listed = collect($this->getJson('/api/v1/bills?open=1', $this->h)->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertSame(['6300.00', '1000.00'], [$listed['subtotal'], $listed['purchase_subtotal']]);
    }

    public function test_the_accounts_a_bill_line_may_not_use_are_refused_with_the_reason(): void
    {
        $refused = ['1000' => 'money account', '1100' => 'money account', '1200' => 'invoices and customer payments', '2000' => 'owes the supplier',
            '1300' => 'choose the product', '1350' => 'tax code on the line', '2300' => 'tax code on the line',
            // 172: withholding payable and receivable take a line above zero now (DocumentWithholdingTest).
            '2050' => 'order', '1050' => 'deposit', '3100' => 'year-end', '3200' => 'Opening balances', '2400' => 'customer advances', '1590' => 'reduces another asset'];
        foreach ($refused as $code => $why) {
            $response = $this->postJson('/api/v1/bills', $this->bill("R-{$code}", [['unit_price' => '100', 'account_id' => $this->account((string) $code)]]), $this->h)
                ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
            $this->assertStringContainsString($why, $response->json('errors')['lines.0.account_id'][0], "account {$code}");
        }
        // The same on an expense, and on a supplier credit (which keeps the inventory account for goods returned).
        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [['description' => 'Cash', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->c['bank']]]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [['description' => 'Loan instalment', 'quantity' => '1', 'unit_price' => '10', 'account_id' => $this->account('2500')]]], $this->h)
            ->assertCreated();
    }

    public function test_orders_stay_costs_only_and_a_suppliers_usual_account_is_never_income(): void
    {
        $this->postJson('/api/v1/purchase-orders', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->account('2100')]]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson('/api/v1/purchase-orders', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Cleaning', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->account('6300')]]], $this->h)
            ->assertCreated();

        $set = fn (string $id) => $this->putJson("/api/v1/suppliers/{$this->c['supplier']}", ['default_expense_account_id' => $id], $this->h);
        $set($this->account('2100'))->assertOk()->assertJsonPath('default_expense_account_id', $this->account('2100'));
        $set($this->account('1300'))->assertOk();   // a supplier of stock, as before
        $set($this->c['sales'])->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
        $set($this->account('2300'))->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
    }

    public function test_another_companys_accrual_is_not_found(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $theirs = (string) $this->owner()->table('accounts')->where(['company_id' => $b['company'], 'code' => '2100'])->value('id');
        $this->assertNotSame('', $theirs);
        $this->postJson('/api/v1/bills', $this->bill('X-1', [['unit_price' => '100', 'account_id' => $theirs]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/suppliers/{$this->c['supplier']}", ['default_expense_account_id' => $theirs], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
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
