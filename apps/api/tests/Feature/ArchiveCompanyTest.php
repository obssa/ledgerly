<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Archiving a company from Settings, Company (the web's "Archive this company"): an owner or admin, with the company's
 * name typed, makes it read-only. Nothing is deleted, it can still be read and exported, the audit log says who and
 * why, and no other company is touched. The shared demo accounts are refused (DemoLoginTest).
 */
final class ArchiveCompanyTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_an_owner_archives_only_their_own_company_and_it_stays_readable_and_exportable(): void
    {
        config(['queue.default' => 'sync']);
        $a = $this->companyWithRecords('hana@example.test', 'Abyssinia Coffee');
        $ownerA = $this->lastUser;
        $b = $this->companyWithRecords('sara@example.test', 'Sheba Traders');
        $this->actingAs($ownerA, 'sanctum');

        // Another company's id is refused (not a member), even with its name typed; nothing changes there.
        $this->postJson('/api/v1/company/archive', ['confirm' => 'Sheba Traders'], ['X-Company-Id' => $b['company']])
            ->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $this->assertNotSame('archived', $this->owner()->table('companies')->where('id', $b['company'])->value('status'));

        $h = ['X-Company-Id' => $a['company']];
        // The other company's name does not confirm this one.
        $this->postJson('/api/v1/company/archive', ['confirm' => 'Sheba Traders'], $h)->assertUnprocessable()->assertJsonValidationErrors('confirm');
        $this->postJson('/api/v1/company/archive', ['confirm' => str_repeat('x', 201)], $h)->assertUnprocessable()->assertJsonValidationErrors('confirm');

        $this->postJson('/api/v1/company/archive', ['confirm' => 'Abyssinia Coffee', 'reason' => 'The business was sold'], $h)
            ->assertOk()->assertJsonPath('status', 'archived');

        $audit = $this->owner()->table('audit_log')->where(['company_id' => $a['company'], 'action' => 'company_archived'])->sole();
        $this->assertSame('The business was sold', $audit->reason);
        $this->assertSame($ownerA->getKey(), $audit->user_id);
        $this->assertSame(['status' => 'archived'], json_decode($audit->after, true));
        $this->assertNull($this->owner()->selectOne('select audit_log_verify(?) as broken', [$a['company']])->broken);

        // Read-only: read in full and exported, never changed (archiving again is a change too).
        $this->assertGreaterThan(0, count($this->getJson('/api/v1/customers', $h)->assertOk()->json('data')));
        $this->get('/api/v1/company/export', $h)->assertOk()->assertHeader('Content-Type', 'application/zip');
        $this->postJson('/api/v1/customers', ['name' => 'New customer'], $h)->assertStatus(423)->assertJsonPath('type', 'CompanyArchived');
        $this->postJson('/api/v1/company/archive', ['confirm' => 'Abyssinia Coffee'], $h)->assertStatus(423);

        // The other company is as it was.
        $this->assertNotSame('archived', $this->owner()->table('companies')->where('id', $b['company'])->value('status'));
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $b['company'], 'action' => 'company_archived'])->count());
    }

    public function test_an_admin_may_archive_and_other_roles_may_not(): void
    {
        $c = $this->companyWithRecords('hana@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $member = function (string $role, string $email) use ($c) {
            $user = $this->createUser(ucfirst($role), $email);
            $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $user->getKey(), 'role' => $role, 'permissions' => '[]']);

            return $user;
        };

        foreach (['accountant', 'bookkeeper', 'viewer'] as $role) {
            $this->actingAs($member($role, "{$role}@example.test"), 'sanctum');
            $this->postJson('/api/v1/company/archive', ['confirm' => 'Abyssinia Coffee'], $h)->assertForbidden();
        }
        $this->assertNotSame('archived', $this->owner()->table('companies')->where('id', $c['company'])->value('status'));

        $admin = $member('admin', 'admin@example.test');
        $this->actingAs($admin, 'sanctum');
        $this->postJson('/api/v1/company/archive', ['confirm' => 'Abyssinia Coffee'], $h)->assertOk()->assertJsonPath('status', 'archived');
        $this->assertSame($admin->getKey(), $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'company_archived'])->value('user_id'));
    }
}
