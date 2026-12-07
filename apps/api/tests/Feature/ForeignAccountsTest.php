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
