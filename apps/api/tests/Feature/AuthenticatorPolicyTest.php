<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Identity\Totp;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Who must use an authenticator app is each company's choice (SECURITY.md S2, AuthenticatorPolicy): owners and admins
 * by default, everyone, or nobody. Only owners and admins change it, the change is audited, and nobody can turn off an
 * authenticator a company of theirs requires.
 */
final class AuthenticatorPolicyTest extends TestCase
{
    use RefreshLedgerDatabase;

    private User $ownerUser;

    private string $company;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ownerUser = $this->createUser('Hana', 'hana@example.test'); // with an authenticator
        $this->as($this->ownerUser);
        $this->company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
    }

    public function test_by_default_owners_and_admins_must_and_everyone_else_chooses(): void
    {
        $this->settings()->assertJsonPath('authenticator', 'owners_admins');

        $this->as($this->member('admin', withAuthenticator: false));
        // The refusal names the rule, so the screen can tell a new owner why they are asked (owners and admins).
        $this->getJson('/api/v1/invoices', $this->headers())->assertForbidden()->assertJsonPath('type', 'MfaEnrolmentRequired')
            ->assertJsonPath('policy', 'owners_admins');

        $this->as($this->member('bookkeeper', withAuthenticator: false));
        $this->getJson('/api/v1/invoices', $this->headers())->assertOk();
    }

    public function test_everyone_must_when_the_company_says_so_and_the_change_is_audited(): void
    {
        $this->choose('everyone')->assertOk()->assertJsonPath('authenticator', 'everyone');

        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'updated', 'subject_type' => 'company'])->sole();
        $this->assertSame($this->ownerUser->getKey(), $audit->user_id);
        $this->assertSame(['authenticator' => 'owners_admins'], json_decode($audit->before, true));
        $this->assertSame(['authenticator' => 'everyone'], json_decode($audit->after, true));

        $this->as($this->member('bookkeeper', withAuthenticator: false));
        $this->getJson('/api/v1/invoices', $this->headers())->assertForbidden()
            ->assertJsonPath('type', 'MfaEnrolmentRequired')
            ->assertJsonPath('message', 'Set up an authenticator app to work in this company: it asks everyone to use one.')
            ->assertJsonPath('policy', 'everyone');
    }

    public function test_nobody_must_when_it_is_optional(): void
    {
        $this->choose('optional')->assertOk();

        $this->as($this->member('admin', withAuthenticator: false));
        $this->getJson('/api/v1/invoices', $this->headers())->assertOk();
    }

    public function test_only_owners_and_admins_change_it_and_only_to_one_of_the_three(): void
    {
        $this->choose('nobody')->assertStatus(422)->assertJsonValidationErrors('authenticator');

        $this->as($this->member('accountant'));
        $this->choose('optional')->assertForbidden();
        $this->as($this->ownerUser);
        $this->settings()->assertJsonPath('authenticator', 'owners_admins');

        $this->as($this->member('admin'));
        $this->choose('optional')->assertOk()->assertJsonPath('authenticator', 'optional');
    }

    public function test_an_authenticator_a_company_requires_cannot_be_turned_off(): void
    {
        // An owner, under the default: refused before the password and code are even checked.
        $this->getJson('/api/v1/auth/me')->assertJsonPath('authenticator_required_by', ['Abyssinia Coffee']);
        $this->deleteJson('/api/v1/auth/mfa', ['password' => 'wrong', 'code' => '000000'])
            ->assertStatus(409)->assertJsonPath('type', 'AuthenticatorRequired')->assertJsonPath('companies', ['Abyssinia Coffee']);
        $this->assertTrue($this->ownerUser->fresh()->mfa_enabled);

        // Optional: the owner may turn it off (with the password and a current code).
        $this->choose('optional')->assertOk();
        $this->getJson('/api/v1/auth/me')->assertJsonPath('authenticator_required_by', []);
        $this->deleteJson('/api/v1/auth/mfa', ['password' => 'secret-password', 'code' => $this->codeFor($this->ownerUser)])->assertNoContent();
        $this->assertFalse($this->ownerUser->fresh()->mfa_enabled);
        $this->getJson('/api/v1/invoices', $this->headers())->assertOk();
    }

    public function test_a_bookkeeper_turns_their_own_on_and_off_unless_the_company_asks_everyone(): void
    {
        $bookkeeper = $this->member('bookkeeper');
        $this->as($bookkeeper);
        $this->getJson('/api/v1/auth/me')->assertJsonPath('authenticator_required_by', []);

        $this->as($this->ownerUser);
        $this->choose('everyone')->assertOk();
        $this->as($bookkeeper);
        $this->getJson('/api/v1/auth/me')->assertJsonPath('authenticator_required_by', ['Abyssinia Coffee']);
        $this->deleteJson('/api/v1/auth/mfa', ['password' => 'secret-password', 'code' => $this->codeFor($bookkeeper)])->assertStatus(409);
    }

    public function test_one_company_s_choice_does_not_reach_another_company(): void
    {
        // Abebe is an admin without an authenticator in two companies; only the one that made it optional opens.
        $other = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Sheba Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $abebe = $this->member('admin', withAuthenticator: false);
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $other, 'user_id' => $abebe->getKey(), 'role' => 'admin']);
        $this->choose('optional')->assertOk();

        $this->as($abebe);
        $this->getJson('/api/v1/invoices', $this->headers())->assertOk();
        $this->getJson('/api/v1/invoices', ['X-Company-Id' => $other])->assertForbidden()->assertJsonPath('type', 'MfaEnrolmentRequired');
        $this->getJson('/api/v1/auth/me')->assertJsonPath('authenticator_required_by', ['Sheba Traders']);
        $this->as($this->ownerUser);
        $this->getJson('/api/v1/company', ['X-Company-Id' => $other])->assertJsonPath('authenticator', 'owners_admins');
    }

    public function test_the_team_list_shows_who_has_an_authenticator(): void
    {
        $this->member('bookkeeper', withAuthenticator: false);
        $team = collect($this->getJson('/api/v1/members', $this->headers())->assertOk()->json('data'))->keyBy('user.email');
        $this->assertTrue($team['hana@example.test']['authenticator']);
        $this->assertFalse($team['bookkeeper@example.test']['authenticator']);
    }

    private function choose(string $policy): TestResponse
    {
        return $this->putJson('/api/v1/company', ['version' => $this->settings()->json('version'), 'authenticator' => $policy], $this->headers());
    }

    private function settings(): TestResponse
    {
        return $this->getJson('/api/v1/company', $this->headers());
    }

    /** @return array<string, string> */
    private function headers(): array
    {
        return ['X-Company-Id' => $this->company];
    }

    private function member(string $role, bool $withAuthenticator = true): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test", withAuthenticator: $withAuthenticator);
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    private function as(User $user): void
    {
        $this->app['auth']->forgetGuards();
        $this->actingAs($user, 'sanctum');
    }

    private function codeFor(User $user): string
    {
        return Totp::codeAt($user->fresh()->mfa_secret, Totp::stepAt(now()->getTimestamp()));
    }
}
