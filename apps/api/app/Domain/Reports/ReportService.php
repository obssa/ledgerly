<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Audit\RecordHistory;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\Standing;
use Illuminate\Support\Facades\DB;

/**
 * Ledger → trial balance → financial statements.
 *
 * Every statement is built from the trial_balance() database function, which reads whole months from
 * account_balances (kept in step with each posting) and only the days of a part month from the ledger
 * lines. A report therefore costs about the same for a company with a thousand lines or a hundred million,
 * and works for any date range in either calendar. Amounts stay decimal strings end to end (no floats).
 */
final class ReportService
{
    /** Which accounts a trial balance lists: every account, those with any posting up to the date, or those with a balance. */
    public const TB_ROWS = ['all', 'active', 'non_zero'];

    /**
     * Every account's balance at a date, debit or credit, in the company's currency; an account kept in another currency
     * (a dollar bank account) also with that currency and its balance in it. Each row carries its parent account, so a
     * report can put sub-accounts under their parent with a total.
     *
     * Rows: `non_zero` (the default) lists the accounts with a balance; `active` those with any posting up to the date
     * (a balance of nil included); `all` every active account, and an inactive one that still has a balance. Whatever
     * is asked, a listed account's parents are listed too, so a sub-account always sits under its parent.
     *
     * @return list<array{account_id: string, code: string, name: string, type: string, parent_id: ?string, debit: string, credit: string, has_activity: bool, currency: ?string, foreign_balance: ?string}>
     */
    public function trialBalance(string $companyId, string $asOf, array $dims = [], string $rows = 'non_zero', ?ReportFilter $accounts = null): array
    {
        if (! in_array($rows, self::TB_ROWS, true)) {
            throw new \InvalidArgumentException('rows');
        }
        $base = (string) DB::table('companies')->where('id', $companyId)->value('base_currency');
        if ($dims !== []) {
            // The filter by class or location: only the lines that carry it, so the totals may not balance.
            [$and, $bind] = DimensionFilter::sql($dims);
            $found = DB::select(<<<SQL
                SELECT a.id AS account_id, a.code, a.name, a.type, a.subtype, a.parent_id, a.is_active,
                       greatest(coalesce(t.debit, 0) - coalesce(t.credit, 0), 0)::numeric(20,2)::text AS debit,
                       greatest(coalesce(t.credit, 0) - coalesce(t.debit, 0), 0)::numeric(20,2)::text AS credit,
                       (t.account_id IS NOT NULL) AS has_activity,
                       (coalesce(t.debit, 0) <> coalesce(t.credit, 0)) AS has_balance,
                       CASE WHEN a.currency <> ? THEN a.currency END AS currency,
                       CASE WHEN a.currency <> ? THEN coalesce(t.amount_txn, 0)::numeric(20,2)::text END AS foreign_balance
                  FROM accounts a
                  LEFT JOIN (SELECT l.account_id, sum(l.debit) AS debit, sum(l.credit) AS credit, sum(l.amount_txn) AS amount_txn
                               FROM journal_lines l
                              WHERE l.company_id = ?::uuid AND l.entry_date <= ?::date{$and}
                              GROUP BY l.account_id) t ON t.account_id = a.id
                 WHERE a.company_id = ?::uuid
                 ORDER BY a.code
                SQL, [$base, $base, $companyId, $asOf, ...$bind, $companyId]);
        } else {
            $found = DB::select(<<<'SQL'
                SELECT a.id AS account_id, a.code, a.name, a.type, a.subtype, a.parent_id, a.is_active,
                       greatest(coalesce(t.debit, 0) - coalesce(t.credit, 0), 0)::numeric(20,2)::text AS debit,
                       greatest(coalesce(t.credit, 0) - coalesce(t.debit, 0), 0)::numeric(20,2)::text AS credit,
                       (t.account_id IS NOT NULL) AS has_activity,
                       (coalesce(t.debit, 0) <> coalesce(t.credit, 0)) AS has_balance,
                       CASE WHEN a.currency <> ? THEN a.currency END AS currency,
                       CASE WHEN a.currency <> ? THEN (SELECT coalesce(sum(l.amount_txn), 0)::numeric(20,2)::text FROM journal_lines l
                         WHERE l.company_id = a.company_id AND l.account_id = a.id AND l.entry_date <= ?::date) END AS foreign_balance
                  FROM accounts a
                  LEFT JOIN trial_balance(?::uuid, ?::date) t ON t.account_id = a.id
                 WHERE a.company_id = ?::uuid
                 ORDER BY a.code
                SQL, [$base, $base, $asOf, $companyId, $asOf, $companyId]);
        }

        return $this->tbRows(self::shown($found, $accounts), $rows);
    }

    /**
     * Step 12: the accounts a statement shows when its Filter narrows them (a kind, a range of codes, some accounts);
     * each account's figures are its own, whichever others are shown.
     *
     * @param  list<object>  $found
     * @return list<object>
     */
    private static function shown(array $found, ?ReportFilter $accounts): array
    {
        return $accounts === null || ! $accounts->narrowsAccounts() ? $found : array_values(array_filter($found, fn (object $r) => $accounts->accountMatches($r)));
    }

    /**
     * The trial balance for a period: each account's balance brought forward (the day before $from), its debits and its
     * credits from $from to $to, and its balance at $to, which is the first plus the second less the third. `debit` and
     * `credit` are the balance at $to, as trialBalance gives them; `opening_debit` and `opening_credit` the balance
     * brought forward the same way; `period_debit` and `period_credit` everything posted in the period, not netted.
     *
     * An entry an edit replaced and the entry that cancels it are left out, as the general ledger leaves them out
     * (Standing): they come to nothing in any balance, but would count twice in the period's debits and credits.
     *
     * Rows: `non_zero` lists an account with a balance at either end or anything posted in the period; `active` and
     * `all` as trialBalance. Fixed SQL; the dates and the filter are bound.
     *
     * @param  array{class_id?: string, location_id?: string}  $dims
     * @return list<array<string, mixed>>
     */
    public function trialBalancePeriod(string $companyId, string $from, string $to, array $dims = [], string $rows = 'non_zero', ?ReportFilter $accounts = null): array
    {
        if (! in_array($rows, self::TB_ROWS, true)) {
            throw new \InvalidArgumentException('rows');
        }
        $base = (string) DB::table('companies')->where('id', $companyId)->value('base_currency');
        [$and, $bind] = DimensionFilter::sql($dims);
        $found = DB::select(<<<SQL
            SELECT a.id AS account_id, a.code, a.name, a.type, a.subtype, a.parent_id, a.is_active,
                   greatest(coalesce(t.debit, 0) - coalesce(t.credit, 0), 0)::numeric(20,2)::text AS debit,
                   greatest(coalesce(t.credit, 0) - coalesce(t.debit, 0), 0)::numeric(20,2)::text AS credit,
                   greatest(coalesce(t.opening_debit, 0) - coalesce(t.opening_credit, 0), 0)::numeric(20,2)::text AS opening_debit,
                   greatest(coalesce(t.opening_credit, 0) - coalesce(t.opening_debit, 0), 0)::numeric(20,2)::text AS opening_credit,
                   coalesce(t.period_debit, 0)::numeric(20,2)::text AS period_debit,
                   coalesce(t.period_credit, 0)::numeric(20,2)::text AS period_credit,
                   (t.account_id IS NOT NULL) AS has_activity,
                   (coalesce(t.debit, 0) <> coalesce(t.credit, 0) OR coalesce(t.opening_debit, 0) <> coalesce(t.opening_credit, 0)
                    OR coalesce(t.period_debit, 0) <> 0 OR coalesce(t.period_credit, 0) <> 0) AS has_balance,
                   CASE WHEN a.currency <> ? THEN a.currency END AS currency,
                   CASE WHEN a.currency <> ? THEN coalesce(t.amount_txn, 0)::numeric(20,2)::text END AS foreign_balance
              FROM accounts a
              LEFT JOIN (SELECT l.account_id, sum(l.debit) AS debit, sum(l.credit) AS credit, sum(l.amount_txn) AS amount_txn,
                                sum(l.debit) FILTER (WHERE l.entry_date < ?::date) AS opening_debit,
                                sum(l.credit) FILTER (WHERE l.entry_date < ?::date) AS opening_credit,
                                sum(l.debit) FILTER (WHERE l.entry_date >= ?::date) AS period_debit,
                                sum(l.credit) FILTER (WHERE l.entry_date >= ?::date) AS period_credit
                           FROM journal_lines l
                           JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
                          WHERE l.company_id = ?::uuid AND l.entry_date <= ?::date AND e.status <> 'replaced'{$and}
                          GROUP BY l.account_id) t ON t.account_id = a.id
             WHERE a.company_id = ?::uuid
             ORDER BY a.code
            SQL, [$base, $base, $from, $from, $from, $from, $companyId, $to, ...$bind, $companyId]);

        return $this->tbRows(self::shown($found, $accounts), $rows);
    }

    /**
     * The rows asked for, and every parent of a row kept (a parent with nothing of its own still heads its sub-accounts).
     *
     * @param  list<object>  $found
     * @return list<array<string, mixed>>
     */
    private function tbRows(array $found, string $rows): array
    {
        $keep = $this->listed($found, $rows);

        $out = [];
        foreach ($found as $r) {
            if (! isset($keep[$r->account_id])) {
                continue;
            }
            $out[] = [
                'account_id' => $r->account_id, 'code' => $r->code, 'name' => $r->name, 'type' => $r->type,
                // A parent that is not listed (the chart allows none, but a row must never point nowhere) is left out.
                'parent_id' => $r->parent_id !== null && isset($keep[$r->parent_id]) ? $r->parent_id : null,
                'debit' => $r->debit, 'credit' => $r->credit, 'has_activity' => (bool) $r->has_activity,
                'currency' => $r->currency, 'foreign_balance' => $r->foreign_balance,
                // For a period (trialBalancePeriod): the balance brought forward and what was posted in the period.
                ...(isset($r->period_debit) ? ['opening_debit' => $r->opening_debit, 'opening_credit' => $r->opening_credit,
                    'period_debit' => $r->period_debit, 'period_credit' => $r->period_credit] : []),
            ];
        }

        return $out;
    }

    /**
     * The accounts a report lists for its `rows` choice (each found row has account_id, parent_id, is_active,
     * has_activity and has_balance), with every parent of one listed.
     *
     * @param  list<object>  $found
     * @return array<string, true>
     */
    private function listed(array $found, string $rows): array
    {
        $byId = [];
        foreach ($found as $r) {
            $byId[$r->account_id] = $r;
        }
        $keep = [];
        foreach ($found as $r) {
            $wanted = match ($rows) {
                'non_zero' => (bool) $r->has_balance,
                'active' => (bool) $r->has_activity || (bool) $r->has_balance,
                'all' => (bool) $r->is_active || (bool) $r->has_balance,
            };
            if (! $wanted) {
                continue;
            }
            // The account and its parents, up the chain (the chart refuses a loop; the guard stops at 20 levels anyway).
            for ($id = $r->account_id, $n = 0; $id !== null && isset($byId[$id]) && ! isset($keep[$id]) && $n < 20; $n++) {
                $keep[$id] = true;
                $id = $byId[$id]->parent_id;
            }
        }

        return $keep;
    }

    /**
     * An account and every account under it (its sub-accounts, theirs, and so on), for a ledger of a parent with its
     * sub-accounts. Read through the company, so an id of another company gives nothing.
     *
     * @return list<string>
     */
    public function withSubAccounts(string $companyId, string $accountId): array
    {
        $ids = [$accountId];
        $level = [$accountId];
        for ($n = 0; $level !== [] && $n < 20; $n++) {
            $level = DB::table('accounts')->where('company_id', $companyId)->whereIn('parent_id', $level)->pluck('id')
                ->map(fn ($id) => (string) $id)->diff($ids)->values()->all();
            $ids = [...$ids, ...$level];
        }

        return $ids;
    }

    /**
     * Profit and loss for a period, optionally compared with another period.
     *
     * @return array{sections: array<string, list<array{code: string, name: string, current: string, previous: ?string}>>, totals: array<string, array{current: string, previous: ?string}>}
     */
    public function profitAndLoss(string $companyId, string $currency, string $from, string $to, ?string $compareFrom = null, ?string $compareTo = null, string $basis = 'accrual', array $dims = [], ?ReportFilter $accounts = null): array
    {
        // The accounts the Filter shows (step 12): each with its own figure, the totals of those shown.
        $keep = fn (array $keyed) => $accounts === null || ! $accounts->narrowsAccounts() ? $keyed : array_filter($keyed, fn (object $r) => $accounts->accountMatches($r));
        $rows = fn (string $f, string $t) => $keep($basis === 'cash' ? $this->cashBasisRows($companyId, $f, $t, $dims)
            : ($dims === [] ? $this->incomeStatementRows($companyId, $f, $t) : $this->filteredIncomeRows($companyId, $f, $t, $dims)));
        $current = $rows($from, $to);
        $previous = $compareFrom ? $rows($compareFrom, $compareTo) : [];

        $sections = ['income' => [], 'cost_of_sales' => [], 'expenses' => []];
        $totals = [];
        foreach (array_keys($sections) as $s) {
            $totals[$s] = ['current' => Money::zero($currency), 'previous' => Money::zero($currency)];
        }

        foreach (array_unique(array_merge(array_keys($current), array_keys($previous))) as $code) {
            $row = $current[$code] ?? $previous[$code];
            $section = $row->type === 'income' ? 'income' : ($row->subtype === 'cogs' ? 'cost_of_sales' : 'expenses');
            $cur = Money::of($current[$code]->amount ?? '0', $currency);
            $prev = Money::of($previous[$code]->amount ?? '0', $currency);

            $sections[$section][] = [
                'code' => $code,
                'name' => $row->name,
                'current' => $cur->toDecimalString(),
                'previous' => $compareFrom ? $prev->toDecimalString() : null,
            ];
            $totals[$section]['current'] = $totals[$section]['current']->plus($cur);
            $totals[$section]['previous'] = $totals[$section]['previous']->plus($prev);
        }

        $gross = fn (string $k) => $totals['income'][$k]->minus($totals['cost_of_sales'][$k]);
        $net = fn (string $k) => $gross($k)->minus($totals['expenses'][$k]);
        $out = fn (callable|array $v) => [
            'current' => (is_callable($v) ? $v('current') : $v['current'])->toDecimalString(),
            'previous' => $compareFrom ? (is_callable($v) ? $v('previous') : $v['previous'])->toDecimalString() : null,
        ];

        // 092: other comprehensive income, what revaluations put in (or took from) the surplus; none on the cash basis.
        $surplus = fn (?string $f, ?string $t) => Money::of($basis === 'cash' || $f === null || $dims !== [] || ($accounts?->narrowsAccounts() ?? false) ? '0'
            : (string) DB::table('asset_revaluations')->where('company_id', $companyId)->whereBetween('revalued_on', [$f, $t])->sum('to_surplus'), $currency);
        $oci = ['current' => $surplus($from, $to), 'previous' => $surplus($compareFrom, $compareTo)];

        return [
            'basis' => $basis,
            // Narrowed by the Filter (step 12): only some lines or some accounts are counted.
            'filtered' => $dims !== [] || ($accounts?->narrowsAccounts() ?? false),
            'sections' => $sections,
            'totals' => [
                'income' => $out($totals['income']),
                'cost_of_sales' => $out($totals['cost_of_sales']),
                'gross_profit' => $out($gross),
                'expenses' => $out($totals['expenses']),
                'net_profit' => $out($net),
                'other_comprehensive_income' => $out($oci),
                'total_comprehensive_income' => $out(fn (string $k) => $net($k)->plus($oci[$k])),
            ],
        ];
    }

    /**
     * The balance sheet at a date. `sections` lists the asset, liability and equity accounts with a balance, flat (the
     * notes pack reads it). `accounts` lists the accounts the `rows` choice asks for (see trialBalance), each with its
     * parent and its group, and `layout` the groups in order (config/balance_sheet.php): the page and its files put
     * each account under its group and its parent. `equation` checks Assets = Liabilities + Equity, the profit not yet
     * closed to retained earnings counted in equity.
     *
     * @return array{sections: array<string, list<array<string, mixed>>>, accounts: list<array<string, mixed>>, layout: list<array<string, mixed>>, equation: array<string, mixed>, filtered: bool}
     */
    public function balanceSheet(string $companyId, string $currency, string $asOf, array $dims = [], string $rows = 'non_zero', ?ReportFilter $accounts = null): array
    {
        if (! in_array($rows, self::TB_ROWS, true)) {
            throw new \InvalidArgumentException('rows');
        }
        // Each account's balance in its natural sign: assets debit-positive, the rest credit-positive.
        [$and, $bind] = DimensionFilter::sql($dims);
        $natural = "CASE WHEN a.type IN ('asset', 'expense') THEN 1 ELSE -1 END";
        // The filter by class or location: only the lines that carry it (the equation may then not hold).
        $found = $dims !== [] ? DB::select(<<<SQL
            SELECT a.id AS account_id, a.code, a.name, a.type, a.subtype, a.system_key, a.parent_id, a.is_active,
                   ({$natural} * (coalesce(t.debit, 0) - coalesce(t.credit, 0)))::numeric(20,2)::text AS amount,
                   (t.account_id IS NOT NULL) AS has_activity,
                   (coalesce(t.debit, 0) <> coalesce(t.credit, 0)) AS has_balance,
                   CASE WHEN a.currency <> ? THEN a.currency END AS currency,
                   CASE WHEN a.currency <> ? THEN ({$natural} * coalesce(t.amount_txn, 0))::numeric(20,2)::text END AS foreign_balance
              FROM accounts a
              LEFT JOIN (SELECT l.account_id, sum(l.debit) AS debit, sum(l.credit) AS credit, sum(l.amount_txn) AS amount_txn
                           FROM journal_lines l
                          WHERE l.company_id = ?::uuid AND l.entry_date <= ?::date{$and}
                          GROUP BY l.account_id) t ON t.account_id = a.id
             WHERE a.company_id = ?::uuid
             ORDER BY a.code
            SQL, [$currency, $currency, $companyId, $asOf, ...$bind, $companyId]) : DB::select(<<<SQL
            SELECT a.id AS account_id, a.code, a.name, a.type, a.subtype, a.system_key, a.parent_id, a.is_active,
                   ({$natural} * (coalesce(t.debit, 0) - coalesce(t.credit, 0)))::numeric(20,2)::text AS amount,
                   (t.account_id IS NOT NULL) AS has_activity,
                   (coalesce(t.debit, 0) <> coalesce(t.credit, 0)) AS has_balance,
                   CASE WHEN a.currency <> ? THEN a.currency END AS currency,
                   CASE WHEN a.currency <> ? THEN (SELECT ({$natural} * coalesce(sum(l.amount_txn), 0))::numeric(20,2)::text
                     FROM journal_lines l WHERE l.company_id = a.company_id AND l.account_id = a.id AND l.entry_date <= ?::date) END AS foreign_balance
              FROM accounts a
              LEFT JOIN trial_balance(?::uuid, ?::date) t ON t.account_id = a.id
             WHERE a.company_id = ?::uuid
             ORDER BY a.code
            SQL, [$currency, $currency, $asOf, $companyId, $asOf, $companyId]);
        $found = self::shown($found, $accounts);

        $sections = ['assets' => [], 'liabilities' => [], 'equity' => []];
        $sum = ['asset' => Money::zero($currency), 'liability' => Money::zero($currency), 'equity' => Money::zero($currency), 'income' => Money::zero($currency), 'expense' => Money::zero($currency)];
        $sheet = [];

        foreach ($found as $row) {
            $amount = Money::of($row->amount, $currency);
            $sum[$row->type] = $sum[$row->type]->plus($amount);

            $key = match ($row->type) { 'asset' => 'assets', 'liability' => 'liabilities', 'equity' => 'equity', default => null };
            if ($key === null) {
                continue;
            }
            $sheet[] = $row;
            if (! $amount->isZero()) {
                $sections[$key][] = ['code' => $row->code, 'name' => $row->name, 'amount' => $amount->toDecimalString(),
                    // An account kept in another currency: its balance in that currency too (foreign balance).
                    ...($row->currency !== null ? ['currency' => $row->currency, 'foreign_balance' => $row->foreign_balance] : [])];
            }
        }

        $equation = new AccountingEquation($sum['asset'], $sum['liability'], $sum['equity'], $sum['income']->minus($sum['expense']));
        $layout = (array) config('balance_sheet.layout');

        return ['sections' => $sections, 'accounts' => $this->sheetAccounts($sheet, $rows, $layout), 'layout' => self::layoutOut($layout),
            'equation' => $equation->toArray(), 'filtered' => $dims !== [] || ($accounts?->narrowsAccounts() ?? false)];
    }

    /**
     * The balance sheet's accounts for the `rows` choice, each in the group of its top parent.
     *
     * @param  list<object>  $sheet
     * @param  list<array<string, mixed>>  $layout
     * @return list<array<string, mixed>>
     */
    private function sheetAccounts(array $sheet, string $rows, array $layout): array
    {
        $keep = $this->listed($sheet, $rows);
        $byId = [];
        foreach ($sheet as $r) {
            $byId[$r->account_id] = $r;
        }
        $out = [];
        foreach ($sheet as $r) {
            if (! isset($keep[$r->account_id])) {
                continue;
            }
            $top = $r;
            for ($n = 0; $top->parent_id !== null && isset($byId[$top->parent_id]) && $n < 20; $n++) {
                $top = $byId[$top->parent_id];
            }
            $out[] = [
                'account_id' => $r->account_id, 'code' => $r->code, 'name' => $r->name, 'type' => $r->type,
                'parent_id' => $r->parent_id !== null && isset($keep[$r->parent_id]) ? $r->parent_id : null,
                'group' => self::groupOf($top, $layout), 'amount' => $r->amount, 'has_activity' => (bool) $r->has_activity,
                ...($r->currency !== null ? ['currency' => $r->currency, 'foreign_balance' => $r->foreign_balance] : []),
            ];
        }

        return $out;
    }

    /**
     * The group an account goes in: the first group of its type naming its system key, else its kind, else the type's
     * default group.
     *
     * @param  list<array<string, mixed>>  $layout
     */
    public static function groupOf(object $account, array $layout): string
    {
        $leaves = [];
        $walk = function (array $nodes) use (&$walk, &$leaves) {
            foreach ($nodes as $g) {
                if (isset($g['children'])) {
                    $walk($g['children']);
                } else {
                    $leaves[] = $g;
                }
            }
        };
        foreach ($layout as $section) {
            if (($section['type'] ?? null) === $account->type) {
                $walk([$section]);
            }
        }
        foreach ($leaves as $g) {
            if ($account->system_key !== null && in_array($account->system_key, $g['system_keys'] ?? [], true)) {
                return $g['key'];
            }
        }
        foreach ($leaves as $g) {
            if ($account->subtype !== null && in_array($account->subtype, $g['subtypes'] ?? [], true)) {
                return $g['key'];
            }
        }
        foreach ($leaves as $g) {
            if ($g['default'] ?? false) {
                return $g['key'];
            }
        }

        return $leaves[0]['key'] ?? (string) $account->type;
    }

    /**
     * The groups as the page needs them: key, label and the groups under each.
     *
     * @param  list<array<string, mixed>>  $layout
     * @return list<array{key: string, label: string, children: list<array<string, mixed>>}>
     */
    private static function layoutOut(array $layout): array
    {
        return array_map(fn (array $g) => ['key' => $g['key'], 'label' => $g['label'], 'children' => self::layoutOut($g['children'] ?? [])], $layout);
    }

    /**
     * Bin card (stock card) for one item in one warehouse: every movement with running quantity and value.
     *
     * 143: an edited invoice or bill is listed once, as edited. The move the edit took back and the move that took it
     * back (which names it) are on one day and come to no quantity, so both are left out; when they do not come to no
     * value (goods bought leave at the day's average, not at the bill's cost), the difference is listed as one line of
     * kind 'edit', value only. The balances after each day are the sums of every move, as before.
     *
     * @return array{opening: array{quantity: string, value: string}, moves: list<object>}
     */
    public function binCard(string $companyId, string $itemId, string $warehouseId, string $from, string $to): array
    {
        $opening = DB::selectOne(<<<'SQL'
            SELECT coalesce(sum(quantity), 0)::numeric(18,2)::text AS quantity,
                   coalesce(sum(amount), 0)::numeric(20,2)::text AS value
              FROM stock_moves
             WHERE company_id = ? AND item_id = ? AND warehouse_id = ? AND moved_on < ?
            SQL, [$companyId, $itemId, $warehouseId, $from]);

        // Each move with its document (type and number), that document's customer or supplier, and who made the move.
        $moves = DB::select(<<<'SQL'
            SELECT m.moved_on, m.kind, m.reference,
                   greatest(m.quantity, 0)::numeric(18,2)::text            AS qty_in,
                   greatest(-m.quantity, 0)::numeric(18,2)::text           AS qty_out,
                   round(m.unit_cost, 2)::text                             AS unit_cost,
                   (?::numeric + sum(m.quantity) OVER w)::numeric(18,2)::text            AS balance_qty,
                   m.amount::text                                          AS value,
                   (?::numeric + sum(m.amount) OVER w)::numeric(20,2)::text AS balance_value,
                   d.id AS document_id, d.type AS document_type, d.number AS document_number, c.name AS name,
                   u.name AS created_by, m.created_at::text AS created_at
              FROM (SELECT s.company_id, s.moved_on, s.seq, s.reference, s.document_id, s.created_by, s.created_at,
                           CASE WHEN s.undoes_id IS NULL THEN s.kind ELSE 'edit' END                         AS kind,
                           (CASE WHEN s.undoes_id IS NULL THEN s.quantity ELSE 0 END)::numeric(18,2)         AS quantity,
                           (CASE WHEN s.undoes_id IS NULL THEN s.unit_cost ELSE 0 END)::numeric(20,6)        AS unit_cost,
                           (s.amount + coalesce(o.amount, 0))::numeric(20,2)                                 AS amount
                      FROM stock_moves s
                      LEFT JOIN stock_moves o ON o.company_id = s.company_id AND o.id = s.undoes_id
                     WHERE s.company_id = ? AND s.item_id = ? AND s.warehouse_id = ? AND s.moved_on BETWEEN ? AND ?
                       AND NOT EXISTS (SELECT 1 FROM stock_moves r WHERE r.company_id = s.company_id AND r.undoes_id = s.id)
                       AND (s.undoes_id IS NULL OR s.amount + o.amount <> 0)) m
              LEFT JOIN documents d ON d.company_id = m.company_id AND d.id = m.document_id
              LEFT JOIN contacts c ON c.company_id = d.company_id AND c.id = d.contact_id
              LEFT JOIN users u ON u.id = m.created_by
            WINDOW w AS (ORDER BY m.moved_on, m.seq ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
             ORDER BY m.moved_on, m.seq
            SQL, [$opening->quantity, $opening->value, $companyId, $itemId, $warehouseId, $from, $to]);

        // What each move opens: its document (the same block as a ledger line's `source`); none for a count or an adjustment.
        foreach ($moves as $m) {
            $m->source = $m->document_id === null ? null : EntryNumbers::sourceFor((string) $m->document_type, (string) $m->document_id, $m->document_number);
            $m->entry_id = null;   // a stock move names no journal entry
        }

        return ['opening' => (array) $opening, 'moves' => $moves];
    }

    /** @return array<string, object{name: string, type: string, subtype: ?string, amount: string}> keyed by account code */
    /**
     * The income and expenses of a period from the lines that carry a class or location, leaving
     * out the year-end closing entries and their reversals as the unfiltered statement does.
     *
     * @param array{class_id?: string, location_id?: string} $dims
     * @return array<string, object>
     */
    private function filteredIncomeRows(string $companyId, string $from, string $to, array $dims): array
    {
        [$and, $bind] = DimensionFilter::sql($dims);
        $rows = DB::select(<<<SQL
            SELECT a.code, a.name, a.type, a.subtype,
                   (CASE WHEN a.type = 'income' THEN sum(l.credit - l.debit) ELSE sum(l.debit - l.credit) END)::numeric(20,2)::text AS amount
              FROM journal_lines l
              JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
              JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
             WHERE l.company_id = ?::uuid AND l.entry_date BETWEEN ?::date AND ?::date AND a.type IN ('income', 'expense'){$and}
               AND e.source_type <> 'closing'
               AND NOT (e.source_type = 'reversal' AND e.source_id IN (SELECT c.id FROM journal_entries c WHERE c.company_id = ?::uuid AND c.source_type = 'closing'))
             GROUP BY a.code, a.name, a.type, a.subtype
            HAVING sum(l.debit) <> sum(l.credit)
             ORDER BY a.code
            SQL, [$companyId, $from, $to, ...$bind, $companyId]);
        $keyed = [];
        foreach ($rows as $row) {
            $keyed[$row->code] = $row;
        }

        return $keyed;
    }

    private function incomeStatementRows(string $companyId, string $from, string $to): array
    {
        // Movement in a period = trial balance at its end minus trial balance the day before it starts, leaving out the
        // year-end closing entries (and their reversals): a closed year still shows the profit it made (035).
        // Income shown as credit - debit; expenses as debit - credit: both positive in normal use.
        $rows = DB::select(<<<'SQL'
            WITH movement AS (
                SELECT account_id, sum(debit) AS debit, sum(credit) AS credit
                  FROM (SELECT account_id, debit, credit FROM trial_balance(?::uuid, ?::date)
                        UNION ALL
                        SELECT account_id, -debit, -credit FROM trial_balance(?::uuid, (?::date - 1))
                        UNION ALL
                        SELECT l.account_id, -l.debit, -l.credit
                          FROM journal_lines l
                          JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
                         WHERE l.company_id = ?::uuid AND l.entry_date BETWEEN ?::date AND ?::date
                           AND (e.source_type = 'closing'
                                OR (e.source_type = 'reversal' AND e.source_id IN (
                                    SELECT c.id FROM journal_entries c WHERE c.company_id = ?::uuid AND c.source_type = 'closing')))) both_ends
                 GROUP BY account_id
            )
            SELECT a.code, a.name, a.type, a.subtype,
                   (CASE WHEN a.type = 'income' THEN m.credit - m.debit ELSE m.debit - m.credit END)::numeric(20,2)::text AS amount
              FROM movement m
              JOIN accounts a ON a.id = m.account_id
             WHERE a.type IN ('income', 'expense') AND (m.debit <> 0 OR m.credit <> 0)
             ORDER BY a.code
            SQL, [$companyId, $to, $companyId, $from, $companyId, $from, $to, $companyId]);

        $keyed = [];
        foreach ($rows as $row) {
            $keyed[$row->code] = $row;
        }

        return $keyed;
    }

    /**
     * The income and expenses of a period on the cash basis: when the money moved, not when it was invoiced or billed.
     *   - An entry that moves a bank, cash or wallet account counts its income and expense lines on its date: a cash
     *     sale, an expense, a categorised statement line, a payment's fee or exchange difference, a manual entry.
     *   - A payment received or made counts, on its date, its share of each document it paid: the invoice's or bill's own
     *     income and expense lines times what was paid over the document's total.
     * The closing entries of a year (and their reversals) are left out, as in the accrual view; a reversed payment counts
     * nothing. Fixed SQL, the period bound as values.
     *
     * @return array<string, object> by account code
     */
    private function cashBasisRows(string $companyId, string $from, string $to, array $dims = []): array
    {
        [$and, $bind] = DimensionFilter::sql($dims);
        $rows = DB::select(<<<SQL
            WITH money AS (
                SELECT id FROM accounts WHERE company_id = ?::uuid AND subtype IN ('bank', 'cash', 'mobile_money')
            ), closing AS (
                SELECT id FROM journal_entries WHERE company_id = ?::uuid AND source_type = 'closing'
            ), moved AS (
                SELECT l.account_id, l.debit, l.credit
                  FROM journal_lines l
                  JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
                 WHERE l.company_id = ?::uuid AND e.entry_date BETWEEN ?::date AND ?::date
                   AND e.source_type <> 'closing'
                   AND NOT (e.source_type = 'reversal' AND e.source_id IN (SELECT id FROM closing))
                   AND EXISTS (SELECT 1 FROM journal_lines m WHERE m.company_id = e.company_id AND m.journal_entry_id = e.id
                                                               AND m.account_id IN (SELECT id FROM money)){$and}
            ), paid AS (
                SELECT l.account_id, l.debit * (a.amount / d.total) AS debit, l.credit * (a.amount / d.total) AS credit
                  FROM payment_allocations a
                  JOIN payments p ON p.company_id = a.company_id AND p.id = a.payment_id
                  JOIN documents d ON d.company_id = a.company_id AND d.id = a.document_id
                  JOIN journal_lines l ON l.company_id = d.company_id AND l.journal_entry_id = d.journal_entry_id
                 WHERE a.company_id = ?::uuid AND p.status = 'posted' AND p.payment_date BETWEEN ?::date AND ?::date AND d.total > 0{$and}
            )
            SELECT a.code, a.name, a.type, a.subtype,
                   round(CASE WHEN a.type = 'income' THEN sum(x.credit - x.debit) ELSE sum(x.debit - x.credit) END, 2)::numeric(20,2)::text AS amount
              FROM (SELECT * FROM moved UNION ALL SELECT * FROM paid) x
              JOIN accounts a ON a.id = x.account_id
             WHERE a.type IN ('income', 'expense')
             GROUP BY a.code, a.name, a.type, a.subtype
            HAVING round(sum(x.debit - x.credit), 2) <> 0
             ORDER BY a.code
            SQL, [$companyId, $companyId, $companyId, $from, $to, ...$bind, $companyId, $from, $to, ...$bind]);

        $keyed = [];
        foreach ($rows as $row) {
            $keyed[$row->code] = $row;
        }

        return $keyed;
    }

    /** Lines a general ledger report shows at most; past this the report says so and asks for a shorter period. */
    public const GL_MAX_LINES = 5000;

    /** The fields of each general ledger line (Customize, Columns); also the list a saved report may keep. */
    public const LEDGER_COLUMNS = ['date', 'type', 'number', 'their_reference', 'entry', 'name', 'memo', 'split', 'due_date', 'debit', 'credit', 'amount', 'balance',
        'foreign_amount', 'foreign_balance', 'currency', 'exchange_rate', 'location', 'class', 'project', 'created_by', 'created_at', 'posted_by',
        'modified_by', 'modified_at'];

    /**
     * The general ledger for a period: for each account (or the one asked for), the balance brought forward, every
     * posted line with its entry, memo, contact and a running balance, and the balance at the end. Optionally only the
     * lines of one location, class or project (the balances then count only those lines too). Amounts are base
     * currency, debit minus credit; accounts without a balance or a line are left out unless asked for by name.
     *
     * @param array{location_id?: string, class_id?: string, project_id?: string} $dimensions
     * `totals` adds up every account shown: brought forward, debits, credits, the change in the period (debits less
     * credits) and the balance at the end.
     *
     * @return array{accounts: list<array<string, mixed>>, truncated: bool, totals: array<string, string>}
     */
    public function generalLedger(string $companyId, string $base, string $from, string $to, ?string $accountId = null, array $dimensions = [], bool $withSubs = false, ?ReportFilter $filter = null): array
    {
        // One account, or (from a parent's total on a report) the account with its sub-accounts, each under its own heading;
        // or whatever a report's amount or the Filter asked for (ReportFilter): its accounts, number, name, kind of entry, and so on.
        $filter ??= new ReportFilter($accountId === null ? null : ($withSubs ? $this->withSubAccounts($companyId, $accountId) : [$accountId]), dimensions: $dimensions);
        $scoped = fn ($q) => $filter->apply($q, $companyId);
        $opening = $scoped(DB::table('journal_lines as l'))->where('l.entry_date', '<', $from)->groupBy('l.account_id')
            ->select('l.account_id')->selectRaw('sum(l.debit - l.credit)::numeric(20,2)::text AS balance')->pluck('balance', 'account_id');
        // An account kept in another currency also runs in that currency, from its own amounts (amount_txn).
        $foreignOpening = $scoped(DB::table('journal_lines as l'))->where('l.entry_date', '<', $from)->groupBy('l.account_id')
            ->select('l.account_id')->selectRaw('sum(l.amount_txn)::numeric(20,2)::text AS balance')->pluck('balance', 'account_id');
        $lines = $this->withTransactions($scoped(DB::table('journal_lines as l')), $base)
            ->whereBetween('l.entry_date', [$from, $to])
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')->limit(self::GL_MAX_LINES + 1)
            ->get();
        $truncated = $lines->count() > self::GL_MAX_LINES;
        $lines = $lines->take(self::GL_MAX_LINES);
        $changes = RecordHistory::lastChanges($companyId, $lines->map(fn ($l) => (string) ($l->document_id ?? $l->payment_id ?? $l->entry_id))->all());
        $numbers = EntryNumbers::for($companyId, $lines->pluck('entry_id'));
        $lines = $lines->groupBy('account_id');
        // The totals of everything the filter matches, added up by the database: whole even when the list is cut short,
        // and what a report's amount is checked against (the change in the period, or the balance at its end).
        $sums = $scoped(DB::table('journal_lines as l'))
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where('e.status', '<>', Standing::REPLACED)->whereBetween('l.entry_date', [$from, $to])
            ->selectRaw('coalesce(sum(l.debit), 0)::numeric(20,2)::text AS debits, coalesce(sum(l.credit), 0)::numeric(20,2)::text AS credits')->first();
        $allDebits = Money::of((string) $sums->debits, $base);
        $allCredits = Money::of((string) $sums->credits, $base);
        $allOpening = $opening->reduce(fn (Money $t, $v) => $t->plus(Money::of((string) $v, $base)), Money::zero($base));

        $ids = collect([...$opening->keys(), ...$lines->keys(), ...($accountId ? [$accountId] : [])])->unique()->values();
        $accounts = DB::table('accounts')->where('company_id', $companyId)->whereIn('id', $ids->all())->orderBy('code')->get(['id', 'code', 'name', 'type', 'currency']);

        return [
            'accounts' => $accounts->map(function ($a) use ($opening, $foreignOpening, $lines, $base, $changes, $numbers) {
                $balance = Money::of((string) ($opening[$a->id] ?? '0'), $base);
                $start = $balance;
                $debits = Money::zero($base);
                $credits = Money::zero($base);
                $foreign = $a->currency !== null && $a->currency !== $base;
                $fx = Money::of((string) ($foreignOpening[$a->id] ?? '0'), $foreign ? $a->currency : $base);
                $fxStart = $fx;
                $rows = collect($lines[$a->id] ?? [])->map(function ($l) use (&$balance, &$debits, &$credits, &$fx, $foreign, $base, $changes, $numbers) {
                    $d = Money::of((string) $l->debit, $base);
                    $c = Money::of((string) $l->credit, $base);
                    $balance = $balance->plus($d)->minus($c);
                    $debits = $debits->plus($d);
                    $credits = $credits->plus($c);
                    if ($foreign) {
                        $fx = $fx->plus(Money::of((string) $l->amount_txn, $fx->currency));
                    }

                    return [...$this->lineFields($l, $d, $c, $changes, $numbers), 'balance' => $balance->toDecimalString(), ...($foreign ? ['foreign_balance' => $fx->toDecimalString()] : [])];
                })->values()->all();

                return ['account_id' => $a->id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'opening' => $start->toDecimalString(),
                    'lines' => $rows, 'debits' => $debits->toDecimalString(), 'credits' => $credits->toDecimalString(), 'closing' => $balance->toDecimalString(),
                    ...($foreign ? ['currency' => $a->currency, 'foreign_opening' => $fxStart->toDecimalString(), 'foreign_closing' => $fx->toDecimalString()] : [])];
            })->values()->all(),
            'truncated' => $truncated,
            'totals' => ['opening' => $allOpening->toDecimalString(), 'debits' => $allDebits->toDecimalString(), 'credits' => $allCredits->toDecimalString(),
                'change' => $allDebits->minus($allCredits)->toDecimalString(), 'closing' => $allOpening->plus($allDebits)->minus($allCredits)->toDecimalString()],
        ];
    }

    /**
     * The Journal report: every entry of a period with all its lines, entry by entry in date and
     * number order, each line with its account and the same fields as the general ledger (transaction type, number,
     * name, memo, due date, foreign amount, currency, rate, location, class, project, created and posted by). An open
     * end ("All dates") has no bound. The Filter (ReportFilter) picks lines as the general ledger does: an entry's own
     * number, type, currency, method or who entered it brings all its lines; an account, name, location, class,
     * project, amount or words only the lines that have it (a filtered journal may not balance).
     *
     * @return array{lines: list<array<string, mixed>>, truncated: bool}
     */
    public function journal(string $companyId, string $base, ?string $from, ?string $to, ?ReportFilter $filter = null): array
    {
        $lines = $this->withTransactions(DB::table('journal_lines as l')->where('l.company_id', $companyId), $base)
            ->when($filter !== null && $filter->any(), fn ($b) => $filter->apply($b, $companyId))
            ->join('accounts as a', fn ($j) => $j->on('a.company_id', '=', 'l.company_id')->on('a.id', '=', 'l.account_id'))
            ->when($from, fn ($b, $v) => $b->where('l.entry_date', '>=', $v))
            ->when($to, fn ($b, $v) => $b->where('l.entry_date', '<=', $v))
            ->addSelect(['a.code as account_code', 'a.name as account_name'])
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')->limit(self::GL_MAX_LINES + 1)
            ->get();
        $truncated = $lines->count() > self::GL_MAX_LINES;
        $lines = $lines->take(self::GL_MAX_LINES);
        $changes = RecordHistory::lastChanges($companyId, $lines->map(fn ($l) => (string) ($l->document_id ?? $l->payment_id ?? $l->entry_id))->all());
        $numbers = EntryNumbers::for($companyId, $lines->pluck('entry_id'));

        return [
            'lines' => $lines->map(function ($l) use ($base, $changes, $numbers) {
                $d = Money::of((string) $l->debit, $base);
                $c = Money::of((string) $l->credit, $base);

                return [...$this->lineFields($l, $d, $c, $changes, $numbers), 'account_id' => $l->account_id, 'account_code' => $l->account_code, 'account_name' => $l->account_name];
            })->values()->all(),
            'truncated' => $truncated,
        ];
    }

    /**
     * A ledger line with its transaction: the invoice, bill or payment behind the entry, the other side of the entry
     * ("Split": the one other account, or -Split- for several), and who made and posted it. Fixed SQL: the base
     * currency is a binding, nothing from the request is SQL (CLAUDE.md rule 1).
     *
     * Only the entries that stand (142): an entry an edit replaced and the entry that cancels it are left out. They come
     * to nothing on one date, so the balances brought forward and carried on are the same with them or without.
     */
    private function withTransactions(\Illuminate\Database\Query\Builder $q, string $base): \Illuminate\Database\Query\Builder
    {
        return $q
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where('e.status', '<>', Standing::REPLACED)
            ->leftJoin('documents as d', fn ($j) => $j->on('d.company_id', '=', 'l.company_id')->on('d.id', '=', 'e.source_id')
                ->whereIn('e.source_type', ['invoice', 'credit_note', 'bill', 'vendor_credit', 'sales_receipt', 'expense']))
            ->leftJoin('payments as p', fn ($j) => $j->on('p.company_id', '=', 'l.company_id')->on('p.journal_entry_id', '=', 'e.id'))
            ->leftJoin('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'l.company_id')->on('c.id', '=', DB::raw('coalesce(l.contact_id, d.contact_id, p.contact_id)')))
            ->leftJoin('users as cu', 'cu.id', '=', DB::raw('coalesce(d.created_by, e.posted_by)'))
            ->leftJoin('users as pu', 'pu.id', '=', 'e.posted_by')
            ->leftJoin('dimensions as loc', fn ($j) => $j->on('loc.company_id', '=', 'l.company_id')->on('loc.id', '=', 'l.location_id'))
            ->leftJoin('dimensions as cls', fn ($j) => $j->on('cls.company_id', '=', 'l.company_id')->on('cls.id', '=', 'l.class_id'))
            ->leftJoin('dimensions as prj', fn ($j) => $j->on('prj.company_id', '=', 'l.company_id')->on('prj.id', '=', 'l.project_id'))
            ->join('accounts as la', fn ($j) => $j->on('la.company_id', '=', 'l.company_id')->on('la.id', '=', 'l.account_id'))
            ->select(['l.id as line_id', 'l.account_id', 'l.amount_txn', 'l.entry_date as date', 'e.id as entry_id', 'e.number as entry', 'e.source_type', 'e.status', 'e.memo', 'l.description',
                'c.name as contact', 'l.debit', 'l.credit', 'd.id as document_id', 'p.id as payment_id', 'd.due_date', 'cu.name as created_by', 'pu.name as posted_by',
                'd.reference as their_reference',   // their number on the document: the supplier's, the receipt's, the customer's
                'loc.name as location', 'cls.name as class', 'prj.name as project'])
            // A refund is a payment of kind 'refund': told apart here, so it reads and opens as a refund.
            ->selectRaw("coalesce(d.type, CASE WHEN p.kind = 'refund' THEN 'refund' WHEN p.direction = 'in' THEN 'payment_received' WHEN p.direction = 'out' THEN 'payment_made' END, e.source_type) AS type")
            ->selectRaw('coalesce(d.number, p.reference) AS number')
            // When the transaction was made: its document, its payment, or the entry itself (fixed SQL).
            ->selectRaw('coalesce(d.created_at, p.created_at, e.posted_at)::text AS created_at')
            // The foreign amount of a line: on an account kept in another currency, in that
            // currency; on the company's own-currency bank, cash or wallet, none (a transfer from dollars is birr there);
            // on any other account, the transaction's own currency when it is not the company's.
            ->selectRaw(<<<'SQL'
                CASE WHEN la.currency <> ? THEN l.amount_txn::text
                     WHEN la.subtype IN ('bank', 'mobile_money', 'cash') OR la.system_key = 'undeposited_funds' THEN NULL
                     WHEN e.currency <> ? THEN l.amount_txn::text END AS foreign_amount
                SQL, [$base, $base])
            ->selectRaw(<<<'SQL'
                CASE WHEN la.currency <> ? THEN la.currency
                     WHEN la.subtype IN ('bank', 'mobile_money', 'cash') OR la.system_key = 'undeposited_funds' THEN NULL
                     WHEN e.currency <> ? THEN e.currency END AS currency
                SQL, [$base, $base])
            ->selectRaw(<<<'SQL'
                CASE WHEN la.currency <> ? THEN (CASE WHEN e.currency = la.currency THEN e.fx_rate::text END)
                     WHEN la.subtype IN ('bank', 'mobile_money', 'cash') OR la.system_key = 'undeposited_funds' THEN NULL
                     WHEN e.currency <> ? THEN e.fx_rate::text END AS exchange_rate
                SQL, [$base, $base])
            ->selectRaw(<<<'SQL'
                (SELECT CASE WHEN count(DISTINCT o.account_id) = 1 THEN min(oa.code || ' ' || oa.name) WHEN count(*) > 1 THEN '-Split-' END
                   FROM journal_lines o JOIN accounts oa ON oa.company_id = o.company_id AND oa.id = o.account_id
                  WHERE o.company_id = l.company_id AND o.journal_entry_id = l.journal_entry_id AND o.account_id <> l.account_id) AS split
                SQL);
    }

    /**
     * A line's fields, as the general ledger and the journal show them. Last modified: the latest change to the line's
     * transaction (its document, payment or entry), else when and by whom it was made ("Last modified by"). The journal
     * number (journal_no) is the one people see (EntryNumbers); null when the entry has none, shown as JE- and its number.
     *
     * @param  array<string, array{by: ?string, at: string, system: bool}>  $changes
     * `source` is what the line opens (EntryNumbers): the record that made its entry, or the entry's kind with no id.
     *
     * @param  array<string, array{display_number: ?string, source: array{type: string, id: ?string, number: ?string}}>  $numbers
     * @return array<string, mixed>
     */
    private function lineFields(object $l, Money $d, Money $c, array $changes = [], array $numbers = []): array
    {
        $created = RecordHistory::iso($l->created_at ?? null);
        $change = $changes[(string) ($l->document_id ?? $l->payment_id ?? $l->entry_id)] ?? null;

        return ['line_id' => $l->line_id, 'date' => $l->date, 'entry_id' => $l->entry_id, 'entry' => (int) $l->entry,
            'journal_no' => $numbers[(string) $l->entry_id]['display_number'] ?? null, 'source' => EntryNumbers::sourceOf($numbers, (string) $l->entry_id),
            'source_type' => $l->source_type, 'status' => $l->status, 'memo' => $l->memo,
            'description' => $l->description, 'contact' => $l->contact, 'debit' => $d->toDecimalString(), 'credit' => $c->toDecimalString(),
            'amount' => $d->minus($c)->toDecimalString(),
            'type' => $l->type, 'number' => $l->number, 'their_reference' => $l->their_reference ?? null,
            'document_id' => $l->document_id, 'payment_id' => $l->payment_id, 'due_date' => $l->due_date,
            'split' => $l->split, 'foreign_amount' => $l->foreign_amount, 'currency' => $l->currency, 'exchange_rate' => $l->exchange_rate,
            'location' => $l->location, 'class' => $l->class, 'project' => $l->project, 'created_by' => $l->created_by, 'posted_by' => $l->posted_by,
            'created_at' => $created,
            'modified_by' => $change !== null ? ($change['by'] ?? ($change['system'] ? 'Evenbooks' : null)) : $l->created_by,
            'modified_at' => $change['at'] ?? $created];
    }
}
