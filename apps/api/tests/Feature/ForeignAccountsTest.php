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
