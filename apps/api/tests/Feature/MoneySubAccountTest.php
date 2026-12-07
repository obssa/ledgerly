<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A sub-account of a bank, wallet or cash account is one of its kind (133, 134): added from the chart, it is listed with
 * the banks and can be deposited into; an account with no kind follows the bank with its entries, one of another kind
 * with entries is not turned into one; a bank account never sits under an ordinary account; another company's bank
 * account is never a parent.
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

        // With entries, an account of another kind keeps it (026), so it stays out from under the bank.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Rent paid ahead', 'lines' => [
            ['account_id' => $plain, 'debit' => '300'], ['account_id' => $this->c['bank'], 'credit' => '300']]], $this->h)->assertCreated();
        $this->putJson("/api/v1/accounts/{$plain}", ['parent_id' => $this->c['bank']], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertSame('prepayment', $this->owner()->table('accounts')->where('id', $plain)->value('subtype'));
    }

    public function test_an_account_with_no_kind_moves_under_the_bank_with_its_entries_and_is_a_bank_account(): void
    {
        $general = $this->postJson('/api/v1/accounts', ['code' => '11001', 'name' => 'CBE 1000123456789', 'type' => 'asset'], $this->h)
            ->assertCreated()->assertJsonPath('kind', null)->assertJsonPath('is_money', false)->json('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Moved to the second account', 'lines' => [
            ['account_id' => $general, 'debit' => '2500'], ['account_id' => $this->c['bank'], 'credit' => '2500']]], $this->h)->assertCreated();
        $this->assertFalse(collect($this->getJson('/api/v1/bank-accounts', $this->h)->assertOk()->json('data'))->contains('id', $general));

        $this->putJson("/api/v1/accounts/{$general}", ['parent_id' => $this->c['bank'], 'kind' => null], $this->h)
            ->assertOk()->assertJsonPath('kind', 'bank')->assertJsonPath('is_money', true)->assertJsonPath('parent_id', $this->c['bank'])
            ->assertJsonPath('has_entries', true)->assertJsonPath('balance', '2500.00');
        $changed = $this->owner()->table('audit_log')->where(['subject_id' => $general, 'action' => 'updated'])->first();
        $before = json_decode((string) $changed->before, true);
        $this->assertTrue(array_key_exists('kind', $before) && $before['kind'] === null);
        $this->assertSame(['bank', $this->c['bank']], [json_decode((string) $changed->after, true)['kind'], json_decode((string) $changed->after, true)['parent_id']]);
        $this->assertSame($this->c['user'], $changed->user_id);

        // Listed with the banks, and money can be deposited into it.
        $banks = collect($this->getJson('/api/v1/bank-accounts', $this->h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame($this->c['bank'], $banks[$general]['parent_id'] ?? null);
        $deposit = collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('bank_accounts'))->keyBy('id');
        $this->assertSame(['bank', $this->c['bank']], [$deposit[$general]['kind'] ?? null, $deposit[$general]['parent_id'] ?? null]);

        // It is a bank account from now on: no going back to no kind, or to another one.
        $this->putJson("/api/v1/accounts/{$general}", ['kind' => null], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->putJson("/api/v1/accounts/{$general}", ['kind' => 'prepayment'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->assertSame('bank', $this->owner()->table('accounts')->where('id', $general)->value('subtype'));

        // Still refused: an account with sub-accounts of its own, and one kept in another currency than the bank.
        $group = $this->postJson('/api/v1/accounts', ['code' => '11002', 'name' => 'Other balances', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/accounts', ['code' => '11003', 'name' => 'Staff advances', 'type' => 'asset', 'parent_id' => $group], $this->h)->assertCreated();
        $this->putJson("/api/v1/accounts/{$group}", ['parent_id' => $this->c['bank']], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $dollars = $this->postJson('/api/v1/accounts', ['code' => '11004', 'name' => 'Dollars held', 'type' => 'asset', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$dollars}", ['parent_id' => $this->c['bank']], $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');
        $this->assertSame([null, null], [$this->owner()->table('accounts')->where('id', $group)->value('subtype'), $this->owner()->table('accounts')->where('id', $dollars)->value('subtype')]);
    }

    public function test_another_company_never_puts_an_account_under_this_bank(): void
    {
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $this->postJson('/api/v1/accounts', ['code' => '1109', 'name' => 'Under A', 'type' => 'asset', 'parent_id' => $this->c['bank']], ['X-Company-Id' => $other['company']])
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertFalse(collect($this->getJson('/api/v1/bank-accounts', ['X-Company-Id' => $other['company']])->assertOk()->json('data'))->contains('id', $this->c['bank']));

        // Nor moves one of its own there, entries or not; and it never reaches an account of this company.
        $oh = ['X-Company-Id' => $other['company']];
        $theirs = $this->postJson('/api/v1/accounts', ['code' => '11001', 'name' => 'Their second account', 'type' => 'asset'], $oh)->assertCreated()->json('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Moved across', 'lines' => [
            ['account_id' => $theirs, 'debit' => '100'], ['account_id' => $other['bank'], 'credit' => '100']]], $oh)->assertCreated();
        $this->putJson("/api/v1/accounts/{$theirs}", ['parent_id' => $this->c['bank']], $oh)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertNull($this->owner()->table('accounts')->where('id', $theirs)->value('subtype'));
        $this->putJson("/api/v1/accounts/{$theirs}", ['parent_id' => $other['bank']], $oh)->assertOk()->assertJsonPath('kind', 'bank');
        $this->assertSame($other['company'], $this->owner()->table('accounts')->where('id', $theirs)->value('company_id'));
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $theirs])->count());
    }
}
