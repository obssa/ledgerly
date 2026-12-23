<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The AI built into the browser (the assistant, step 13). The deployment offers it only when ASSISTANT_ON_DEVICE is on
 * (off by default), and only to someone the assistant is offered to. Switching it on in the browser is counted once per
 * person in assist_events (kind on_device_on), with nothing else: not what was typed, not what the model wrote.
 */
final class AssistOnDeviceTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/on-device';

    public function test_it_is_offered_only_when_the_deployment_allows_it_and_counted_once_per_person_with_nothing_else(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];

        // Off by default: not offered, and the route refuses.
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('can.assistant_on_device', false);
        $this->postJson(self::ROUTE, [], $h)->assertForbidden()->assertJsonPath('type', 'OnDeviceOff');
        $this->assertSame(0, $this->owner()->table('assist_events')->count());

        config(['assistant.on_device' => true]);
        $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('can.assistant_on_device', true);

        // Whatever is sent with it is not read and not kept.
        $made = $this->postJson(self::ROUTE, ['text' => 'typed-by-the-person', 'detail' => ['model' => 'wrote-by-the-model']], $h)->assertCreated()
            ->assertJsonPath('data.kind', 'on_device_on')->assertJsonPath('data.subject_type', null)->assertJsonPath('data.subject_id', null);
        $rows = $this->owner()->table('assist_events')->get();
        $this->assertCount(1, $rows);
        $this->assertSame([$company, (string) $owner->getKey(), 'on_device_on', null, null, '{}'],
            [$rows[0]->company_id, $rows[0]->user_id, $rows[0]->kind, $rows[0]->subject_type, $rows[0]->subject_id, $rows[0]->detail]);
        $this->assertStringNotContainsString('typed-by-the-person', (string) json_encode($rows));
        $this->assertStringNotContainsString('wrote-by-the-model', (string) json_encode($rows));

        // Once per person: asked again, the same event, nothing more written.
        $this->postJson(self::ROUTE, [], $h)->assertOk()->assertJsonPath('data.id', $made->json('data.id'));
        $this->assertSame(1, $this->owner()->table('assist_events')->count());

        // Every role may: another person of the company is counted on their own.
        $clerk = $this->member($company, 'sales');
        $this->actingAs($clerk, 'sanctum');
        $this->postJson(self::ROUTE, [], $h)->assertCreated();
        $this->assertSame(2, $this->owner()->table('assist_events')->where('kind', 'on_device_on')->count());
    }

    public function test_it_is_refused_while_the_assistant_is_off_and_each_company_counts_its_own(): void
    {
        config(['assistant.on_device' => true]);
        [$owner, $a] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];

        // The company switched the assistant off: refused, and not offered.
        $switch = fn (bool $on) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $ha)->json('version'), 'assistant' => ['enabled' => $on]], $ha)->assertOk();
        $switch(false);
        $this->getJson('/api/v1/company', $ha)->assertOk()->assertJsonPath('can.assistant_on_device', false);
        $this->postJson(self::ROUTE, [], $ha)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $switch(true);
        $inA = $this->postJson(self::ROUTE, [], $ha)->assertCreated()->json('data.id');

        // The same person in a second company: A's event is not found there (row-level security), so B gets its own.
        $b = (string) $this->postJson('/api/v1/companies', ['tin' => '0098765432', 'phone' => '+251 11 000 0001', 'legal_name' => 'Blue Nile Trading', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $inB = $this->postJson(self::ROUTE, [], ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertCreated()->json('data.id');
        $this->assertNotSame($inA, $inB);
        $this->assertSame([$a => 1, $b => 1], $this->owner()->table('assist_events')->where('user_id', $owner->getKey())
            ->pluck('company_id')->countBy()->all());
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

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
