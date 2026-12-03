<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Notifications\VerifyEmailAddress;
use Illuminate\Support\Facades\Notification;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 115: the company set-up form is kept as typed until the company is made, so confirming the email address from
 * its link (or coming back on another device) opens it as it was left. Each person sees only their own.
 */
final class OnboardingDraftTest extends TestCase
{
    use RefreshLedgerDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
    }

    public function test_the_set_up_form_is_kept_until_the_company_is_made(): void
    {
        $user = $this->createUser('Hana', 'hana@example.test', verified: false);
        $token = $user->issueToken();

        $this->as($token)->getJson('/api/v1/auth/onboarding-draft')->assertOk()->assertExactJson(['draft' => []]);

        $this->as($token)->putJson('/api/v1/auth/onboarding-draft', [
            'legal_name' => 'Abyssinia Coffee Export', 'country_code' => 'ET', 'website' => 'abyssinia.coffee',
            'fiscal_year_start_month' => '7', 'phone' => '', 'stranger' => 'not kept',
        ])->assertOk();

        $draft = $this->as($token)->getJson('/api/v1/auth/onboarding-draft')->assertOk()->json('draft');
        // jsonb keeps the keys, not their order.
        $this->assertEquals(['legal_name' => 'Abyssinia Coffee Export', 'country_code' => 'ET', 'website' => 'abyssinia.coffee', 'fiscal_year_start_month' => '7'], $draft);
        // The person's own details never carry it.
        $this->assertArrayNotHasKey('onboarding_draft', $this->as($token)->getJson('/api/v1/auth/me')->json('user'));

        // Saved again: what is sent now replaces it.
        $this->as($token)->putJson('/api/v1/auth/onboarding-draft', ['legal_name' => 'Abyssinia Coffee Export PLC', 'country_code' => 'ET'])->assertOk();
        $this->assertEquals(['legal_name' => 'Abyssinia Coffee Export PLC', 'country_code' => 'ET'],
            $this->as($token)->getJson('/api/v1/auth/onboarding-draft')->json('draft'));

        $this->as($token)->putJson('/api/v1/auth/onboarding-draft', ['legal_name' => str_repeat('x', 201)])->assertStatus(422);

        // Before the address is confirmed, what is wrong in the form is said first; then the link is asked for.
        $this->as($token)->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertStatus(422)->assertJsonValidationErrors('legal_name');
        $this->as($token)->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee Export PLC', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertForbidden()->assertJsonPath('type', 'EmailNotVerified');
        $this->assertNotNull($this->owner()->table('users')->where('id', $user->id)->value('onboarding_draft'));

        // Confirmed, the company is made and the draft goes.
        $this->as($token)->postJson('/api/v1/auth/email/resend')->assertStatus(202);
        $link = Notification::sent($user, VerifyEmailAddress::class)->values()[0]->token;
        $this->postJson('/api/v1/auth/email/verify', ['token' => $link])->assertOk();
        $this->as($token)->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee Export PLC', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated();
        $this->assertNull($this->owner()->table('users')->where('id', $user->id)->value('onboarding_draft'));
        $this->as($token)->getJson('/api/v1/auth/onboarding-draft')->assertExactJson(['draft' => []]);
    }

    public function test_each_person_sees_only_their_own_draft(): void
    {
        $hana = $this->createUser('Hana', 'hana@example.test', verified: false);
        $dawit = $this->createUser('Dawit', 'dawit@example.test', verified: false);

        $this->as($hana->issueToken())->putJson('/api/v1/auth/onboarding-draft', ['legal_name' => 'Hana Trading'])->assertOk();

        $this->as($dawit->issueToken())->getJson('/api/v1/auth/onboarding-draft')->assertExactJson(['draft' => []]);
        $this->as($dawit->issueToken())->putJson('/api/v1/auth/onboarding-draft', ['legal_name' => 'Dawit Imports'])->assertOk();

        $this->assertSame(['legal_name' => 'Hana Trading'], $this->as($hana->issueToken())->getJson('/api/v1/auth/onboarding-draft')->json('draft'));
    }

    public function test_a_draft_needs_a_signed_in_person(): void
    {
        $this->getJson('/api/v1/auth/onboarding-draft')->assertUnauthorized();
        $this->putJson('/api/v1/auth/onboarding-draft', ['legal_name' => 'x'])->assertUnauthorized();
    }

    private function as(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token);
    }
}
