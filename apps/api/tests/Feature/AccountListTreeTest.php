<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Every account list a form gets from the API says what each account sits under, so the form shows a sub-account
 * under its main account; a main account the list does not offer itself (here a system equity account, which never
 * keeps a revaluation surplus) comes with the list as a heading. Another company's accounts never appear in either.
 */
final class AccountListTreeTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_account_lists_carry_the_account_each_sits_under(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $add = fn (string $code, string $type, ?string $parent = null) => $this->postJson('/api/v1/accounts',
            ['code' => $code, 'name' => "Account {$code}", 'type' => $type, ...($parent ? ['parent_id' => $parent] : [])], $h)->assertCreated()->json('id');
        $services = $add('X410', 'income');
        $consulting = $add('X411', 'income', $services);
        $office = $add('X610', 'expense');
        $paper = $add('X611', 'expense', $office);
        // Under opening balance equity, a system account, from an old chart (135 adds no new sub-accounts there).
        $reserve = $this->oldSubAccount($c['company'], 'X310', 'Account X310', 'equity', null, $c['equity']);

        // What the listed account sits under ('missing' when it is not listed or says nothing; null at the top).
        $parentOf = function (array $list, string $id) {
            $row = collect($list)->firstWhere('id', $id);

            return is_array($row) && array_key_exists('parent_id', $row) ? $row['parent_id'] : 'missing';
        };

        $settings = $this->getJson('/api/v1/company', $h)->assertOk()->json('options');
        $this->assertSame($services, $parentOf($settings['income_accounts'], $consulting));
        $this->assertNull($parentOf($settings['income_accounts'], $services));
        $this->assertSame([], $settings['income_accounts_above'], 'every main account of an income account is an income account in use');

        $claims = $this->getJson('/api/v1/expense-claims', $h)->assertOk()->json('options');
        $this->assertSame($office, $parentOf($claims['accounts'], $paper));
        $this->assertSame([], $claims['accounts_above']);

        $requisition = $this->getJson('/api/v1/purchase-requisitions/options', $h)->assertOk()->json();
        $this->assertSame($office, $parentOf($requisition['accounts'], $paper));
        $this->assertIsArray($requisition['accounts_above']);

        $deposit = $this->getJson('/api/v1/bank-deposits/options', $h)->assertOk()->json();
        $this->assertSame($office, $parentOf($deposit['accounts'], $paper));
        $this->assertIsArray($deposit['accounts_above']);

        // The surplus may not be kept on a system account, but the one it sits under still heads it in the list.
        $asset = $this->getJson("/api/v1/fixed-assets/{$c['fixed_asset']}", $h)->assertOk()->json();
        $this->assertSame($c['equity'], $parentOf($asset['surplus_accounts'], $reserve));
        $this->assertNotContains($c['equity'], array_column($asset['surplus_accounts'], 'id'));
        $this->assertSame([$c['equity']], array_column($asset['surplus_accounts_above'], 'id'));

        // The other company's lists hold none of these, as accounts or as headings.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = $this->getJson("/api/v1/fixed-assets/{$b['fixed_asset']}", $hb)->assertOk()->json();
        $ids = [...array_column($theirs['surplus_accounts'], 'id'), ...array_column($theirs['surplus_accounts_above'], 'id')];
        $this->assertNotContains($reserve, $ids);
        $this->assertNotContains($c['equity'], $ids);
        $this->getJson("/api/v1/fixed-assets/{$c['fixed_asset']}", $hb)->assertNotFound();
    }
}
