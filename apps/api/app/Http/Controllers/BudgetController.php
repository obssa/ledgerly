<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Reports\Budgets;
use App\Domain\Tenancy\Support\CurrentCompany;
use Brick\Math\BigDecimal;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 10: budgets (119). A budget is an amount per income or expense account for each
 * period of a fiscal year, optionally subdivided by location, class or project; it starts empty, from the year
 * before's actual figures, or as a copy of another budget. Those who see reports see budgets and budget vs actuals
 * (reports.view); accountants, owners and admins keep them (accounting.budgets). A budget posts nothing. Every change is
 * audited; every query is the company's own under row-level security.
 */
final class BudgetController extends Controller
{
    private const NAME_TAKEN = 'Another budget has this name.';

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit, private readonly Budgets $budgets)
    {
    }

    public function index(): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $calendar = $this->budgets->calendar($this->current->get());
        // Fixed SQL: no value from the request.
        $rows = DB::table('budgets as b')->leftJoin('budget_lines as l', 'l.budget_id', '=', 'b.id')->leftJoin('accounts as a', 'a.id', '=', 'l.account_id')
            ->groupBy('b.id', 'b.name', 'b.fiscal_year_start', 'b.subdivide', 'b.updated_at')
            ->orderByDesc('b.fiscal_year_start')->orderBy('b.name')
            ->selectRaw("b.id::text AS id, b.name, b.fiscal_year_start::text AS fiscal_year_start, b.subdivide, b.updated_at,
                coalesce(sum(l.amount) FILTER (WHERE a.type = 'income'), 0)::numeric(20,2)::text AS income,
                coalesce(sum(l.amount) FILTER (WHERE a.type = 'expense'), 0)::numeric(20,2)::text AS expenses")
            ->get()->map(fn ($b) => [...(array) $b, 'year' => $this->budgets->yearLabel($calendar, $b->fiscal_year_start)]);

        return response()->json([
            'data' => $rows,
            'years' => $this->budgets->years($calendar, $this->current->today()),
            'can' => ['manage' => (bool) $this->current->membership()?->can('accounting.budgets')],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('accounting.budgets');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'fiscal_year_start' => ['required', 'date_format:Y-m-d'],
            'subdivide' => ['sometimes', Rule::in(Budgets::SUBDIVIDE)],
            // The "Pre-fill data": nothing, the actual figures of the year before, or another budget's amounts; and while
            // the assistant is offered, "Draft it for me": the year before plus a percentage, the last twelve months'
            // average, or the year before's shape scaled to an income target (Budgets::draft).
            'prefill' => ['sometimes', Rule::in(['none', 'actuals', 'budget',
                ...(AssistantSetting::offered($this->current->membership(), $this->current->get()) ? Budgets::DRAFTS : [])])],
            'from_budget_id' => ['required_if:prefill,budget', 'nullable', 'uuid'],
            'change_percent' => ['required_if:prefill,grow', 'nullable', 'numeric', 'decimal:0,2', 'min:-100', 'max:1000'],
            'target_income' => ['required_if:prefill,target', 'nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:999999999999999'],
        ]);
        $name = $this->name($data['name']);
        $subdivide = $data['subdivide'] ?? 'none';
        $prefill = $data['prefill'] ?? 'none';
        $calendar = $this->budgets->calendar($this->current->get());
        $start = $data['fiscal_year_start'];
        $years = array_column($this->budgets->years($calendar, $this->current->today()), 'start');
        if (! $this->budgets->isYearStart($calendar, $start) || $start < $years[0] || $start > end($years)) {
            throw ValidationException::withMessages(['fiscal_year_start' => ['Choose one of the fiscal years offered.']]);
        }
        $source = null;
        if ($prefill === 'budget') {
            $source = $this->find((string) $data['from_budget_id'], 'from_budget_id');
            if ($source->subdivide !== $subdivide) {
                throw ValidationException::withMessages(['from_budget_id' => ['Copy a budget subdivided the same way.']]);
            }
        }

        $id = (string) Str::uuid7();
        $companyId = $this->current->id();
        $lines = [];
        $draft = null;
        if ($prefill === 'actuals') {
            // The year before, period for period (the first period's actual figures go to the first period, and so on).
            $before = $this->budgets->periods($calendar, (new \DateTimeImmutable($start))->modify('-1 day')->format('Y-m-d'));
            foreach ($this->budgets->actuals($companyId, $before, 1, 12, $subdivide, null, $subdivide !== 'none') as $row) {
                if (($subdivide === 'none' || $row->dimension_id !== null) && ! BigDecimal::of($row->amount)->isZero()) {
                    $lines[] = ['account_id' => $row->account_id, 'dimension_id' => $subdivide === 'none' ? null : $row->dimension_id, 'period' => (int) $row->period, 'amount' => $row->amount];
                }
            }
        } elseif (in_array($prefill, Budgets::DRAFTS, true)) {
            $draft = $this->budgets->draft($companyId, $calendar, $start, $this->current->today(), $subdivide, $prefill,
                isset($data['change_percent']) ? (string) $data['change_percent'] : null, isset($data['target_income']) ? (string) $data['target_income'] : null);
            if ($draft === null) {
                throw ValidationException::withMessages(['target_income' => ['The year before has no income to scale from. Start from last year plus a percentage, or enter the amounts.']]);
            }
            $lines = $draft['lines'];
        } elseif ($source !== null) {
            $lines = DB::table('budget_lines')->where('budget_id', $source->id)->get(['account_id', 'dimension_id', 'period', 'amount'])
                ->map(fn ($l) => (array) $l)->all();
        }

        try {
            DB::transaction(function () use ($id, $companyId, $name, $start, $subdivide, $lines, $request) {
                DB::table('budgets')->insert(['id' => $id, 'company_id' => $companyId, 'name' => $name, 'fiscal_year_start' => $start, 'subdivide' => $subdivide,
                    'created_by' => $request->user()->getKey()]);
                foreach (array_chunk($lines, 500) as $chunk) {
                    DB::table('budget_lines')->insert(array_map(fn ($l) => [...$l, 'company_id' => $companyId, 'budget_id' => $id], $chunk));
                }
            });
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['name' => [self::NAME_TAKEN]]);
        }
        $this->audit->record($companyId, 'budget_created', 'budget', $id, null, ['name' => $name, 'fiscal_year_start' => $start, 'subdivide' => $subdivide,
            'prefill' => $prefill, 'from_budget_id' => $source?->id, 'lines' => count($lines),
            ...($draft === null ? [] : ['drafted_from' => $draft['from'], 'drafted_to' => $draft['to'], 'change_percent' => $prefill === 'grow' ? (string) $data['change_percent'] : null,
                'target_income' => $prefill === 'target' ? (string) $data['target_income'] : null])], userId: $request->user()->getKey());

        return response()->json($this->payload($this->find($id)), 201);
    }

    public function show(string $budget): JsonResponse
    {
        $this->authorizeCompany('reports.view');

        return response()->json($this->payload($this->find($budget)));
    }

    /**
     * Renames the budget, and/or replaces its amounts: every account's twelve amounts, for the whole budget or, when it
     * is subdivided, for one location, class or project (edited one at a time). An account left out has
     * none; a blank or zero amount is none.
     */
    public function update(Request $request, string $budget): JsonResponse
    {
        $this->authorizeCompany('accounting.budgets');
        $b = $this->find($budget);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:100'],
            'dimension_id' => ['nullable', 'uuid'],
            'lines' => ['sometimes', 'array', 'max:2000'],
            'lines.*.account_id' => ['required', 'uuid', 'distinct'],
            'lines.*.amounts' => ['required', 'array', 'size:12'],
            'lines.*.amounts.*' => ['nullable', 'numeric', 'decimal:0,2', 'min:-999999999999999', 'max:999999999999999'],
        ]);
        $userId = $request->user()->getKey();
        $name = isset($data['name']) ? $this->name($data['name']) : $b->name;

        $dimension = null;
        if (array_key_exists('lines', $data)) {
            if ($b->subdivide === 'none' && ! empty($data['dimension_id'])) {
                throw ValidationException::withMessages(['dimension_id' => ['This budget is not subdivided.']]);
            }
            if ($b->subdivide !== 'none') {
                // Loaded through the company-scoped model, of the budget's kind (CLAUDE.md rule 4).
                $dimension = empty($data['dimension_id']) ? null : Dimension::query()->where(['id' => $data['dimension_id'], 'kind' => $b->subdivide])->first();
                if ($dimension === null) {
                    throw ValidationException::withMessages(['dimension_id' => ["Choose a {$b->subdivide} of this company."]]);
                }
            }
            $ids = array_column($data['lines'], 'account_id');
            $found = $ids === [] ? [] : Account::query()->whereIn('id', $ids)->whereIn('type', ['income', 'expense'])->pluck('id')->map(fn ($v) => (string) $v)->all();
            foreach ($ids as $i => $accountId) {
                if (! in_array($accountId, $found, true)) {
                    throw ValidationException::withMessages(["lines.{$i}.account_id" => ['Choose an income or expense account of this company.']]);
                }
            }
        }

        $dimId = $dimension?->getKey();
        $before = $this->annual($b->id, $dimId);
        try {
            DB::transaction(function () use ($b, $data, $name, $dimId) {
                DB::table('budgets')->where('id', $b->id)->update(['name' => $name]);   // and updated_at, by the database
                if (! array_key_exists('lines', $data)) {
                    return;
                }
                DB::table('budget_lines')->where('budget_id', $b->id)->when($dimId === null, fn ($q) => $q->whereNull('dimension_id'), fn ($q) => $q->where('dimension_id', $dimId))->delete();
                $rows = [];
                foreach ($data['lines'] as $line) {
                    foreach (array_values($line['amounts']) as $i => $amount) {
                        if ($amount !== null && $amount !== '' && ! BigDecimal::of((string) $amount)->isZero()) {
                            $rows[] = ['company_id' => $b->company_id, 'budget_id' => $b->id, 'account_id' => $line['account_id'], 'dimension_id' => $dimId,
                                'period' => $i + 1, 'amount' => (string) BigDecimal::of((string) $amount)->toScale(2)];
                        }
                    }
                }
                foreach (array_chunk($rows, 500) as $chunk) {
                    DB::table('budget_lines')->insert($chunk);
                }
            });
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['name' => [self::NAME_TAKEN]]);
        }

        // The audit record: the name, and each account whose year's amounts changed, by its total for the year.
        $after = $this->annual($b->id, $dimId);
        $changed = array_keys(array_filter([...$before, ...$after], fn ($v, $k) => ($before[$k] ?? null) !== ($after[$k] ?? null), ARRAY_FILTER_USE_BOTH));
        // Each account by its code and name, as the log is read ("6100 Rent: 300,000.00"), not by its id.
        $names = Account::query()->whereIn('id', $changed)->get(['id', 'code', 'name'])->mapWithKeys(fn (Account $a) => [$a->getKey() => "{$a->code} {$a->name}"])->all();
        $named = fn (array $totals) => collect($totals)->mapWithKeys(fn ($v, $id) => [$names[$id] ?? $id => $v])->all();
        $old = $named(array_intersect_key($before, array_flip($changed)));
        $new = $named(array_intersect_key($after, array_flip($changed)));
        if ($name !== $b->name) {
            [$old['name'], $new['name']] = [$b->name, $name];
        }
        if ($old !== [] || $new !== []) {
            if ($dimId !== null) {
                $old['dimension_id'] = $new['dimension_id'] = $dimId;
            }
            $this->audit->record($b->company_id, 'budget_updated', 'budget', $b->id, $old, $new, userId: $userId);
        }

        return response()->json($this->payload($this->find($b->id)));
    }

    public function destroy(Request $request, string $budget): JsonResponse
    {
        $this->authorizeCompany('accounting.budgets');
        $b = $this->find($budget);
        $totals = $this->annual($b->id, null, true);
        DB::transaction(function () use ($b) {
            DB::table('budget_lines')->where('budget_id', $b->id)->delete();
            DB::table('budgets')->where('id', $b->id)->delete();
        });
        $this->audit->record($b->company_id, 'budget_deleted', 'budget', $b->id, ['name' => $b->name, 'fiscal_year_start' => $b->fiscal_year_start,
            'subdivide' => $b->subdivide, 'accounts' => $totals], null, userId: $request->user()->getKey());

        return response()->json(['deleted' => true]);
    }

    /**
     * Budget vs Actuals: for one budget (by default the one for this fiscal year, else the latest), the
     * periods asked for, all of it or one location, class or project of a subdivided budget; by month or in total.
     */
    public function vsActuals(Request $request): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'budget_id' => ['nullable', 'uuid'],
            'from_period' => ['nullable', 'integer', 'between:1,12'],
            'to_period' => ['nullable', 'integer', 'between:1,12'],
            'dimension_id' => ['nullable', 'uuid'],
            'months' => ['nullable', 'boolean'],
        ]);
        // The Filter (step 12): some accounts (with their sub-accounts), a tag; each loaded through the company.
        $filter = \App\Domain\Reports\ReportFilter::of($request, 'budget-vs-actuals', $this->current->id());
        $company = $this->current->get();
        $calendar = $this->budgets->calendar($company);
        $list = DB::table('budgets')->orderByDesc('fiscal_year_start')->orderBy('name')->get(['id', 'name', 'fiscal_year_start', 'subdivide'])
            ->map(fn ($b) => ['id' => (string) $b->id, 'name' => $b->name, 'year' => $this->budgets->yearLabel($calendar, (string) $b->fiscal_year_start), 'subdivide' => $b->subdivide]);
        if (! empty($q['budget_id'])) {
            $b = $this->find($q['budget_id'], 'budget_id');
        } else {
            $thisYear = $this->budgets->years($calendar, $this->current->today())[1]['start'];
            $pick = DB::table('budgets')->orderByDesc('fiscal_year_start')->orderByDesc('updated_at')->get(['id', 'fiscal_year_start']);
            $pick = $pick->first(fn ($x) => (string) $x->fiscal_year_start === $thisYear) ?? $pick->first();
            if ($pick === null) {
                return response()->json(['budget' => null, 'budgets' => $list, 'currency' => $company->base_currency]);
            }
            $b = $this->find((string) $pick->id);
        }
        $dimension = null;
        if (! empty($q['dimension_id'])) {
            $dimension = $b->subdivide === 'none' ? null : Dimension::query()->where(['id' => $q['dimension_id'], 'kind' => $b->subdivide])->first();
            if ($dimension === null) {
                throw ValidationException::withMessages(['dimension_id' => [$b->subdivide === 'none' ? 'This budget is not subdivided.' : "Choose a {$b->subdivide} of this company."]]);
            }
        }
        $periods = $this->budgets->periods($calendar, (string) $b->fiscal_year_start);
        $from = (int) ($q['from_period'] ?? 1);
        $to = (int) ($q['to_period'] ?? 12);
        if ($to < $from) {
            throw ValidationException::withMessages(['to_period' => ['The last period is on or after the first.']]);
        }
        $months = (bool) ($q['months'] ?? false);

        return response()->json([
            'filtered' => $filter->any(),
            'budget' => ['id' => (string) $b->id, 'name' => $b->name, 'year' => $this->budgets->yearLabel($calendar, (string) $b->fiscal_year_start), 'subdivide' => $b->subdivide],
            'budgets' => $list,
            'periods' => $periods,
            'from_period' => $from, 'to_period' => $to, 'from' => $periods[$from - 1]['start'], 'to' => $periods[$to - 1]['end'], 'months' => $months,
            'dimension' => $dimension ? ['id' => (string) $dimension->getKey(), 'code' => $dimension->code, 'name' => $dimension->name] : null,
            'currency' => $company->base_currency,
            ...$this->budgets->vsActuals($this->current->id(), $b, $periods, $from, $to, $dimension ? (string) $dimension->getKey() : null, $months, $filter),
            // The assistant's estimate of where the whole year ends (step 9), only while it is offered to this person.
            'pace' => AssistantSetting::offered($this->current->membership(), $company)
                ? $this->budgets->pace($this->current->id(), $b, $periods, $this->current->today(), $dimension ? (string) $dimension->getKey() : null)
                : null,
        ]);
    }

    /** @return array<string, mixed> */
    private function payload(object $b): array
    {
        $calendar = $this->budgets->calendar($this->current->get());
        $lines = [];
        foreach (DB::table('budget_lines')->where('budget_id', $b->id)->orderBy('period')->get(['account_id', 'dimension_id', 'period', 'amount']) as $l) {
            $key = $l->account_id . '|' . ($l->dimension_id ?? '');
            $lines[$key] ??= ['account_id' => (string) $l->account_id, 'dimension_id' => $l->dimension_id ? (string) $l->dimension_id : null, 'amounts' => array_fill(0, 12, null)];
            $lines[$key]['amounts'][$l->period - 1] = (string) $l->amount;
        }

        return [
            'id' => (string) $b->id, 'name' => $b->name, 'fiscal_year_start' => (string) $b->fiscal_year_start,
            'year' => $this->budgets->yearLabel($calendar, (string) $b->fiscal_year_start), 'subdivide' => $b->subdivide, 'updated_at' => $b->updated_at,
            'periods' => $this->budgets->periods($calendar, (string) $b->fiscal_year_start),
            'lines' => array_values($lines),
            'can' => ['manage' => (bool) $this->current->membership()?->can('accounting.budgets')],
        ];
    }

    /** Each account's total for the year, of one subdivision ($dimensionId; none for an undivided budget) or of all. @return array<string, string> */
    private function annual(string $budgetId, ?string $dimensionId, bool $all = false): array
    {
        return DB::table('budget_lines')->where('budget_id', $budgetId)
            ->when(! $all, fn ($q) => $dimensionId === null ? $q->whereNull('dimension_id') : $q->where('dimension_id', $dimensionId))
            ->groupBy('account_id')->selectRaw('account_id::text AS account_id, sum(amount)::numeric(20,2)::text AS total')
            ->pluck('total', 'account_id')->all();
    }

    private function name(string $name): string
    {
        $name = trim($name);
        if ($name === '') {
            throw ValidationException::withMessages(['name' => ['Give the budget a name.']]);
        }
        foreach (DB::table('budgets')->pluck('name', 'id') as $id => $other) {   // the database refuses it too (119)
            if (mb_strtolower(trim((string) $other)) === mb_strtolower($name) && ! in_array((string) $id, [request()->route('budget')], true)) {
                throw ValidationException::withMessages(['name' => [self::NAME_TAKEN]]);
            }
        }

        return $name;
    }

    private function find(string $id, ?string $field = null): object
    {
        $b = Str::isUuid($id) ? DB::table('budgets')->where('id', $id)->first(['id', 'company_id', 'name', 'fiscal_year_start', 'subdivide', 'updated_at']) : null;
        if ($b === null) {
            if ($field !== null) {
                throw ValidationException::withMessages([$field => ['Choose a budget of this company.']]);
            }
            abort(404);
        }
        $b->id = (string) $b->id;
        $b->company_id = (string) $b->company_id;
        $b->fiscal_year_start = (string) $b->fiscal_year_start;

        return $b;
    }
}
