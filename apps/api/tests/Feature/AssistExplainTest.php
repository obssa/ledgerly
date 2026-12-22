<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * "Why did this change?" on a profit and loss row (step 7 of the assistant): the customers and suppliers behind an
 * account's change between two periods, and the largest entries in it, from the general ledger's own lines, so the
 * figures add up to the report's. Read only, reports.view, switched off with the assistant, the company's own only.
 */
final class AssistExplainTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/explain';

    private const DECEMBER = ['from' => '2026-12-01', 'to' => '2026-12-31', 'compare_from' => '2026-11-01', 'compare_to' => '2026-11-30'];

    private string $company;

    /** @var array<string, string> */
    private array $h;

    private ?User $first = null;

    protected function setUp(): void
    {
        parent::setUp();
        [, $this->company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
    }

    public function test_the_change_is_split_by_supplier_and_its_largest_entries_listed(): void
    {
        $total = $this->supplier('TotalEnergies Bole');
        $noc = $this->supplier('NOC Ethiopia');
        $oilibya = $this->supplier('OiLibya');
        $this->bill($total, '2026-11-05', '1000');
        $this->bill($noc, '2026-11-12', '500');
        $big = $this->bill($total, '2026-12-03', '3000');
        $this->bill($noc, '2026-12-09', '400');
        $this->bill($oilibya, '2026-12-15', '200');
        $before = $this->written();

        $got = $this->ask(['account_code' => '6100', ...self::DECEMBER])->json('data');
        $this->assertSame(['6100', 'expense'], [$got['account']['code'], $got['account']['type']]);
        $this->assertSame(['3600.00', '1500.00', '2100.00'], [$got['current'], $got['previous'], $got['change']]);
        $this->assertSame([[$total, 'TotalEnergies Bole', '3000.00', '1000.00', '2000.00'], [$oilibya, 'OiLibya', '200.00', '0.00', '200.00'], [$noc, 'NOC Ethiopia', '400.00', '500.00', '-100.00']],
            array_map(fn (array $c) => [$c['id'], $c['name'], $c['current'], $c['previous'], $c['change']], $got['contacts']));
        $this->assertNull($got['others']);
        // The parts add up to the row: what the profit and loss shows for the account.
        $this->assertSame($got['change'], number_format(array_sum(array_map(fn ($c) => (float) $c['change'], $got['contacts'])), 2, '.', ''));
        $pnl = $this->getJson('/api/v1/reports/profit-and-loss?' . http_build_query(['from' => '2026-12-01', 'to' => '2026-12-31', 'compare_from' => '2026-11-01', 'compare_to' => '2026-11-30']), $this->h)->assertOk();
        $row = collect($pnl->json('sections.expenses'))->firstWhere('code', '6100');
        $this->assertSame([$row['current'], $row['previous']], [$got['current'], $got['previous']]);

        $this->assertSame(['3000.00', '400.00', '200.00'], array_column($got['entries'], 'amount'));
        $this->assertSame(['2026-12-03', 'TotalEnergies Bole', 'bill', $big], [$got['entries'][0]['date'], $got['entries'][0]['contact'], $got['entries'][0]['source']['type'], $got['entries'][0]['source']['id']]);

        // With nothing compared: the largest first, no change.
        $alone = $this->ask(['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31'])->json('data');
        $this->assertSame([null, null], [$alone['previous'], $alone['change']]);
        $this->assertSame(['3000.00', '400.00', '200.00'], array_column($alone['contacts'], 'current'));

        // It only read.
        $this->assertSame($before, $this->written());
    }

    public function test_more_than_five_suppliers_are_added_up_as_the_rest(): void
    {
        foreach (range(1, 7) as $n) {
            $this->bill($this->supplier("Supplier {$n}"), '2026-12-0' . $n, (string) ($n * 100));
        }
        $got = $this->ask(['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31'])->json('data');
        $this->assertSame(['700.00', '600.00', '500.00', '400.00', '300.00'], array_column($got['contacts'], 'current'));
        $this->assertSame(['count' => 2, 'current' => '300.00', 'previous' => null, 'change' => null], $got['others']);
        $this->assertCount(5, $got['entries']);
    }

    public function test_what_is_asked_is_checked(): void
    {
        foreach ([
            [['from' => '2026-12-01', 'to' => '2026-12-31'], 'account_code'],
            [['account_code' => '6100', 'to' => '2026-12-31'], 'from'],
            [['account_code' => '6100', 'from' => '2026-12-31', 'to' => '2026-12-01'], 'to'],
            [['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31', 'compare_from' => '2026-11-01'], 'compare_to'],
            [['account_code' => '6100', 'from' => '2010-01-01', 'to' => '2026-12-31'], 'to'],
            [['account_code' => "6100' OR 1=1", 'from' => '2026-12-01', 'to' => '2026-12-31'], 'account_code'],
            [['account_code' => '9999', 'from' => '2026-12-01', 'to' => '2026-12-31'], 'account_code'],
            [['account_code' => '1000', 'from' => '2026-12-01', 'to' => '2026-12-31'], 'account_code'],
            [['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31', 'location_id' => (string) Str::uuid()], 'location_id'],
            [['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31', 'source' => 'anything'], 'source'],
        ] as [$query, $field]) {
            $this->getJson(self::ROUTE . '?' . http_build_query($query), $this->h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
    }

    public function test_only_with_reports_view_and_while_switched_on(): void
    {
        $q = ['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31'];
        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->ask($q);
        $this->actingAs($this->member('custom'), 'sanctum');
        $this->getJson(self::ROUTE . '?' . http_build_query($q), $this->h)->assertForbidden();

        $this->actingAs($this->first, 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->getJson(self::ROUTE . '?' . http_build_query($q), $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => true]], $this->h)->assertOk();
        config(['assistant.enabled' => false]);
        $this->getJson(self::ROUTE . '?' . http_build_query($q), $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        config(['assistant.enabled' => true]);
        $this->ask($q);
    }

    public function test_another_companys_lines_are_never_read(): void
    {
        $this->bill($this->supplier('TotalEnergies Bole'), '2026-12-03', '3000');
        $location = (string) $this->postJson('/api/v1/dimensions', ['kind' => 'location', 'code' => 'BL', 'name' => 'Bole'], $this->h)->assertCreated()->json('id');
        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $q = ['account_code' => '6100', 'from' => '2026-12-01', 'to' => '2026-12-31'];

        $this->getJson(self::ROUTE . '?' . http_build_query($q), $this->h)->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $theirs = $this->getJson(self::ROUTE . '?' . http_build_query($q), $hb)->assertOk()->json('data');
        $this->assertSame(['0.00', [], []], [$theirs['current'], $theirs['contacts'], $theirs['entries']]);
        $this->getJson(self::ROUTE . '?' . http_build_query([...$q, 'location_id' => $location]), $hb)->assertUnprocessable()->assertJsonValidationErrors('location_id');
    }

    // ---- fixtures ----

    private function ask(array $q): TestResponse
    {
        return $this->getJson(self::ROUTE . '?' . http_build_query($q), $this->h)->assertOk();
    }

    private function supplier(string $name): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    /** A posted bill of one line on 6100. */
    private function bill(string $supplier, string $date, string $amount): string
    {
        $id = (string) $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'reference' => 'R-' . Str::random(8),
            'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account('6100')]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'code' => $code])->value('id');
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['documents', 'journal_entries', 'journal_lines', 'audit_log', 'assist_events'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $this->first ??= $user;
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
