<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Reports\ReportFilter;
use App\Domain\Reports\ReportService;
use App\Domain\Reports\SavedReports;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 10: a person's saved reports (045), each with its period and options, and a weekly or monthly email that
 * links to it. Row-level security shows each person only their own; someone else's id is a 404.
 */
final class SavedReportController extends Controller
{
    public function __construct(private readonly CurrentCompany $current, private readonly SavedReports $saved, private readonly AuditLogger $audit)
    {
    }

    public function index(): JsonResponse
    {
        $this->authorizeCompany('reports.view');

        return response()->json(['data' => DB::table('saved_reports')->where('company_id', $this->current->id())->where('user_id', auth()->id())
            ->orderBy('name')->limit(200)->get()->map(fn ($r) => $this->present($r))]);
    }

    public function show(string $savedReport): JsonResponse
    {
        $this->authorizeCompany('reports.view');

        return response()->json($this->present($this->find($savedReport)));
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $data = $this->validated($request);
        $id = (string) \Illuminate\Support\Str::uuid7();
        DB::table('saved_reports')->insert(['id' => $id, 'company_id' => $this->current->id(), 'user_id' => $request->user()->getKey(), ...$data]);
        $row = $this->find($id);
        $this->audit->record($this->current->id(), 'report_saved', 'saved_report', $id, null, $this->summary($row), userId: $request->user()->getKey());

        return response()->json($this->present($row), 201);
    }

    public function update(Request $request, string $savedReport): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $before = $this->find($savedReport);   // someone else's, or another company's: 404 before the body is read
        $data = $this->validated($request);
        DB::table('saved_reports')->where('id', $before->id)->update($data);
        $row = $this->find($before->id);
        $this->audit->record($this->current->id(), 'saved_report_changed', 'saved_report', $row->id, $this->summary($before), $this->summary($row), userId: $request->user()->getKey());

        return response()->json($this->present($row));
    }

    public function destroy(Request $request, string $savedReport): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $row = $this->find($savedReport);
        DB::table('saved_reports')->where('id', $row->id)->delete();
        $this->audit->record($this->current->id(), 'saved_report_removed', 'saved_report', $row->id, $this->summary($row), null, userId: $request->user()->getKey());

        return response()->json(['removed' => true]);
    }

    /** @return array<string, mixed> the columns to store */
    private function validated(Request $request): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:80'],
            'report' => ['required', Rule::in(SavedReports::REPORTS)],
            'period' => ['required', Rule::in(SavedReports::PERIODS)],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['required_if:period,custom', 'nullable', 'date_format:Y-m-d'],
            'schedule' => ['nullable', Rule::in(SavedReports::SCHEDULES)],
            'options' => ['nullable', 'array'],
            'options.*' => ['nullable', 'string', 'max:400'],   // a column list is the longest
        ]);
        $custom = $data['period'] === 'custom';
        $atADate = in_array($data['report'], SavedReports::AT_A_DATE, true);
        $from = $custom && ! $atADate ? ($data['from'] ?? null) : null;
        if ($custom && ! $atADate && $from === null) {
            throw ValidationException::withMessages(['from' => ['A custom period needs its first day.']]);
        }
        if ($from !== null && $data['to'] < $from) {
            throw ValidationException::withMessages(['to' => ['The period ends on or after it starts.']]);
        }
        $schedule = $data['schedule'] ?? 'none';

        return [
            'name' => trim($data['name']), 'report' => $data['report'], 'period' => $data['period'],
            'from_date' => $from, 'to_date' => $custom ? $data['to'] : null,
            'options' => json_encode((object) $this->options($data['report'], $data['options'] ?? []), JSON_THROW_ON_ERROR),   // {} when none, never []
            'schedule' => $schedule, 'next_send_on' => $this->saved->nextSend($schedule, $this->current->today()),
        ];
    }

    /**
     * Only the options the report takes, each one of its allowed values; an account or warehouse is loaded through
     * its company-scoped model (CLAUDE.md rule 4). A report with the Filter bar (SavedReports::FILTERS) keeps every
     * filter it takes, checked by the rules the report itself applies (ReportFilter): an id of another company is refused.
     *
     * @param array<string, mixed> $given @return array<string, string>
     */
    private function options(string $report, array $given): array
    {
        $out = [];
        foreach (SavedReports::OPTIONS[$report] ?? [] as $key => $allowed) {
            $value = $given[$key] ?? null;
            if ($value === null || $value === '') {
                continue;
            }
            $ok = match (true) {
                // A column list: each one a field of that report, in the order chosen.
                is_array($allowed) && isset($allowed['columns']) => is_string($value) && $value !== ''
                    && array_diff(explode(',', $value), $allowed['columns']) === [],
                // A date of a comparison (stored as YYYY-MM-DD, a real day).
                is_array($allowed) && isset($allowed['date']) => is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1
                    && \DateTimeImmutable::createFromFormat('!Y-m-d', $value)?->format('Y-m-d') === $value,
                // A whole number in a range (the ageing's days per period and number of periods).
                is_array($allowed) && isset($allowed['between']) => is_string($value) && ctype_digit($value)
                    && (int) $value >= $allowed['between'][0] && (int) $value <= $allowed['between'][1],
                $allowed !== 'uuid' => in_array($value, $allowed, true),
                $key === 'account_id' => \Illuminate\Support\Str::isUuid($value) && Account::query()->whereKey($value)->exists(),
                // A location, class or project: one of this company's, of that kind.
                in_array($key, Dimension::COLUMNS, true) => \Illuminate\Support\Str::isUuid($value)
                    && Dimension::query()->where(['id' => $value, 'kind' => array_search($key, Dimension::COLUMNS, true)])->exists(),
                default => \Illuminate\Support\Str::isUuid($value) && Warehouse::query()->whereKey($value)->exists(),
            };
            if (! $ok) {
                throw ValidationException::withMessages(["options.{$key}" => ['Choose one of the values this report offers.']]);
            }
            $out[$key] = $value;
        }
        if (isset(SavedReports::FILTERS[$report])) {
            $out += $this->filters(SavedReports::FILTERS[$report], $given);
        }
        // A general ledger of every account is too long to send: it is saved for an account, or with a filter.
        if ($report === 'general-ledger' && array_intersect_key($out, array_flip(ReportFilter::TAKES['general-ledger'])) === []) {
            throw ValidationException::withMessages(['options.account_id' => ['A general ledger is saved for an account, or with a filter.']]);
        }
        // The database keeps a report's options short (045): a long list of accounts or names is refused here, plainly.
        if (strlen(json_encode($out, JSON_THROW_ON_ERROR)) + 2 * count($out) > 1000) {
            throw ValidationException::withMessages(['options' => ['Too many choices to save with the report: choose fewer accounts or names.']]);
        }

        return $out;
    }

    /**
     * The Filter bar's choices a report takes (ReportFilter::TAKES), as the report checks them: their form, and every
     * id one of this company's. Kept as given, so the saved report opens with the same address.
     *
     * @param  array<string, mixed>  $given  @return array<string, string>
     */
    private function filters(string $report, array $given): array
    {
        $given = array_filter(array_intersect_key($given, array_flip(ReportFilter::TAKES[$report])), fn ($v) => $v !== null && $v !== '');
        $prefixed = fn (ValidationException $e) => ValidationException::withMessages(
            collect($e->errors())->mapWithKeys(fn ($messages, $key) => ["options.{$key}" => $messages])->all());
        try {
            $valid = validator($given, ReportFilter::rulesFor($report))->validate();
            ReportFilter::from($valid, $this->current->id(), app(ReportService::class));
        } catch (ValidationException $e) {
            throw $prefixed($e);
        }

        return array_map(fn ($v) => (string) $v, array_filter($valid, fn ($v) => $v !== null && $v !== ''));
    }

    private function find(string $id): object
    {
        if (! \Illuminate\Support\Str::isUuid($id)) {
            abort(404);
        }

        return DB::table('saved_reports')->where('company_id', $this->current->id())->where('user_id', auth()->id())->where('id', $id)->first() ?? abort(404);
    }

    /** @return array<string, mixed> a saved report with the dates its period covers today */
    private function present(object $r): array
    {
        $dates = $this->saved->period($this->current->id(), $r->period, $r->from_date, $r->to_date, $this->current->today());

        return ['id' => $r->id, 'name' => $r->name, 'report' => $r->report, 'period' => $r->period, 'period_label' => SavedReports::periodLabel($r->period),
            'from_date' => $r->from_date, 'to_date' => $r->to_date, 'options' => json_decode((string) $r->options, true) ?: (object) [],
            'schedule' => $r->schedule, 'next_send_on' => $r->next_send_on, 'last_sent_at' => $r->last_sent_at,
            'covers' => in_array($r->report, SavedReports::AT_A_DATE, true) ? ['as_of' => SavedReports::asOf($r->period, $dates, $this->current->today())] : $dates];
    }

    /** @return array<string, mixed> */
    private function summary(object $r): array
    {
        return ['name' => $r->name, 'report' => $r->report, 'period' => $r->period, 'from_date' => $r->from_date, 'to_date' => $r->to_date,
            'options' => json_decode((string) $r->options, true), 'schedule' => $r->schedule];
    }
}
