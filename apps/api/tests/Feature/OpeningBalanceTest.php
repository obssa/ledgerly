<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\OpeningBalanceController;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1, opening balances: the trial balance on the conversion date, posted as one journal entry; a difference
 * goes to Opening balance equity and is flagged; entering them again reverses and replaces; control accounts come
 * from their detail. Roles: PermissionMatrixTest. Other companies' ids: TenantIsolationTest and the test below.
 */
final class OpeningBalanceTest extends TestCase
{
    use RefreshLedgerDatabase;

    private string $company;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $this->company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $this->h = ['X-Company-Id' => $this->company];
    }

    public function test_opening_balances_need_the_conversion_date(): void
    {
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '1000']])
            ->assertUnprocessable()->assertJsonValidationErrors('conversion_date');
    }

    public function test_they_post_on_the_conversion_date_and_a_difference_goes_to_opening_balance_equity(): void
    {
        $this->setConversionDate('2026-07-07');

        $this->enter([
            ['account_id' => $this->account('bank'), 'debit' => '50000'],
            ['account_id' => $this->account('vat_payable'), 'credit' => '5000'],
            ['account_id' => $this->account('retained_earnings'), 'credit' => '40000'],
            ['account_id' => $this->account('bank_charges'), 'debit' => '0'],   // empty rows are ignored
        ])->assertOk()
            ->assertJsonPath('conversion_date', '2026-07-07')
            ->assertJsonPath('journal_entry.entry_date', '2026-07-07')
            ->assertJsonPath('difference', '5000.00')
            ->assertJsonPath('can.enter', true)
            ->assertJsonCount(3, 'lines');

        $entry = $this->owner()->table('journal_entries')->where(['company_id' => $this->company, 'source_type' => 'opening'])->sole();
        $this->assertSame('5000.00', (string) $this->owner()->table('journal_lines')
            ->where(['journal_entry_id' => $entry->id, 'account_id' => $this->account('opening_balance_equity')])->value('credit'));
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-07-07', $this->h)->assertOk()->assertJsonPath('equation.balanced', true);

        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'opening_balances_entered'])->sole();
        $this->assertSame('5000.00', json_decode($audit->after, true)['difference']);
    }

    public function test_entering_them_again_replaces_the_previous_entry_in_place(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '1000'], ['account_id' => $this->account('retained_earnings'), 'credit' => '900']])->assertOk();

        $this->enter([['account_id' => $this->account('bank'), 'debit' => '1200'], ['account_id' => $this->account('retained_earnings'), 'credit' => '1200']])
            ->assertOk()->assertJsonPath('difference', '0.00')
            ->assertJsonPath('lines', [
                ['account_id' => $this->account('bank'), 'debit' => '1200.00', 'credit' => '0.00'],
                ['account_id' => $this->account('retained_earnings'), 'debit' => '0.00', 'credit' => '1200.00'],
            ]);

        // 142: the earlier entry and the entry that cancels it are kept, replaced; the new one stands under the same number.
        $entries = $this->owner()->table('journal_entries')->where('company_id', $this->company)->get(['source_type', 'status', 'number']);
        $this->assertEqualsCanonicalizing(['opening/replaced', 'reversal/replaced', 'opening/posted'], $entries->map(fn ($e) => "{$e->source_type}/{$e->status}")->all());
        $this->assertCount(1, $entries->pluck('number')->unique());
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'opening_balances_replaced'])->count());

        // The bank balance is the new figure, not both added up.
        $tb = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-07-07', $this->h)->assertOk()->json('data'));
        $this->assertSame('1200.00', (string) $tb->firstWhere('account_id', $this->account('bank'))['debit']);
    }

    public function test_receivables_payables_and_stock_come_from_their_detail_not_one_figure(): void
    {
        $this->setConversionDate('2026-07-07');
        foreach (['accounts_receivable', 'accounts_payable', 'inventory'] as $key) {
            $this->enter([['account_id' => $this->account($key), 'debit' => '100'], ['account_id' => $this->account('retained_earnings'), 'credit' => '100']])
                ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        }
        $this->assertSame(0, $this->owner()->table('journal_entries')->where('company_id', $this->company)->count());
    }

    public function test_a_line_is_a_debit_or_a_credit_and_each_account_appears_once(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '10', 'credit' => '10']])->assertUnprocessable()->assertJsonValidationErrors('lines.0.debit');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '10'], ['account_id' => $this->account('bank'), 'credit' => '10']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '0']])->assertUnprocessable()->assertJsonValidationErrors('lines');
    }

    public function test_another_companys_account_is_not_found(): void
    {
        $this->setConversionDate('2026-07-07');
        $other = $this->createUser('Other', 'other@example.test');
        $this->actingAs($other, 'sanctum');
        $otherCompany = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Other', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->json('id');
        $otherBank = $this->owner()->table('accounts')->where(['company_id' => $otherCompany, 'system_key' => 'bank'])->value('id');

        $this->actingAs($this->hana(), 'sanctum');
        $this->enter([['account_id' => $otherBank, 'debit' => '10'], ['account_id' => $this->account('retained_earnings'), 'credit' => '10']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->assertSame(0, $this->owner()->table('journal_lines')->where('account_id', $otherBank)->count());
    }

    public function test_a_closed_conversion_date_refuses_them(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-07-31'], $this->h)->assertOk();
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '10'], ['account_id' => $this->account('retained_earnings'), 'credit' => '10']])
            ->assertUnprocessable();
    }

    public function test_entered_again_inside_closed_books_they_are_confirmed_first_and_the_books_close_again(): void
    {
        $this->setConversionDate('2026-07-07');
        $bank = $this->account('bank');
        $equity = $this->account('retained_earnings');
        $this->enter([['account_id' => $bank, 'debit' => '10'], ['account_id' => $equity, 'credit' => '10']])->assertOk();
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-07-31'], $this->h)->assertOk();

        // 150: replacing the opening entry inside closed books asks first, and nothing changes until it is confirmed.
        $again = [['account_id' => $bank, 'debit' => '20'], ['account_id' => $equity, 'credit' => '20']];
        $this->enter($again)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-07-31');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertOk()->assertJsonPath('lines.0.debit', '10.00');
        $this->putJson('/api/v1/opening-balances', ['lines' => $again, 'acknowledge' => ['closd_period']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('acknowledge.0');

        // Confirmed: the books open for the change and close again, both on record, and the confirmation with the change.
        $this->putJson('/api/v1/opening-balances', ['lines' => $again, 'acknowledge' => ['closed_period']], $this->h)->assertOk()
            ->assertJsonPath('lines.0.debit', '20.00');
        $this->assertSame('2026-07-31', substr((string) $this->owner()->table('companies')->where('id', $this->company)->value('books_closed_until'), 0, 10));
        $actions = $this->owner()->table('audit_log')->where('company_id', $this->company)->whereIn('action', ['period_reopened', 'period_relocked'])->pluck('action')->all();
        $this->assertEqualsCanonicalizing(['period_reopened', 'period_relocked'], $actions);
        $replaced = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'opening_balances_replaced'])->sole();
        $this->assertSame(['closed_period'], json_decode((string) $replaced->after, true)['acknowledged']);
    }

    public function test_an_account_in_another_currency_is_entered_with_its_foreign_balance_at_the_rate(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->putJson('/api/v1/currencies', ['currency' => 'USD', 'enabled' => true], $this->h)->assertOk();
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE USD account', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $bank = $this->account('bank');
        $equity = $this->account('retained_earnings');

        // No rate for the day and none given: the person is asked for one. The company's figure is not typed for it.
        $this->getJson('/api/v1/opening-balances', $this->h)->assertOk()->assertJsonPath('rates.USD', null);
        $this->enter([['account_id' => $usd, 'foreign_debit' => '1000'], ['account_id' => $equity, 'credit' => '128450']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.fx_rate');
        $this->enter([['account_id' => $usd, 'debit' => '128450'], ['account_id' => $equity, 'credit' => '128450']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.debit');
        $this->enter([['account_id' => $usd, 'foreign_debit' => '10', 'foreign_credit' => '10', 'fx_rate' => '128.45']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.foreign_debit');
        // A foreign amount belongs to an account kept in another currency only.
        $this->enter([['account_id' => $bank, 'foreign_debit' => '10', 'fx_rate' => '128.45'], ['account_id' => $equity, 'credit' => '1284.50']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.foreign_debit');
        $this->assertSame(0, $this->owner()->table('journal_entries')->where('company_id', $this->company)->count());

        // The rate given: 1,000.00 dollars at 128.45 are 128,450.00 birr, and the account holds the dollars.
        $this->enter([
            ['account_id' => $bank, 'debit' => '50000'],
            ['account_id' => $usd, 'foreign_debit' => '1000', 'fx_rate' => '128.45'],
            ['account_id' => $equity, 'credit' => '178450'],
        ])->assertOk()->assertJsonPath('difference', '0.00')
            ->assertJsonPath('lines.1', ['account_id' => $usd, 'debit' => '128450.00', 'credit' => '0.00', 'currency' => 'USD',
                'foreign_debit' => '1000.00', 'foreign_credit' => '0.00', 'fx_rate' => '128.450000']);
        $this->getJson("/api/v1/bank-accounts/{$usd}", $this->h)->assertOk()->assertJsonPath('balance', '1000.00')->assertJsonPath('balance_base', '128450.00');

        // Without a rate, the company's rate for the conversion date (or the week before); entering again replaces.
        $this->postJson('/api/v1/exchange-rates', ['currency' => 'USD', 'rate_date' => '2026-07-03', 'rate' => '130.00'], $this->h)->assertCreated();
        $this->getJson('/api/v1/opening-balances', $this->h)->assertOk()->assertJsonPath('rates.USD.rate', '130.000000');
        $this->enter([['account_id' => $usd, 'foreign_debit' => '1000'], ['account_id' => $equity, 'credit' => '130000']])
            ->assertOk()->assertJsonPath('difference', '0.00')->assertJsonPath('lines.0.fx_rate', '130.000000');
        $this->getJson("/api/v1/bank-accounts/{$usd}", $this->h)->assertOk()->assertJsonPath('balance', '1000.00')->assertJsonPath('balance_base', '130000.00');
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-07-07', $this->h)->assertOk()->assertJsonPath('equation.balanced', true);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'opening_balances_replaced'])->count());
    }

    public function test_open_bills_and_invoices_count_in_the_check_and_only_what_they_do_not_explain_is_left(): void
    {
        $this->setConversionDate('2026-07-07');
        // The old trial balance without its payables: the lines are 14,641,401.27 short on the credit side.
        $this->enter([
            ['account_id' => $this->account('bank'), 'debit' => '20000000.00'],
            ['account_id' => $this->account('retained_earnings'), 'credit' => '5358598.73'],
        ])->assertOk()->assertJsonPath('difference', '14641401.27')->assertJsonPath('unexplained', '14641401.27')->assertJsonPath('detail_balances', []);

        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Eng Co'], $this->h)->assertCreated()->json('id');
        $bill = fn (string $ref, string $amount, array $over = []) => $this->postJson('/api/v1/opening-balances/bills', [...['contact_id' => $supplier, 'reference' => $ref,
            'issue_date' => '2026-06-10', 'currency' => 'ETB', 'amount' => $amount], ...$over], $this->h)->assertCreated()->json();
        // One in dollars counts at its value in the company's currency.
        $this->putJson('/api/v1/currencies', ['currency' => 'USD', 'enabled' => true], $this->h)->assertOk();
        $bill('GF678', '100000.00', ['currency' => 'USD', 'fx_rate' => '141.410813']);
        $bill('GT0001', '500319.97');   // USD 100,000.00 at 141.410813 is 14,141,081.30: the two come to 14,641,401.27

        $payable = $this->account('accounts_payable');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertOk()
            ->assertJsonPath('difference', '14641401.27')   // the posted entry is not touched
            ->assertJsonPath('unexplained', '0.00')
            ->assertJsonPath('detail_balances', [['account_id' => $payable, 'code' => $this->code($payable), 'name' => 'Accounts payable',
                'system_key' => 'accounts_payable', 'debit' => '0.00', 'credit' => '14641401.27']]);
        // The page and the trial balance on the conversion date agree.
        $tb = collect($this->getJson('/api/v1/reports/trial-balance?as_of=2026-07-07', $this->h)->assertOk()->json('data'))->keyBy('account_id');
        $this->assertSame('14641401.27', $tb[$payable]['credit']);
        $this->assertSame('0.00', $tb[$this->account('opening_balance_equity')]['credit'] ?? '0.00');

        // An open invoice the old books did not have is a real difference, shown as one.
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Grand Toronto'], $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/opening-balances/invoices', ['contact_id' => $customer, 'number' => 'OLD-0042', 'issue_date' => '2026-06-11',
            'currency' => 'ETB', 'amount' => '500320.00'], $this->h)->assertCreated();
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('unexplained', '500320.00')
            ->assertJsonPath('detail_balances.0.system_key', 'accounts_receivable')->assertJsonPath('detail_balances.0.debit', '500320.00');
    }

    public function test_a_voided_open_bill_no_longer_counts_and_another_companys_never_does(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '4000'], ['account_id' => $this->account('retained_earnings'), 'credit' => '1000']])->assertOk();
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Addis Packaging'], $this->h)->assertCreated()->json('id');
        $bill = $this->postJson('/api/v1/opening-balances/bills', ['contact_id' => $supplier, 'reference' => 'AP-1', 'issue_date' => '2026-06-20',
            'currency' => 'ETB', 'amount' => '3000'], $this->h)->assertCreated()->json();
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('unexplained', '0.00');

        // Another company with its own open bill on the same day: not in this company's figures, and the reverse.
        $other = $this->createUser('Other', 'other@example.test');
        $this->actingAs($other, 'sanctum');
        $otherCompany = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Other', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->json('id');
        $oh = ['X-Company-Id' => $otherCompany];
        $version = $this->getJson('/api/v1/company', $oh)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], $oh)->assertOk();
        $otherSupplier = $this->postJson('/api/v1/suppliers', ['name' => 'Their supplier'], $oh)->assertCreated()->json('id');
        $this->postJson('/api/v1/opening-balances/bills', ['contact_id' => $otherSupplier, 'reference' => 'X-9', 'issue_date' => '2026-06-20',
            'currency' => 'ETB', 'amount' => '777'], $oh)->assertCreated();
        $this->getJson('/api/v1/opening-balances', $oh)->assertJsonPath('unexplained', '-777.00')->assertJsonPath('detail_balances.0.credit', '777.00');

        $this->actingAs($this->hana(), 'sanctum');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('unexplained', '0.00')->assertJsonPath('detail_balances.0.credit', '3000.00');

        $this->postJson("/api/v1/bills/{$bill['id']}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('detail_balances', [])->assertJsonPath('unexplained', '3000.00');
    }

    public function test_the_balancing_line_says_the_open_items_are_set_against_it(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->enter([['account_id' => $this->account('bank'), 'debit' => '1000'], ['account_id' => $this->account('retained_earnings'), 'credit' => '900']])->assertOk();
        $entry = $this->owner()->table('journal_entries')->where(['company_id' => $this->company, 'source_type' => 'opening'])->sole();
        $this->assertSame(OpeningBalanceController::DIFFERENCE, $this->owner()->table('journal_lines')
            ->where(['journal_entry_id' => $entry->id, 'account_id' => $this->account('opening_balance_equity')])->value('description'));
        // Read back as the difference, not as a line of its own; entries posted before carry DIFFERENCE_BEFORE, read the same way.
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('difference', '100.00')->assertJsonPath('unexplained', '100.00')->assertJsonCount(2, 'lines');
    }

    /** @param list<array<string, string>> $lines */
    private function enter(array $lines): TestResponse
    {
        return $this->putJson('/api/v1/opening-balances', ['lines' => $lines], $this->h);
    }

    private function setConversionDate(string $date): void
    {
        $version = $this->getJson('/api/v1/company', $this->h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => $date], $this->h)->assertOk();
    }

    private function account(string $key): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => $key])->value('id');
    }

    private function code(string $accountId): string
    {
        return (string) $this->owner()->table('accounts')->where('id', $accountId)->value('code');
    }

    private function hana(): User
    {
        return User::query()->where('email', 'hana@example.test')->firstOrFail();
    }
}
