<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Accounts kept in another currency show and keep the right numbers (137):
 *   - only money-like accounts are kept in another currency (bank, wallet, cash, loan, deposit, General); a fixed asset,
 *     contra asset, prepayment or stock is refused, and one kept so from before is listed under Needs attention;
 *   - a line on a dollar account carries dollars or nothing: bills, expenses, supplier credits, requisitions and the asset
 *     register refuse dollar accounts, and postings of value only leave the dollar balance alone;
 *   - petty cash works in the box's own currency, the register's footer gives both figures at the period end, and an
 *     account is archived only when both are nil;
 *   - the birr left over at a nil foreign balance is cleared to exchange gain or loss, audited;
 *   - revaluation covers every foreign money-like account, loans and deposits too.
 */
final class ForeignAccountsTest extends TestCase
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
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    public function test_only_money_like_accounts_are_kept_in_another_currency(): void
    {
        $add = fn (array $body) => $this->postJson('/api/v1/accounts', $body, $this->h);
        foreach ([['asset', 'fixed_asset'], ['asset', 'contra_asset'], ['asset', 'prepayment'], ['liability', 'accrual']] as $n => [$type, $kind]) {
            $add(['code' => '19' . $n . '1', 'name' => "Dollar {$kind}", 'type' => $type, 'kind' => $kind, 'currency' => 'USD'])
                ->assertUnprocessable()->assertJsonValidationErrors('currency');
        }
        $this->assertSame(0, $this->owner()->table('accounts')->where('company_id', $this->c['company'])->where('name', 'like', 'Dollar %')->count());

        $loan = $add(['code' => '2510', 'name' => 'Loan from the parent company', 'type' => 'liability', 'kind' => 'loan', 'currency' => 'USD'])
            ->assertCreated()->assertJsonPath('currency', 'USD')->json('id');
        $add(['code' => '1460', 'name' => 'Rent deposit in dollars', 'type' => 'asset', 'kind' => 'deposit', 'currency' => 'USD'])->assertCreated();
        $held = $add(['code' => '1470', 'name' => 'Dollars held for the director', 'type' => 'asset', 'currency' => 'USD'])->assertCreated()->json('id');
        $created = $this->owner()->table('audit_log')->where(['subject_id' => $loan, 'action' => 'created'])->first();
        $this->assertSame('USD', json_decode((string) $created->after, true)['currency']);

        // A General dollar account does not become a prepayment; a sub-account under it is no fixed asset either.
        $this->putJson("/api/v1/accounts/{$held}", ['kind' => 'prepayment'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');
        $add(['code' => '14701', 'name' => 'Laptop bought in dollars', 'type' => 'asset', 'kind' => 'fixed_asset', 'parent_id' => $held])
            ->assertUnprocessable()->assertJsonValidationErrors('currency');
        // An empty prepayment in birr is not put in dollars; renaming a dollar loan is as before.
        $this->putJson("/api/v1/accounts/{$this->account('1400')}", ['currency' => 'USD'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');
        $this->putJson("/api/v1/accounts/{$loan}", ['name' => 'Loan from Abyssinia Holdings'], $this->h)->assertOk()->assertJsonPath('currency', 'USD');
        $this->assertNull($this->owner()->table('accounts')->where('id', $this->account('1400'))->value('currency'));
    }

    public function test_an_old_dollar_fixed_asset_is_listed_under_needs_attention_and_put_right(): void
    {
        $old = $this->oldForeignAccount($this->c['company'], '1520', 'Vehicles bought in dollars', 'asset', 'fixed_asset', 'USD');
        $item = collect($this->getJson('/api/v1/chart', $this->h)->assertOk()->json('needs_attention'))->firstWhere('id', $old);
        $this->assertNotNull($item);
        $this->assertStringContainsString('Kept in USD', $item['problem']);
        $this->assertStringContainsString('set Currency to ETB', $item['fix']);

        // With no entries it is put back in birr, audited, and leaves the list.
        $this->putJson("/api/v1/accounts/{$old}", ['currency' => 'ETB'], $this->h)->assertOk()->assertJsonPath('currency', null);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $old, 'action' => 'updated'])->count());
        $this->assertNull(collect($this->getJson('/api/v1/chart', $this->h)->json('needs_attention'))->firstWhere('id', $old));
    }

    public function test_purchases_and_the_asset_register_never_put_birr_into_a_dollar_balance(): void
    {
        $prepaid = $this->oldForeignAccount($this->c['company'], '1410', 'Prepaid in dollars', 'asset', 'prepayment', 'USD');
        $equipment = $this->oldForeignAccount($this->c['company'], '1520', 'Equipment in dollars', 'asset', 'fixed_asset', 'USD');
        $line = fn (string $account) => [['description' => 'Insurance for the roaster', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $account]];
        foreach (['ETB', 'USD'] as $currency) {
            $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-05', 'currency' => $currency, 'reference' => "R-FX-{$currency}",
                'lines' => $line($prepaid)], $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        }
        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->account('1000'), 'payment_method' => 'cash',
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => $line($equipment)], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/credits", ['issue_date' => '2026-11-06', 'notes' => 'Overcharged', 'lines' => $line($prepaid)], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson('/api/v1/purchase-requisitions', ['reason' => 'Insurance', 'currency' => 'ETB', 'lines' => $line($prepaid)], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson('/api/v1/fixed-assets', ['code' => 'FX-1', 'name' => 'Roaster', 'asset_account_id' => $equipment, 'depreciation_account_id' => $this->account('1590'),
            'expense_account_id' => $this->account('6700'), 'acquired_on' => '2026-11-05', 'cost' => '10000', 'method' => 'straight_line', 'useful_life_months' => '60'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('asset_account_id');
        // The requisition form does not offer them; its birr accounts are offered as before.
        $offered = array_column($this->getJson('/api/v1/purchase-requisitions/options', $this->h)->assertOk()->json('accounts'), 'id');
        $this->assertNotContains($prepaid, $offered);
        $this->assertContains($this->account('1400'), $offered);
        // Nothing reached the dollar balances.
        $this->assertSame(0, $this->owner()->table('journal_lines')->whereIn('account_id', [$prepaid, $equipment])->count());
    }

    public function test_a_dollar_account_shows_both_figures_at_the_period_end_and_clears_the_birr_left_over(): void
    {
        $owner = $this->lastUser;
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'Dashen USD', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        // 100 dollars bought at 150 on the 9th, all sold at 160 on the 10th: no dollars left, and 1,000.00 of birr value.
        $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-09', 'from_account_id' => $this->c['bank'], 'to_account_id' => $usd,
            'amount' => '15000', 'amount_received' => '100', 'fx_rate' => '150'], $this->h)->assertCreated();
        $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-10', 'from_account_id' => $usd, 'to_account_id' => $this->c['bank'],
            'amount' => '100', 'amount_received' => '16000', 'fx_rate' => '160'], $this->h)->assertCreated();

        // The register's footer: both figures at the period's end, not the account's balance of today beside it.
        $this->getJson("/api/v1/bank-accounts/{$usd}/register?from=2026-11-01&to=2026-11-09", $this->h)->assertOk()
            ->assertJsonPath('closing', '100.00')->assertJsonPath('closing_base', '15000.00')->assertJsonPath('currency', 'USD')->assertJsonPath('base_currency', 'ETB');
        $this->getJson("/api/v1/bank-accounts/{$usd}/register?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()
            ->assertJsonPath('closing', '0.00')->assertJsonPath('closing_base', '-1000.00')->assertJsonPath('can.revalue', true);   // offers to clear it

        // Not archived with birr left in its value; cleared to exchange gain or loss first, by whoever revalues.
        $this->putJson("/api/v1/bank-accounts/{$usd}", ['is_active' => false], $this->h)->assertUnprocessable()->assertJsonValidationErrors('is_active');
        $this->assertStringContainsString('left over', $this->putJson("/api/v1/bank-accounts/{$usd}", ['is_active' => false], $this->h)->json('errors.is_active.0'));
        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        $this->postJson("/api/v1/accounts/{$usd}/clear-remainder", ['date' => '2026-11-30'], $this->h)->assertForbidden();
        $this->actingAs($owner, 'sanctum');
        $this->postJson("/api/v1/accounts/{$this->c['bank']}/clear-remainder", ['date' => '2026-11-30'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->postJson("/api/v1/accounts/{$usd}/clear-remainder", ['date' => '2026-11-09'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');   // 100 dollars then

        $cleared = $this->postJson("/api/v1/accounts/{$usd}/clear-remainder", ['date' => '2026-11-30'], $this->h)->assertCreated()
            ->assertJsonPath('cleared', '-1000.00')->assertJsonPath('currency', 'ETB')->json();
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $cleared['entry']['id'])->get()->keyBy('account_id');
        $this->assertSame(['1000.00', '0.00'], [(string) $lines[$usd]->debit, (string) $lines[$usd]->amount_txn]);
        $fx = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'fx_gain_loss'])->value('id');
        $this->assertSame('1000.00', (string) $lines[$fx]->credit, 'a gain');
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $usd, 'action' => 'foreign_remainder_cleared'])->first();
        $this->assertSame('bank_account', $audit->subject_type);
        $this->assertSame($cleared['entry']['number'], json_decode((string) $audit->after, true)['journal_entry']);
        $this->getJson("/api/v1/bank-accounts/{$usd}/register?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()
            ->assertJsonPath('closing', '0.00')->assertJsonPath('closing_base', '0.00');
        $this->postJson("/api/v1/accounts/{$usd}/clear-remainder", ['date' => '2026-11-30'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');

        // Another company cannot clear it.
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $this->postJson("/api/v1/accounts/{$usd}/clear-remainder", ['date' => '2026-11-30'], ['X-Company-Id' => $other['company']])->assertNotFound();
        $this->actingAs($owner, 'sanctum');
        $this->putJson("/api/v1/bank-accounts/{$usd}", ['is_active' => false], $this->h)->assertOk()->assertJsonPath('is_active', false);
    }

    public function test_a_dollar_petty_cash_box_is_topped_up_in_dollars(): void
    {
        $box = $this->postJson('/api/v1/bank-accounts', ['name' => 'Dollar float', 'kind' => 'cash', 'currency' => 'USD', 'float_amount' => '50'], $this->h)
            ->assertCreated()->assertJsonPath('top_up', '50.00')->json('id');
        $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-09', 'from_account_id' => $this->c['bank'], 'to_account_id' => $box,
            'amount' => '4500', 'amount_received' => '30', 'fx_rate' => '150'], $this->h)->assertCreated();
        // 50 dollars of float, 30 held: 20 dollars to top it up (not 50 less the 4,500.00 of birr value).
        $this->getJson("/api/v1/bank-accounts/{$box}", $this->h)->assertOk()->assertJsonPath('balance', '30.00')->assertJsonPath('balance_base', '4500.00')
            ->assertJsonPath('top_up', '20.00');
    }

    public function test_revaluation_covers_a_dollar_loan_and_leaves_an_old_dollar_prepayment_at_cost(): void
    {
        $loan = $this->postJson('/api/v1/accounts', ['code' => '2510', 'name' => 'Loan from the parent company', 'type' => 'liability', 'kind' => 'loan', 'currency' => 'USD'],
            $this->h)->assertCreated()->json('id');
        $prepaid = $this->oldForeignAccount($this->c['company'], '1410', 'Prepaid in dollars', 'asset', 'prepayment', 'USD');
        $journal = fn (string $account, string $side) => $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-09', 'memo' => 'In dollars', 'currency' => 'USD', 'fx_rate' => '150',
            'lines' => [['account_id' => $this->c['bank'], $side === 'credit' ? 'debit' : 'credit' => '10'], ['account_id' => $account, $side => '10']]], $this->h)->assertCreated();
        $journal($loan, 'credit');      // 10 dollars borrowed at 150: owed 1,500.00
        $journal($prepaid, 'debit');    // an old dollar prepayment, 1,500.00

        $lines = collect($this->getJson('/api/v1/revaluations/preview?as_of=2026-11-10&rates[USD]=160', $this->h)->assertOk()->json('lines'))->keyBy('account_id');
        // At 160 the loan is owed 1,600.00: 100.00 more on the credit side, a loss.
        $this->assertSame(['-10.00', '-1500.00', '-100.00'], [$lines[$loan]['amount'], $lines[$loan]['booked'], $lines[$loan]['difference']]);
        $this->assertArrayNotHasKey($prepaid, $lines->all(), 'a prepayment stays at what it cost');
    }

    private function member(string $role): \App\Models\User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test");
        $this->owner()->table('memberships')->insert(['id' => (string) \Illuminate\Support\Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    public function test_another_company_never_changes_this_companys_dollar_accounts(): void
    {
        $held = $this->postJson('/api/v1/accounts', ['code' => '1470', 'name' => 'Dollars held', 'type' => 'asset', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');   // signed in as its owner from here
        $oh = ['X-Company-Id' => $other['company']];
        $this->putJson("/api/v1/accounts/{$held}", ['currency' => 'ETB'], $oh)->assertNotFound();
        $this->assertSame('USD', $this->owner()->table('accounts')->where('id', $held)->value('currency'));
        $this->assertNull(collect($this->getJson('/api/v1/chart', $oh)->json('data'))->firstWhere('id', $held));
    }
}
