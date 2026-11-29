<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** A signed-in session ends after an hour without a request (config/security.php idle_minutes), as QuickBooks does. */
final class SessionIdleTest extends TestCase
{
    use RefreshLedgerDatabase;

    public function test_a_session_left_unused_ends_and_one_in_use_goes_on(): void
    {
        $user = $this->createUser('Hana', 'hana@example.test');
        $token = $user->issueToken();

        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();

        // In use: each request starts the hour again.
        $this->travel(50)->minutes();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();
        $this->travel(50)->minutes();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();

        // Left alone for more than an hour: refused, and the token is gone.
        $this->travel(61)->minutes();
        $this->as($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
        $this->travelBack();
        $this->as($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_the_session_still_ends_twelve_hours_after_sign_in_however_much_it_is_used(): void
    {
        $user = $this->createUser('Hana', 'hana@example.test');
        $token = $user->issueToken();
        for ($i = 0; $i < 15; $i++) {
            $this->travel(50)->minutes();
            $response = $this->as($token)->getJson('/api/v1/auth/me');
        }
        $response->assertUnauthorized(); // 12 h 30 min after sign-in
    }

    public function test_the_idle_limit_can_be_turned_off(): void
    {
        config(['security.idle_minutes' => 0]);
        $user = $this->createUser('Hana', 'hana@example.test');
        $token = $user->issueToken();
        $this->travel(3)->hours();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();
    }

    private function as(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token);
    }
}
