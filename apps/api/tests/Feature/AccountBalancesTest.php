<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 9: the account list a form's pickers read carries each account's balance for a member who may see the books
 * or the bank, the same figure as the chart of accounts; a member who may not gets the list without balances; and
 * another company's accounts and balances never appear.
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

    public function test_a_role_that_may_not_see_the_books_gets_no_balances(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $seller = $this->member($c['company'], 'sales');
        $this->actingAs($seller, 'sanctum');
        $rows = $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data');
        $this->assertNotEmpty($rows);
        foreach ($rows as $row) {
            $this->assertArrayNotHasKey('balance', $row);
            $this->assertArrayNotHasKey('balance_base', $row);
        }

        // A viewer may see the books: balances are there.
        $this->actingAs($this->member($c['company'], 'viewer'), 'sanctum');
        $this->assertArrayHasKey('balance', $this->getJson('/api/v1/accounts', $h)->assertOk()->json('data.0'));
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

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
