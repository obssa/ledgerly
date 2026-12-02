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
 * Module 10: budgets (119), as QuickBooks' Budgeting. A budget is an amount per income or expense account for each of
 * a fiscal year's twelve periods in the company's calendar, optionally subdivided by location, class or project.
 * Budget vs actuals sets it beside the ledger: the actual figures are the profit and loss's (accrual basis, year-end
 * closing entries and their reversal left out), period by period. Column names come from fixed lists and every value
 * is bound (CLAUDE.md rule 1); every query is the company's own under row-level security.
 */
final class Budgets
{
    public const SUBDIVIDE = ['none', 'location', 'class', 'project'];

    public function calendar(Company $company): FiscalCalendar
    {
        return new FiscalCalendar($company->calendar ?: 'gregorian', (int) ($company->fiscal_year_start_month ?: 1));
    }

    /**
     * The fiscal years a budget may be for, as QuickBooks offers: last year, this year and the next two.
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
    public function actuals(string $companyId, array $periods, int $from, int $to, string $subdivide = 'none', ?string $dimensionId = null, bool $byDimension = false): array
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
     * Budget vs actuals for periods $from to $to: each account's actual, budget, the amount over budget and the actual
     * as a percentage of budget, for each period when $months, and in total; with the totals of income, cost of sales,
     * expenses, gross profit and net income, as QuickBooks shows them.
     *
     * @param  list<array{number: int, start: string, end: string, label: string}>  $periods
     * @return array<string, mixed>
     */
    public function vsActuals(string $companyId, object $budget, array $periods, int $from, int $to, ?string $dimensionId, bool $months): array
    {
        $actual = [];
        foreach ($this->actuals($companyId, $periods, $from, $to, (string) $budget->subdivide, $dimensionId) as $row) {
            $actual[$row->account_id][(int) $row->period] = BigDecimal::of($row->amount);
        }
        $planned = [];
        $lines = DB::table('budget_lines')->where('budget_id', $budget->id)->whereBetween('period', [$from, $to])
            ->when($dimensionId !== null, fn ($q) => $q->where('dimension_id', $dimensionId))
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

    /** QuickBooks' four figures: actual, budget, over budget (actual less budget) and % of budget (none without a budget). */
    private function cell(BigDecimal $actual, BigDecimal $budget): array
    {
        return [
            'actual' => (string) $actual->toScale(2), 'budget' => (string) $budget->toScale(2), 'over' => (string) $actual->minus($budget)->toScale(2),
            'pct' => $budget->isZero() ? null : (string) $actual->multipliedBy(100)->dividedBy($budget, 1, Rounding::halfUp()),
        ];
    }
}
