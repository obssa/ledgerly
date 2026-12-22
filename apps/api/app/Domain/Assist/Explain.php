<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Models\Account;
use App\Domain\Reports\LedgerFilter;
use App\Domain\Sales\Models\Contact;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * "Why did this change?" on a profit and loss row (step 7 of the assistant): what one income or expense account's
 * amount for a period is made of, by customer or supplier, against the period it is compared with, and the largest
 * entries in it. The lines are the general ledger's own (LedgerFilter, with the year-end closing left out as the
 * statement leaves it), so every figure here adds up to the report's figure and opens the same lines.
 *
 * Read only. The SQL is the query builder over the ledger; its sum is one of two fixed texts, picked by the account's
 * type (never by the request), and every value is bound.
 */
final class Explain
{
    /** The customers or suppliers named; the rest are added up as "everyone else". */
    public const CONTACTS = 5;

    /** The largest entries listed. */
    public const ENTRIES = 5;

    /**
     * @return array{account: array{code: string, name: string, type: string}, current: string, previous: ?string, change: ?string,
     *     contacts: list<array{id: ?string, name: ?string, current: string, previous: ?string, change: ?string}>,
     *     others: ?array{count: int, current: string, previous: ?string, change: ?string},
     *     entries: list<array{entry_id: string, label: string, date: string, memo: ?string, contact: ?string, amount: string, source: ?array}>}
     */
    public function change(string $companyId, Account $account, LedgerFilter $filter, string $from, string $to, ?string $compareFrom, ?string $compareTo): array
    {
        // Income is shown as credit less debit, an expense as debit less credit: both positive in normal use, as the
        // profit and loss shows them.
        $expr = $account->type === 'income' ? 'sum(l.credit - l.debit)' : 'sum(l.debit - l.credit)';
        $sum = "{$expr}::numeric(20,2)::text AS amount";
        $lines = fn (string $f, string $t): Builder => $filter->apply(DB::table('journal_lines as l'), $companyId)->whereBetween('l.entry_date', [$f, $t]);
        $byContact = fn (string $f, string $t): array => $lines($f, $t)->groupBy('l.contact_id')->select('l.contact_id')->selectRaw($sum)->get()
            ->mapWithKeys(fn ($r) => [(string) ($r->contact_id ?? '') => (string) $r->amount])->all();

        $now = $byContact($from, $to);
        $compared = $compareFrom !== null && $compareTo !== null;
        $before = $compared ? $byContact($compareFrom, $compareTo) : [];

        $rows = [];
        foreach (array_unique([...array_keys($now), ...array_keys($before)]) as $key) {
            $cur = $now[$key] ?? '0.00';
            $prev = $compared ? ($before[$key] ?? '0.00') : null;
            $rows[] = ['id' => $key === '' ? null : (string) $key, 'current' => $cur, 'previous' => $prev, 'change' => $prev === null ? null : bcsub($cur, $prev, 2)];
        }
        $rows = array_values(array_filter($rows, fn (array $r) => bccomp($r['current'], '0', 2) !== 0 || ($r['previous'] !== null && bccomp($r['previous'], '0', 2) !== 0)));
        // The ones that moved the figure most first (with no comparison, the largest), then by name for the same size.
        $size = fn (array $r): string => ltrim($r['change'] ?? $r['current'], '-');
        $names = Contact::query()->whereIn('id', array_values(array_filter(array_column($rows, 'id'))))->pluck('name', 'id')->map(fn ($n) => (string) $n)->all();
        usort($rows, fn (array $a, array $b) => bccomp($size($b), $size($a), 2) ?: strcmp($names[$a['id']] ?? '', $names[$b['id']] ?? ''));

        $named = array_map(fn (array $r) => ['id' => $r['id'], 'name' => $r['id'] === null ? null : ($names[$r['id']] ?? null), ...array_diff_key($r, ['id' => 1])],
            array_slice($rows, 0, self::CONTACTS));
        $rest = array_slice($rows, self::CONTACTS);
        $add = fn (string $k) => array_reduce($rest, fn (string $s, array $r) => bcadd($s, (string) $r[$k], 2), '0.00');
        $others = $rest === [] ? null : ['count' => count($rest), 'current' => $add('current'),
            'previous' => $compared ? $add('previous') : null, 'change' => $compared ? $add('change') : null];

        $total = fn (array $by) => array_reduce($by, fn (string $s, string $v) => bcadd($s, $v, 2), '0.00');
        $current = $total($now);
        $previous = $compared ? $total($before) : null;

        return [
            'account' => ['code' => (string) $account->code, 'name' => (string) $account->name, 'type' => (string) $account->type],
            'current' => $current,
            'previous' => $previous,
            'change' => $previous === null ? null : bcsub($current, $previous, 2),
            'contacts' => $named,
            'others' => $others,
            'entries' => $this->largest($companyId, $lines($from, $to), $expr),
        ];
    }

    /**
     * The largest entries on the account in the period, each its lines on the account added up. An entry replaced by
     * an edit, and a reversal, are left out of the list (their lines still count in the figures above, as they do in
     * the report, where they cancel out).
     *
     * @return list<array{entry_id: string, label: string, date: string, memo: ?string, contact: ?string, amount: string, source: ?array}>
     */
    private function largest(string $companyId, Builder $lines, string $expr): array
    {
        $found = $lines->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->leftJoin('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'l.company_id')->on('c.id', '=', 'l.contact_id'))
            ->where('e.status', 'posted')->where('e.source_type', '<>', 'reversal')
            ->groupBy('e.id', 'e.number', 'e.entry_date', 'e.memo', 'c.name')
            ->select(['e.id', 'e.number', 'e.entry_date', 'e.memo', 'c.name as contact'])->selectRaw("{$expr}::numeric(20,2)::text AS amount")
            ->orderByRaw("abs({$expr}) DESC")->orderBy('e.entry_date', 'desc')->orderBy('e.number', 'desc')
            ->limit(self::ENTRIES)->get();
        $numbers = EntryNumbers::for($companyId, $found->pluck('id'));

        return $found->map(fn ($e) => [
            'entry_id' => (string) $e->id,
            'label' => EntryNumbers::label($numbers[(string) $e->id]['display_number'] ?? null, $e->number),
            'date' => substr((string) $e->entry_date, 0, 10),
            'memo' => $e->memo,
            'contact' => $e->contact,
            'amount' => (string) $e->amount,
            'source' => EntryNumbers::sourceOf($numbers, (string) $e->id),
        ])->values()->all();
    }
}
