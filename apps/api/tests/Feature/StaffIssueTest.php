<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Identity\Totp;
use App\Notifications\IssueReportUpdated;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Report an issue (127) in the staff console (066): staff, signed in from an allowed address, list the reports of every
 * company, open one with its screenshot and voice message, and mark it in progress, fixed or declined with a reply; the
 * reporter is emailed and can then confirm or reopen. A customer's token opens none of it, and every step is in the
 * staff log.
 */
final class StaffIssueTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const WEBM = "\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01webm-voice-message";

    public function test_staff_work_reports_from_every_company_and_the_reporter_is_told(): void
    {
        config(['attachments.root' => storage_path('framework/testing/attachments'), 'staff.allowed_ips' => ['127.0.0.1']]);
        $ours = $this->report('owner@example.test', 'Abyssinia Coffee', '/invoices?tab=overdue', 'The overdue tab is empty.');
        $theirs = $this->report('b@example.test', 'Blue Nile Traders', '/banking', 'Bank balance looks wrong.');
        $customer = \App\Models\User::query()->where('email', 'b@example.test')->firstOrFail()->createToken('web')->plainTextToken;
        $this->app['auth']->forgetGuards();

        $staff = ['Authorization' => 'Bearer ' . $this->staffSignIn()];

        // A customer's token is nothing here; a staff token sees both companies' reports.
        $this->getJson('/api/v1/staff/issues', ['Authorization' => "Bearer {$customer}"])->assertUnauthorized();
        $list = $this->getJson('/api/v1/staff/issues', $staff)->assertOk()->assertJsonPath('total', 2)->json('data');
        $this->assertEqualsCanonicalizing([$ours['id'], $theirs['id']], array_column($list, 'id'));
        $row = collect($list)->firstWhere('id', $ours['id']);
        $this->assertSame('Abyssinia Coffee', $row['company_name']);
        $this->assertTrue($row['has_voice']);
        $this->getJson('/api/v1/staff/issues?search=R-' . $ours['number'], $staff)->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $ours['id']);
        $this->getJson('/api/v1/staff/issues?search=overdue', $staff)->assertOk()->assertJsonPath('total', 1);

        // One report: page, voice message, and the file itself.
        $one = $this->getJson("/api/v1/staff/issues/{$ours['id']}", $staff)->assertOk()->assertJsonPath('page_path', '/invoices?tab=overdue')
            ->assertJsonPath('reporter_name', 'Abyssinia Coffee')->assertJsonCount(1, 'files')->json();
        $this->assertArrayNotHasKey('storage_key', $one['files'][0]);
        $file = $this->get("/api/v1/staff/issues/{$ours['id']}/files/{$one['files'][0]['id']}", $staff)->assertOk();
        $this->assertSame(self::WEBM, $file->streamedContent());
        $this->assertSame('nosniff', $file->headers->get('X-Content-Type-Options'));
        $this->getJson('/api/v1/staff/issues/' . Str::uuid(), $staff)->assertNotFound();

        // In progress: no email. Fixed: a note is needed, and the reporter is emailed.
        Notification::fake();
        $this->postJson("/api/v1/staff/issues/{$ours['id']}", ['status' => 'in_progress'], $staff)->assertOk()->assertJsonPath('emailed', false);
        $this->postJson("/api/v1/staff/issues/{$ours['id']}", ['status' => 'fixed'], $staff)->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->postJson("/api/v1/staff/issues/{$ours['id']}", ['status' => 'confirmed', 'body' => 'Done'], $staff)->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->postJson("/api/v1/staff/issues/{$ours['id']}", ['status' => 'fixed', 'body' => 'Overdue invoices show again.'], $staff)
            ->assertOk()->assertJsonPath('status', 'fixed')->assertJsonPath('emailed', true);
        Notification::assertSentOnDemand(IssueReportUpdated::class, function (IssueReportUpdated $n, array $channels, object $notifiable) use ($ours) {
            return $n->reportId === $ours['id'] && $n->status === 'fixed' && $notifiable->routeNotificationFor('mail') === ['owner@example.test' => 'Abyssinia Coffee'];
        });
        // A reply alone.
        $this->postJson("/api/v1/staff/issues/{$theirs['id']}", ['body' => 'Which bank account, please?'], $staff)->assertOk()->assertJsonPath('status', 'new');
        $this->postJson("/api/v1/staff/issues/{$theirs['id']}", [], $staff)->assertUnprocessable();

        // The groups: fixed waits for the reporter.
        $this->getJson('/api/v1/staff/issues?group=waiting', $staff)->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $ours['id']);
        $events = $this->getJson("/api/v1/staff/issues/{$ours['id']}", $staff)->json('events');
        $this->assertSame(['in_progress', 'fixed'], array_column($events, 'to_status'));
        $this->assertSame('Hana Support', $events[1]['author_name']);

        // Every step is in the staff log.
        $logged = $this->owner()->table('staff_log')->pluck('action')->all();
        foreach (['issue_reports_listed', 'issue_report_viewed', 'issue_file_opened', 'issue_report_updated'] as $action) {
            $this->assertContains($action, $logged);
        }

        // Signed out, the token opens nothing.
        $this->postJson('/api/v1/staff/logout', [], $staff)->assertOk();
        $this->getJson('/api/v1/staff/issues', $staff)->assertUnauthorized();
    }

    /** @return array{id: string, number: int} a report with a voice message, made by a new company's owner */
    private function report(string $email, string $name, string $path, string $note): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return $this->post('/api/v1/issue-reports', ['page_path' => $path, 'note' => $note, 'voice' => UploadedFile::fake()->createWithContent('voice.webm', self::WEBM)],
            ['X-Company-Id' => $company, 'Accept' => 'application/json'])->assertCreated()->json();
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
