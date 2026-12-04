<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A company's tax rates (Tax › Tax rates): every role reads them, those with tax.manage add one (a new version of a
 * code from another day), each addition is in the audit log, and a company sees only its own.
 */
final class TaxRateTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const TOT = ['code' => 'TOT2', 'name' => 'Turnover tax 2%', 'kind' => 'tot', 'rate' => '0.02', 'effective_from' => '2026-07-08'];

    public function test_a_rate_is_added_once_per_day_and_kept_in_the_audit_log(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $list = $this->getJson('/api/v1/tax-rates', $h)->assertOk()->assertJsonPath('can.manage', true);
        $this->assertContains('VAT15', collect($list->json('data'))->pluck('code')->all());

        $id = $this->postJson('/api/v1/tax-rates', self::TOT, $h)->assertCreated()->assertJsonPath('code', 'TOT2')->json('id');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => 'tax_rate_added'])->count());
        $this->assertTrue($this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'tot_payable'])->exists());

        // The same code from the same day: refused with a reason. From a later day: a new version.
        $this->postJson('/api/v1/tax-rates', self::TOT, $h)->assertUnprocessable()->assertJsonValidationErrors('effective_from');
        $this->postJson('/api/v1/tax-rates', [...self::TOT, 'rate' => '0.025', 'effective_from' => '2027-01-01'], $h)->assertCreated();
        $this->assertSame(['0.025000', '0.020000'], collect($this->getJson('/api/v1/tax-rates', $h)->json('data'))->where('code', 'TOT2')->pluck('rate')->values()->all());
        $this->postJson('/api/v1/tax-rates', [...self::TOT, 'code' => 'tot 2'], $h)->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->postJson('/api/v1/tax-rates', [...self::TOT, 'code' => 'TOT3', 'rate' => '1'], $h)->assertUnprocessable()->assertJsonValidationErrors('rate');

        // A viewer reads them but adds none.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->actingAs($viewer, 'sanctum');
        $this->getJson('/api/v1/tax-rates', $h)->assertOk()->assertJsonPath('can.manage', false);
        $this->postJson('/api/v1/tax-rates', [...self::TOT, 'code' => 'TOT4'], $h)->assertForbidden();
    }

    public function test_a_company_sees_and_adds_only_its_own_rates(): void
    {
        $a = $this->companyWithRecords('a@example.test', 'Company A Trading');
        $this->postJson('/api/v1/tax-rates', [...self::TOT, 'code' => 'ONLYA'], ['X-Company-Id' => $a['company']])->assertCreated();
        $b = $this->companyWithRecords('b@example.test', 'Company B Trading');   // signed in as B's owner now

        $codes = collect($this->getJson('/api/v1/tax-rates', ['X-Company-Id' => $b['company']])->assertOk()->json('data'))->pluck('code')->all();
        $this->assertNotContains('ONLYA', $codes);
        $this->assertContains('VAT15', $codes);
        // A's list and A's rates are not B's to read or add to.
        $this->assertContains($this->getJson('/api/v1/tax-rates', ['X-Company-Id' => $a['company']])->status(), [403, 404]);
        $this->assertContains($this->postJson('/api/v1/tax-rates', [...self::TOT, 'code' => 'FROMB'], ['X-Company-Id' => $a['company']])->status(), [403, 404]);
        $this->assertSame(0, $this->owner()->table('tax_rates')->where('code', 'FROMB')->count());
    }
}
