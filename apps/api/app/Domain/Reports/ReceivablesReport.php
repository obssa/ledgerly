<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\OpenItems;
use Illuminate\Support\Facades\DB;

/**
 * Module 2 and 3 reports on what customers owe and what the company owes suppliers, in the base currency. Payables
 * read the same way with the sign turned: a bill raises the balance (a credit), a payment lowers it. Every query takes its values as bound parameters;
 * nothing from a request becomes SQL (CLAUDE.md rule 1).
 *
 * Both reports agree with the ledger by construction: the ageing's total per customer is that customer's balance on
 * the receivable account, and the statement is the receivable account's lines for the customer.
 */
final class ReceivablesReport
{
    /** The standard ageing periods (30 days each, four of them): Current, 1-30, 31-60, 61-90, Over 90. */
    public const BUCKETS = ['current', 'days_1_30', 'days_31_60', 'days_61_90', 'over_90'];

    /** The fields of each open document in the detail (Customize, Columns); also the list a saved report may keep. */
    public const DETAIL_COLUMNS = ['date', 'type', 'number', 'reference', 'memo', 'name', 'due_date', 'days_past_due', 'age', 'amount', 'open_balance',
        'foreign_amount', 'foreign_open_balance', 'currency', 'exchange_rate', 'location', 'created_by', 'posted_by'];

    /**
     * The ageing periods: "days per ageing period" and "number of periods". Current, then
     * periods - 1 runs of that many days, then everything older: 30 and 4 give Current, 1-30, 31-60, 61-90, Over 90.
     *
     * @return list<string>
     */
    public static function buckets(int $interval = 30, int $periods = 4): array
    {
        $keys = ['current'];
        for ($i = 1; $i < $periods; $i++) {
            $keys[] = 'days_' . (($i - 1) * $interval + 1) . '_' . ($i * $interval);
        }
        $keys[] = 'over_' . (($periods - 1) * $interval);

        return $keys;
    }

    public function __construct(private readonly OpenItems $openItems)
    {
    }

    /**
     * AR ageing at a date, from the open items as they stood on it (OpenItems): open invoices by days past their due
     * date (the issue date when there is none); credits not applied (credit notes left, payments not applied, each listed
     * in `not_applied`) shown apart, never in a period; and the total, which equals the customer's balance on the
     * receivable account. A manual journal's line on the account for a customer (140) is an open item as well: one that
     * raises the balance is aged by its due date (the journal's date when it has none) with the invoices, type `journal`
     * with its journal number; one that lowers it is listed in `not_applied`. A revaluation of foreign balances on the date
     * (169) is its own figure, `unrealised`: the unrealised exchange difference (Unrealised). Anything else the ledger holds
     * for a customer beyond those is `other`, which the payables and receivables check explains. A document issued after the date is not counted: it was not owed yet. Payables read the same with the
     * sign turned (what is owed to the supplier is a credit balance).
     *
     * Per party: each period, not_applied (a credit, so negative), unrealised, other, credits (not_applied + unrealised +
     * other: kept for readers from before) and total = periods + not_applied + unrealised + other. With no filter, `ledger`
     * is the control account in the trial balance at the date (ControlAgreement), lines with no name included.
     *
     * @return array<string, mixed>
     */
    public function ageing(string $companyId, string $receivableAccountId, string $currency, string $asOf, string $documentType = 'invoice', int $interval = 30, int $periods = 4, array $dims = [], ?ReportFilter $filter = null): array
    {
        $payable = $documentType === 'bill';
        $buckets = self::buckets($interval, $periods);
        // The filter by class or location: the open documents that have it (or a line with it), nothing else.
        $open = $this->openItems->at($companyId, $receivableAccountId, $currency, $asOf, $dims, $interval, $periods);
        // Step 12, the Filter: the customers (or suppliers) chosen, and an open item's number, their reference, currency.
        // Only those items are listed; narrowed to some of a party's items, its total is what they owe, as with a class.
        if ($filter !== null) {
            $open['owed'] = array_values(array_filter($open['owed'], fn (array $o) => $filter->itemMatches($o)));
            $open['credits'] = array_values(array_filter($open['credits'], fn (array $c) => $filter->itemMatches($c)));
        }
        $byItem = $dims !== [] || ($filter?->narrowsItems() ?? false);
        $names = $filter?->names;

        // Filtered, a customer's total is what its open documents of that class owe (the receivable line carries no class).
        $ledger = $byItem ? collect() : collect(DB::select(<<<'SQL'
            SELECT l.contact_id, sum(l.debit - l.credit)::text AS balance
              FROM journal_lines l
             WHERE l.company_id = ?::uuid AND l.account_id = ?::uuid AND l.contact_id IS NOT NULL AND l.entry_date <= ?::date
             GROUP BY l.contact_id
            SQL, [$companyId, $receivableAccountId, $asOf]))->pluck('balance', 'contact_id')
            ->filter(fn ($balance, $contactId) => $names === null || in_array(strtolower((string) $contactId), $names, true));
        // A revaluation on the date (169), by party. Narrowed to some items (a class, a location or the Filter), a party's
        // total is what those items come to, so there is none: it would show as a difference that is not there.
        $unrealised = $byItem ? [] : Unrealised::byContact($companyId, $receivableAccountId, $asOf);

        $zero = fn () => Money::zero($currency);
        $blank = fn () => ['buckets' => array_fill_keys($buckets, $zero()), 'not_applied' => $zero()];
        $rows = [];
        $documents = [];
        foreach ($open['owed'] as $o) {
            $rows[$o['contact_id']] ??= $blank();
            $amount = Money::of($o['base_open'], $currency);
            $rows[$o['contact_id']]['buckets'][$o['bucket']] = $rows[$o['contact_id']]['buckets'][$o['bucket']]->plus($amount);
            // The detail: each open document, in the period its days late put it in.
            $documents[] = ['id' => $o['id'], 'contact_id' => $o['contact_id'], 'number' => $o['number'], 'reference' => $o['reference'],
                'issue_date' => $o['date'], 'due_date' => $o['due_date'], 'days_late' => $o['days_past_due'], 'bucket' => $o['bucket'],
                'currency' => $o['currency'], 'total' => $o['original'], 'amount_due' => $o['open'], 'amount' => $amount->toDecimalString(),
                'type' => $o['kind'], 'memo' => $o['memo'], 'base_total' => $o['base_original'], 'exchange_rate' => $o['fx_rate'],
                'created_by' => $o['created_by'], 'posted_by' => $o['posted_by'], 'location' => $o['location'],
                'journal_entry_id' => $o['journal_entry_id'] ?? null, 'entry_id' => $o['journal_entry_id'] ?? null, 'source' => self::itemSource($o)];
        }
        // Credits not applied: listed one by one, never in a period. Filtered by class, there are none (as before).
        $credits = [];
        if ($dims === []) {
            foreach ($open['credits'] as $c) {
                $rows[$c['contact_id']] ??= $blank();
                $amount = Money::of($c['base_open'], $currency)->negated();
                $rows[$c['contact_id']]['not_applied'] = $rows[$c['contact_id']]['not_applied']->plus($amount);
                $credits[] = ['id' => $c['id'], 'contact_id' => $c['contact_id'], 'type' => $c['kind'], 'number' => $c['number'], 'reference' => $c['reference'],
                    'memo' => $c['memo'], 'date' => $c['date'], 'currency' => $c['currency'], 'total' => $c['original'], 'open' => $c['open'],
                    'amount' => $amount->toDecimalString(), 'base_total' => $c['base_original'], 'exchange_rate' => $c['fx_rate'],
                    'created_by' => $c['created_by'], 'posted_by' => $c['posted_by'], 'location' => $c['location'],
                    'journal_entry_id' => $c['journal_entry_id'] ?? null, 'entry_id' => $c['journal_entry_id'] ?? null, 'source' => self::itemSource($c)];
            }
        }
        foreach ($ledger as $contactId => $balance) {
            $rows[$contactId] ??= $blank();
        }

        $names = DB::table('contacts')->where('company_id', $companyId)->whereIn('id', array_keys($rows))->pluck('name', 'id');
        $out = [];
        $totals = array_fill_keys([...$buckets, 'not_applied', 'unrealised', 'other', 'credits', 'total'], $zero());
        foreach ($rows as $contactId => $r) {
            $owed = array_reduce($r['buckets'], fn (Money $s, Money $m) => $s->plus($m), $zero());
            $total = Money::of((string) ($ledger[$contactId] ?? '0'), $currency);
            if ($payable) {
                $total = $total->negated(); // what is owed to the supplier is a credit balance
            }
            if ($dims !== []) {
                $total = $owed;
            } elseif ($byItem) {
                $total = $owed->plus($r['not_applied']);   // some of the party's items: what they come to
            }
            // A revaluation on the date, then anything else on the control account for the party: shown, never hidden.
            $u = Money::of((string) ($unrealised[$contactId] ?? '0'), $currency);
            if ($payable) {
                $u = $u->negated();
            }
            $other = $total->minus($owed)->minus($r['not_applied'])->minus($u);
            if ($owed->isZero() && $total->isZero() && $r['not_applied']->isZero()) {
                continue;
            }
            $row = ['contact_id' => $contactId, 'name' => $names[$contactId] ?? ''];
            foreach ($buckets as $b) {
                $row[$b] = $r['buckets'][$b]->toDecimalString();
                $totals[$b] = $totals[$b]->plus($r['buckets'][$b]);
            }
            $row['not_applied'] = $r['not_applied']->toDecimalString();
            $row['unrealised'] = $u->toDecimalString();
            $row['other'] = $other->toDecimalString();
            $row['credits'] = $r['not_applied']->plus($u)->plus($other)->toDecimalString();
            $row['total'] = $total->toDecimalString();
            $totals['not_applied'] = $totals['not_applied']->plus($r['not_applied']);
            $totals['unrealised'] = $totals['unrealised']->plus($u);
            $totals['other'] = $totals['other']->plus($other);
            $totals['credits'] = $totals['credits']->plus($r['not_applied'])->plus($u)->plus($other);
            $totals['total'] = $totals['total']->plus($total);
            $out[] = $row;
        }
        usort($out, fn (array $a, array $b) => strcasecmp($a['name'], $b['name']));

        return ['as_of' => $asOf, 'currency' => $currency, 'interval' => $interval, 'periods' => $periods, 'buckets' => $buckets, 'rows' => $out,
            'totals' => array_map(fn (Money $m) => $m->toDecimalString(), $totals), 'documents' => $documents, 'not_applied' => $credits,
            // 169: the control account in the trial balance at the date, every line counted (null filtered by class or location).
            'ledger' => ($dims !== [] || ($filter?->any() ?? false)) ? null : ControlAgreement::ledger($companyId, $receivableAccountId, $currency, $asOf, $payable)];
    }

    /**
     * What an open item opens, as a ledger line's `source` (EntryNumbers): its invoice, bill, credit or payment; a manual
     * journal's item has no record of its own (id null), and opens its journal entry (entry_id).
     *
     * @param  array<string, mixed>  $item
     * @return array{type: string, id: ?string, number: ?string}
     */
    private static function itemSource(array $item): array
    {
        return $item['kind'] === 'journal'
            ? EntryNumbers::sourceFor('manual', null, $item['number'] ?? null)
            : EntryNumbers::sourceFor((string) $item['kind'], (string) $item['id'], $item['number'] ?? null);
    }

    /**
     * A customer's statement: the receivable balance before the period, every line in it (invoices, payments,
     * credit notes, reversals) with a running balance, and the balance at the end.
     *
     * @return array{from: string, to: string, opening: string, lines: list<array<string, mixed>>, closing: string}
     */
    public function statement(string $companyId, string $receivableAccountId, string $contactId, string $currency, string $from, string $to, bool $payable = false, ?ReportFilter $filter = null): array
    {
        $opening = (string) (DB::selectOne(<<<'SQL'
            SELECT coalesce(sum(debit - credit), 0)::text AS balance FROM journal_lines
             WHERE company_id = ?::uuid AND account_id = ?::uuid AND contact_id = ?::uuid AND entry_date < ?::date
            SQL, [$companyId, $receivableAccountId, $contactId, $from])->balance);

        $rows = DB::select(<<<'SQL'
            SELECT l.id AS line_id, l.entry_date::text AS date, e.id AS entry_id, e.number AS entry, e.source_type, coalesce(d.message_on_statement, e.memo) AS memo,
                   coalesce(d.number, p.reference) AS reference, d.id AS document_id,
                   -- Their own number: the supplier's invoice no. on a bill (the customer's on an invoice); on a payment, theirs of
                   -- what it settled. What a supplier's statement lists, so the two are ticked off line by line.
                   coalesce(d.reference, (SELECT string_agg(ad.reference, ', ' ORDER BY ad.issue_date, ad.reference) FROM payment_allocations a
                       JOIN documents ad ON ad.company_id = a.company_id AND ad.id = a.document_id
                      WHERE a.company_id = p.company_id AND a.payment_id = p.id AND ad.reference IS NOT NULL)) AS their_reference, p.id AS payment_id, l.debit::text AS debit, l.credit::text AS credit,
                   coalesce(d.type, CASE WHEN p.kind = 'refund' THEN 'refund' WHEN p.direction = 'in' THEN 'payment_received' WHEN p.direction = 'out' THEN 'payment_made' END, e.source_type) AS type,
                   d.due_date::text AS due_date,
                   CASE WHEN d.journal_entry_id = e.id THEN round(d.amount_due * d.fx_rate, 2)::text END AS open_balance,
                   CASE WHEN e.currency <> ? THEN l.amount_txn::text END AS foreign_amount,
                   CASE WHEN e.currency <> ? THEN e.currency END AS currency,
                   CASE WHEN e.currency <> ? THEN e.fx_rate::text END AS exchange_rate,
                   cu.name AS created_by, pu.name AS posted_by
              FROM journal_lines l
              JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
              LEFT JOIN documents d ON d.company_id = l.company_id AND d.id = e.source_id AND e.source_type IN ('invoice', 'credit_note', 'bill', 'vendor_credit')
              LEFT JOIN payments p ON p.company_id = l.company_id AND p.id = e.source_id AND e.source_type = 'payment'
              LEFT JOIN users cu ON cu.id = coalesce(d.created_by, e.posted_by)
              LEFT JOIN users pu ON pu.id = e.posted_by
             WHERE l.company_id = ?::uuid AND l.account_id = ?::uuid AND l.contact_id = ?::uuid
               AND l.entry_date BETWEEN ?::date AND ?::date
               -- Only what stands (142): an edited invoice or bill is one line, as it is now. What it replaced and the
               -- entry that cancels that come to nothing on one date, so the balances are the same without them.
               AND e.status <> 'replaced'
             ORDER BY l.entry_date, e.number, l.line_no
            SQL, [$currency, $currency, $currency, $companyId, $receivableAccountId, $contactId, $from, $to]);

        $sign = fn (Money $m): Money => $payable ? $m->negated() : $m;
        $openingBalance = $sign(Money::of($opening, $currency));
        $balance = $openingBalance;
        $lines = [];
        $numbers = EntryNumbers::for($companyId, array_map(fn ($r) => $r->entry_id, $rows));   // the journal numbers people see
        foreach ($rows as $r) {
            $balance = $balance->plus($sign(Money::of($r->debit, $currency)->minus(Money::of($r->credit, $currency))));
            $lines[] = [...(array) $r, 'journal_no' => $numbers[(string) $r->entry_id]['display_number'] ?? null,
                'source' => EntryNumbers::sourceOf($numbers, (string) $r->entry_id), 'balance' => $balance->toDecimalString()];
        }

        // Step 12, the Filter: the lines of a number, a type, words or an amount. Each keeps the running balance it has among
        // all the lines, and the balances before and after are the customer's (or supplier's) own.
        $lines = self::onlyMatching($lines, $filter, $companyId, fn () => DB::table('journal_lines as l')
            ->where(['l.company_id' => $companyId, 'l.account_id' => $receivableAccountId, 'l.contact_id' => $contactId])->whereBetween('l.entry_date', [$from, $to]));

        return ['from' => $from, 'to' => $to, 'opening' => $openingBalance->toDecimalString(), 'lines' => $lines, 'closing' => $balance->toDecimalString(),
            'filtered' => $filter?->any() ?? false];
    }

    /**
     * A register's lines that match the Filter (ReportFilter::REGISTER): by their entry's number, type and words (a query
     * over the register's own lines, `$lines`, under the alias `l`), and by the amount shown (debit or credit).
     *
     * @param  list<array<string, mixed>>  $rows  each with its `line_id`, `debit` and `credit`
     * @param  \Closure(): \Illuminate\Database\Query\Builder  $lines
     * @return list<array<string, mixed>>
     */
    public static function onlyMatching(array $rows, ?ReportFilter $filter, string $companyId, \Closure $lines): array
    {
        if ($filter === null || ! $filter->any()) {
            return $rows;
        }
        $ids = $filter->lineIds($lines(), $companyId);
        $keep = $ids === null ? null : array_flip(array_map('strval', $ids->pluck('id')->all()));

        return array_values(array_filter($rows, fn (array $r) => ($keep === null || isset($keep[(string) $r['line_id']]))
            && (! $filter->narrowsAmount() || $filter->amountMatches(bccomp((string) $r['debit'], '0', 2) > 0 ? (string) $r['debit'] : (string) $r['credit']))));
    }
}
