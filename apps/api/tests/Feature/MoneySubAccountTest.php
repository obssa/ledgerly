<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A sub-account of a bank, wallet or cash account is one of its kind (133): added from the chart, it is listed with the
 * banks and can be deposited into; an account with entries is not turned into one; a bank account never sits under an
 * ordinary account; another company's bank account is never a parent.
 */
final class MoneySubAccountTest extends TestCase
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

    public function test_a_sub_account_added_under_the_bank_is_a_bank_account_listed_with_the_banks(): void
    {
        $savings = $this->postJson('/api/v1/accounts', ['code' => '1105', 'name' => 'Savings', 'type' => 'asset', 'parent_id' => $this->c['bank']], $this->h)
            ->assertCreated()->assertJsonPath('kind', 'bank')->assertJsonPath('is_money', true)->json('id');
        $this->assertSame('bank', $this->owner()->table('audit_log')->where(['subject_id' => $savings, 'action' => 'created'])->value('after->kind'));

        $banks = collect($this->getJson('/api/v1/bank-accounts', $this->h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame($this->c['bank'], $banks[$savings]['parent_id'] ?? null);
        $deposit = collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('bank_accounts'))->keyBy('id');
        $this->assertSame(['bank', $this->c['bank']], [$deposit[$savings]['kind'] ?? null, $deposit[$savings]['parent_id'] ?? null]);

        // Another kind under a bank account is refused, as an ordinary account is.
        $this->postJson('/api/v1/accounts', ['code' => '1106', 'name' => 'Prepaid', 'type' => 'asset', 'kind' => 'prepayment', 'parent_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->putJson("/api/v1/accounts/{$savings}", ['kind' => 'prepayment'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
    }

    public function test_an_account_moves_under_the_bank_only_while_it_has_no_entries(): void
    {
        $empty = $this->postJson('/api/v1/accounts', ['code' => '1107', 'name' => 'Fixed deposit', 'type' => 'asset', 'kind' => 'deposit'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$empty}", ['parent_id' => $this->c['bank'], 'kind' => 'deposit'], $this->h)
            ->assertOk()->assertJsonPath('kind', 'bank')->assertJsonPath('parent_id', $this->c['bank']);
        $changed = $this->owner()->table('audit_log')->where(['subject_id' => $empty, 'action' => 'updated'])->first();
        $this->assertSame(['deposit', 'bank'], [json_decode((string) $changed->before, true)['kind'], json_decode((string) $changed->after, true)['kind']]);
        // A bank account goes to the top of the chart or under a bank account, never under an ordinary one.
        $plain = $this->postJson('/api/v1/accounts', ['code' => '1108', 'name' => 'Prepaid rent', 'type' => 'asset', 'kind' => 'prepayment'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$empty}", ['parent_id' => $plain], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->putJson("/api/v1/accounts/{$empty}", ['parent_id' => null], $this->h)->assertOk()->assertJsonPath('kind', 'bank');

        // With entries, an ordinary account keeps its kind, so it stays out from under the bank.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Rent paid ahead', 'lines' => [
            ['account_id' => $plain, 'debit' => '300'], ['account_id' => $this->c['bank'], 'credit' => '300']]], $this->h)->assertCreated();
        $this->putJson("/api/v1/accounts/{$plain}", ['parent_id' => $this->c['bank']], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertSame('prepayment', $this->owner()->table('accounts')->where('id', $plain)->value('subtype'));
    }

    public function test_another_company_never_puts_an_account_under_this_bank(): void
    {
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $this->postJson('/api/v1/accounts', ['code' => '1109', 'name' => 'Under A', 'type' => 'asset', 'parent_id' => $this->c['bank']], ['X-Company-Id' => $other['company']])
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertFalse(collect($this->getJson('/api/v1/bank-accounts', ['X-Company-Id' => $other['company']])->assertOk()->json('data'))->contains('id', $this->c['bank']));
    }
}
