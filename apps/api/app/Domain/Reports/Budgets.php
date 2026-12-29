<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\Models\Dimension;
use App\Domain\Ledger\Rounding;
use App\Domain\Tenancy\Models\Company;
use App\Support\FiscalCalendar;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;

/**
 * Module 10: budgets (119). A budget is an amount per income or expense account for each of
 * a fiscal year's twelve periods in the company's calendar, optionally subdivided by location, class or project.
 * Budget vs actuals sets it beside the ledger: the actual figures are the profit and loss's (accrual basis, year-end
 * closing entries and their reversal left out), period by period. Column names come from fixed lists and every value
 * is bound (CLAUDE.md rule 1); every query is the company's own under row-level security.
 */
final class Budgets
{
    public const SUBDIVIDE = ['none', 'location', 'class', 'project'];

    /** The assistant's ways of drafting a new budget (see draft()). */
    public const DRAFTS = ['grow', 'average', 'target'];

    public function calendar(Company $company): FiscalCalendar
    {
        return new FiscalCalendar($company->calendar ?: 'gregorian', (int) ($company->fiscal_year_start_month ?: 1));
    }

    /**
     * The fiscal years a budget may be for: last year, this year and the next two.
     *
     * @return list<array{start: string, end: string, label: string}>
     */
    public function years(FiscalCalendar $calendar, string $today): array
    {
        $this_year = $calendar->yearContaining(new DateTimeImmutable($today, new DateTimeZone('UTC')));
        $out = [];
        $day = $this_year['start']->modify('-1 day');
        $last = $calendar->yearContaining($day);
        foreach ([$last, $this_year] as $y) {
            $out[] = $y;
        }
        $next = $this_year;
        for ($i = 0; $i < 2; $i++) {
            $next = $calendar->yearContaining($next['end']->modify('+1 day'));
            $out[] = $next;
        }

        return array_map(fn (array $y) => ['start' => $y['start']->format('Y-m-d'), 'end' => $y['end']->format('Y-m-d'), 'label' => $y['label']], $out);
    }

    /** Whether $day is the first day of a fiscal year of the company. */
    public function isYearStart(FiscalCalendar $calendar, string $day): bool
    {
        return $calendar->yearContaining(new DateTimeImmutable($day, new DateTimeZone('UTC')))['start']->format('Y-m-d') === $day;
    }

    /**
     * The twelve periods of the fiscal year starting on $start.
     *
     * @return list<array{number: int, start: string, end: string, label: string}>
     */
    public function periods(FiscalCalendar $calendar, string $start): array
    {
        return array_map(fn (array $p) => ['number' => $p['number'], 'start' => $p['start']->format('Y-m-d'), 'end' => $p['end']->format('Y-m-d'), 'label' => $p['label']],
            $calendar->periods(new DateTimeImmutable($start, new DateTimeZone('UTC'))));
    }

    public function yearLabel(FiscalCalendar $calendar, string $start): string
    {
        return $calendar->yearContaining(new DateTimeImmutable($start, new DateTimeZone('UTC')))['label'];
    }

    /**
     * The actual profit and loss per account and period (and per location, class or project when $by names one), for
     * periods $from to $to of the year; a dimension filters to its lines.
     *
     * @param  list<array{number: int, start: string, end: string, label: string}>  $periods  the year's twelve
     * @return list<object{account_id: string, period: int, dimension_id: ?string, amount: string}>
     */
    public function actuals(string $companyId, array $periods, int $from, int $to, string $subdivide = 'none', ?string $dimensionId = null, bool $byDimension = false, ?ReportFilter $filter = null): array
    {
        $column = Dimension::COLUMNS[$subdivide] ?? null;   // a column from the model's fixed list, never from the request
        $q = DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->join('accounts as a', fn ($j) => $j->on('a.company_id', '=', 'l.company_id')->on('a.id', '=', 'l.account_id'))
            ->where('l.company_id', $companyId)->whereBetween('l.entry_date', [$periods[$from - 1]['start'], $periods[$to - 1]['end']])
            ->whereIn('a.type', ['income', 'expense'])
            ->where('e.source_type', '<>', 'closing')
            ->whereNotExists(fn ($w) => $w->from('journal_entries as c')->whereColumn('c.company_id', 'e.company_id')->whereColumn('c.id', 'e.source_id')
                ->where('e.source_type', 'reversal')->where('c.source_type', 'closing'));
        if ($column !== null && $dimensionId !== null) {
            $q->where("l.{$column}", $dimensionId);
        }
        // Step 12, the Filter of budget vs actuals: some accounts, a tag (ReportFilter::apply over the lines `l`).
        if ($filter !== null && $filter->any()) {
            $filter->apply($q, $companyId);
        }
        // The period of a line: how many of the year's first days are on or before it. Fixed SQL; the dates one bound array.
        $q->selectRaw('(SELECT count(*) FROM unnest(?::date[]) s WHERE s <= l.entry_date)::int AS period', ['{' . implode(',', array_column($periods, 'start')) . '}']);
        if ($column !== null && $byDimension) {
            $q->selectRaw("l.{$column}::text AS dimension_id")->groupBy("l.{$column}");
        } else {
            $q->selectRaw('NULL::text AS dimension_id');
        }

        return $q->selectRaw("a.id::text AS account_id, sum(CASE WHEN a.type = 'income' THEN l.credit - l.debit ELSE l.debit - l.credit END)::numeric(20,2)::text AS amount")
            ->groupBy('period', 'a.id')->limit(100000)->get()->all();
    }

    /**
     * The twelve periods before $cutoff that have ended (the last twelve months), from the company's calendar: the
     * window "the average of the last twelve months" drafts from.
     *
     * @return list<array{number: int, start: string, end: string, label: string}>
     */
    public function lastTwelve(FiscalCalendar $calendar, string $cutoff): array
    {
        $year = $calendar->yearContaining((new DateTimeImmutable($cutoff, new DateTimeZone('UTC')))->modify('-1 day'));
        $before = $calendar->yearContaining($year['start']->modify('-1 day'));
        $all = [...$this->periods($calendar, $before['start']->format('Y-m-d')), ...$this->periods($calendar, $year['start']->format('Y-m-d'))];

        return array_slice(array_values(array_filter($all, fn (array $p) => $p['end'] < $cutoff)), -12);
    }

    /**
     * "Draft it for me" (the assistant, step 9): a new budget's amounts drafted from the books, for the person to
     * check in the grid. Nothing is posted; the person saves what they keep.
     *  - grow: the year before, period for period, plus $percent (minus when negative), on every account;
     *  - average: the last twelve months' total of each account, spread evenly (the rounding goes to the last period);
     *  - target: the year before's shape, scaled so income comes to $target; costs by the same factor, so the
     *    margin stays as it was (the rounding goes to the largest income amount, so income is exactly the target).
     * Each amount is rounded half up to two decimals. A subdivided budget is drafted for each location, class or
     * project from its own lines. Null for target when the year before had no income to scale from.
     *
     * @return array{lines: list<array{account_id: string, dimension_id: ?string, period: int, amount: string}>, from: string, to: string}|null
     */
    public function draft(string $companyId, FiscalCalendar $calendar, string $start, string $today, string $subdivide, string $how, ?string $percent = null, ?string $target = null): ?array
    {
        $by = $subdivide !== 'none';
        $window = $how === 'average'
            ? $this->lastTwelve($calendar, min($today, $start))
            : $this->periods($calendar, (new DateTimeImmutable($start, new DateTimeZone('UTC')))->modify('-1 day')->format('Y-m-d'));
        $rows = array_values(array_filter($this->actuals($companyId, $window, 1, 12, $subdivide, null, $by),
            fn ($r) => ! $by || $r->dimension_id !== null));
        $range = ['from' => $window[0]['start'], 'to' => $window[11]['end']];
        $line = fn ($r, BigDecimal $amount, ?int $period = null) => ['account_id' => $r->account_id, 'dimension_id' => $by ? $r->dimension_id : null,
            'period' => $period ?? (int) $r->period, 'amount' => (string) $amount];
        $kept = fn (array $lines) => array_values(array_filter($lines, fn (array $l) => ! BigDecimal::of($l['amount'])->isZero()));

        if ($how === 'average') {
            $sums = [];
            foreach ($rows as $r) {
                $key = $r->account_id . '|' . ($by ? $r->dimension_id : '');
                $sums[$key] ??= ['row' => $r, 'sum' => BigDecimal::zero()];
                $sums[$key]['sum'] = $sums[$key]['sum']->plus($r->amount);
            }
            $lines = [];
            foreach ($sums as ['row' => $r, 'sum' => $sum]) {
                $each = $sum->dividedBy(12, 2, Rounding::halfUp());
                for ($n = 1; $n <= 11; $n++) {
                    $lines[] = $line($r, $each, $n);
                }
                $lines[] = $line($r, $sum->minus($each->multipliedBy(11)), 12);
            }

            return ['lines' => $kept($lines), ...$range];
        }

        if ($how === 'grow') {
            $factor = BigDecimal::one()->plus(BigDecimal::of((string) $percent)->dividedBy(100, 4, Rounding::halfUp()));

            return ['lines' => $kept(array_map(fn ($r) => $line($r, BigDecimal::of($r->amount)->multipliedBy($factor)->toScale(2, Rounding::halfUp())), $rows)), ...$range];
        }

        // target
        $income = array_flip(DB::table('accounts')->where('company_id', $companyId)->where('type', 'income')
            ->whereIn('id', array_values(array_unique(array_column($rows, 'account_id'))))->pluck('id')->map(fn ($id) => (string) $id)->all());
        $before = BigDecimal::zero();
        foreach ($rows as $r) {
            if (isset($income[$r->account_id])) {
                $before = $before->plus($r->amount);
            }
        }
        if ($before->isLessThanOrEqualTo(0)) {
            return null;
        }
        $goal = BigDecimal::of((string) $target);
        $factor = $goal->dividedBy($before, 10, Rounding::halfUp());
        $lines = [];
        $reached = BigDecimal::zero();
        $largest = null;
        foreach ($rows as $r) {
            $amount = BigDecimal::of($r->amount)->multipliedBy($factor)->toScale(2, Rounding::halfUp());
            $lines[] = $line($r, $amount);
            if (isset($income[$r->account_id])) {
                $reached = $reached->plus($amount);
                if ($largest === null || $amount->isGreaterThan(BigDecimal::of($lines[$largest]['amount']))) {
                    $largest = array_key_last($lines);
                }
            }
        }
        $lines[$largest]['amount'] = (string) BigDecimal::of($lines[$largest]['amount'])->plus($goal->minus($reached));

        return ['lines' => $kept($lines), ...$range];
    }

    /**
     * Budget vs actuals for periods $from to $to: each account's actual, budget, the amount over budget and the actual
     * as a percentage of budget, for each period when $months, and in total; with the totals of income, cost of sales,
     * expenses, gross profit and net income.
     *
     * @param  list<array{number: int, start: string, end: string, label: string}>  $periods
     * @return array<string, mixed>
     */
    public function vsActuals(string $companyId, object $budget, array $periods, int $from, int $to, ?string $dimensionId, bool $months, ?ReportFilter $filter = null): array
    {
        $actual = [];
        foreach ($this->actuals($companyId, $periods, $from, $to, (string) $budget->subdivide, $dimensionId, false, $filter) as $row) {
            $actual[$row->account_id][(int) $row->period] = BigDecimal::of($row->amount);
        }
        $planned = [];
        $lines = DB::table('budget_lines')->where('budget_id', $budget->id)->whereBetween('period', [$from, $to])
            ->when($dimensionId !== null, fn ($q) => $q->where('dimension_id', $dimensionId))
            // The accounts the Filter chose: their budget too. A budget has no tags: it is shown whole for a tag.
            ->when($filter?->accountIds, fn ($q, array $ids) => $q->whereIn('account_id', $ids))
            ->groupBy('account_id', 'period')->selectRaw('account_id::text AS account_id, period, sum(amount)::numeric(20,2)::text AS amount')->get();
        foreach ($lines as $row) {
            $planned[$row->account_id][(int) $row->period] = BigDecimal::of($row->amount);
        }

        $keys = $months ? range($from, $to) : [];
        $columns = array_map(fn (int $n) => ['period' => $n, 'label' => $periods[$n - 1]['label']], $keys);
        $zero = BigDecimal::zero();
        $blank = fn () => ['actual' => array_fill_keys($keys, $zero), 'budget' => array_fill_keys($keys, $zero), 'total_actual' => $zero, 'total_budget' => $zero];
        $sections = ['income' => [], 'cost_of_sales' => [], 'expenses' => []];
        $sums = ['income' => $blank(), 'cost_of_sales' => $blank(), 'expenses' => $blank()];

        $ids = array_values(array_unique([...array_keys($actual), ...array_keys($planned)]));
        $accounts = $ids === [] ? collect() : DB::table('accounts')->whereIn('id', $ids)->orderBy('code')->get(['id', 'code', 'name', 'type', 'subtype']);
        foreach ($accounts as $a) {
            $section = $a->type === 'income' ? 'income' : ($a->subtype === 'cogs' ? 'cost_of_sales' : 'expenses');
            $row = $blank();
            for ($n = $from; $n <= $to; $n++) {
                $act = $actual[$a->id][$n] ?? $zero;
                $bud = $planned[$a->id][$n] ?? $zero;
                if ($months) {
                    $row['actual'][$n] = $act;
                    $row['budget'][$n] = $bud;
                    $sums[$section]['actual'][$n] = $sums[$section]['actual'][$n]->plus($act);
                    $sums[$section]['budget'][$n] = $sums[$section]['budget'][$n]->plus($bud);
                }
                $row['total_actual'] = $row['total_actual']->plus($act);
                $row['total_budget'] = $row['total_budget']->plus($bud);
            }
            $sums[$section]['total_actual'] = $sums[$section]['total_actual']->plus($row['total_actual']);
            $sums[$section]['total_budget'] = $sums[$section]['total_budget']->plus($row['total_budget']);
            $sections[$section][] = ['account_id' => $a->id, 'code' => $a->code, 'name' => $a->name, ...$this->cells($row, $keys)];
        }

        $combine = function (array $x, array $y, bool $minus) use ($keys, $blank) {
            $out = $blank();
            foreach (['actual', 'budget'] as $k) {
                foreach ($keys as $n) {
                    $out[$k][$n] = $minus ? $x[$k][$n]->minus($y[$k][$n]) : $x[$k][$n]->plus($y[$k][$n]);
                }
                $out["total_{$k}"] = $minus ? $x["total_{$k}"]->minus($y["total_{$k}"]) : $x["total_{$k}"]->plus($y["total_{$k}"]);
            }

            return $out;
        };
        $gross = $combine($sums['income'], $sums['cost_of_sales'], true);
        $net = $combine($gross, $sums['expenses'], true);

        return [
            'columns' => $columns,
            'sections' => $sections,
            'totals' => ['income' => $this->cells($sums['income'], $keys), 'cost_of_sales' => $this->cells($sums['cost_of_sales'], $keys),
                'gross_profit' => $this->cells($gross, $keys), 'expenses' => $this->cells($sums['expenses'], $keys), 'net_income' => $this->cells($net, $keys)],
        ];
    }

    /**
     * "At this pace the year ends at…" (the assistant, step 9): an estimate, on a straight line, of where income, costs
     * (cost of sales and expenses) and net income end the budget's year if the periods still to come are like the
     * average of those that have ended, beside the year's budget. Null before the year's first period ends and once
     * the year is over (the actuals then say it all).
     *
     * @param  list<array{number: int, start: string, end: string, label: string}>  $periods  the budget year's twelve
     * @return array{done: int, through: string, income: array<string, string>, costs: array<string, string>, net_income: array<string, string>}|null
     */
    public function pace(string $companyId, object $budget, array $periods, string $today, ?string $dimensionId): ?array
    {
        $done = count(array_filter($periods, fn (array $p) => $p['end'] < $today));
        if ($done === 0 || $done === 12) {
            return null;
        }
        $t = $this->vsActuals($companyId, $budget, $periods, 1, 12, $dimensionId, true)['totals'];
        $sum = function (array $row) use ($done): BigDecimal {
            $s = BigDecimal::zero();
            foreach (array_slice($row['cells'], 0, $done) as $c) {
                $s = $s->plus($c['actual']);
            }

            return $s;
        };
        $figures = fn (BigDecimal $soFar, BigDecimal $end, string $budgeted) => ['so_far' => (string) $soFar->toScale(2), 'year_end' => (string) $end->toScale(2),
            'budget' => $budgeted, 'over' => (string) $end->minus($budgeted)->toScale(2)];
        $ahead = fn (BigDecimal $soFar) => $soFar->multipliedBy(12)->dividedBy($done, 2, Rounding::halfUp());
        $income = $sum($t['income']);
        $costs = $sum($t['cost_of_sales'])->plus($sum($t['expenses']));
        $costsBudget = BigDecimal::of($t['cost_of_sales']['total']['budget'])->plus($t['expenses']['total']['budget']);

        return [
            'done' => $done, 'through' => $periods[$done - 1]['label'],
            'income' => $figures($income, $ahead($income), $t['income']['total']['budget']),
            'costs' => $figures($costs, $ahead($costs), (string) $costsBudget->toScale(2)),
            // Income less costs, each estimated, so the three figures add up.
            'net_income' => $figures($income->minus($costs), $ahead($income)->minus($ahead($costs)), $t['net_income']['total']['budget']),
        ];
    }

    /**
     * A row's cells: per period, and in total.
     *
     * @param  array{actual: array<int, BigDecimal>, budget: array<int, BigDecimal>, total_actual: BigDecimal, total_budget: BigDecimal}  $row
     * @param  list<int>  $keys
     * @return array{cells: list<array<string, ?string>>, total: array<string, ?string>}
     */
    private function cells(array $row, array $keys): array
    {
        return ['cells' => array_map(fn (int $n) => $this->cell($row['actual'][$n], $row['budget'][$n]), $keys), 'total' => $this->cell($row['total_actual'], $row['total_budget'])];
    }

    /** The four figures: actual, budget, over budget (actual less budget) and % of budget (none without a budget). */
    private function cell(BigDecimal $actual, BigDecimal $budget): array
    {
        return [
            'actual' => (string) $actual->toScale(2), 'budget' => (string) $budget->toScale(2), 'over' => (string) $actual->minus($budget)->toScale(2),
            'pct' => $budget->isZero() ? null : (string) $actual->multipliedBy(100)->dividedBy($budget, 1, Rounding::halfUp()),
        ];
    }
}
