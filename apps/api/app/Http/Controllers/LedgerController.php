<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Ledger\AccountBalances;
use App\Domain\Ledger\BalanceAccess;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Reports\ReportFilter;
use App\Domain\Reports\ReceivablesReport;
use App\Domain\Reports\ReportService;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class LedgerController extends Controller
{
    public function __construct(private readonly CurrentCompany $current)
    {
    }

    /**
     * The chart of accounts: every role reads it, because every document form names accounts. A member who may see
     * balances (owners and admins, and whoever an owner or admin ticked by name or role: BalanceAccess, 160) also gets
     * each account's balance, so a picker can say what is in "Paid from" (step 9): `balance` in the account's own currency with the natural sign (an asset's or cost's
     * debit balance, a liability's, equity's or income's credit balance, positive), `balance_currency`, and
     * `balance_base` (debits less credits in the company's currency). Other roles get the list without them.
     */
    public function accounts(): JsonResponse
    {
        $this->authorizeCompany('company.view');

        $accounts = Account::query()->orderBy('code')->get();
        if (! BalanceAccess::allows($this->current)) {
            return response()->json(['data' => $accounts]);
        }
        $base = (string) $this->current->get()->base_currency;
        ['balances' => $balances, 'foreign' => $foreign, 'foreign_ids' => $foreignIds] = AccountBalances::of($this->current->id(), $accounts, $base);

        return response()->json(['data' => $accounts->map(function (Account $a) use ($balances, $foreign, $foreignIds, $base) {
            $id = $a->getKey();
            $inBase = $balances[$id] ?? '0.00';
            $own = in_array($id, $foreignIds, true) ? ($foreign[$id] ?? '0.00') : $inBase;
            $natural = in_array($a->type, ['asset', 'expense'], true) ? $own : AccountBalances::negate($own);

            return [...$a->toArray(), 'balance' => $natural, 'balance_currency' => in_array($id, $foreignIds, true) ? $a->currency : $base, 'balance_base' => $inBase];
        })->values()]);
    }

    public function trialBalance(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            // At a date, or for a period (`from` and `to` together): each account then also has its balance brought
            // forward, its debits and its credits in the period, beside the balance at the end.
            'as_of' => ['nullable', 'required_without_all:from,to', 'prohibits:from,to', 'date_format:Y-m-d'],
            'from' => ['nullable', 'required_with:to', 'date_format:Y-m-d'],
            'to' => ['nullable', 'required_with:from', 'date_format:Y-m-d', 'after_or_equal:from'],
            // Which accounts: with a balance (the default), with any posting, or all of them (lib/trialTree.ts).
            'rows' => ['nullable', Rule::in(ReportService::TB_ROWS)],
        ]);
        // The Filter (step 12): the accounts shown (a kind, a range of codes) and the lines counted (type, location,
        // class, project). Narrowed, the totals may not balance; the page says so.
        $filter = ReportFilter::of($request, 'trial-balance', $this->current->id());
        $dims = $filter->statementDims();
        if (isset($q['from'], $q['to'])) {
            return response()->json(['from' => $q['from'], 'to' => $q['to'], 'filtered' => $filter->any(),
                'data' => $reports->trialBalancePeriod($this->current->id(), $q['from'], $q['to'], $dims, $q['rows'] ?? 'non_zero', $filter)]);
        }

        return response()->json(['filtered' => $filter->any(), 'data' => $reports->trialBalance($this->current->id(), $q['as_of'], $dims, $q['rows'] ?? 'non_zero', $filter)]);
    }

    /**
     * General ledger for a period (Module 6): every account's opening, lines with running balance and closing; or one
     * account (account transactions), by id or code, with its sub-accounts, or a list of accounts or a kind of account;
     * optionally one location, class or project, one customer or supplier, one tag, one kind of entry, and with what a
     * statement leaves out left out, so an amount on a report opens exactly its lines; and the Filter bar's number,
     * their reference, names, types, words, amount, currency, method and who entered it (ReportFilter). Ids are loaded
     * through the company scope; every other choice is a key of a fixed list, and a filter it does not take is refused.
     */
    public function generalLedger(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        ReportFilter::refuseOthers($request->query(), 'general-ledger');
        $q = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            ...ReportFilter::rulesFor('general-ledger'),
        ]);
        $company = $this->current->get();
        $filter = ReportFilter::from($q, (string) $company->getKey(), $reports);
        // The one account asked for by name is listed even with nothing on it.
        $one = isset($q['account_ids']) && ! str_contains((string) $q['account_ids'], ',') ? strtolower((string) $q['account_ids']) : null;
        $named = ($q['account_id'] ?? null) ?: (isset($q['account_code']) ? $filter->accountIds[0] ?? null : $one);

        return response()->json(['from' => $q['from'], 'to' => $q['to'], 'currency' => $company->base_currency,
            // The names behind the ids, for the page to say what narrows the list.
            'filters' => [
                'contact' => $filter->contactId !== null && $filter->contactId !== ReportFilter::NONE
                    ? Contact::query()->whereKey($filter->contactId)->first(['id', 'name'])?->only(['id', 'name']) : null,
                'tag' => $filter->tagId !== null
                    ? (array) DB::table('tags')->where(['company_id' => $company->getKey(), 'id' => $filter->tagId])->first(['id', 'name']) : null,
                'accounts' => $filter->accountIds === null ? null : count($filter->accountIds),
            ],
            ...$reports->generalLedger((string) $company->getKey(), $company->base_currency, $q['from'], $q['to'], $named === null ? null : (string) $named, [], false, $filter)]);
    }

    /**
     * The Journal report (Module 6): every entry of a period with its lines. All dates when no
     * dates are given; narrowed by the Filter bar (ReportFilter) as the general ledger is: the entry's number, type
     * (manual journals, invoices, payments ...), currency, method, tag or who entered it; the line's account, name,
     * words, amount, location, class or project.
     */
    public function journal(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        ReportFilter::refuseOthers($request->query(), 'journal');
        $q = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            ...ReportFilter::rulesFor('journal'),
        ]);
        $company = $this->current->get();
        $filter = ReportFilter::from($q, (string) $company->getKey(), $reports);

        return response()->json(['from' => $q['from'] ?? null, 'to' => $q['to'] ?? null, 'currency' => $company->base_currency,
            ...$reports->journal((string) $company->getKey(), $company->base_currency, $q['from'] ?? null, $q['to'] ?? null, $filter)]);
    }

    /** Balance sheet; `equation.balanced` reports whether Assets = Liabilities + Equity holds. */
    public function balanceSheet(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'as_of' => ['required', 'date_format:Y-m-d'],
            // Which accounts `accounts` lists: with a balance (the default), with any posting, or all of them.
            'rows' => ['nullable', Rule::in(ReportService::TB_ROWS)],
        ]);
        $company = $this->current->get();
        $filter = ReportFilter::of($request, 'balance-sheet', (string) $company->getKey());

        return response()->json($reports->balanceSheet($company->getKey(), $company->base_currency, $q['as_of'], $filter->statementDims(), $q['rows'] ?? 'non_zero', $filter));
    }

    /**
     * What customers owe today by age, with credit not yet used; each customer's total is their receivable balance. The
     * Filter (step 12): the customers chosen, an open item's number, their reference or currency, a class or location,
     * worked out here so the file is the list on the screen.
     */
    public function arAgeing(Request $request, ReceivablesReport $receivables): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        [$asOf, $interval, $periods] = $this->ageingOptions($request);
        $company = $this->current->get();
        $filter = ReportFilter::of($request, 'ar-ageing', (string) $company->getKey());

        return response()->json($receivables->ageing($company->getKey(), Account::system('accounts_receivable')->getKey(), $company->base_currency, $asOf, 'invoice', $interval, $periods,
            $filter->statementDims(), $filter));
    }

    /** AP ageing: open bills by days overdue; each total is what the company owes that supplier on accounts payable. */
    public function apAgeing(Request $request, ReceivablesReport $report): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        [$asOf, $interval, $periods] = $this->ageingOptions($request);
        $company = $this->current->get();

        $filter = ReportFilter::of($request, 'ap-ageing', (string) $company->getKey());

        return response()->json($report->ageing($company->getKey(), Account::system('accounts_payable')->getKey(), $company->base_currency, $asOf, 'bill', $interval, $periods,
            $filter->statementDims(), $filter));
    }

    /**
     * Payables and receivables check: each control account's balance next to its open items at the date, with the
     * customers and suppliers whose figures differ, lines with no customer or supplier, and sub-accounts holding a
     * balance. It only reports.
     */
    public function payablesReceivablesCheck(Request $request, \App\Domain\Reports\ControlCheck $check): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $asOf = $request->validate(['as_of' => ['nullable', 'date_format:Y-m-d']])['as_of'] ?? $this->current->today();
        $company = $this->current->get();

        return response()->json([...$check->run($company->getKey(), $company->base_currency, $asOf),
            // 169: who may post the exchange difference of a credit applied before it was booked.
            'can' => ['post_difference' => (bool) $this->current->membership()?->can('accounting.revalue')]]);
    }

    /**
     * The ageing's date and periods: days per ageing period (1 to 365, 30 by default) and
     * number of periods (2 to 12, 4 by default).
     *
     * @return array{0: string, 1: int, 2: int}
     */
    private function ageingOptions(Request $request): array
    {
        $q = $request->validate([
            'as_of' => ['nullable', 'date_format:Y-m-d'],
            'interval' => ['nullable', 'integer', 'between:1,365'],
            'periods' => ['nullable', 'integer', 'between:2,12'],
        ]);

        return [$q['as_of'] ?? $this->current->today(), (int) ($q['interval'] ?? 30), (int) ($q['periods'] ?? 4)];
    }

    /**
     * Inventory valuation at a date: quantity and value per item and warehouse from the stock moves, next to the
     * inventory account in the ledger. They are equal by construction; a difference would mean a posting outside the
     * stock ledger (a manual journal on the inventory account) and is shown, not hidden.
     */
    public function inventoryValuation(Request $request): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $company = $this->current->get();
        $asOf = $request->validate(['as_of' => ['nullable', 'date_format:Y-m-d']])['as_of'] ?? $this->current->today();
        $base = $company->base_currency;
        // Step 12: one item, one warehouse (each loaded through the company). Narrowed, the stock is not set against the
        // whole inventory account: there is no difference to show.
        $filter = ReportFilter::of($request, 'inventory-valuation', (string) $company->getKey());

        $rows = DB::table('stock_moves as m')->join('items as i', 'i.id', '=', 'm.item_id')->join('warehouses as w', 'w.id', '=', 'm.warehouse_id')
            ->where('m.company_id', $company->getKey())->where('m.moved_on', '<=', $asOf)
            ->when($filter->itemId, fn ($q, $id) => $q->where('m.item_id', $id))
            ->when($filter->warehouseId, fn ($q, $id) => $q->where('m.warehouse_id', $id))
            ->groupBy('m.item_id', 'i.name', 'i.sku', 'i.unit', 'm.warehouse_id', 'w.name')
            ->orderBy('i.name')->orderBy('w.name')
            ->selectRaw('m.item_id, i.name, i.sku, i.unit, m.warehouse_id, w.name AS warehouse, sum(m.quantity)::numeric(18,2)::text AS quantity, sum(m.amount)::numeric(20,2)::text AS value')
            ->get()->filter(fn ($r) => $r->quantity !== '0.00' || $r->value !== '0.00')->values();
        $stock = $rows->reduce(fn (Money $s, $r) => $s->plus(Money::of($r->value, $base)), Money::zero($base));
        $ledger = Money::of((string) DB::table('journal_lines')->where(['company_id' => $company->getKey(), 'account_id' => Account::system('inventory')->getKey()])
            ->where('entry_date', '<=', $asOf)->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b'), $base);

        $narrowed = $filter->any();

        return response()->json(['as_of' => $asOf, 'rows' => $rows, 'stock_value' => $stock->toDecimalString(), 'filtered' => $narrowed,
            'inventory_account' => $ledger->toDecimalString(), 'difference' => $narrowed ? null : $ledger->minus($stock)->toDecimalString()]);
    }

    public function binCard(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'item_id' => ['required', 'uuid'],
            'warehouse_id' => ['required', 'uuid'],
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        return response()->json($reports->binCard($this->current->id(), $q['item_id'], $q['warehouse_id'], $q['from'], $q['to']));
    }

    /**
     * The profit and loss with the "Display columns by" (Module 10): a column per period, whose first days the
     * page sends in the company's calendar (months, quarters or years), or per customer or supplier, location, class or
     * project. Accrual basis; at most 60 columns.
     */
    public function profitAndLossColumns(Request $request, \App\Domain\Reports\ProfitAndLossColumns $report): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            'by' => ['required', Rule::in(\App\Domain\Reports\ProfitAndLossColumns::BY)],
            // The first day of each column, in order, comma-separated: "2026-07-01,2026-08-01,...".
            'starts' => ['required_if:by,period', 'nullable', 'string', 'max:' . (11 * \App\Domain\Reports\ProfitAndLossColumns::MAX_COLUMNS),
                'regex:/^\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2})*$/'],
        ]);
        $starts = isset($q['starts']) ? explode(',', $q['starts']) : [];
        foreach ($starts as $day) {
            if (\DateTimeImmutable::createFromFormat('!Y-m-d', $day)?->format('Y-m-d') !== $day) {
                throw ValidationException::withMessages(['starts' => ["{$day} is not a date."]]);
            }
        }
        if (count($starts) > \App\Domain\Reports\ProfitAndLossColumns::MAX_COLUMNS) {
            throw ValidationException::withMessages(['starts' => ['More than 60 columns: choose a shorter period or longer columns.']]);
        }
        if ($q['by'] === 'period') {
            // The periods follow each other through the report's period: the first starts on its first day.
            $sorted = $starts;
            sort($sorted);
            if ($starts === [] || $starts[0] !== $q['from'] || $sorted !== $starts || count(array_unique($starts)) !== count($starts) || end($starts) > $q['to']) {
                throw ValidationException::withMessages(['starts' => ['Each column starts after the one before it, the first on the first day of the period.']]);
            }
        }
        try {
            $filter = ReportFilter::of($request, 'profit-and-loss', $this->current->id());

            return response()->json(['from' => $q['from'], 'to' => $q['to'], 'by' => $q['by'], 'currency' => $this->current->get()->base_currency, 'filtered' => $filter->any(),
                ...$report->run($this->current->id(), $q['from'], $q['to'], $q['by'], $starts, $filter->statementDims(), $filter)]);
        } catch (\LengthException) {
            throw ValidationException::withMessages(['by' => ['More than 60 columns: choose a shorter period or fewer columns.']]);
        }
    }

    public function profitAndLoss(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            'compare_from' => ['nullable', 'date_format:Y-m-d'],
            'compare_to' => ['nullable', 'date_format:Y-m-d', 'required_with:compare_from'],
            'basis' => ['nullable', 'in:accrual,cash'],   // cash: income and expenses when the money moved
        ]);

        $company = $this->current->get();
        // The Filter (step 12, ReportFilter::TAKES): the accounts shown (a kind, a range of codes) and the lines counted
        // (the kinds of entry, location, class, project: only the income and expense lines of those entries).
        $filter = ReportFilter::of($request, 'profit-and-loss', (string) $company->getKey());

        return response()->json($reports->profitAndLoss(
            $company->getKey(), $company->base_currency, $q['from'], $q['to'], $q['compare_from'] ?? null, $q['compare_to'] ?? null, $q['basis'] ?? 'accrual',
            $filter->statementDims(), $filter,
        ));
    }
}
