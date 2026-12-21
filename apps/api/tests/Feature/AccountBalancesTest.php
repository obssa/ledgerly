<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 9: the account list a form's pickers read carries each account's balance, the same figure as the chart of
 * accounts, for owners, admins and whoever they tick by name or role (160, BalanceAccess); anyone else gets the list
 * without balances; and another company's accounts and balances never appear, nor can it tick who sees them.
 */
final class AccountBalancesTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_balances_match_the_chart_with_the_natural_sign(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $chart = collect($this->getJson('/api/v1/chart', $h)->assertOk()->json('data'))->keyBy('id');
        $list = collect($this->getJson('/api/v1/accounts', $h)->assertOk()->json('data'))->keyBy('id');

        $bank = $list[$c['bank']];
        $this->assertSame($chart[$c['bank']]['balance'], $bank['balance'], 'a bank account: its debit balance');
        $this->assertNotSame('0.00', $bank['balance'], 'the fixture received a payment into the bank');
        $this->assertSame('ETB', $bank['balance_currency']);
        $this->assertSame($chart[$c['bank']]['balance'], $bank['balance_base']);

        // Income: a credit balance, shown positive; balance_base keeps debits less credits.
        $sales = $list[$c['sales']];
        $this->assertStringStartsWith('-', $chart[$c['sales']]['balance']);
        $this->assertSame(substr($chart[$c['sales']]['balance'], 1), $sales['balance']);
        $this->assertSame($chart[$c['sales']]['balance'], $sales['balance_base']);

        // An account with nothing on it: zero, never "-0.00".
        $quiet = $list->first(fn ($a) => $a['type'] === 'liability' && ($chart[$a['id']]['balance'] ?? '0.00') === '0.00');
        $this->assertNotNull($quiet);
        $this->assertSame('0.00', $quiet['balance']);
    }

    public function test_only_owners_admins_and_whoever_they_tick_see_balances(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $owner = $this->lastUser;
        $h = ['X-Company-Id' => $c['company']];
        [$viewer] = $this->member($c['company'], 'viewer');
        [$seller, $sellerMembership] = $this->member($c['company'], 'sales');
        [$admin] = $this->member($c['company'], 'admin');

        // Owners and admins always see them.
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data.0'));
        $this->assertTrue($this->getJson('/api/v1/company', $h)->assertOk()->json('can.see_balances'));
        $this->actingAs($admin, 'sanctum');
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data.0'));

        // Anyone else, whatever their role lets them do elsewhere, does not until someone ticks them.
        foreach ([$viewer, $seller] as $who) {
            $this->actingAs($who, 'sanctum');
            $this->assertNoBalances($this->getJson('/api/v1/accounts', $h)->assertOk()->json('data'));
            $this->assertFalse($this->getJson('/api/v1/company', $h)->assertOk()->json('can.see_balances'));
        }
        $this->actingAs($viewer, 'sanctum');
        $deposit = $this->getJson('/api/v1/bank-deposits/options', $h)->assertOk();
        $this->assertArrayNotHasKey('undeposited_balance', $deposit->json());
        $this->assertArrayNotHasKey('balance', $deposit->json('bank_accounts.0'));

        // Nobody ticks themselves.
        $this->actingAs($seller, 'sanctum');
        $this->putJson("/api/v1/members/{$sellerMembership}/balances", ['sees_balances' => true], $h)->assertForbidden();

        // The owner ticks the viewer role: every viewer sees them, the salesperson still does not.
        $this->actingAs($owner, 'sanctum');
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'balance_roles' => ['viewer']], $h)->assertOk()->assertJsonPath('balance_roles', ['viewer']);
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $h)->json('version'), 'balance_roles' => ['owner']], $h)
            ->assertUnprocessable();
        $this->actingAs($viewer, 'sanctum');
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data.0'));
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/bank-deposits/options', $h)->assertOk()->json('bank_accounts.0'));
        $this->actingAs($seller, 'sanctum');
        $this->assertNoBalances($this->getJson('/api/v1/accounts', $h)->assertOk()->json('data'));

        // The owner ticks the salesperson by name: they see them; untick, and they do not. Each change is recorded.
        $this->actingAs($owner, 'sanctum');
        $this->putJson("/api/v1/members/{$sellerMembership}/balances", ['sees_balances' => true], $h)->assertOk()
            ->assertJsonPath('sees_balances', true)->assertJsonPath('balances', 'person');
        $this->actingAs($seller, 'sanctum');
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data.0'));
        $this->actingAs($owner, 'sanctum');
        $this->putJson("/api/v1/members/{$sellerMembership}/balances", ['sees_balances' => false], $h)->assertOk()->assertJsonPath('balances', 'none');
        $this->actingAs($seller, 'sanctum');
        $this->assertNoBalances($this->getJson('/api/v1/accounts', $h)->assertOk()->json('data'));
        $this->assertSame(2, $this->owner()->table('audit_log')->where(['subject_id' => $sellerMembership, 'action' => 'member_balance_access_changed'])->count());

        // The team list says who sees them and why; an owner or admin is never ticked (they always see them).
        $this->actingAs($owner, 'sanctum');
        $team = collect($this->getJson('/api/v1/members', $h)->assertOk()->json('data'))->keyBy(fn ($m) => $m['user']['id']);
        $this->assertSame('always', $team[$owner->getKey()]['balances']);
        $this->assertSame('role', $team[$viewer->getKey()]['balances']);
        $this->assertSame('none', $team[$seller->getKey()]['balances']);
        $ownerMembership = $team[$owner->getKey()]['id'];
        $this->putJson("/api/v1/members/{$ownerMembership}/balances", ['sees_balances' => true], $h)->assertUnprocessable();
    }

    public function test_another_company_cannot_tick_who_sees_balances_here(): void
    {
        $a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        [, $sellerA] = $this->member($a['company'], 'sales');
        $b = $this->companyWithRecords('b@example.test', 'Bole Traders');

        $this->putJson("/api/v1/members/{$sellerA}/balances", ['sees_balances' => true], ['X-Company-Id' => $b['company']])->assertNotFound();
        $this->assertFalse((bool) $this->owner()->table('memberships')->where('id', $sellerA)->value('sees_balances'));
    }

    public function test_another_company_sees_only_its_own_accounts_and_balances(): void
    {
        $a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('b@example.test', 'Bole Traders');
        $hb = ['X-Company-Id' => $b['company']];

        $idsB = collect($this->getJson('/api/v1/accounts', $hb)->assertOk()->json('data'))->pluck('id');
        $this->assertNotContains($a['bank'], $idsB);
        $this->assertContains($b['bank'], $idsB);

        // A's user is not a member of B: B's list is refused, whatever the header says.
        $this->actingAs($userA, 'sanctum');
        $this->assertContains($this->getJson('/api/v1/accounts', $hb)->status(), [403, 404]);
        $idsA = collect($this->getJson('/api/v1/accounts', ['X-Company-Id' => $a['company']])->assertOk()->json('data'))->pluck('id');
        $this->assertNotContains($b['bank'], $idsA);
    }

    /** @return array{0: User, 1: string} the person and their membership */
    private function member(string $company, string $role): array
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $id = (string) Str::uuid();
        $this->owner()->table('memberships')->insert(['id' => $id, 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return [$user, $id];
    }

    /** @param list<array<string, mixed>> $rows */
    private function assertNoBalances(array $rows): void
    {
        $this->assertNotEmpty($rows);
        foreach ($rows as $row) {
            $this->assertArrayNotHasKey('balance', $row);
            $this->assertArrayNotHasKey('balance_base', $row);
        }
    }
}
