<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Support\IssueReports;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Report an issue (schema 127): anyone who works in the company (company.view) sends what looks wrong on a page, with a
 * screenshot, a voice message and the page's link, and follows it under My reports. Their reports are their own: row-level
 * security shows nobody else's. Evenbooks support staff answer from the staff console; when a report is fixed (or
 * declined) its reporter confirms it, or reopens it saying what is still wrong. Each step is in the audit log.
 */
final class IssueReportController extends Controller
{
    /** The lists of My reports: still with support, to check, and done. */
    private const GROUPS = [
        'open' => ['new', 'in_progress', 'reopened'],
        'check' => ['fixed', 'declined'],
        'closed' => ['confirmed', 'closed', 'withdrawn'],
    ];

    /** The reporter's answers, by status. */
    private const ANSWERS = ['confirmed' => 'issue_report_confirmed', 'closed' => 'issue_report_closed', 'reopened' => 'issue_report_reopened', 'withdrawn' => 'issue_report_withdrawn'];

    public function __construct(private readonly CurrentCompany $current, private readonly IssueReports $reports, private readonly AuditLogger $audit)
    {
    }

    /** Whether the button is shown here, and how many of one's reports wait to be checked. */
    public function status(): JsonResponse
    {
        $this->authorizeCompany('company.view');

        return response()->json([
            'enabled' => IssueReports::enabled($this->current->get()),
            'awaiting' => DB::table('issue_reports')->where('company_id', $this->current->id())->where('reporter_id', auth()->id())
                ->whereIn('status', self::GROUPS['check'])->count(),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $group = (string) ($request->validate(['group' => ['nullable', Rule::in(array_keys(self::GROUPS))]])['group'] ?? 'open');
        $mine = fn () => DB::table('issue_reports as r')->where('r.company_id', $this->current->id())->where('r.reporter_id', auth()->id());

        $counts = [];
        foreach (self::GROUPS as $name => $statuses) {
            $counts[$name] = $mine()->whereIn('r.status', $statuses)->count();
        }

        return response()->json([
            'data' => $mine()->whereIn('r.status', self::GROUPS[$group])->orderByDesc('r.created_at')->limit(200)
                ->get(['r.id', 'r.number', 'r.status', 'r.page_path', 'r.page_title', 'r.tab_label', 'r.note', 'r.created_at', 'r.updated_at'])
                ->map(fn ($r) => [...(array) $r, 'number' => (int) $r->number,
                    'note' => $r->note === null ? null : Str::limit($r->note, 200),
                    'has_screenshot' => DB::table('issue_report_files')->where(['report_id' => $r->id, 'kind' => 'screenshot'])->exists(),
                    'has_voice' => DB::table('issue_report_files')->where(['report_id' => $r->id, 'kind' => 'voice'])->exists()]),
            'counts' => $counts,
            'enabled' => IssueReports::enabled($this->current->get()),
        ]);
    }

    public function show(string $report): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $r = $this->own($report);

        return response()->json([
            'id' => $r->id, 'number' => (int) $r->number, 'status' => $r->status, 'page_path' => $r->page_path, 'page_title' => $r->page_title,
            'tab_label' => $r->tab_label, 'note' => $r->note, 'context' => json_decode((string) $r->context, true), 'created_at' => $r->created_at, 'updated_at' => $r->updated_at,
            'files' => DB::table('issue_report_files')->where(['company_id' => $r->company_id, 'report_id' => $r->id])->orderBy('created_at')
                ->get(['id', 'event_id', 'kind', 'content_type', 'size_bytes', 'duration_ms', 'created_at']),
            'events' => DB::table('issue_report_events')->where(['company_id' => $r->company_id, 'report_id' => $r->id])->orderBy('created_at')->orderBy('id')
                ->get(['id', 'actor', 'author_name', 'from_status', 'to_status', 'body', 'created_at']),
            'can' => [
                'confirm' => $r->status === 'fixed',
                'close' => $r->status === 'declined',
                'reopen' => in_array($r->status, self::GROUPS['check'], true),
                'withdraw' => $r->status === 'new',
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $company = $this->current->get();
        if (! IssueReports::enabled($company)) {
            return response()->json(['message' => 'Report an issue is switched off for this company.', 'type' => 'IssueReportsOff'], 403);
        }
        $data = $request->validate([
            'page_path' => ['required', 'string', 'max:2000'],
            'page_title' => ['nullable', 'string', 'max:200'],
            'tab_label' => ['nullable', 'string', 'max:100'],
            'note' => ['nullable', 'string', 'max:2000'],
            'context' => ['nullable', 'string', 'max:8000'],
            ...$this->fileRules(),
        ], $this->fileMessages());
        $path = IssueReports::cleanPath((string) $data['page_path']);
        if ($path === null) {
            throw ValidationException::withMessages(['page_path' => ['The page is a path inside Evenbooks.']]);
        }
        $note = trim((string) ($data['note'] ?? ''));
        if ($note === '' && ! $request->hasFile('voice') && ! $request->hasFile('screenshot')) {
            throw ValidationException::withMessages(['note' => ['Say what is wrong: record a voice message, type a note or send the screenshot.']]);
        }
        $this->checkFiles($request);
        $this->limit($request);

        $userId = (string) auth()->id();
        $row = ['company_id' => $company->getKey(), 'reporter_id' => $userId, 'page_path' => $path,
            'page_title' => self::text($data['page_title'] ?? null, 200), 'tab_label' => self::text($data['tab_label'] ?? null, 100),
            'note' => $note === '' ? null : $note, 'context' => json_encode((object) IssueReports::cleanContext($data['context'] ?? null), JSON_THROW_ON_ERROR)];
        $made = DB::table('issue_reports')->insertGetId($row, 'id');
        $number = (int) DB::table('issue_reports')->where(['company_id' => $company->getKey(), 'id' => $made])->value('number');
        $files = $this->storeFiles($request, $company->getKey(), (string) $made, null, $userId);

        $this->audit->record($company->getKey(), 'issue_report_created', 'issue_report', (string) $made, null,
            ['number' => $number, 'page_path' => $path, 'files' => $files], userId: $userId);

        return response()->json(['id' => $made, 'number' => $number, 'status' => 'new'], 201);
    }

    /** The reporter's answer: confirm the fix, accept the decline, reopen (saying what is still wrong), or withdraw. */
    public function answer(Request $request, string $report): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $r = $this->own($report);
        $data = $request->validate([
            'status' => ['required', Rule::in(array_keys(self::ANSWERS))],
            'body' => ['nullable', 'string', 'max:2000', 'required_if:status,reopened'],
            ...$this->fileRules(),
        ], ['body.required_if' => 'Say what is still wrong.', ...$this->fileMessages()]);
        if ($data['status'] !== 'reopened' && ($request->hasFile('voice') || $request->hasFile('screenshot'))) {
            throw ValidationException::withMessages(['status' => ['Files go with a reopened report only.']]);
        }
        if ($request->hasFile('voice') || $request->hasFile('screenshot')) {
            $this->checkFiles($request);
            $this->limit($request);
        }

        try {
            $event = (string) DB::selectOne('SELECT issue_report_answer(?, ?, ?) AS id', [$r->id, $data['status'], $data['body'] ?? null])->id;
        } catch (QueryException $e) {
            if ($e->getCode() === '23514') {
                throw ValidationException::withMessages(['status' => [self::refusal($r->status, $data['status'])]]);
            }
            throw $e;
        }
        $files = $this->storeFiles($request, $r->company_id, $r->id, $event, (string) auth()->id());
        $this->audit->record($r->company_id, self::ANSWERS[$data['status']], 'issue_report', $r->id, ['status' => $r->status],
            ['status' => $data['status'], 'files' => $files], reason: $data['body'] ?? null, userId: (string) auth()->id());

        return response()->json(['id' => $r->id, 'status' => $data['status']]);
    }

    /** A file of one's own report: its own type, never sniffed, never cached. */
    public function file(string $report, string $file): BinaryFileResponse
    {
        $this->authorizeCompany('company.view');
        $r = $this->own($report);
        $f = Str::isUuid($file) ? DB::table('issue_report_files')->where(['company_id' => $r->company_id, 'report_id' => $r->id, 'id' => $file])->first() : null;
        $path = $f === null ? null : $this->reports->path($r->company_id, $f->storage_key);
        if ($path === null || ! is_file($path)) {
            abort(404);
        }

        return response()->file($path, ['Content-Type' => $f->content_type, 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
    }

    /** One's own report in this company; anyone else's is not found. */
    private function own(string $id): object
    {
        $r = Str::isUuid($id) ? DB::table('issue_reports')->where(['company_id' => $this->current->id(), 'reporter_id' => auth()->id(), 'id' => $id])->first() : null;
        if ($r === null) {
            abort(404);
        }

        return $r;
    }

    /** @return array<string, list<string>> */
    private function fileRules(): array
    {
        $kb = intdiv((int) config('issue_reports.max_bytes'), 1024);

        return [
            'screenshot' => ['nullable', 'file', "max:{$kb}"],
            'voice' => ['nullable', 'file', "max:{$kb}"],
            'voice_ms' => ['nullable', 'integer', 'between:0,' . ((int) config('issue_reports.voice_seconds') + 5) * 1000],
        ];
    }

    /** @return array<string, string> */
    private function fileMessages(): array
    {
        return ['screenshot.max' => 'The screenshot is 5 MB at most.', 'voice.max' => 'The voice message is 5 MB at most.',
            'voice_ms.between' => 'A voice message is ' . (int) (config('issue_reports.voice_seconds') / 60) . ' minutes at most.'];
    }

    /** Each file sent is what it should be, before anything is kept. */
    private function checkFiles(Request $request): void
    {
        foreach (['screenshot', 'voice'] as $kind) {
            if ($request->hasFile($kind)) {
                $this->reports->check($kind, $request->file($kind));
            }
        }
    }

    /** @return list<string> the kinds of file kept */
    private function storeFiles(Request $request, string $companyId, string $reportId, ?string $eventId, string $userId): array
    {
        $kept = [];
        foreach (['screenshot', 'voice'] as $kind) {
            if ($request->hasFile($kind)) {
                $this->reports->store($companyId, $reportId, $eventId, $kind, $request->file($kind), $userId,
                    $kind === 'voice' && $request->filled('voice_ms') ? (int) $request->input('voice_ms') : null);
                $kept[] = $kind;
            }
        }

        return $kept;
    }

    private function limit(Request $request): void
    {
        $key = 'issue-reports:' . $request->user()->getKey();
        if (RateLimiter::tooManyAttempts($key, (int) config('issue_reports.per_hour'))) {
            throw ValidationException::withMessages(['note' => ['Many reports were sent in the last hour: try again later.']]);
        }
        RateLimiter::hit($key, 3600);
    }

    private static function text(mixed $value, int $max): ?string
    {
        $text = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string) $value));

        return $text === '' ? null : mb_substr($text, 0, $max);
    }

    private static function refusal(string $from, string $to): string
    {
        return match (true) {
            $to === 'withdrawn' => 'Only a report support has not started on can be withdrawn.',
            $to === 'confirmed' => 'Only a report marked fixed can be confirmed.',
            $to === 'closed' => 'Only a declined report can be closed.',
            default => $from === 'reopened' ? 'This report is reopened already.' : 'A report is reopened once support has marked it fixed or declined.',
        };
    }
}
