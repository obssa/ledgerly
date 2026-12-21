<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Mileage and daily allowance on expense claims (163). An owner sets a rate per kilometre and per day, each with its
 * expense account; a member claims 120 km and 2 days and is paid at those rates, untaxed, the lines keeping the rates
 * they were paid at. A kind with no rate is refused; a foreign-currency claim takes none; the claimant edits a draft
 * until it is submitted. Only an owner or admin sets the rates, and another company sees none of them. Database: T205.
 */
final class ClaimAllowanceTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $travel;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->travel = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => '6800'])->value('id');
    }

    private function setRates(array $claims, array $headers = []): \Illuminate\Testing\TestResponse
    {
        $version = $this->getJson('/api/v1/company', $headers ?: $this->h)->assertOk()->json('version');

        return $this->putJson('/api/v1/company', ['version' => $version, 'claims' => $claims], $headers ?: $this->h);
    }

    private function member(string $role): User
    {
        $user = $this->createUser('Selam Tesfaye', 'selam.' . $role . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    public function test_mileage_and_allowance_are_paid_at_the_company_rates(): void
    {
        $this->setRates(['mileage' => ['rate' => '12.5', 'account_id' => $this->c['sales']]])->assertUnprocessable()->assertJsonValidationErrors('claims.mileage.account_id');
        $this->setRates(['mileage' => ['rate' => '12.5', 'account_id' => $this->travel], 'per_diem' => ['rate' => '1500', 'account_id' => $this->travel]])->assertOk()
            ->assertJsonPath('claims.mileage.rate', '12.50')->assertJsonPath('claims.per_diem.rate', '1500.00');
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'updated', 'subject_type' => 'company'])
            ->whereNotNull('after->claims')->exists(), 'the rates are in the audit log');

        $sales = $this->member('sales');
        $this->actingAs($sales, 'sanctum');
        $this->getJson('/api/v1/expense-claims', $this->h)->assertOk()->assertJsonCount(2, 'options.kinds')
            ->assertJsonPath('options.kinds.0.kind', 'mileage')->assertJsonPath('options.kinds.0.rate', '12.50')->assertJsonPath('options.kinds.0.unit', 'km');

        $claim = $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'lines' => [
            ['kind' => 'mileage', 'description' => 'Adama and back', 'quantity' => '120'],
            ['kind' => 'per_diem', 'description' => 'Two days at the Adama branch', 'quantity' => '2'],
            ['description' => 'Fuel receipt', 'amount' => '800', 'account_id' => $this->travel],
        ]], $this->h)->assertCreated()->assertJsonPath('total', '5300.00')->assertJsonPath('can.edit', true)
            ->assertJsonPath('lines.0.quantity', '120.00')->assertJsonPath('lines.0.unit_price', '12.50')->assertJsonPath('lines.0.line_subtotal', '1500.00')
            ->assertJsonPath('lines.0.claim_kind', 'mileage')->assertJsonPath('lines.0.tax_rate_id', null)
            ->assertJsonPath('lines.1.claim_kind', 'per_diem')->assertJsonPath('lines.1.line_subtotal', '3000.00')
            ->assertJsonPath('lines.2.claim_kind', null)->json();

        // A later change of rate never changes a claim already made.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->setRates(['mileage' => ['rate' => '15', 'account_id' => $this->travel]])->assertOk();
        $this->getJson("/api/v1/expense-claims/{$claim['id']}", $this->h)->assertOk()->assertJsonPath('lines.0.unit_price', '12.50');

        // The claimant edits the draft: at the rate in force now, and the claim's history says so.
        $this->actingAs($sales, 'sanctum');
        $this->putJson("/api/v1/expense-claims/{$claim['id']}", ['issue_date' => '2026-11-12', 'lines' => [
            ['kind' => 'mileage', 'description' => 'Adama and back', 'quantity' => '100'],
        ]], $this->h)->assertOk()->assertJsonPath('total', '1500.00')->assertJsonPath('lines.0.unit_price', '15.00')->assertJsonPath('lines.0.claim_kind', 'mileage');
        $this->assertTrue($this->owner()->table('audit_log')->where(['subject_id' => $claim['id'], 'action' => 'expense_claim_edited'])->exists());

        // Once submitted it is no longer edited.
        $this->postJson("/api/v1/expense-claims/{$claim['id']}/submit", [], $this->h)->assertOk();
        $this->putJson("/api/v1/expense-claims/{$claim['id']}", ['issue_date' => '2026-11-12', 'lines' => [
            ['kind' => 'mileage', 'description' => 'More', 'quantity' => '500'],
        ]], $this->h)->assertUnprocessable();
    }

    public function test_a_kind_without_a_rate_or_in_another_currency_is_refused_and_only_owners_set_rates(): void
    {
        $sales = $this->member('sales');
        $this->actingAs($sales, 'sanctum');
        $this->getJson('/api/v1/expense-claims', $this->h)->assertOk()->assertJsonCount(0, 'options.kinds');
        $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'mileage', 'description' => 'Adama', 'quantity' => '120']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.kind');
        $this->setRates(['mileage' => ['rate' => '99', 'account_id' => $this->travel]])->assertForbidden();

        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->setRates(['mileage' => ['rate' => '12.5', 'account_id' => $this->travel]])->assertOk();
        $this->actingAs($sales, 'sanctum');
        $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'currency' => 'USD', 'lines' => [['kind' => 'mileage', 'description' => 'Adama', 'quantity' => '120']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.kind');
        $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'mileage', 'description' => 'Adama']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.quantity');
        $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'per_diem', 'description' => 'Two days', 'quantity' => '2']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.kind');   // no daily rate set
    }

    public function test_only_the_claimant_edits_and_another_company_sees_none_of_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->setRates(['mileage' => ['rate' => '12.5', 'account_id' => $this->travel]])->assertOk();
        $sales = $this->member('sales');
        $this->actingAs($sales, 'sanctum');
        $id = $this->postJson('/api/v1/expense-claims', ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'mileage', 'description' => 'Adama', 'quantity' => '120']]], $this->h)
            ->assertCreated()->json('id');

        // The owner sees it, but it is not theirs to edit.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->getJson("/api/v1/expense-claims/{$id}", $this->h)->assertOk()->assertJsonPath('can.edit', false);
        $this->putJson("/api/v1/expense-claims/{$id}", ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'mileage', 'description' => 'Adama', 'quantity' => '1']]], $this->h)->assertNotFound();

        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->putJson("/api/v1/expense-claims/{$id}", ['issue_date' => '2026-11-12', 'lines' => [['kind' => 'mileage', 'description' => 'Adama', 'quantity' => '1']]], $hb)->assertNotFound();
        $this->getJson('/api/v1/company', $hb)->assertOk()->assertJsonPath('claims.mileage.rate', null);
        $this->setRates(['mileage' => ['rate' => '1', 'account_id' => $this->travel]], $hb)->assertUnprocessable()->assertJsonValidationErrors('claims.mileage.account_id');
    }
}
