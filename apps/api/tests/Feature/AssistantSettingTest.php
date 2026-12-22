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
 * choice is its own. Getting started, the list of first steps on the Overview, is shown to a new company until an
 * owner or admin hides it, and two of its steps can be marked as not needed.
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
        foreach ([['off', 'assistant'], [['enabled' => 'sometimes'], 'assistant.enabled'], [['enabled' => false, 'model' => 'any'], 'assistant'],
            [['getting_started' => 'later'], 'assistant.getting_started'], [['skipped' => 'team'], 'assistant.skipped'],
            [['skipped' => ['tax']], 'assistant.skipped.0'], [['skipped' => ['team', 'team']], 'assistant.skipped.0'],
            [['skipped' => ['banks', 'opening', 'team', 'banks']], 'assistant.skipped']] as [$bad, $field]) {
            $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => $bad], $h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $this->getJson('/api/v1/company', $h)->assertJsonPath('assistant.enabled', true);

        // Switched off by the owner: kept, audited, and nobody in the company is offered it.
        // (The audit record's keys come back in the order the database keeps them: shorter names first.)
        $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => ['enabled' => false]], $h)->assertOk()
            ->assertJsonPath('assistant.enabled', false)->assertJsonPath('can.assistant', false);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame(['assistant' => ['enabled' => true, 'skipped' => [], 'questions' => true, 'checks_off' => [], 'getting_started' => true]], json_decode((string) $audit->before, true));
        $this->assertSame(['assistant' => ['enabled' => false, 'skipped' => [], 'questions' => true, 'checks_off' => [], 'getting_started' => true]], json_decode((string) $audit->after, true));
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

        // An owner may do everything a role can be given, and the two things only owners and admins do that a tour is about.
        $all = [...array_keys((array) config('permissions.grantable')), 'users.manage', 'company.manage'];
        $this->assertSame($all, $may());
        $this->assertSame(['users.manage', 'company.manage'], \App\Domain\Assist\AssistantSetting::ADMIN_ONLY);
        foreach (\App\Domain\Assist\AssistantSetting::ADMIN_ONLY as $kept) {
            $this->assertArrayNotHasKey($kept, (array) config('permissions.grantable'));
        }

        // A viewer reads and does not write; a salesperson invoices and takes payments, and has no reports or tax.
        $this->actingAs($this->member($company, 'viewer'), 'sanctum');
        $viewer = $may();
        foreach (['reports.view', 'tax.view', 'invoices.view'] as $held) {
            $this->assertContains($held, $viewer);
        }
        foreach (['invoices.create', 'bills.create', 'payments.receive', 'payments.pay', 'expenses.create', 'journals.create', 'tax.manage', 'users.manage', 'company.manage'] as $not) {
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

    public function test_getting_started_is_shown_to_a_new_company_until_hidden_and_steps_can_be_marked_as_not_needed(): void
    {
        [$owner, $a] = $this->company('a@example.test', 'Abyssinia Coffee');
        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $this->actingAs($owner, 'sanctum');
        $h = ['X-Company-Id' => $a, 'Accept' => 'application/json'];
        $version = fn () => $this->getJson('/api/v1/company', $h)->json('version');
        $put = fn (array $assistant) => $this->putJson('/api/v1/company', ['version' => $version(), 'assistant' => $assistant], $h);
        $kept = fn (string $company) => json_decode((string) $this->owner()->table('companies')->where('id', $company)->value('settings'), true)['assistant'] ?? null;
        $aged = fn (int $days) => $this->owner()->table('companies')->where('id', $a)->update(['created_at' => now()->subDays($days)]);

        // A new company is shown it, with nothing marked; nothing about it is written down until someone chooses.
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('assistant.getting_started', true)->assertJsonPath('assistant.skipped', []);
        $this->assertNull($kept($a));

        // Only an owner or admin hides it or marks a step.
        $accountant = $this->member($a, 'accountant');
        $this->actingAs($accountant, 'sanctum');
        $put(['getting_started' => false])->assertForbidden();
        $put(['skipped' => ['team']])->assertForbidden();
        $this->actingAs($owner, 'sanctum');

        // A step marked as not needed: kept in the list's own order, audited, and nothing else in the block moves.
        $put(['skipped' => ['team', 'opening']])->assertOk()
            ->assertJsonPath('assistant.skipped', ['opening', 'team'])->assertJsonPath('assistant.enabled', true)->assertJsonPath('assistant.getting_started', true)
            ->assertJsonPath('can.assistant', true);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $a, 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame(['assistant' => ['enabled' => true, 'skipped' => [], 'questions' => true, 'checks_off' => [], 'getting_started' => true]], json_decode((string) $audit->before, true));
        $this->assertSame(['assistant' => ['enabled' => true, 'skipped' => ['opening', 'team'], 'questions' => true, 'checks_off' => [], 'getting_started' => true]], json_decode((string) $audit->after, true));
        $this->assertSame((string) $owner->getKey(), (string) $audit->user_id);
        $this->assertSame(['enabled' => true, 'skipped' => ['opening', 'team']], $kept($a), 'shown or hidden was not chosen, so it is not written down');
        $put(['skipped' => ['team']])->assertOk()->assertJsonPath('assistant.skipped', ['team']);

        // Not chosen, it ends by itself once the company is no longer new, whatever else is saved in the block.
        $aged(\App\Domain\Assist\AssistantSetting::NEW_DAYS + 1);
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('assistant.getting_started', false)->assertJsonPath('assistant.skipped', ['team']);
        $put(['enabled' => true, 'skipped' => []])->assertOk()->assertJsonPath('assistant.getting_started', false)->assertJsonPath('assistant.skipped', []);
        $aged(\App\Domain\Assist\AssistantSetting::NEW_DAYS - 1);
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('assistant.getting_started', true);

        // Chosen, it stays as chosen: brought back in an old company, hidden in a new one.
        $aged(400);
        $put(['getting_started' => true])->assertOk()->assertJsonPath('assistant.getting_started', true);
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('assistant.getting_started', true);
        $aged(1);
        $put(['getting_started' => false])->assertOk()->assertJsonPath('assistant.getting_started', false)->assertJsonPath('assistant.enabled', true);
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('assistant.getting_started', false)->assertJsonPath('can.assistant', true);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $a, 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame(['assistant' => ['enabled' => true, 'skipped' => [], 'questions' => true, 'checks_off' => [], 'getting_started' => true]], json_decode((string) $audit->before, true));
        $this->assertSame(['assistant' => ['enabled' => true, 'skipped' => [], 'questions' => true, 'checks_off' => [], 'getting_started' => false]], json_decode((string) $audit->after, true));

        // Switching the assistant off and on again leaves the list as it was.
        $put(['enabled' => false])->assertOk()->assertJsonPath('assistant.getting_started', false);
        $put(['enabled' => true, 'getting_started' => true, 'skipped' => ['opening', 'banks']])->assertOk()
            ->assertJsonPath('assistant.getting_started', true)->assertJsonPath('assistant.skipped', ['banks', 'opening']);

        // The other company's list is its own: untouched by all of this.
        $this->assertNull($kept($b));
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $b, 'subject_type' => 'company', 'action' => 'updated'])->count());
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
