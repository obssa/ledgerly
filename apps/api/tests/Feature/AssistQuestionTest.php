<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Identity\Totp;
use App\Http\Controllers\AssistQuestionController;
use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Questions the assistant could not answer (the assistant, step 14; schema 166). A how-to question the guide had no
 * good answer for is kept with its page, without the people or figures in it, in the name of the person who asked;
 * staff read them in the staff console counted together, without the company or the person. A company that switches
 * the keeping off keeps none from then on and has its kept questions removed, and only its own; the switch is audited.
 * A person keeps at most 30 a day.
 */
final class AssistQuestionTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/questions';

    public function test_a_question_is_kept_masked_with_its_page_and_staff_read_them_counted_together(): void
    {
        config(['staff.allowed_ips' => ['127.0.0.1']]);
        [$owner, $a] = $this->company('owner@example.test', 'Abyssinia Coffee', '0012345678');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];
        $this->getJson('/api/v1/company', $ha)->assertOk()->assertJsonPath('can.assistant_questions', true)->assertJsonPath('assistant.questions', true);

        $this->postJson(self::ROUTE, ['question' => '  How do I void   cheque 100234 for 1,250.00 to abebe@example.com or +251 911 234 567?  ',
            'page' => '/banking/cheques'], $ha)->assertCreated()->assertJsonPath('kept', true);
        $row = $this->owner()->table('assist_questions')->sole();
        $this->assertSame([$a, (string) $owner->getKey(), 'How do I void cheque [number] for [number] to [email] or [number]?', '/banking/cheques'],
            [$row->company_id, $row->user_id, $row->question, $row->page_path]);

        // What is not a question to keep.
        $this->postJson(self::ROUTE, ['question' => 'ab'], $ha)->assertUnprocessable()->assertJsonValidationErrors('question');
        $this->postJson(self::ROUTE, ['question' => str_repeat('x', 201)], $ha)->assertUnprocessable()->assertJsonValidationErrors('question');
        $this->postJson(self::ROUTE, ['question' => "two\nlines"], $ha)->assertUnprocessable()->assertJsonValidationErrors('question');
        $this->postJson(self::ROUTE, ['question' => 'How do I pay?', 'page' => '//evil.example/x'], $ha)->assertUnprocessable()->assertJsonValidationErrors('page');
        $this->postJson(self::ROUTE, ['question' => 'How do I pay?', 'page' => 'https://evil.example/x'], $ha)->assertUnprocessable()->assertJsonValidationErrors('page');
        // Nothing left once the figures are masked: nothing kept.
        $this->postJson(self::ROUTE, ['question' => '123456789'], $ha)->assertOk()->assertJsonPath('kept', false);
        $this->assertSame(1, $this->owner()->table('assist_questions')->count());

        // Every role may: a sales clerk asks it again, in other words' case and spacing.
        $this->actingAs($this->member($a, 'sales'), 'sanctum');
        $this->postJson(self::ROUTE, ['question' => 'how do i VOID cheque 99887 for 1,250.00 to abebe@example.com or +251 911 234 567?', 'page' => '/banking'], $ha)
            ->assertCreated();
        // A second company asks it too.
        [, $b] = $this->company('b@example.test', 'Blue Nile Trading', '0098765432');
        $this->postJson(self::ROUTE, ['question' => 'Where is the petty cash book?'], ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertCreated();
        $this->actingAs($owner, 'sanctum');
        $this->postJson(self::ROUTE, ['question' => 'Where is the petty cash book?'], $ha)->assertCreated();
        $customer = $owner->createToken('web')->plainTextToken;
        $this->app['auth']->forgetGuards();

        // Staff: a customer's token is nothing here; with a staff token, counted together, without the company or person.
        $staff = ['Authorization' => 'Bearer ' . $this->staffSignIn()];
        $this->getJson('/api/v1/staff/assist-questions', ['Authorization' => "Bearer {$customer}"])->assertUnauthorized();
        $list = $this->getJson('/api/v1/staff/assist-questions', $staff)->assertOk()->assertJsonPath('total', 2)->json('data');
        $this->assertEqualsCanonicalizing([[2, 2], [2, 1]], array_map(fn (array $r) => [$r['asked'], $r['companies']], $list));
        $cheque = collect($list)->firstWhere('companies', 1);
        // One of its two wordings, the latest.
        $this->assertSame('how do i void cheque [number] for [number] to [email] or [number]?', strtolower($cheque['question']));
        $this->assertEqualsCanonicalizing(['/banking', '/banking/cheques'], $cheque['pages']);
        $this->assertSame(['question', 'asked', 'companies', 'pages', 'last_asked'], array_keys($cheque));
        $this->assertStringNotContainsString('Abyssinia', json_encode($list, JSON_THROW_ON_ERROR));
        $this->getJson('/api/v1/staff/assist-questions?search=petty', $staff)->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.companies', 2);
        $this->assertSame(2, $this->owner()->table('staff_log')->where('action', 'assist_questions_listed')->count());

        // 90 days on, staff see none of them, and the daily removal takes them all.
        $this->owner()->table('assist_questions')->update(['created_at' => now()->subDays(91)]);
        $this->getJson('/api/v1/staff/assist-questions', $staff)->assertOk()->assertJsonPath('total', 0);
        $this->artisan('ledgerly:forget-assist-questions')->assertSuccessful();
        $this->assertSame(0, $this->owner()->table('assist_questions')->count());
    }

    public function test_switched_off_none_is_kept_and_the_company_s_own_are_removed_and_a_person_keeps_thirty_a_day(): void
    {
        [$owner, $a] = $this->company('owner@example.test', 'Abyssinia Coffee', '0012345678');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];
        $this->postJson(self::ROUTE, ['question' => 'How do I close the year?'], $ha)->assertCreated();
        [, $b] = $this->company('b@example.test', 'Blue Nile Trading', '0098765432');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $this->postJson(self::ROUTE, ['question' => 'How do I close the year?'], $hb)->assertCreated();
        $this->actingAs($owner, 'sanctum');

        $set = fn (array $assistant) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $ha)->json('version'), 'assistant' => $assistant], $ha)->assertOk();
        $audited = fn () => $this->owner()->table('audit_log')->where(['company_id' => $a, 'action' => 'updated', 'subject_type' => 'company'])->count();
        $before = $audited();
        $set(['questions' => false]);
        $this->assertSame($before + 1, $audited());
        $this->getJson('/api/v1/company', $ha)->assertOk()->assertJsonPath('can.assistant_questions', false)->assertJsonPath('assistant.questions', false);
        // A's are gone, B's stay.
        $this->assertSame([$b], $this->owner()->table('assist_questions')->pluck('company_id')->all());
        $this->postJson(self::ROUTE, ['question' => 'How do I close the year?'], $ha)->assertOk()->assertJsonPath('kept', false);
        $this->assertSame(1, $this->owner()->table('assist_questions')->count());

        // The assistant switched off: refused.
        $set(['questions' => true, 'enabled' => false]);
        $this->postJson(self::ROUTE, ['question' => 'How do I close the year?'], $ha)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $set(['enabled' => true]);

        // At most 30 a day for a person (the first question above was one); then nothing more that day.
        for ($i = 2; $i <= AssistQuestionController::PER_DAY; $i++) {
            $this->postJson(self::ROUTE, ['question' => "Question number {$i} about stock"], $ha)->assertCreated();
        }
        $this->postJson(self::ROUTE, ['question' => 'One question too many'], $ha)->assertOk()->assertJsonPath('kept', false);
        $this->assertSame(AssistQuestionController::PER_DAY - 1, $this->owner()->table('assist_questions')->where('company_id', $a)->count());
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name, string $tin): array
    {
        $user = User::query()->where('email', $email)->first() ?? $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => $tin, 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    private function staffSignIn(): string
    {
        $secret = Totp::generateSecret();
        $this->owner()->table('staff_users')->insert(['id' => (string) Str::uuid(), 'email' => 'support@ledgerly.example', 'name' => 'Hana Support',
            'password' => Hash::make('Correct-Horse-Battery-9'), 'mfa_secret' => Crypt::encryptString($secret)]);
        $this->defaultHeaders = [];

        return $this->postJson('/api/v1/staff/login', ['email' => 'support@ledgerly.example', 'password' => 'Correct-Horse-Battery-9',
            'code' => Totp::codeAt($secret, Totp::stepAt(now()->getTimestamp()))])->assertOk()->json('token');
    }
}
