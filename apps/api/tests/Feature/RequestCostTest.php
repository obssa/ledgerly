<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Identity\AccessToken;
use Illuminate\Support\Facades\Cache;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * What every API call costs before it does its work (the speed plan, step 1): the token's "last used" time written at
 * most once a minute, the general limit counted outside the database, and the time taken reported to the web server.
 */
final class RequestCostTest extends TestCase
{
    use RefreshLedgerDatabase;

    protected function tearDown(): void
    {
        Cache::store('file')->flush();
        parent::tearDown();
    }

    public function test_the_last_used_time_is_written_once_a_minute_and_the_idle_limit_still_holds(): void
    {
        $token = $this->createUser('Hana', 'hana@example.test')->issueToken();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();
        $first = $this->lastUsed();
        $this->assertNotNull($first);

        $this->travel(30)->seconds();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();
        $this->assertSame($first, $this->lastUsed(), 'a second call within the minute writes nothing');

        $this->travel(31)->seconds();
        $this->as($token)->getJson('/api/v1/auth/me')->assertOk();
        $this->assertNotSame($first, $this->lastUsed(), 'a call a minute later is written');

        $this->travel(61)->minutes();
        $this->as($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_the_general_limit_counts_in_its_own_store_and_each_person_alone(): void
    {
        config(['security.api_limiter_store' => 'file']);
        $selam = $this->createUser('Selam Tesfaye', 'selam@example.test')->issueToken();
        $abel = $this->createUser('Abel Haile', 'abel@example.test')->issueToken();

        $this->as($selam)->getJson('/api/v1/auth/me')->assertOk()->assertHeader('X-RateLimit-Remaining', '299');
        $this->as($selam)->getJson('/api/v1/auth/me')->assertOk()->assertHeader('X-RateLimit-Remaining', '298');
        $this->as($abel)->getJson('/api/v1/auth/me')->assertOk()->assertHeader('X-RateLimit-Remaining', '299');

        // The count lives in the files: emptying them starts it again.
        Cache::store('file')->flush();
        $this->as($selam)->getJson('/api/v1/auth/me')->assertOk()->assertHeader('X-RateLimit-Remaining', '299');
    }

    public function test_the_sign_in_limit_still_stops_the_eleventh_attempt(): void
    {
        config(['security.api_limiter_store' => 'file']);
        $this->createUser('Hana', 'hana@example.test');
        for ($i = 0; $i < 10; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => "nobody{$i}@example.test", 'password' => 'wrong-password'])
                ->assertStatus(422);
        }
        $this->postJson('/api/v1/auth/login', ['email' => "nobody{$i}@example.test", 'password' => 'wrong-password'])
            ->assertStatus(429);
    }

    public function test_only_the_web_server_is_told_the_time_taken(): void
    {
        config(['security.web_server_key' => 'test-web-key-0123456789']);
        $token = $this->createUser('Hana', 'hana@example.test')->issueToken();

        $this->as($token)->getJson('/api/v1/auth/me')->assertOk()->assertHeaderMissing('Server-Timing');
        $this->as($token)->withHeader('X-Ledgerly-Web-Key', 'not the key')->getJson('/api/v1/auth/me')
            ->assertOk()->assertHeaderMissing('Server-Timing');

        $timing = $this->as($token)->withHeader('X-Ledgerly-Web-Key', 'test-web-key-0123456789')
            ->getJson('/api/v1/auth/me')->assertOk()->headers->get('Server-Timing');
        $this->assertMatchesRegularExpression('/^app;dur=\d+\.\d, db;dur=\d+\.\d;desc="[1-9]\d* queries"$/', (string) $timing);
    }

    private function lastUsed(): ?string
    {
        return AccessToken::query()->latest('id')->value('last_used_at')?->toIso8601String();
    }

    private function as(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token);
    }
}
