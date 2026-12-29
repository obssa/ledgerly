<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Support\ReportPeriods;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Module 10, saved and scheduled reports (045): which reports can be saved, their options, what a rolling period
 * covers on a given day, and when a schedule sends next. The lists mirror the database's checks.
 */
final class SavedReports
{
    public const REPORTS = ['profit-and-loss', 'balance-sheet', 'trial-balance', 'general-ledger', 'cash-flow', 'changes-in-equity',
        'financial-health', 'profit-by-dimension', 'sales', 'purchases', 'ar-ageing', 'ap-ageing', 'inventory-valuation', 'stock-movement', 'stock-ageing', 'custom',
        'transaction-list', 'invoice-list', 'open-invoices', 'bill-list', 'unpaid-bills', 'payments-received', 'payments-made'];

    /** Reports of one date (the period's last day): the rest cover the period. */
    public const AT_A_DATE = ['balance-sheet', 'trial-balance', 'ar-ageing', 'ap-ageing', 'inventory-valuation', 'stock-ageing'];

    /** A custom range, or any report period the pages offer (ReportPeriods, schema 105); year_to_date is kept for older saves. */
    public const PERIODS = ['custom', 'year_to_date', ...ReportPeriods::PRESETS];

    public const SCHEDULES = ['none', 'weekly', 'monthly'];

    /** The options each report takes, and the values allowed (a list, or 'uuid'). */
    public const OPTIONS = [
        // The financial statements keep their comparisons (up to three periods or dates: a quick choice, a preset or
        // dates), the change columns, and the profit and loss its basis, Display columns by and % of income.
        'profit-and-loss' => ['by' => ['total', 'month', 'quarter', 'year', 'contact', 'location', 'class', 'project'], 'pct' => ['1'],
            'basis' => ['accrual', 'cash']] + self::COMPARE_RANGE,
        'cash-flow' => ['method' => ['indirect', 'direct']] + self::COMPARE_RANGE,
        'balance-sheet' => ['pct' => ['1'], 'fx' => ['1'], 'rows' => ReportService::TB_ROWS, 'codes' => ['hide']] + self::COMPARE_AS_OF,
        'trial-balance' => ['fx' => ['1'], 'rows' => ReportService::TB_ROWS, 'codes' => ['hide']] + self::COMPARE_AS_OF,
        // The general ledger keeps its columns; its account and the rest of its Filter are FILTERS'.
        'general-ledger' => ['cols' => ['columns' => ReportService::LEDGER_COLUMNS]],
        // The ageing: summary or detail, the periods (days per period, how many), the detail's columns and grouping.
        'ar-ageing' => self::AGEING_OPTIONS + self::COMPARE_AS_OF, 'ap-ageing' => self::AGEING_OPTIONS + self::COMPARE_AS_OF,
        'profit-by-dimension' => ['kind' => ['location', 'class', 'project']] + self::COMPARE_RANGE,
        'changes-in-equity' => self::COMPARE_RANGE,
        'inventory-valuation' => self::COMPARE_AS_OF,
        'sales' => ['group' => ['contact', 'item', 'month', 'salesperson']] + self::COMPARE_RANGE,
        'purchases' => ['group' => ['contact', 'item', 'month']] + self::COMPARE_RANGE,
        // The stock reports' item and warehouse, and the custom report's accounts, kind, dimensions and tag, are FILTERS'.
        'custom' => ['rows' => CustomReport::ROWS, 'columns' => CustomReport::COLUMNS, 'measure' => CustomReport::MEASURES] + self::COMPARE_RANGE,
        // The transaction reports keep their Customize choices: columns (in order), sort, direction, grouping, status.
        'transaction-list' => self::TX_OPTIONS, 'open-invoices' => self::TX_OPTIONS, 'unpaid-bills' => self::TX_OPTIONS,
        'payments-received' => self::TX_OPTIONS, 'payments-made' => self::TX_OPTIONS,
        'invoice-list' => self::TX_OPTIONS + ['status' => ['open', 'overdue', 'paid', 'draft', 'void']],
        'bill-list' => self::TX_OPTIONS + ['status' => ['open', 'overdue', 'paid', 'draft', 'void']],
    ];

    /**
     * The reports whose Filter bar (ReportFilter, step 11) is saved with them, by the name ReportFilter::TAKES knows each by:
     * every filter the report takes is kept, checked as the report itself checks it.
     */
    public const FILTERS = ['general-ledger' => 'general-ledger', 'transaction-list' => 'transactions', 'invoice-list' => 'invoices',
        'open-invoices' => 'open_invoices', 'bill-list' => 'bills', 'unpaid-bills' => 'unpaid_bills',
        'payments-received' => 'payments_received', 'payments-made' => 'payments_made',
        // Step 12: every other report that can be saved keeps its Filter too.
        'trial-balance' => 'trial-balance', 'balance-sheet' => 'balance-sheet', 'profit-and-loss' => 'profit-and-loss', 'cash-flow' => 'cash-flow',
        'changes-in-equity' => 'changes-in-equity', 'ar-ageing' => 'ar-ageing', 'ap-ageing' => 'ap-ageing', 'sales' => 'sales', 'purchases' => 'purchases',
        'stock-movement' => 'stock-movement', 'stock-ageing' => 'stock-ageing', 'inventory-valuation' => 'inventory-valuation',
        'profit-by-dimension' => 'profit-by-dimension', 'custom' => 'custom'];

    private const RANGE_KINDS = ['none', 'previous_period', 'previous_year', 'two_years_ago', 'custom', ...ReportPeriods::PRESETS];

    private const AS_OF_KINDS = ['none', 'previous_month', 'previous_quarter', 'previous_year', 'two_years_ago', 'custom', 'yesterday',
        'end_of_last_week', 'end_of_last_month', 'end_of_last_quarter', 'end_of_last_year', 'end_of_last_fiscal_year'];

    private const DIFFS = ['none', 'amount', 'pct', 'both'];

    private const COMPARE_RANGE = ['diff' => self::DIFFS,
        'c1' => self::RANGE_KINDS, 'c1_from' => ['date' => true], 'c1_to' => ['date' => true],
        'c2' => self::RANGE_KINDS, 'c2_from' => ['date' => true], 'c2_to' => ['date' => true],
        'c3' => self::RANGE_KINDS, 'c3_from' => ['date' => true], 'c3_to' => ['date' => true]];

    private const COMPARE_AS_OF = ['diff' => self::DIFFS, 'c1' => self::AS_OF_KINDS, 'c1_as_of' => ['date' => true],
        'c2' => self::AS_OF_KINDS, 'c2_as_of' => ['date' => true], 'c3' => self::AS_OF_KINDS, 'c3_as_of' => ['date' => true]];

    private const AGEING_OPTIONS = ['view' => ['summary', 'detail'], 'interval' => ['between' => [1, 365]], 'periods' => ['between' => [2, 12]],
        'cols' => ['columns' => ReceivablesReport::DETAIL_COLUMNS], 'group' => ['age', 'name']];

    private const TX_OPTIONS = ['cols' => ['columns' => TransactionReport::COLUMNS], 'sort' => TransactionReport::COLUMNS, 'dir' => ['asc', 'desc'],
        'group' => ['none', 'name', 'type', 'month', 'status']];

    /**
     * The dates a saved report covers on a day: a custom range as saved; a rolling one from that day, in the company's
     * calendar and fiscal year (ReportPeriods, the same rules as the report pages). An open end is null ("All dates",
     * "Since 30 days ago").
     *
     * @return array{from: ?string, to: ?string}
     */
    public function period(string $companyId, string $period, ?string $from, ?string $to, string $today): array
    {
        if ($period === 'custom') {
            return ['from' => $from ?? $to, 'to' => $to];
        }
        $company = DB::table('companies')->where('id', $companyId)->first(['calendar', 'fiscal_year_start_month']);
        $years = DB::table('fiscal_years')->where('company_id', $companyId)->orderBy('starts_on')->get(['starts_on', 'ends_on'])
            ->map(fn ($y) => ['starts_on' => (string) $y->starts_on, 'ends_on' => (string) $y->ends_on])->all();
        $periods = new ReportPeriods($today, (string) ($company->calendar ?? 'gregorian'), (int) ($company->fiscal_year_start_month ?? 1), $years);

        return $periods->resolve($period === 'year_to_date' ? 'this_fiscal_year_to_date' : $period);
    }

    /**
     * The date a report "as of" shows for a period: its last day. A rolling period never looks past today (a balance
     * sheet for "This month" is today's, not the month end's yet to come); a custom date is shown as chosen.
     *
     * @param  array{from: ?string, to: ?string}  $dates
     */
    public static function asOf(string $period, array $dates, string $today): string
    {
        if ($dates['to'] === null) {
            return $today;
        }

        return $period !== 'custom' && $dates['to'] > $today ? $today : $dates['to'];
    }

    /** The next day a schedule sends after a day: the Monday after for weekly, the first of the next month for monthly. */
    public function nextSend(string $schedule, string $after): ?string
    {
        $day = new DateTimeImmutable($after);

        return match ($schedule) {
            'weekly' => $day->modify('next monday')->format('Y-m-d'),
            'monthly' => $day->modify('first day of next month')->format('Y-m-d'),
            default => null,
        };
    }

    /** A rolling period as words, for the list and the email. */
    public static function periodLabel(string $period): string
    {
        return match ($period) {
            'custom' => 'Custom dates',
            'year_to_date' => 'Fiscal year to date',
            default => ReportPeriods::LABELS[$period] ?? 'Custom dates',
        };
    }
}
