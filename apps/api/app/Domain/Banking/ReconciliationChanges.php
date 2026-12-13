<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Tenancy\Support\CurrentCompany;
use Brick\Math\BigDecimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * What confirmed changes did to completed reconciliations (schema 150, reconciliation_changes), as the screens show it:
 * on a reconciliation's report, as a mark on the lists, as the lines a next reconciliation should look at again, and as
 * the report across accounts.
 *
 * A change is 'carried' when the transaction was edited and its bank side stayed as it was (same account, same amount,
 * on or before the statement date): the tick moved to the corrected line and the reconciliation agrees as before. It is
 * 'released' when the bank side changed or the transaction was voided or reversed: the tick came off. The difference of
 * a change is the new amount less the old (a line with nothing in its place counts as 0), in the account's currency.
 *
 * Every query is the query builder with bound values, within the current company.
 */
final class ReconciliationChanges
{
    public const PER_PAGE = 100;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    /**
     * Each reconciliation's changes, oldest first.
     *
     * @param  list<string>  $reconciliationIds
     * @return array<string, list<array<string, mixed>>>
     */
    public function of(array $reconciliationIds): array
    {
        if ($reconciliationIds === []) {
            return [];
        }
        $rows = $this->present($this->base()->whereIn('rc.reconciliation_id', $reconciliationIds)
            ->orderBy('rc.created_at')->orderBy('rc.id')->get());
        $out = [];
        foreach ($rows as $row) {
            $out[$row['reconciliation']['id']][] = $row;
        }

        return $out;
    }

    /**
     * For the lists: per reconciliation with changes, how many, how many took a tick off, and the net difference.
     *
     * @param  list<string>  $reconciliationIds
     * @return array<string, array{count: int, released: int, difference: string}>
     */
    public function summaries(array $reconciliationIds): array
    {
        if ($reconciliationIds === []) {
            return [];
        }
        $out = [];
        $rows = DB::table('reconciliation_changes')->where('company_id', $this->current->id())->whereIn('reconciliation_id', $reconciliationIds)
            ->get(['reconciliation_id', 'kind', 'old_amount', 'new_amount']);
        foreach ($rows as $r) {
            $id = (string) $r->reconciliation_id;
            $out[$id] ??= ['count' => 0, 'released' => 0, 'difference' => BigDecimal::zero()];
            $out[$id]['count']++;
            $out[$id]['released'] += $r->kind === 'released' ? 1 : 0;
            $out[$id]['difference'] = $out[$id]['difference']->plus($this->difference($r->old_amount, $r->new_amount));
        }

        return array_map(fn (array $s) => [...$s, 'difference' => (string) $s['difference']->toScale(2)], $out);
    }

    /**
     * The changes that took a tick off a completed reconciliation of the account and are not ticked again in one since:
     * what a next reconciliation should look at. The line that came off (or the one written in its place) is open again.
     *
     * @return list<array<string, mixed>>
     */
    public function open(string $accountId): array
    {
        $ticked = fn (string $column) => fn ($q) => $q->from('reconciliation_lines as t')
            ->join('reconciliations as tr', fn ($j) => $j->on('tr.company_id', '=', 't.company_id')->on('tr.id', '=', 't.reconciliation_id'))
            ->whereColumn('t.company_id', 'rc.company_id')->whereColumn('t.journal_line_id', $column)->where('tr.status', 'completed');

        return $this->present($this->base()->where(['rc.account_id' => $accountId, 'rc.kind' => 'released', 'r.status' => 'completed'])
            ->whereNotExists($ticked('rc.old_journal_line_id'))
            ->where(fn ($w) => $w->whereNull('rc.new_journal_line_id')->orWhereNotExists($ticked('rc.new_journal_line_id')))
            ->orderBy('rc.created_at')->orderBy('rc.id')->limit(500)->get());
    }

    /**
     * The report across accounts, newest first, a page at a time.
     *
     * @param  array{bank_account_id?: ?string, kind?: ?string, from?: ?string, to?: ?string}  $filters  the account already loaded through the company
     * @return array{rows: list<array<string, mixed>>, more: bool, difference: ?string}
     */
    public function report(array $filters, int $page): array
    {
        $q = $this->base()
            ->when($filters['bank_account_id'] ?? null, fn (Builder $b, $v) => $b->where('rc.account_id', $v))
            ->when($filters['kind'] ?? null, fn (Builder $b, $v) => $b->where('rc.kind', $v))
            // The day the change was made, as the company's day (the dates of the transaction are shown on each row).
            ->when($filters['from'] ?? null, fn (Builder $b, $v) => $b->where('rc.created_at', '>=', $this->startOf($v)))
            ->when($filters['to'] ?? null, fn (Builder $b, $v) => $b->where('rc.created_at', '<', $this->startOf($v)->modify('+1 day')));
        // The net difference of everything the filters give, not only this page; none when the accounts are kept in
        // different currencies (a sum of birr and dollars says nothing).
        $total = BigDecimal::zero();
        $currencies = [];
        foreach ((clone $q)->get(['rc.old_amount', 'rc.new_amount', 'a.currency']) as $r) {
            $total = $total->plus($this->difference($r->old_amount, $r->new_amount));
            $currencies[$r->currency ?? ''] = true;
        }
        $rows = $q->orderByDesc('rc.created_at')->orderByDesc('rc.id')->offset(($page - 1) * self::PER_PAGE)->limit(self::PER_PAGE + 1)->get();

        return ['rows' => $this->present($rows->take(self::PER_PAGE)), 'more' => $rows->count() > self::PER_PAGE,
            'difference' => count($currencies) > 1 ? null : (string) $total->toScale(2)];
    }

    private function base(): Builder
    {
        return DB::table('reconciliation_changes as rc')
            ->join('reconciliations as r', fn ($j) => $j->on('r.company_id', '=', 'rc.company_id')->on('r.id', '=', 'rc.reconciliation_id'))
            ->join('accounts as a', fn ($j) => $j->on('a.company_id', '=', 'rc.company_id')->on('a.id', '=', 'rc.account_id'))
            ->join('journal_lines as ol', fn ($j) => $j->on('ol.company_id', '=', 'rc.company_id')->on('ol.id', '=', 'rc.old_journal_line_id'))
            ->join('journal_entries as oe', fn ($j) => $j->on('oe.company_id', '=', 'ol.company_id')->on('oe.id', '=', 'ol.journal_entry_id'))
            ->leftJoin('journal_lines as nl', fn ($j) => $j->on('nl.company_id', '=', 'rc.company_id')->on('nl.id', '=', 'rc.new_journal_line_id'))
            ->leftJoin('journal_entries as ne', fn ($j) => $j->on('ne.company_id', '=', 'nl.company_id')->on('ne.id', '=', 'nl.journal_entry_id'))
            ->leftJoin('users as u', 'u.id', '=', 'rc.user_id')
            ->where('rc.company_id', $this->current->id())
            ->select(['rc.id', 'rc.kind', 'rc.reconciliation_id', 'r.statement_date', 'r.status as reconciliation_status', 'rc.account_id', 'a.code', 'a.name',
                'a.currency', 'rc.old_journal_line_id', 'rc.new_journal_line_id', 'rc.old_amount', 'rc.new_amount', 'rc.old_date', 'rc.new_date', 'rc.reason',
                'rc.created_at', 'u.name as user_name', 'oe.id as old_entry_id', 'oe.memo as old_memo', 'ne.id as new_entry_id', 'ne.memo as new_memo']);
    }

    /**
     * @param  Collection<int, object>  $rows
     * @return list<array<string, mixed>>
     */
    private function present(Collection $rows): array
    {
        $companyId = $this->current->id();
        $numbers = EntryNumbers::for($companyId, $rows->flatMap(fn ($r) => [$r->old_entry_id, $r->new_entry_id]));
        $base = $this->current->get()->base_currency;
        $day = fn ($v) => $v === null ? null : substr((string) $v, 0, 10);
        $amount = fn ($v) => $v === null ? null : (string) BigDecimal::of((string) $v)->toScale(2);

        return $rows->map(function (object $r) use ($numbers, $base, $day, $amount) {
            // The transaction as it stands: what was written in the old line's place, else the old entry (voided or reversed).
            $entryId = (string) ($r->new_entry_id ?? $r->old_entry_id);

            return [
                'id' => (string) $r->id, 'kind' => $r->kind,
                'reconciliation' => ['id' => (string) $r->reconciliation_id, 'statement_date' => $day($r->statement_date), 'status' => $r->reconciliation_status],
                'account' => ['id' => (string) $r->account_id, 'code' => $r->code, 'name' => $r->name, 'currency' => $r->currency ?? $base],
                'entry_id' => $entryId, 'number' => $numbers[$entryId]['display_number'] ?? null, 'source' => EntryNumbers::sourceOf($numbers, $entryId),
                'memo' => $r->new_memo ?? $r->old_memo,
                'old' => ['journal_line_id' => (string) $r->old_journal_line_id, 'date' => $day($r->old_date), 'amount' => $amount($r->old_amount)],
                'new' => $r->new_journal_line_id === null ? null
                    : ['journal_line_id' => (string) $r->new_journal_line_id, 'date' => $day($r->new_date), 'amount' => $amount($r->new_amount)],
                'difference' => (string) $this->difference($r->old_amount, $r->new_amount)->toScale(2),
                'reason' => $r->reason, 'by' => $r->user_name, 'at' => $r->created_at,
            ];
        })->values()->all();
    }

    /** Midnight of a day in the company's time zone (Y-m-d, validated by the caller). */
    private function startOf(string $day): \DateTimeImmutable
    {
        return new \DateTimeImmutable($day . ' 00:00:00', new \DateTimeZone($this->current->get()->timezone ?: 'UTC'));
    }

    private function difference(mixed $old, mixed $new): BigDecimal
    {
        return BigDecimal::of($new === null ? '0' : (string) $new)->minus((string) $old);
    }
}
