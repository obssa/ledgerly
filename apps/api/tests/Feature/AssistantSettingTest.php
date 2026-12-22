<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The assistant's switch: on for every company and offered to every role (assistant.use), until an owner or admin
 * switches it off in Settings (checked, kept and audited) or the deployment does (config/assistant.php). One company's
 * choice is its own.
 */
final class AssistantSettingTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_every_role_is_offered_it_and_only_an_owner_or_admin_switches_it(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $version = fn () => $this->getJson('/api/v1/company', $h)->json('version');

        $this->getJson('/api/v1/company', $h)->assertOk()
            ->assertJsonPath('assistant.enabled', true)->assertJsonPath('can.assistant', true)->assertJsonPath('options.assistant', true);

        // Every role is offered it, the custom role with nothing but the company's profile included; none of them switches it.
        $members = [];
        foreach (['admin', 'accountant', 'bookkeeper', 'sales', 'purchasing', 'approver', 'viewer', 'custom'] as $role) {
            $members[$role] = $this->member($company, $role, $role === 'custom' ? ['company.view'] : null);
            $this->actingAs($members[$role], 'sanctum');
            $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('can.assistant', true);
            if ($role !== 'admin') {
                $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => ['enabled' => false]], $h)->assertForbidden();
            }
        }

        // What is sent is checked: a switch, and nothing else in the block.
        $this->actingAs($owner, 'sanctum');
        foreach ([['off', 'assistant'], [['enabled' => 'sometimes'], 'assistant.enabled'], [['enabled' => false, 'model' => 'any'], 'assistant']] as [$bad, $field]) {
            $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => $bad], $h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $this->getJson('/api/v1/company', $h)->assertJsonPath('assistant.enabled', true);

        // Switched off by the owner: kept, audited, and nobody in the company is offered it.
        $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => ['enabled' => false]], $h)->assertOk()
            ->assertJsonPath('assistant.enabled', false)->assertJsonPath('can.assistant', false);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame(['assistant' => ['enabled' => true]], json_decode((string) $audit->before, true));
        $this->assertSame(['assistant' => ['enabled' => false]], json_decode((string) $audit->after, true));
        $this->assertSame((string) $owner->getKey(), (string) $audit->user_id);
        $this->actingAs($members['viewer'], 'sanctum');
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('can.assistant', false);

        // Saved again as it is: nothing changed, nothing more in the log.
        $this->actingAs($owner, 'sanctum');
        $logged = $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'company', 'action' => 'updated'])->count();
        $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => ['enabled' => false]], $h)->assertOk();
        $this->assertSame($logged, $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'company', 'action' => 'updated'])->count());

        // An admin switches it back on.
        $this->actingAs($members['admin'], 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => ['enabled' => true]], $h)->assertOk()->assertJsonPath('can.assistant', true);

        // The deployment's switch is over every company's: off for all, and the company's own choice is kept.
        config(['assistant.enabled' => false]);
        $this->getJson('/api/v1/company', $h)->assertOk()
            ->assertJsonPath('assistant.enabled', true)->assertJsonPath('can.assistant', false)->assertJsonPath('options.assistant', false);
    }

    public function test_it_is_told_what_the_persons_own_role_may_do_and_nothing_more(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $may = fn () => $this->getJson('/api/v1/company', $h)->assertOk()->json('can.assistant_may');

        // An owner may do everything a role can be given.
        $all = array_keys((array) config('permissions.grantable'));
        $this->assertSame($all, $may());

        // A viewer reads and does not write; a salesperson invoices and takes payments, and has no reports or tax.
        $this->actingAs($this->member($company, 'viewer'), 'sanctum');
        $viewer = $may();
        foreach (['reports.view', 'tax.view', 'invoices.view'] as $held) {
            $this->assertContains($held, $viewer);
        }
        foreach (['invoices.create', 'bills.create', 'payments.receive', 'payments.pay', 'expenses.create', 'journals.create', 'tax.manage'] as $not) {
            $this->assertNotContains($not, $viewer);
        }
        $this->actingAs($this->member($company, 'sales'), 'sanctum');
        $sales = $may();
        $this->assertContains('invoices.create', $sales);
        $this->assertContains('payments.receive', $sales);
        foreach (['payments.pay', 'bills.create', 'journals.create', 'reports.view', 'tax.view'] as $not) {
            $this->assertNotContains($not, $sales);
        }

        // A custom role holds exactly what it was given (the company's profile is not something to give, so not listed).
        $this->actingAs($this->member($company, 'custom', ['company.view', 'bills.create', 'reports.view']), 'sanctum');
        $this->assertSame(['bills.create', 'reports.view'], $may());

        // Every name is one a role can be given: nothing else about the person or the company is in the list.
        $this->assertSame([], array_diff($viewer, $all));

        // With the assistant switched off, nothing is listed for anyone.
        $this->actingAs($owner, 'sanctum');
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'assistant' => ['enabled' => false]], $h)->assertOk()->assertJsonPath('can.assistant_may', []);
    }

    public function test_one_companys_switch_is_its_own(): void
    {
        [$ownerA, $a] = $this->company('a@example.test', 'Abyssinia Coffee');
        [$ownerB, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];

        // A's owner has no place in B: neither reads nor changes its settings.
        $this->actingAs($ownerA, 'sanctum');
        $this->getJson('/api/v1/company', $hb)->assertForbidden();
        $this->putJson('/api/v1/company', ['version' => 'any', 'assistant' => ['enabled' => false]], $hb)->assertForbidden();

        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $ha)->json('version'), 'assistant' => ['enabled' => false]], $ha)
            ->assertOk()->assertJsonPath('can.assistant', false);

        $this->actingAs($ownerB, 'sanctum');
        $this->getJson('/api/v1/company', $hb)->assertOk()->assertJsonPath('assistant.enabled', true)->assertJsonPath('can.assistant', true);
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $b, 'subject_type' => 'company', 'action' => 'updated'])->count());
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }

    /** @param list<string>|null $permissions what is stored on a custom role's membership */
    private function member(string $company, string $role, ?array $permissions = null): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]
            + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }
}
