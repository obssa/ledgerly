<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Banking\BankLikeName;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * One way to open a bank, wallet or cash account, and help when one was opened as an ordinary account (136):
 *   - Banking gives a sub-account the code beside its main account's (1100: 11001, 11002), keeps the ranges at the top,
 *     and shows the codes before saving; Undeposited funds is never a main account;
 *   - "This is a bank, wallet or cash account" makes a General asset a money account with its history (banking.manage,
 *     audited), at the top or under an account of that kind, and nothing else;
 *   - an account added in the chart under a bank asks Banking's permission and is recorded as Banking records one;
 *   - the chart offers the country's bank names, and its import reports rows that look like bank accounts;
 *   - the bank-accounts import reads a "Sub-account of" column.
 */
final class OneDoorBankingTest extends TestCase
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

    public function test_banking_gives_a_sub_account_the_code_beside_its_main_account_and_shows_codes_before_saving(): void
    {
        $list = $this->getJson('/api/v1/bank-accounts', $this->h)->assertOk();
        $this->assertSame(['bank' => '1101', 'mobile_money' => '1151', 'cash' => '1001'], $list->json('next_codes'));
        $byId = collect($list->json('data'))->keyBy('id');
        $this->assertSame('11001', $byId[$this->c['bank']]['next_sub_code'] ?? null);
        // Undeposited funds is listed with the money, never as a main account: no sub-account code, and refused as one.
        $undeposited = collect($list->json('data'))->firstWhere('kind', 'undeposited_funds');
        $this->assertNotNull($undeposited);
        $this->assertArrayNotHasKey('next_sub_code', $undeposited);
        $this->postJson('/api/v1/bank-accounts', ['name' => 'Till', 'kind' => 'cash', 'parent_id' => $undeposited['id']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');

        $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE savings', 'kind' => 'bank', 'parent_id' => $this->c['bank']], $this->h)
            ->assertCreated()->assertJsonPath('code', '11001')->assertJsonPath('parent_id', $this->c['bank']);
        $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE fixed deposit', 'kind' => 'bank', 'parent_id' => $this->c['bank']], $this->h)
            ->assertCreated()->assertJsonPath('code', '11002');
        // At the top of the chart the range stays.
        $this->postJson('/api/v1/bank-accounts', ['name' => 'Awash current account', 'kind' => 'bank'], $this->h)->assertCreated()->assertJsonPath('code', '1101');
        $after = $this->getJson('/api/v1/bank-accounts', $this->h)->assertOk();
        $this->assertSame('1102', $after->json('next_codes.bank'));
        $this->assertSame('11003', collect($after->json('data'))->firstWhere('id', $this->c['bank'])['next_sub_code'] ?? null);
    }

    public function test_a_general_asset_with_entries_becomes_a_bank_account_with_its_history(): void
    {
        $general = $this->postJson('/api/v1/accounts', ['code' => '1190', 'name' => 'CBE Bole current account', 'type' => 'asset'], $this->h)
            ->assertCreated()->assertJsonPath('kind', null)->json('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Money moved to Bole', 'lines' => [
            ['account_id' => $general, 'debit' => '2500'], ['account_id' => $this->c['bank'], 'credit' => '2500']]], $this->h)->assertCreated();
        $this->assertFalse(collect($this->getJson('/api/v1/bank-accounts', $this->h)->json('data'))->contains('id', $general));

        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'bank'], $this->h)
            ->assertOk()->assertJsonPath('kind', 'bank')->assertJsonPath('code', '1190')->assertJsonPath('parent_id', null)->assertJsonPath('balance', '2500.00');
        $this->assertSame('bank', $this->owner()->table('accounts')->where('id', $general)->value('subtype'));
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $general, 'action' => 'made_money_account'])->first();
        $this->assertNotNull($audit);
        $this->assertSame(['bank_account', $this->c['user']], [$audit->subject_type, $audit->user_id]);
        $this->assertSame('bank', json_decode((string) $audit->after, true)['kind']);

        // Listed with the banks, offered for deposits, and its register holds the entry made before.
        $this->assertTrue(collect($this->getJson('/api/v1/bank-accounts', $this->h)->json('data'))->contains('id', $general));
        $this->assertTrue(collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('bank_accounts'))->contains('id', $general));
        $this->getJson("/api/v1/bank-accounts/{$general}/register?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()->assertJsonPath('closing', '2500.00');
        // It takes bank details under Banking afterwards.
        $this->putJson("/api/v1/bank-accounts/{$general}", ['bank_details' => ['bank_name' => 'Commercial Bank of Ethiopia', 'account_number' => '1000123456789']], $this->h)
            ->assertOk()->assertJsonPath('bank_details.bank_name', 'Commercial Bank of Ethiopia');

        // Done once: a bank account is not made one again, and does not go back.
        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'cash'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->putJson("/api/v1/accounts/{$general}", ['kind' => null], $this->h)->assertUnprocessable();
        $this->assertSame('bank', $this->owner()->table('accounts')->where('id', $general)->value('subtype'));
    }

    public function test_it_goes_under_a_main_account_of_its_kind_with_its_general_sub_accounts_following(): void
    {
        $group = $this->postJson('/api/v1/accounts', ['code' => '1195', 'name' => 'Dashen accounts', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        $sub = $this->postJson('/api/v1/accounts', ['code' => '11951', 'name' => 'Dashen savings', 'type' => 'asset', 'parent_id' => $group], $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Saved', 'lines' => [
            ['account_id' => $sub, 'debit' => '400'], ['account_id' => $this->c['bank'], 'credit' => '400']]], $this->h)->assertCreated();

        // Only a main account of the kind chosen, never another kind or one below it.
        $wallet = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => '1150'])->value('id');
        $this->postJson("/api/v1/accounts/{$group}/make-money-account", ['kind' => 'bank', 'parent_id' => $wallet], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->postJson("/api/v1/accounts/{$group}/make-money-account", ['kind' => 'bank', 'parent_id' => $sub], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');

        $this->postJson("/api/v1/accounts/{$group}/make-money-account", ['kind' => 'bank', 'parent_id' => $this->c['bank']], $this->h)
            ->assertOk()->assertJsonPath('kind', 'bank')->assertJsonPath('parent_id', $this->c['bank']);
        $this->assertSame('bank', $this->owner()->table('accounts')->where('id', $sub)->value('subtype'));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $sub, 'action' => 'updated'])->where('after->kind', 'bank')->count());
    }

    public function test_only_a_general_asset_becomes_one(): void
    {
        $prepaid = $this->postJson('/api/v1/accounts', ['code' => '1196', 'name' => 'Prepaid rent', 'type' => 'asset', 'kind' => 'prepayment'], $this->h)->assertCreated()->json('id');
        $owed = $this->postJson('/api/v1/accounts', ['code' => '2196', 'name' => 'Bank overdraft', 'type' => 'liability'], $this->h)->assertCreated()->json('id');
        $receivable = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'accounts_receivable'])->value('id');
        foreach ([$prepaid, $owed, $receivable] as $id) {
            $this->postJson("/api/v1/accounts/{$id}/make-money-account", ['kind' => 'bank'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        }
        $general = $this->postJson('/api/v1/accounts', ['code' => '1197', 'name' => 'Abyssinia savings', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'savings'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        // A sub-account is kept in its main account's currency.
        $dollars = $this->postJson('/api/v1/accounts', ['code' => '1198', 'name' => 'Dollars at CBE', 'type' => 'asset', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/accounts/{$dollars}/make-money-account", ['kind' => 'bank', 'parent_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->postJson("/api/v1/accounts/{$dollars}/make-money-account", ['kind' => 'bank'], $this->h)->assertOk()->assertJsonPath('currency', 'USD');
        $this->assertSame([null, 'prepayment', null], [
            $this->owner()->table('accounts')->where('id', $general)->value('subtype'),
            $this->owner()->table('accounts')->where('id', $prepaid)->value('subtype'),
            $this->owner()->table('accounts')->where('id', $owed)->value('subtype'),
        ]);
    }

    public function test_making_one_and_adding_one_under_a_bank_from_the_chart_ask_bankings_permission(): void
    {
        $owner = $this->lastUser;
        $general = $this->postJson('/api/v1/accounts', ['code' => '1199', 'name' => 'Wegagen account', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        // An accountant of the chart only (a custom role): plain accounts yes; bank accounts no.
        $user = $this->createUser('Chart keeper', 'chart@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(),
            'role' => 'custom', 'permissions' => json_encode(['company.view', 'accounting.*'])]);
        $this->actingAs($user, 'sanctum');
        $this->getJson('/api/v1/chart', $this->h)->assertOk()->assertJsonPath('can.manage', true)->assertJsonPath('can.banking', false);
        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'bank'], $this->h)->assertForbidden();
        $this->postJson('/api/v1/accounts', ['code' => '11009', 'name' => 'Savings', 'type' => 'asset', 'parent_id' => $this->c['bank']], $this->h)->assertForbidden();
        $this->putJson("/api/v1/accounts/{$general}", ['parent_id' => $this->c['bank']], $this->h)->assertForbidden();
        $this->postJson('/api/v1/accounts', ['code' => '6199', 'name' => 'Courier', 'type' => 'expense'], $this->h)->assertCreated();
        $this->assertNull($this->owner()->table('accounts')->where('id', $general)->value('subtype'));

        // A viewer neither.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->actingAs($viewer, 'sanctum');
        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'bank'], $this->h)->assertForbidden();

        // The owner adds one in the chart under the bank: recorded as Banking records a bank account.
        $this->actingAs($owner, 'sanctum');
        $savings = $this->postJson('/api/v1/accounts', ['code' => '11009', 'name' => 'Savings', 'type' => 'asset', 'parent_id' => $this->c['bank']], $this->h)
            ->assertCreated()->assertJsonPath('kind', 'bank')->json('id');
        $created = $this->owner()->table('audit_log')->where(['subject_id' => $savings, 'action' => 'created'])->first();
        $this->assertSame('bank_account', $created->subject_type);
        $this->assertSame('1100 Bank account', json_decode((string) $created->after, true)['sub_account_of']);
    }

    public function test_another_company_never_makes_or_places_this_companys_accounts(): void
    {
        $general = $this->postJson('/api/v1/accounts', ['code' => '1191', 'name' => 'Zemen current account', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/bank-accounts', ['name' => 'Only in Abyssinia Coffee', 'kind' => 'bank'], $this->h)->assertCreated();
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');   // signed in as its owner from here
        $oh = ['X-Company-Id' => $other['company']];
        $this->postJson("/api/v1/accounts/{$general}/make-money-account", ['kind' => 'bank'], $oh)->assertNotFound();
        $theirs = $this->postJson('/api/v1/accounts', ['code' => '1191', 'name' => 'Their account', 'type' => 'asset'], $oh)->assertCreated()->json('id');
        $this->postJson("/api/v1/accounts/{$theirs}/make-money-account", ['kind' => 'bank', 'parent_id' => $this->c['bank']], $oh)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertNull($this->owner()->table('accounts')->where('id', $general)->value('subtype'));
        $this->assertNull($this->owner()->table('accounts')->where('id', $theirs)->value('subtype'));
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $other['company'], 'subject_id' => $general])->count());
        // The bank-accounts import of the other company does not find this company's bank account as a main account.
        $this->postJson('/api/v1/imports/bank-accounts', ['csv' => "Name,Kind,Sub-account of\nPlanted,bank,Only in Abyssinia Coffee\n"], $oh)
            ->assertOk()->assertJsonPath('added', 0)->assertJsonPath('errors.0.row', 2);
        $this->assertSame(0, $this->owner()->table('accounts')->where('name', 'Planted')->count());
    }

    public function test_the_chart_names_the_countrys_banks_and_its_import_reports_rows_that_look_like_bank_accounts(): void
    {
        $chart = $this->getJson('/api/v1/chart', $this->h)->assertOk()->assertJsonPath('can.banking', true);
        $this->assertContains('telebirr', $chart->json('bank_names'));

        $result = $this->postJson('/api/v1/imports/accounts', ['csv' => "Code,Name,Type,Kind\n1191,CBE Bole current account,Asset,\n1192,Office furniture,Asset,\n"
            . "1193,1000 1234 5678,Asset,\n1194,Staff advances,Asset,\n6195,Bank charges,Expense,\n"], $this->h)->assertCreated();
        $this->assertSame([2, 4], collect($result->json('looks_like_bank'))->pluck('row')->all());
        $this->assertStringContainsString('Banking and cash', $result->json('looks_like_bank.0.reason'));
        $this->assertSame(5, $result->json('added'));   // reported, not refused
    }

    public function test_the_bank_accounts_import_reads_sub_account_of(): void
    {
        $csv = "Name,Kind,Bank,Sub-account of\nAwash current account,bank,Awash,\nAwash savings,bank,Awash,Awash current account\n"
            . "CBE savings,bank,CBE,1100\nLost savings,bank,,Nowhere bank\n";
        $check = $this->postJson('/api/v1/imports/bank-accounts', ['csv' => $csv, 'check' => true], $this->h)->assertOk();
        $this->assertSame([5], collect($check->json('errors'))->pluck('row')->all());
        $this->assertStringContainsString('Sub-account of', $check->json('errors.0.messages.0'));

        $this->postJson('/api/v1/imports/bank-accounts', ['csv' => str_replace("Lost savings,bank,,Nowhere bank\n", '', $csv)], $this->h)
            ->assertCreated()->assertJsonPath('added', 3);
        $accounts = $this->owner()->table('accounts')->where('company_id', $this->c['company'])->whereIn('name', ['Awash current account', 'Awash savings', 'CBE savings'])
            ->get(['id', 'name', 'code', 'parent_id', 'subtype'])->keyBy('name');
        $this->assertSame([$accounts['Awash current account']->id, $accounts['Awash current account']->code . '1', 'bank'],
            [$accounts['Awash savings']->parent_id, $accounts['Awash savings']->code, $accounts['Awash savings']->subtype]);
        $this->assertSame([$this->c['bank'], '11001'], [$accounts['CBE savings']->parent_id, $accounts['CBE savings']->code]);
    }

    public function test_a_bank_like_name(): void
    {
        $names = ['Commercial Bank of Ethiopia', 'CBE', 'telebirr', 'Awash'];
        foreach (['CBE Bole current account', 'Awash', 'Telebirr wallet', 'Savings', 'Petty cash', 'Acc 1000 1234 5678', 'Bank accounts', 'Current account'] as $yes) {
            $this->assertTrue(BankLikeName::looks($yes, $names), $yes);
        }
        foreach (['Office furniture', 'Staff advances', 'Rent deposit', 'Awashed goods', 'Invoice 123', 'Bankruptcy reserve', ''] as $no) {
            $this->assertFalse(BankLikeName::looks($no, $names), $no);
        }
    }
}
