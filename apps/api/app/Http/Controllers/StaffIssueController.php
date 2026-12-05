<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Staff\StaffLog;
use App\Domain\Support\IssueReports;
use App\Notifications\IssueReportUpdated;
use App\Support\ClientAddress;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * The reports sent with Report an issue (schema 127), worked by Evenbooks support staff in the staff console (066):
 * the list across companies, one report with its screenshot, voice message, page and thread, and the answer: in
 * progress, fixed or declined, with a reply. The reporter is emailed when it is fixed or declined, or gets a reply.
 * Everything is read and written through functions the database checks the staff token in; every step is in the staff log.
 * A report is what its reporter chose to send; it opens nothing else of the company's books.
 */
final class StaffIssueController extends Controller
{
    public function __construct(private readonly IssueReports $reports)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'group' => ['nullable', Rule::in(['open', 'waiting', 'closed', 'all'])],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'between:1,1000'],
        ]);
        $page = (int) ($data['page'] ?? 1);
        $staff = $request->attributes->get('staff');

        return DB::transaction(function () use ($request, $data, $page, $staff) {
            $rows = DB::select('SELECT * FROM staff_issue_reports(?, ?, ?, ?, ?)', [$request->attributes->get('staff_token_hash'), $data['group'] ?? 'open',
                (string) ($data['search'] ?? ''), 50, ($page - 1) * 50]);
            StaffLog::write($staff->staff_id, null, null, 'issue_reports_listed', ['group' => $data['group'] ?? 'open', 'search' => (string) ($data['search'] ?? '')], ClientAddress::of($request));

            return response()->json([
                'data' => array_map(function (object $r) {
                    $row = (array) $r;
                    unset($row['total']);

                    return [...$row, 'number' => (int) $r->number];
                }, $rows),
                'total' => $rows === [] ? 0 : (int) $rows[0]->total,
                'page' => $page,
            ]);
        });
    }

    public function show(Request $request, string $report): JsonResponse
    {
        $staff = $request->attributes->get('staff');
        $hash = $request->attributes->get('staff_token_hash');

        return DB::transaction(function () use ($request, $report, $staff, $hash) {
            $r = Str::isUuid($report) ? DB::selectOne('SELECT * FROM staff_issue_report(?, ?)', [$hash, $report]) : null;
            if ($r === null) {
                return response()->json(['message' => 'No such report.'], 404);
            }
            StaffLog::write($staff->staff_id, null, $r->company_id, 'issue_report_viewed', ['report' => $r->id, 'number' => (int) $r->number], ClientAddress::of($request));

            return response()->json([...(array) $r, 'number' => (int) $r->number, 'context' => json_decode((string) $r->context, true),
                'files' => array_map(fn (object $f) => ['id' => $f->id, 'event_id' => $f->event_id, 'kind' => $f->kind, 'content_type' => $f->content_type,
                    'size_bytes' => (int) $f->size_bytes, 'duration_ms' => $f->duration_ms === null ? null : (int) $f->duration_ms, 'created_at' => $f->created_at],
                    DB::select('SELECT * FROM staff_issue_files(?, ?)', [$hash, $r->id])),
                'events' => DB::select('SELECT * FROM staff_issue_events(?, ?)', [$hash, $r->id])]);
        });
    }

    /** A screenshot or voice message of a report: its own type, never sniffed, never cached. */
    public function file(Request $request, string $report, string $file): BinaryFileResponse|JsonResponse
    {
        $staff = $request->attributes->get('staff');
        $f = ! Str::isUuid($report) || ! Str::isUuid($file) ? null : DB::transaction(function () use ($request, $report, $file, $staff) {
            $found = collect(DB::select('SELECT * FROM staff_issue_files(?, ?)', [$request->attributes->get('staff_token_hash'), $report]))->firstWhere('id', $file);
            if ($found !== null) {
                StaffLog::write($staff->staff_id, null, $found->company_id, 'issue_file_opened', ['report' => $report, 'file' => $file, 'kind' => $found->kind], ClientAddress::of($request));
            }

            return $found;
        });
        $path = $f === null ? null : $this->reports->path($f->company_id, $f->storage_key);
        if ($path === null || ! is_file($path)) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        return response()->file($path, ['Content-Type' => $f->content_type, 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
    }

    /** In progress, fixed or declined, and/or a reply. Fixed and declined say what was done or why. */
    public function update(Request $request, string $report): JsonResponse
    {
        if (! Str::isUuid($report)) {
            return response()->json(['message' => 'No such report.'], 404);
        }
        $data = $request->validate([
            'status' => ['nullable', Rule::in(['in_progress', 'fixed', 'declined'])],
            'body' => ['nullable', 'string', 'max:2000', 'required_if:status,fixed,declined', 'required_without:status'],
        ], ['body.required_if' => 'Say what was done, or why it is declined: the reporter reads it.', 'body.required_without' => 'Write a reply or choose a status.']);
        $staff = $request->attributes->get('staff');

        $done = DB::transaction(function () use ($request, $report, $data, $staff) {
            try {
                $row = DB::selectOne('SELECT * FROM staff_issue_update(?, ?, ?, ?)', [$request->attributes->get('staff_token_hash'), $report, $data['status'] ?? null, $data['body'] ?? null]);
            } catch (QueryException $e) {
                if ($e->getCode() === 'P0002') {
                    return null;
                }
                if ($e->getCode() === '23514') {
                    throw ValidationException::withMessages(['status' => ['A report moves from new or reopened to in progress, fixed or declined; once its reporter has confirmed, closed or withdrawn it, it is done.']]);
                }
                throw $e;
            }
            StaffLog::write($staff->staff_id, null, $row->company_id, 'issue_report_updated', ['report' => $report, 'number' => (int) $row->number, 'status' => $data['status'] ?? null],
                ClientAddress::of($request));

            return $row;
        });
        if ($done === null) {
            return response()->json(['message' => 'No such report.'], 404);
        }

        // Told by email when there is something to check or read; a move to "in progress" alone is not worth an email.
        $emailed = false;
        if (($data['status'] ?? null) !== 'in_progress' || ($data['body'] ?? '') !== '') {
            try {
                Notification::route('mail', [$done->reporter_email => $done->reporter_name])
                    ->notify(new IssueReportUpdated($report, (int) $done->number, (string) $done->status, $data['body'] ?? null));
                $emailed = true;
            } catch (\Throwable $e) {
                report($e);   // the answer is kept; the reporter sees it under My reports
            }
        }

        return response()->json(['id' => $report, 'status' => $done->status, 'emailed' => $emailed]);
    }
}
