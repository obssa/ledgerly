<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Identity\Totp;
use App\Models\User;
use App\Notifications\AuthenticatorResetBySupport;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * SECURITY.md S8d (schema 145): support staff reset a lost authenticator from the staff console. It takes a staff
 * token, a reason and how the person's identity was checked; the authenticator, the recovery codes and every sign-in
 * go, the password, the memberships and everyone else stay; the person is emailed; it is in the staff log and in each
 * of their companies' audit log. Afterwards the password signs in and a company that requires an authenticator sends
 * the person to set one up again. A customer, a wrong or an ended staff token, and a try without a reason are refused.
 */
final class StaffResetAuthenticatorTest extends TestCase
{
    use RefreshLedgerDatabase;

    private const REASON = 'Phone stolen on 9 Dec and no recovery codes left';
    private const CHECKED = 'Called back on the phone number on the company profile';

    public function test_staff_reset_a_lost_authenticator_and_the_person_sets_it_up_again(): void
    {
        config(['staff.allowed_ips' => ['127.0.0.1'], 'queue.default' => 'sync']);
        // Hana owns Abyssinia Coffee and keeps the books of Sheba Traders, which Abel owns.
        $hana = $this->createUser('Hana Owner', 'hana@example.test');
        $abyssinia = $this->company($hana, 'Abyssinia Coffee');
        $abel = $this->createUser('Abel Owner', 'abel@example.test');
        $sheba = $this->company($abel, 'Sheba Traders');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $sheba, 'user_id' => $hana->getKey(), 'role' => 'bookkeeper']);
        $this->owner()->table('user_recovery_codes')->insert([
            ['user_id' => $hana->getKey(), 'code_hash' => 'hana-code-1'], ['user_id' => $hana->getKey(), 'code_hash' => 'hana-code-2'],
            ['user_id' => $abel->getKey(), 'code_hash' => 'abel-code-1'],
        ]);
        $hanaPhone = $hana->createToken('web')->plainTextToken;
        $hana->createToken('web');
        $abelToken = $abel->createToken('web')->plainTextToken;
        $passwordBefore = $this->owner()->table('users')->where('id', $hana->getKey())->value('password');
        $staff = $this->staffSignIn();
        Notification::fake();

        // A customer's token, even an owner's, is nothing here; neither is no token.
        $reset = ['email' => 'hana@example.test', 'reason' => self::REASON, 'checked' => self::CHECKED];
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $this->bearer($hanaPhone))->assertUnauthorized();
        $this->postJson('/api/v1/staff/accounts/find', ['email' => 'hana@example.test'], $this->bearer($abelToken))->assertUnauthorized();
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $this->bearer(null))->assertUnauthorized();

        // The confirm step names the account: who it is and where they work, nothing that signs in.
        $found = $this->postJson('/api/v1/staff/accounts/find', ['email' => ' Hana@Example.test '], $staff)->assertOk()
            ->assertJsonPath('name', 'Hana Owner')->assertJsonPath('email', 'hana@example.test')->assertJsonPath('authenticator', true)
            ->assertJsonPath('recovery_codes', 2)->assertJsonPath('own_account', false)->json();
        $this->assertEqualsCanonicalizing([['name' => 'Abyssinia Coffee', 'role' => 'owner'], ['name' => 'Sheba Traders', 'role' => 'bookkeeper']], $found['companies']);
        $this->assertSame(['name', 'email', 'authenticator', 'recovery_codes', 'companies', 'own_account'], array_keys($found));

        // A reason and how the person was checked are both needed; an address that is no account is said plainly.
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', [...$reset, 'reason' => 'Lost'], $staff)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', ['email' => 'hana@example.test', 'reason' => self::REASON], $staff)
            ->assertUnprocessable()->assertJsonValidationErrors('checked');
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', [...$reset, 'email' => 'nobody@example.test'], $staff)
            ->assertUnprocessable()->assertJsonPath('errors.email.0', 'No account with that email address.');
        $this->assertNotNull($this->owner()->table('users')->where('id', $hana->getKey())->value('mfa_confirmed_at'), 'nothing was reset so far');
        $this->travel(61)->seconds();   // past the ten-a-minute limit on these routes, which is not what this checks

        // The reset.
        $done = $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $staff)->assertOk()
            ->assertJsonPath('reset', true)->assertJsonPath('email', 'hana@example.test')->assertJsonPath('name', 'Hana Owner')
            ->assertJsonPath('sign_ins_ended', 2)->assertJsonPath('recovery_codes_removed', 2)->assertJsonPath('companies_told', 2)->assertJsonPath('emailed', true);
        $this->assertStringNotContainsString('secret', $done->getContent());

        // The authenticator, the recovery codes and every sign-in are gone; the password and the memberships are as they were.
        $row = $this->owner()->table('users')->where('id', $hana->getKey())->first();
        $this->assertNull($row->mfa_secret);
        $this->assertNull($row->mfa_confirmed_at);
        $this->assertNull($row->mfa_last_step);
        $this->assertSame($passwordBefore, $row->password);
        $this->assertNotNull($row->email_verified_at);
        $this->assertSame(0, $this->owner()->table('user_recovery_codes')->where('user_id', $hana->getKey())->count());
        $this->assertSame(0, $this->owner()->table('personal_access_tokens')->where('tokenable_id', $hana->getKey())->count());
        $this->getJson('/api/v1/auth/me', $this->bearer($hanaPhone))->assertUnauthorized();
        $this->assertEqualsCanonicalizing(['owner|active', 'bookkeeper|active'],
            $this->owner()->table('memberships')->where('user_id', $hana->getKey())->get(['role', 'status'])->map(fn ($m) => "{$m->role}|{$m->status}")->all());

        // Abel, in the same company, is untouched.
        $this->assertNotNull($this->owner()->table('users')->where('id', $abel->getKey())->value('mfa_confirmed_at'));
        $this->assertSame(1, $this->owner()->table('user_recovery_codes')->where('user_id', $abel->getKey())->count());
        $this->getJson('/api/v1/auth/me', $this->bearer($abelToken))->assertOk()->assertJsonPath('user.mfa_enabled', true);

        // On record: the staff log (who, whom, why, how checked) and each of Hana's companies' audit log.
        $log = $this->owner()->table('staff_log')->where('action', 'authenticator_reset')->sole();
        $this->assertSame($this->owner()->table('staff_users')->where('email', 'support@ledgerly.example')->value('id'), $log->staff_id);
        $detail = json_decode($log->detail, true);
        $this->assertSame([$hana->getKey(), 'hana@example.test', self::REASON, self::CHECKED],
            [$detail['user_id'], $detail['email'], $detail['reason'], $detail['checked']]);
        $audit = $this->owner()->table('audit_log')->where('action', 'authenticator_reset')->get();
        $this->assertEqualsCanonicalizing([$abyssinia, $sheba], $audit->pluck('company_id')->all());
        foreach ($audit as $a) {
            $this->assertSame(['system', 'membership', null], [$a->actor_type, $a->subject_type, $a->user_id]);
            $this->assertSame('hana@example.test', json_decode($a->after, true)['email']);
            $this->assertStringNotContainsString('stolen', (string) $a->reason, 'the staff member\'s reason stays in the staff log');
        }
        foreach (['account_looked_up', 'authenticator_reset_refused', 'authenticator_reset'] as $action) {
            $this->assertContains($action, $this->owner()->table('staff_log')->pluck('action')->all());
        }

        // The person is told by email: plain words, no link, nothing that signs in.
        Notification::assertSentOnDemand(AuthenticatorResetBySupport::class, function (AuthenticatorResetBySupport $n, array $channels, object $notifiable) {
            $mail = $n->toMail($notifiable);
            $text = implode(' ', [...$mail->introLines, ...$mail->outroLines]);

            return $notifiable->routeNotificationFor('mail') === ['hana@example.test' => 'Hana Owner'] && $mail->actionUrl === null
                && ! str_contains($text, 'http') && str_contains($text, 'was reset by support on ' . $n->on)
                && str_contains($text, 'Sign in with your password and set up your authenticator app again.')
                && str_contains($text, 'If you did not ask for this, change your password and tell us.');
        });
        Notification::assertSentOnDemandTimes(AuthenticatorResetBySupport::class, 1);

        // There is nothing left to reset; and a staff member never resets their own customer account.
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $staff)->assertUnprocessable()
            ->assertJsonPath('errors.email.0', 'This account has no authenticator app to reset: it signs in with its password.');
        $this->createUser('Hana Support', 'support@ledgerly.example');
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', [...$reset, 'email' => 'support@ledgerly.example'], $staff)->assertUnprocessable()
            ->assertJsonPath('errors.email.0', 'This is your own account: another staff member resets it.');
        $this->assertNotNull($this->owner()->table('users')->where('email', 'support@ledgerly.example')->value('mfa_confirmed_at'));

        // Hana signs in with her password alone. The company she owns asks her to set the app up again (owners and
        // admins must); the one where she is a bookkeeper opens. With the app set up, her own company opens too.
        $token = $this->postJson('/api/v1/auth/login', ['email' => 'hana@example.test', 'password' => 'secret-password'], $this->bearer(null))
            ->assertOk()->assertJsonMissingPath('mfa_required')->assertJsonPath('user.mfa_enabled', false)->json('token');
        $this->getJson('/api/v1/invoices', [...$this->bearer($token), 'X-Company-Id' => $abyssinia])->assertForbidden()->assertJsonPath('type', 'MfaEnrolmentRequired');
        $this->getJson('/api/v1/invoices', [...$this->bearer($token), 'X-Company-Id' => $sheba])->assertOk();
        $secret = $this->postJson('/api/v1/auth/mfa/enrol', [], $this->bearer($token))->assertOk()->json('secret');
        $this->assertCount(10, $this->postJson('/api/v1/auth/mfa/confirm', ['code' => Totp::codeAt($secret, Totp::stepAt(now()->getTimestamp()))], $this->bearer($token))
            ->assertOk()->json('recovery_codes'));
        $this->getJson('/api/v1/invoices', [...$this->bearer($token), 'X-Company-Id' => $abyssinia])->assertOk();
    }

    public function test_a_wrong_or_ended_staff_token_resets_nothing_and_another_company_is_untouched(): void
    {
        config(['staff.allowed_ips' => ['127.0.0.1'], 'queue.default' => 'sync']);
        $hana = $this->createUser('Hana Owner', 'hana@example.test');
        $abyssinia = $this->company($hana, 'Abyssinia Coffee');
        $bina = $this->createUser('Bina Owner', 'bina@example.test');
        $blueNile = $this->company($bina, 'Blue Nile Traders');
        $this->owner()->table('user_recovery_codes')->insert([['user_id' => $hana->getKey(), 'code_hash' => 'hana-code-1'], ['user_id' => $bina->getKey(), 'code_hash' => 'bina-code-1']]);
        $binaToken = $bina->createToken('web')->plainTextToken;
        $binaBefore = (array) $this->owner()->table('users')->where('id', $bina->getKey())->first();
        $staff = $this->staffSignIn();
        Notification::fake();
        $reset = ['email' => 'hana@example.test', 'reason' => self::REASON, 'checked' => self::CHECKED];

        // A token that is no staff token, and the console closed to this address.
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $this->bearer(bin2hex(random_bytes(32))))->assertUnauthorized();
        config(['staff.allowed_ips' => []]);
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $staff)->assertNotFound();
        config(['staff.allowed_ips' => ['127.0.0.1']]);
        $this->assertNotNull($this->owner()->table('users')->where('id', $hana->getKey())->value('mfa_confirmed_at'));

        // Hana's is reset: nothing of Bina's or of her company changes.
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', $reset, $staff)->assertOk()->assertJsonPath('companies_told', 1);
        $this->assertSame([$abyssinia], $this->owner()->table('audit_log')->where('action', 'authenticator_reset')->pluck('company_id')->all());
        $this->assertSame(0, $this->owner()->table('audit_log')->where('company_id', $blueNile)->where('action', 'authenticator_reset')->count());
        $this->assertSame($binaBefore, (array) $this->owner()->table('users')->where('id', $bina->getKey())->first());
        $this->assertSame(1, $this->owner()->table('user_recovery_codes')->where('user_id', $bina->getKey())->count());
        $this->getJson('/api/v1/auth/me', $this->bearer($binaToken))->assertOk();
        $this->postJson('/api/v1/auth/login', ['email' => 'bina@example.test', 'password' => 'secret-password'], $this->bearer(null))
            ->assertOk()->assertJsonPath('mfa_required', true)->assertJsonMissingPath('token');
        Notification::assertSentOnDemandTimes(AuthenticatorResetBySupport::class, 1);

        // The staff sign-in over (as after eight hours, or signed out): the token resets nothing.
        $this->postJson('/api/v1/staff/logout', [], $staff)->assertOk();
        $this->postJson('/api/v1/staff/accounts/reset-authenticator', [...$reset, 'email' => 'bina@example.test'], $staff)->assertUnauthorized();
        $this->postJson('/api/v1/staff/accounts/find', ['email' => 'bina@example.test'], $staff)->assertUnauthorized();
        $this->assertNotNull($this->owner()->table('users')->where('id', $bina->getKey())->value('mfa_confirmed_at'));
        $this->assertSame(1, $this->owner()->table('staff_log')->where('action', 'authenticator_reset')->count());
    }

    /** A company set up through the API by its owner. */
    private function company(User $owner, string $name): string
    {
        $this->app['auth']->forgetGuards();
        $this->actingAs($owner, 'sanctum');

        return $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
    }

    /** @return array<string, string> the headers of a request with this token and no one remembered from the last request */
    private function bearer(?string $token): array
    {
        $this->app['auth']->forgetGuards();

        return $token === null ? [] : ['Authorization' => "Bearer {$token}"];
    }

    /** @return array<string, string> a staff member signed in from an allowed address */
    private function staffSignIn(): array
    {
        $secret = Totp::generateSecret();
        $this->owner()->table('staff_users')->insert(['id' => (string) Str::uuid(), 'email' => 'support@ledgerly.example', 'name' => 'Hana Support',
            'password' => Hash::make('Correct-Horse-Battery-9'), 'mfa_secret' => Crypt::encryptString($secret)]);
        $this->app['auth']->forgetGuards();
        $this->defaultHeaders = [];

        return ['Authorization' => 'Bearer ' . $this->postJson('/api/v1/staff/login', ['email' => 'support@ledgerly.example', 'password' => 'Correct-Horse-Battery-9',
            'code' => Totp::codeAt($secret, Totp::stepAt(now()->getTimestamp()))])->assertOk()->json('token')];
    }
}
