<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Support\IssueReports;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Report an issue (127): a report with a screenshot, a voice message, a note and the page's link (secrets taken out of
 * it). Files are kept by their content; each person sees only their own reports, in the company they reported in;
 * another company's member, or a colleague, finds nothing. The reporter confirms a fix, closes a decline, reopens with a
 * reason or withdraws a new report, and nothing else; each step is audited. The company may switch it off, and so may
 * the testing phase's setting.
 */
final class IssueReportTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const WEBM = "\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01webm-voice-message";

    protected function setUp(): void
    {
        parent::setUp();
        config(['attachments.root' => storage_path('framework/testing/attachments')]);
    }

    public function test_a_report_keeps_the_page_its_files_and_the_reporters_answers(): void
    {
        [$user, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $this->getJson('/api/v1/issue-reports/status', $h)->assertOk()->assertJsonPath('enabled', true)->assertJsonPath('awaiting', 0);

        // Nothing said at all: refused. A file that is not what it says: refused.
        $this->post('/api/v1/issue-reports', ['page_path' => '/invoices'], $h)->assertUnprocessable()->assertJsonValidationErrors('note');
        $this->post('/api/v1/issue-reports', ['page_path' => '/invoices', 'voice' => UploadedFile::fake()->createWithContent('voice.webm', "ID3\x03\x00\x00mp3")], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('voice');
        $this->post('/api/v1/issue-reports', ['page_path' => '/invoices', 'screenshot' => UploadedFile::fake()->createWithContent('shot.png', self::WEBM)], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('screenshot');
        // Another site, or a path that a browser reads as one: refused.
        foreach (['https://evil.example/x', '//evil.example/x', '/\\evil.example', 'invoices'] as $bad) {
            $this->post('/api/v1/issue-reports', ['page_path' => $bad, 'note' => 'Wrong'], $h)->assertUnprocessable()->assertJsonValidationErrors('page_path');
        }

        $made = $this->post('/api/v1/issue-reports', [
            'page_path' => '/reports/profit-and-loss?tab=compare&token=abc123&from=2026-07-08#top',
            'page_title' => 'Profit and loss · Evenbooks', 'tab_label' => 'Compare',
            'note' => 'The Compare tab cuts off the last column.',
            'context' => json_encode(['viewport' => '1366x768', 'browser' => 'Chrome 131', 'errors' => ['TypeError: x is undefined'], 'cookie' => 'secret=1']),
            'screenshot' => UploadedFile::fake()->createWithContent('screen.png', $this->png()),
            'voice' => UploadedFile::fake()->createWithContent('voice.webm', self::WEBM), 'voice_ms' => 4200,
        ], $h)->assertCreated()->assertJsonPath('status', 'new');
        $id = $made->json('id');
        $this->assertGreaterThan(0, $made->json('number'));

        $report = $this->getJson("/api/v1/issue-reports/{$id}", $h)->assertOk()
            ->assertJsonPath('page_path', '/reports/profit-and-loss?tab=compare&from=2026-07-08#top')   // the one-time secret is not kept
            ->assertJsonPath('tab_label', 'Compare')->assertJsonPath('context.viewport', '1366x768')->assertJsonPath('context.errors.0', 'TypeError: x is undefined')
            ->assertJsonMissingPath('context.cookie')->assertJsonCount(2, 'files')->assertJsonPath('can.withdraw', true)->assertJsonPath('can.confirm', false)->json();
        $voice = collect($report['files'])->firstWhere('kind', 'voice');
        $this->assertSame('audio/webm', $voice['content_type']);
        $this->assertSame(4200, $voice['duration_ms']);

        // The file comes back exactly, never sniffed or cached, from the private folder.
        $file = $this->get("/api/v1/issue-reports/{$id}/files/{$voice['id']}", $h)->assertOk();
        $this->assertSame(self::WEBM, $file->streamedContent());
        $this->assertSame('audio/webm', $file->headers->get('Content-Type'));
        $this->assertSame('nosniff', $file->headers->get('X-Content-Type-Options'));
        $this->assertStringContainsString('no-store', (string) $file->headers->get('Cache-Control'));
        $key = (string) $this->owner()->table('issue_report_files')->where('id', $voice['id'])->value('storage_key');
        $this->assertFileExists(config('attachments.root') . DIRECTORY_SEPARATOR . $company . DIRECTORY_SEPARATOR . 'issues' . DIRECTORY_SEPARATOR . $key);

        // Listed under My reports, still with support.
        $this->getJson('/api/v1/issue-reports', $h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.has_voice', true)
            ->assertJsonPath('data.0.has_screenshot', true)->assertJsonPath('counts.open', 1);

        // Not fixed yet: nothing to confirm, nothing to reopen.
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'confirmed'], $h)->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'reopened', 'body' => 'Still wrong'], $h)->assertUnprocessable();

        // Support marks it fixed (the staff function, as the staff console does); the reporter then checks it.
        $this->staffMoves($id, 'fixed', 'Columns now fit at 1366 pixels.');
        $this->getJson('/api/v1/issue-reports/status', $h)->assertJsonPath('awaiting', 1);
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'reopened'], $h)->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->post("/api/v1/issue-reports/{$id}/answer", ['status' => 'reopened', 'body' => 'Still cut off at 1280 pixels.',
            'screenshot' => UploadedFile::fake()->createWithContent('again.png', $this->png())], $h)->assertOk()->assertJsonPath('status', 'reopened');
        $this->staffMoves($id, 'fixed', 'Fixed at every width now.');
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'confirmed'], $h)->assertOk();
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'reopened', 'body' => 'Again'], $h)->assertUnprocessable();

        $done = $this->getJson("/api/v1/issue-reports/{$id}", $h)->assertOk()->assertJsonPath('status', 'confirmed')->assertJsonCount(3, 'files')->json();
        $this->assertSame(['fixed', 'reopened', 'fixed', 'confirmed'], array_column($done['events'], 'to_status'));
        $this->assertSame('Still cut off at 1280 pixels.', $done['events'][1]['body']);
        $this->getJson('/api/v1/issue-reports?group=closed', $h)->assertOk()->assertJsonCount(1, 'data');

        // Withdrawn while new; a report made elsewhere cannot be withdrawn twice.
        $second = $this->postJson('/api/v1/issue-reports', ['page_path' => '/banking', 'note' => 'Sent by mistake'], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/issue-reports/{$second}/answer", ['status' => 'withdrawn'], $h)->assertOk();
        $this->postJson("/api/v1/issue-reports/{$second}/answer", ['status' => 'withdrawn'], $h)->assertUnprocessable();

        // Every step is in the company's audit log.
        $actions = $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'issue_report'])->pluck('action')->all();
        foreach (['issue_report_created', 'issue_report_reopened', 'issue_report_confirmed', 'issue_report_withdrawn'] as $action) {
            $this->assertContains($action, $actions);
        }
    }

    public function test_reports_are_their_reporters_own_in_their_own_company(): void
    {
        [$b, $other] = $this->company('b@example.test', 'Blue Nile Traders');
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $id = $this->post('/api/v1/issue-reports', ['page_path' => '/invoices', 'note' => 'The Save button is too small.',
            'screenshot' => UploadedFile::fake()->createWithContent('screen.png', $this->png())], $h)->assertCreated()->json('id');
        $file = $this->getJson("/api/v1/issue-reports/{$id}", $h)->json('files.0.id');

        // A colleague in the same company sees none of it.
        $colleague = $this->createUser('Colleague', 'colleague@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $colleague->getKey(), 'role' => 'accountant']);
        $this->actingAs($colleague, 'sanctum');
        $this->getJson('/api/v1/issue-reports', $h)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/issue-reports/{$id}", $h)->assertNotFound();
        $this->get("/api/v1/issue-reports/{$id}/files/{$file}", $h)->assertNotFound();
        $this->postJson("/api/v1/issue-reports/{$id}/answer", ['status' => 'withdrawn'], $h)->assertNotFound();

        // Another company's owner neither, in their own company or by naming this one.
        $this->actingAs(User::query()->findOrFail($b), 'sanctum');
        $hb = ['X-Company-Id' => $other, 'Accept' => 'application/json'];
        $this->getJson('/api/v1/issue-reports', $hb)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/issue-reports/{$id}", $hb)->assertNotFound();
        $this->get("/api/v1/issue-reports/{$id}/files/{$file}", $hb)->assertNotFound();
        $this->getJson("/api/v1/issue-reports/{$id}", $h)->assertForbidden();
        $this->assertSame(1, $this->owner()->table('issue_reports')->count());
    }

    public function test_the_company_and_the_testing_phase_can_switch_it_off(): void
    {
        [$user, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];

        $settings = $this->getJson('/api/v1/company', $h)->assertOk()->assertJsonPath('issue_reports', true)->assertJsonPath('options.issue_reports', true);
        $this->putJson('/api/v1/company', ['version' => $settings->json('version'), 'issue_reports' => false], $h)->assertOk()->assertJsonPath('issue_reports', false);
        $this->getJson('/api/v1/issue-reports/status', $h)->assertJsonPath('enabled', false);
        $this->postJson('/api/v1/issue-reports', ['page_path' => '/invoices', 'note' => 'Too small'], $h)->assertForbidden()->assertJsonPath('type', 'IssueReportsOff');
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_type' => 'company', 'action' => 'updated'])->pluck('after')
            ->contains(fn ($after) => str_contains((string) $after, 'issue_reports')), 'switching it off is audited');

        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'issue_reports' => true], $h)->assertOk();
        config(['issue_reports.enabled' => false]);
        $this->getJson('/api/v1/issue-reports/status', $h)->assertJsonPath('enabled', false);
        $this->postJson('/api/v1/issue-reports', ['page_path' => '/invoices', 'note' => 'Too small'], $h)->assertForbidden();
    }

    public function test_the_page_link_and_the_details_are_cleaned(): void
    {
        $this->assertSame('/a?tab=x#y', IssueReports::cleanPath('/a?tab=x&TOKEN=1&code=2#y'));
        $this->assertSame('/settings?tab=company', IssueReports::cleanPath(' /settings?tab=company '));
        $this->assertNull(IssueReports::cleanPath('/a b'));
        $this->assertNull(IssueReports::cleanPath('javascript:alert(1)'));
        $this->assertSame(['viewport' => '1x1'], IssueReports::cleanContext('{"viewport":"1x1","html":"<b>"}'));
        $this->assertSame([], IssueReports::cleanContext('not json'));
        $this->assertCount(5, IssueReports::cleanContext(['errors' => array_fill(0, 9, 'e')])['errors']);
    }

    /** @return array{0: string, 1: string} the owner's id and their new company's */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [(string) $user->getKey(), (string) $company];
    }

    /** What the staff console does, straight through the database function with a staff token of the test's own. */
    private function staffMoves(string $report, string $to, string $body): void
    {
        $token = $this->staffToken();
        $this->owner()->select('SELECT * FROM staff_issue_update(?, ?, ?, ?)', [hash('sha256', $token), $report, $to, $body]);
    }

    private ?string $token = null;

    private function staffToken(): string
    {
        if ($this->token === null) {
            $staff = (string) Str::uuid();
            $this->owner()->table('staff_users')->insert(['id' => $staff, 'email' => 'support@ledgerly.example', 'name' => 'Hana Support',
                'password' => '$2y$12$abcdefghijklmnopqrstuuNw2oSj1lB8rM7i3e6t4mY2wQyQ1rS2u', 'mfa_secret' => str_repeat('x', 40)]);
            $this->token = bin2hex(random_bytes(32));
            $this->owner()->table('staff_tokens')->insert(['staff_id' => $staff, 'token_hash' => hash('sha256', $this->token), 'expires_at' => $this->owner()->raw("now() + interval '1 hour'")]);
        }

        return $this->token;
    }

    private function png(): string
    {
        return (string) base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
    }
}
