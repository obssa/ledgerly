<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Ledger\Exceptions\LedgerException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * A fault (an error nobody meant to show) answers 500 with a short reference and nothing of the error itself; the log
 * line carries the same reference, the method and the path, never the request body. A refusal keeps its own answer.
 */
final class ServerErrorReferenceTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Route::post('api/v1/test-fault', fn () => throw new \RuntimeException('column "secret_detail" does not exist'));
        Route::post('api/v1/test-refusal', fn () => throw ValidationException::withMessages(['name' => ['Give a name.']]));
        Route::post('api/v1/test-ledger', fn () => throw new LedgerException('Books are closed until 2026-11-30.'));
    }

    public function test_a_fault_answers_with_a_reference_and_logs_the_same_one(): void
    {
        Log::spy();

        $response = $this->postJson('/api/v1/test-fault', ['name' => 'grand toronto', 'email' => 'someone@example.com'])
            ->assertStatus(500)
            ->assertJsonPath('type', 'ServerError')
            ->assertJsonPath('message', 'Something went wrong on our side. Nothing was saved.');
        $reference = (string) $response->json('reference');
        $this->assertMatchesRegularExpression('/^[0-9A-F]{8}$/', $reference);
        $this->assertStringNotContainsString('secret_detail', $response->getContent());

        Log::shouldHaveReceived('error')->once()->withArgs(function (string $message, array $context) use ($reference): bool {
            $logged = json_encode(array_diff_key($context, ['exception' => true]));

            return str_contains($message, 'secret_detail')
                && $context['reference'] === $reference
                && $context['method'] === 'POST'
                && $context['path'] === 'api/v1/test-fault'
                && $context['exception'] instanceof \RuntimeException
                && ! str_contains((string) $logged, 'grand toronto') && ! str_contains((string) $logged, 'someone@example.com');
        });
    }

    public function test_each_fault_has_its_own_reference(): void
    {
        $first = $this->postJson('/api/v1/test-fault')->assertStatus(500)->json('reference');
        $second = $this->postJson('/api/v1/test-fault')->assertStatus(500)->json('reference');

        $this->assertNotSame($first, $second);
    }

    public function test_refusals_keep_their_own_answers(): void
    {
        $this->postJson('/api/v1/test-refusal')->assertUnprocessable()->assertJsonPath('errors.name.0', 'Give a name.')->assertJsonMissingPath('reference');
        $this->postJson('/api/v1/test-ledger')->assertUnprocessable()->assertJsonPath('type', 'LedgerException')->assertJsonMissingPath('reference');
        $this->postJson('/api/v1/no-such-route')->assertNotFound()->assertExactJson(['message' => 'Not found.']);
        $this->getJson('/api/v1/companies')->assertUnauthorized()->assertJsonMissingPath('reference');
    }
}
