<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Reports\AnalysisReports;
use App\Domain\Reports\ReportFilter;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Module 10, management reports: profit by location, class or project; sales and purchases by party, item or month. */
final class AnalysisReportController extends Controller
{
    public function __construct(private readonly CurrentCompany $current, private readonly AnalysisReports $reports)
    {
    }

    public function profitByDimension(Request $request): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $kind = $request->validate(['kind' => ['nullable', Rule::in(array_keys(AnalysisReports::DIMENSIONS))]])['kind'] ?? 'location';
        [$from, $to] = $this->period($request);
        // Step 12, the Filter: accounts, the location, class or project (each one, or none), a tag.
        $filter = ReportFilter::of($request, 'profit-by-dimension', $this->current->id());

        return response()->json(['kind' => $kind, 'from' => $from, 'to' => $to, 'currency' => $this->current->get()->base_currency, 'filtered' => $filter->any(),
            ...$this->reports->profitByDimension($this->current->id(), $kind, $from, $to, $filter)]);
    }

    /** The report put together by the reader (CustomReport): rows, columns, figure and filters from fixed lists. */
    public function custom(Request $request, \App\Domain\Reports\CustomReport $report): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $o = $request->validate([
            'rows' => ['nullable', Rule::in(\App\Domain\Reports\CustomReport::ROWS)],
            'columns' => ['nullable', Rule::in(\App\Domain\Reports\CustomReport::COLUMNS)],
            'measure' => ['nullable', Rule::in(\App\Domain\Reports\CustomReport::MEASURES)],
        ]);
        // Its filters are the Filter bar's (step 12, ReportFilter::TAKES): accounts, a kind of account, the location,
        // class or project (each one of this company's, or none), a tag. Every id is loaded through the company.
        $filter = ReportFilter::of($request, 'custom', $this->current->id());
        // Month or quarter columns over all dates would be hundreds of columns: those stay within five years.
        $byPeriod = in_array($o['columns'] ?? 'total', ['month', 'quarter'], true);
        [$from, $to] = $this->period($request, $byPeriod ? 1830 : null);
        $options = ['rows' => $o['rows'] ?? 'account', 'columns' => $o['columns'] ?? 'total', 'measure' => $o['measure'] ?? 'natural',
            'account_type' => $filter->accountType, 'project_id' => $filter->dimensions['project_id'] ?? null,
            'location_id' => $filter->dimensions['location_id'] ?? null, 'class_id' => $filter->dimensions['class_id'] ?? null];

        return response()->json(['from' => $from, 'to' => $to, 'currency' => $this->current->get()->base_currency, 'options' => $options, 'filtered' => $filter->any(),
            ...$report->run($this->current->id(), $from, $to, $options, (string) $this->current->get()->calendar, $filter)]);
    }

    public function sales(Request $request): JsonResponse
    {
        return $this->documents($request, 'sales');
    }

    public function purchases(Request $request): JsonResponse
    {
        return $this->documents($request, 'purchases');
    }

    private function documents(Request $request, string $side): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $groups = $side === 'sales' ? AnalysisReports::GROUPS : array_values(array_diff(AnalysisReports::GROUPS, ['salesperson']));
        $group = $request->validate(['group' => ['nullable', Rule::in($groups)]])['group'] ?? 'contact';
        [$from, $to] = $this->period($request);
        // The Filter (step 12, ReportFilter::TAKES): the customers or suppliers, an item, a salesperson (sales only), a
        // document by its number, a class or location. Every id is loaded through the company before anything is read.
        $filter = ReportFilter::of($request, $side, $this->current->id());
        $dims = $filter->statementDims();
        // The documents behind one row, when a row is asked for (its amount was clicked): checked before anything is read.
        $detail = $request->filled('row')
            ? ['detail' => ['row' => (string) $request->query('row'), ...$this->reports->rowDocuments($this->current->id(), $side, $group, $from, $to, $dims, $this->row($request, $group), $filter)]]
            : [];

        return response()->json(['side' => $side, 'group' => $group, 'from' => $from, 'to' => $to, 'currency' => $this->current->get()->base_currency, 'filtered' => $filter->any(),
            ...$this->reports->documents($this->current->id(), $side, $group, $from, $to, $dims, $filter), ...$detail]);
    }

    /**
     * The row whose documents are asked for, by the key the report gave it: a customer, supplier or item of this
     * company (loaded through the company), a salesperson of one of its documents, "none" for the lines with no item
     * or the documents with no salesperson, or a month (YYYY-MM, turned into its first and last day here).
     *
     * @return string|array{0: string, 1: string}|null
     */
    private function row(Request $request, string $group): string|array|null
    {
        $row = (string) $request->validate(['row' => ['required', 'string', 'max:36', 'regex:/^(none|\d{4}-(0[1-9]|1[0-2])|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/']])['row'];
        $refuse = fn () => throw ValidationException::withMessages(['row' => ['No such row on this report.']]);
        if ($group === 'month') {
            if (strlen($row) !== 7) {
                $refuse();
            }
            $first = new \DateTimeImmutable($row . '-01');

            return [$first->format('Y-m-d'), $first->modify('last day of this month')->format('Y-m-d')];
        }
        if ($row === 'none') {
            return $group === 'contact' ? $refuse() : null;
        }
        if (strlen($row) !== 36) {
            $refuse();
        }
        $own = match ($group) {
            'contact' => \App\Domain\Sales\Models\Contact::query()->whereKey($row)->exists(),
            'item' => \App\Domain\Inventory\Models\Item::query()->whereKey($row)->exists(),
            default => DB::table('documents')->where(['company_id' => $this->current->id(), 'salesperson_id' => $row])->exists(),
        };

        return $own ? strtolower($row) : $refuse();
    }

    /** @return array{0: string, 1: string} the current fiscal year to today unless given; any span unless $maxDays */
    private function period(Request $request, ?int $maxDays = null): array
    {
        $q = $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d']]);
        $to = $q['to'] ?? $this->current->today();
        $from = $q['from'] ?? (DB::table('fiscal_years')->where('company_id', $this->current->id())->where('starts_on', '<=', $to)->where('ends_on', '>=', $to)->value('starts_on')
            ?? (new \DateTimeImmutable($to))->modify('first day of this month')->format('Y-m-d'));
        if ($to < $from) {
            throw ValidationException::withMessages(['to' => ['A report ends on or after it starts.']]);
        }
        if ($maxDays !== null && (new \DateTimeImmutable($from))->diff(new \DateTimeImmutable($to))->days > $maxDays) {
            throw ValidationException::withMessages(['to' => ['Monthly or quarterly columns cover up to five years: choose a shorter period, or a total column.']]);
        }

        return [(string) $from, $to];
    }
}
