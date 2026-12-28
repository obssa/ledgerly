<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Money;
use App\Domain\Reports\DimensionFilter;
use Illuminate\Support\Facades\DB;

/**
 * The one reader of open items as at a date: what each customer owes on accounts receivable, or what the company owes
 * each supplier on accounts payable, item by item, on any day.
 *
 * Owed: invoices (receivable) or bills (payable) issued on or before the date. Credits: credit notes or supplier
 * credits, and payments with a part not applied (a customer's credit, an advance to a supplier). A document voided after
 * the date still counts on it; one voided on or before it does not. A payment reversed after the date still counts too.
 *
 * What a document owed on the date is its amount due now, plus every settlement that took effect after the date, less
 * every one removed after it: payment allocations and credit applications from the application log (139), retention
 * held (050) and bad debts written off (078). So, at today's date, it is exactly the amount due. A settlement takes
 * effect on its own date and never before both things it joins existed (the later of the payment's or credit's date and
 * the document's), the same rule for both sides, so what a document loses a payment gains, on the same day.
 *
 * What a payment had not applied on the date is what it brought (amount and tax withheld), less its allocations in
 * effect on the date and its refunds standing on the date (023).
 *
 * A manual journal's line on the control account is an open item too (140, JournalItems): owed when it raises the
 * balance, a credit when it lowers it. It counts from the journal's date until the day before its journal is reversed
 * (closed_on). What it had open on the date is what it has open now (its whole amount once closed: it closes only with
 * nothing applied), plus every application of it that took effect after the date, less every one un-applied after it
 * (141, the same log). An item applied to a document or paid by a payment moves that document or payment on the same
 * day, by the same log rows.
 *
 * Every query is static SQL with bound values and the company bound on every table (CLAUDE.md rule 1); row-level
 * security keeps it to the company as well.
 */
final class OpenItems
{
    /** Each side's documents and the direction of its payments. */
    public const SIDES = [
        'receivable' => ['owed' => 'invoice', 'credit' => 'credit_note', 'direction' => 'in', 'payment' => 'payment_received'],
        'payable' => ['owed' => 'bill', 'credit' => 'vendor_credit', 'direction' => 'out', 'payment' => 'payment_made'],
    ];

    /** The side a control account keeps, from its system key; null for any other account. */
    public static function sideOf(string $companyId, string $accountId): ?string
    {
        $key = DB::table('accounts')->where(['company_id' => $companyId, 'id' => $accountId])->value('system_key');

        return match ($key) {
            'accounts_receivable' => 'receivable',
            'accounts_payable' => 'payable',
            default => null,
        };
    }

    /** The ageing period of a number of days late: Current, then runs of $interval days, the last taking all older. */
    public static function bucket(int $days, int $interval = 30, int $periods = 4): string
    {
        if ($days <= 0) {
            return 'current';
        }
        $i = min(intdiv($days - 1, $interval) + 1, $periods);

        return $i === $periods ? 'over_' . (($periods - 1) * $interval) : 'days_' . (($i - 1) * $interval + 1) . '_' . ($i * $interval);
    }

    /**
     * The open items on a control account at a date, in the order they fall due (owed) or were made (credits).
     *
     * Each item: kind (invoice, bill, credit_note, vendor_credit, payment_received, payment_made, journal), side (owed,
     * credit), id, journal_entry_id (a journal's item only: id is then the item's), number (a journal's: its journal number), reference, memo, date, due_date, contact_id, currency, fx_rate, original and open (its own currency),
     * base_original and base_open ($base, at its own rate; a document in another currency: what it posted and what the
     * ledger held for it on the date, documentBaseOpen), days_past_due and bucket (owed only), location, created_by,
     * posted_by. Amounts are positive; a credit reduces what is owed.
     *
     * @param array{class_id?: string, location_id?: string} $dims only documents of that class or location (no payments then)
     * @return array{side: ?string, owed: list<array<string, mixed>>, credits: list<array<string, mixed>>}
     */
    public function at(string $companyId, string $controlAccountId, string $base, string $asOf, array $dims = [], int $interval = 30, int $periods = 4): array
    {
        $side = self::sideOf($companyId, $controlAccountId);
        if ($side === null) {
            return ['side' => null, 'owed' => [], 'credits' => []];
        }
        $s = self::SIDES[$side];
        $owed = [];
        $credits = [];
        $documents = $this->documents($companyId, [$s['owed'], $s['credit']], $asOf, $dims);
        $held = SettledBase::at($companyId, $base, $asOf, self::foreign($documents, $base));
        foreach ($documents as $d) {
            $item = $this->documentItem($d, $base, $interval, $periods, $held[(string) $d->id] ?? null);
            if ($d->type === $s['owed']) {
                $owed[] = $item;
            } else {
                $credits[] = $item;
            }
        }
        if ($dims === []) {
            foreach ($this->payments($companyId, $asOf, $s['direction']) as $p) {
                $credits[] = $this->paymentItem($p, $base);
            }
        }
        $journal = $this->journalItems($companyId, $asOf, $side, $dims);
        $numbers = EntryNumbers::for($companyId, array_map(fn (object $j) => $j->journal_entry_id, $journal));
        foreach ($journal as $j) {
            $item = $this->journalItem($j, $base, $numbers[(string) $j->journal_entry_id]['display_number'] ?? null, $interval, $periods);
            if ($j->direction === 'owed') {
                $owed[] = $item;
            } else {
                $credits[] = $item;
            }
        }
        if ($journal !== []) {   // back in the order they fall due, as the documents alone already are
            usort($owed, fn (array $a, array $b) => [$a['due_date'] ?? $a['date'], $a['date'], (string) $a['number']] <=> [$b['due_date'] ?? $b['date'], $b['date'], (string) $b['number']]);
        }
        usort($credits, fn (array $a, array $b) => [$a['date'], (string) $a['number']] <=> [$b['date'], (string) $b['number']]);

        return ['side' => $side, 'owed' => $owed, 'credits' => $credits];
    }

    /**
     * The open items manual journals made on a control account (140), as they stood at the date: dated on or before it,
     * and not closed by their journal's reversal on or before it. One whose journal was reversed after the date was open
     * for its whole amount on it. Also what revaluation reads: $notCurrency leaves out items in that currency.
     *
     * @param ?string $side 'receivable', 'payable' or both (null)
     * @param array{class_id?: string, location_id?: string} $dims only items whose line has that class or location
     * @param ?list<string> $contactIds only these customers' or suppliers' items
     * @return list<object>
     */
    public function journalItems(string $companyId, string $asOf, ?string $side = null, array $dims = [], ?string $notCurrency = null, ?array $contactIds = null): array
    {
        $sides = $side === null ? ['receivable', 'payable'] : [$side];
        $in = implode(', ', array_fill(0, count($sides), '?'));
        $and = '';
        $bind = [];
        if ($notCurrency !== null) {
            $and .= ' AND i.currency <> ?';
            $bind[] = $notCurrency;
        }
        if (isset($dims['class_id'])) {
            $and .= ' AND l.class_id = ?::uuid';
            $bind[] = $dims['class_id'];
        }
        if (isset($dims['location_id'])) {
            $and .= ' AND l.location_id = ?::uuid';
            $bind[] = $dims['location_id'];
        }
        if ($contactIds !== null) {
            $and .= ' AND i.contact_id = ANY(?::uuid[])';
            $bind[] = self::uuids($contactIds);
        }

        $rows = DB::select(<<<SQL
            WITH later AS (   -- per item, what was applied after the date (applied rows +, un-applied rows -)
                SELECT item_id, sum(amount) AS n FROM (
                    SELECT credit_item_id AS item_id, amount FROM application_log WHERE company_id = ?::uuid AND credit_item_id IS NOT NULL AND event_on > ?::date
                    UNION ALL SELECT owed_item_id, amount FROM application_log WHERE company_id = ?::uuid AND owed_item_id IS NOT NULL AND event_on > ?::date
                ) x GROUP BY item_id
            )
            SELECT i.id, i.journal_entry_id, i.side, i.direction, i.contact_id, i.account_id, i.currency, i.fx_rate::text AS fx_rate,
                   i.amount::text AS total, i.base_amount::text AS base_total,
                   ((CASE WHEN i.closed_on IS NOT NULL THEN i.amount ELSE i.amount_open END) + coalesce(a.n, 0))::text AS open,
                   i.item_date::text AS date, i.due_date::text AS due_date, greatest(?::date - coalesce(i.due_date, i.item_date), 0) AS days,
                   e.number AS entry_number, coalesce(l.description, e.memo) AS memo, pu.name AS posted_by, loc.name AS location
              FROM journal_open_items i
              LEFT JOIN later a ON a.item_id = i.id
              JOIN journal_entries e ON e.company_id = i.company_id AND e.id = i.journal_entry_id
              JOIN journal_lines l ON l.company_id = i.company_id AND l.id = i.journal_line_id
              LEFT JOIN users pu ON pu.id = e.posted_by
              LEFT JOIN dimensions loc ON loc.company_id = l.company_id AND loc.id = l.location_id
             WHERE i.company_id = ?::uuid AND i.item_date <= ?::date AND (i.closed_on IS NULL OR i.closed_on > ?::date)
               AND i.side IN ({$in}){$and}
             ORDER BY i.item_date, e.number, l.line_no
            SQL, [$companyId, $asOf, $companyId, $asOf, $asOf, $companyId, $asOf, $asOf, ...$sides, ...$bind]);

        return array_values(array_filter($rows, fn (object $r) => ! Money::of($r->open, trim((string) $r->currency))->isZero()));
    }

    /**
     * Documents of the types given still open at the date (in their own currency), oldest due first. Also what
     * revaluation reads (034): $notCurrency leaves out documents in that currency.
     *
     * @param list<string> $types
     * @param array{class_id?: string, location_id?: string} $dims
     * @param ?list<string> $contactIds only these customers' or suppliers' documents
     * @return list<object>
     */
    public function documents(string $companyId, array $types, string $asOf, array $dims = [], ?string $notCurrency = null, ?array $contactIds = null): array
    {
        if ($types === []) {
            return [];
        }
        [$and, $bind] = DimensionFilter::documentSql($dims);
        $in = implode(', ', array_fill(0, count($types), '?'));
        $currency = $notCurrency !== null ? ' AND d.currency <> ?' : '';
        if ($contactIds !== null) {
            $and .= ' AND d.contact_id = ANY(?::uuid[])';
            $bind[] = self::uuids($contactIds);
        }

        $rows = DB::select(<<<SQL
            WITH ev AS (   -- settlements in effect only after the date (applied rows +, removed rows -)
                SELECT l.document_id, l.credit_id, l.amount
                  FROM application_log l
                  LEFT JOIN documents t ON t.company_id = l.company_id AND t.id = l.document_id   -- none: a payment or a credit to a journal's item (141)
                  LEFT JOIN payments p ON p.company_id = l.company_id AND p.id = l.payment_id
                  LEFT JOIN documents c ON c.company_id = l.company_id AND c.id = l.credit_id
                 WHERE l.company_id = ?::uuid AND greatest(l.event_on, t.issue_date, p.payment_date, c.issue_date) > ?::date
            ), later AS (  -- per document, what was taken off after the date (added back to the amount due now)
                SELECT doc_id, sum(n) AS n FROM (
                    SELECT document_id AS doc_id, amount AS n FROM ev WHERE document_id IS NOT NULL
                    UNION ALL SELECT credit_id, amount FROM ev WHERE credit_id IS NOT NULL
                    UNION ALL SELECT document_id, CASE WHEN released_on IS NULL THEN amount ELSE -amount END FROM invoice_retentions
                     WHERE company_id = ?::uuid AND ((released_on IS NULL AND held_on > ?::date) OR (held_on <= ?::date AND released_on > ?::date))
                    UNION ALL SELECT document_id, CASE WHEN reversed_on IS NULL THEN amount ELSE -amount END FROM invoice_write_offs
                     WHERE company_id = ?::uuid AND ((reversed_on IS NULL AND written_off_on > ?::date) OR (written_off_on <= ?::date AND reversed_on > ?::date))
                ) x GROUP BY doc_id
            )
            SELECT d.id, d.type, d.contact_id, d.number, d.reference, d.notes, d.issue_date::text AS issue_date, d.due_date::text AS due_date,
                   d.currency, d.fx_rate::text AS fx_rate, d.total::text AS total, (d.amount_due + coalesce(a.n, 0))::text AS open,
                   greatest(?::date - coalesce(d.due_date, d.issue_date), 0) AS days,
                   cu.name AS created_by, pu.name AS posted_by, loc.name AS location
              FROM documents d
              LEFT JOIN later a ON a.doc_id = d.id
              LEFT JOIN journal_entries je ON je.company_id = d.company_id AND je.id = d.journal_entry_id
              LEFT JOIN users cu ON cu.id = d.created_by
              LEFT JOIN users pu ON pu.id = je.posted_by
              LEFT JOIN dimensions loc ON loc.company_id = d.company_id AND loc.id = d.location_id
             WHERE d.company_id = ?::uuid AND d.type IN ({$in}) AND d.issue_date <= ?::date AND d.journal_entry_id IS NOT NULL
               AND d.status IN ('posted', 'part_paid', 'paid', 'void')
               AND (d.amount_due <> 0 OR a.doc_id IS NOT NULL)
               -- Voided: still open on the date only when the void is dated after it.
               AND (d.status <> 'void' OR EXISTS (SELECT 1 FROM journal_entries v WHERE v.company_id = d.company_id AND v.source_type = 'reversal'
                                                    AND v.source_id = d.journal_entry_id AND v.entry_date > ?::date)){$currency}{$and}
             ORDER BY coalesce(d.due_date, d.issue_date), d.issue_date, d.number
            SQL, [$companyId, $asOf, $companyId, $asOf, $asOf, $asOf, $companyId, $asOf, $asOf, $asOf, $asOf,
            $companyId, ...$types, $asOf, $asOf, ...($notCurrency !== null ? [$notCurrency] : []), ...$bind]);

        return array_values(array_filter($rows, fn (object $r) => ! Money::of($r->open, $r->currency)->isZero()));
    }

    /**
     * Payments (not refunds) with a part not applied at the date: received ('in') or made ('out'), or both (null).
     * Also what revaluation reads: $notCurrency leaves out payments in that currency.
     *
     * @param ?list<string> $contactIds only these customers' or suppliers' payments
     * @return list<object>
     */
    public function payments(string $companyId, string $asOf, ?string $direction = null, ?string $notCurrency = null, ?array $contactIds = null): array
    {
        $directions = $direction === null ? ['in', 'out'] : [$direction];
        $in = implode(', ', array_fill(0, count($directions), '?'));
        $currency = $notCurrency !== null ? ' AND p.currency <> ?' : '';
        $who = $contactIds !== null ? ' AND p.contact_id = ANY(?::uuid[])' : '';

        $rows = DB::select(<<<SQL
            WITH applied AS (   -- allocations in effect on the date (applied rows +, removed rows -)
                SELECT l.payment_id, sum(l.amount) AS n
                  FROM application_log l
                  LEFT JOIN documents t ON t.company_id = l.company_id AND t.id = l.document_id   -- none: it paid a journal's owed item (141)
                  JOIN payments q ON q.company_id = l.company_id AND q.id = l.payment_id
                 WHERE l.company_id = ?::uuid AND greatest(l.event_on, t.issue_date, q.payment_date) <= ?::date
                 GROUP BY l.payment_id
            ), refunded AS (   -- refunds of a payment standing on the date
                SELECT r.refunds_payment_id AS payment_id, sum(r.amount) AS n
                  FROM payments r
                 WHERE r.company_id = ?::uuid AND r.refunds_payment_id IS NOT NULL AND r.payment_date <= ?::date AND r.journal_entry_id IS NOT NULL
                   AND (r.status = 'posted' OR EXISTS (SELECT 1 FROM journal_entries v WHERE v.company_id = r.company_id AND v.source_type = 'reversal'
                                                         AND v.source_id = r.journal_entry_id AND v.entry_date > ?::date))
                 GROUP BY r.refunds_payment_id
            )
            SELECT * FROM (
                SELECT p.id, p.direction, p.contact_id, p.reference, p.payment_date::text AS date, p.currency, p.fx_rate::text AS fx_rate,
                       (p.amount + p.withholding)::text AS total, (p.amount + p.withholding - coalesce(a.n, 0) - coalesce(f.n, 0))::text AS open,
                       cu.name AS posted_by
                  FROM payments p
                  LEFT JOIN applied a ON a.payment_id = p.id
                  LEFT JOIN refunded f ON f.payment_id = p.id
                  LEFT JOIN journal_entries je ON je.company_id = p.company_id AND je.id = p.journal_entry_id
                  LEFT JOIN users cu ON cu.id = je.posted_by
                 WHERE p.company_id = ?::uuid AND p.kind = 'payment' AND p.direction IN ({$in}) AND p.contact_id IS NOT NULL
                   AND p.payment_date <= ?::date AND p.journal_entry_id IS NOT NULL
                   -- Reversed: still standing on the date only when the reversal is dated after it.
                   AND (p.status = 'posted' OR EXISTS (SELECT 1 FROM journal_entries v WHERE v.company_id = p.company_id AND v.source_type = 'reversal'
                                                         AND v.source_id = p.journal_entry_id AND v.entry_date > ?::date)){$currency}{$who}
            ) q
             WHERE q.open::numeric <> 0
             ORDER BY q.date, q.reference
            SQL, [$companyId, $asOf, $companyId, $asOf, $asOf, $companyId, ...$directions, $asOf, $asOf, ...($notCurrency !== null ? [$notCurrency] : []),
            ...($contactIds !== null ? [self::uuids($contactIds)] : [])]);

        return $rows;
    }

    /**
     * The one balance of each customer (receivable) or supplier (payable) at a date, from the same open items the ageing
     * reads, in three queries whatever the number of names:
     *   owes        what is owed and open: invoices or bills, and journals' owed items;
     *   not_applied what is waiting to be used: credit notes or supplier credits, payments (advances) not applied, and
     *               journals' credit items;
     *   net         owes less not_applied (below zero when more is waiting than is owed);
     *   overdue     of what is owed, what is past its due date (a credit is never overdue);
     *   foreign     the same three figures for each other currency, in that currency, with count: how many items
     *               are owed in it;
     *   currencies  every currency with something open, the company's own included, in that currency: what is owed
     *               (owed) and what is not applied (credits), each with how many items (count) and how many of them a
     *               journal entry put on the account (by_journal). What byCurrency() reads.
     * Amounts are in the company's currency, each item at its own rate (a document in another currency as the ledger
     * holds it, documentBaseOpen). Names with nothing open are left out.
     *
     * @param ?list<string> $contactIds only these names (null: every one)
     * @return array<string, array{owes: string, not_applied: string, net: string, overdue: string,
     *     foreign: list<array{currency: string, amount: string, owes: string, not_applied: string, count: int}>,
     *     currencies: array<string, array{owed: array{count: int, amount: string, by_journal: int}, credits: array{count: int, amount: string, by_journal: int}}>}>
     */
    public function balances(string $companyId, string $side, string $base, string $asOf, ?array $contactIds = null): array
    {
        if ($contactIds === []) {
            return [];
        }
        $s = self::SIDES[$side];
        $zero = Money::zero($base);
        $sum = [];    // contact => [owes, not_applied, overdue] as Money
        $each = [];   // contact => currency => owes and not_applied as Money, with how many items (and by journal), in that currency
        $add = function (string $contact, bool $owed, string $baseOpen, string $open, string $currency, bool $late, bool $journal) use (&$sum, &$each, $zero, $base): void {
            $sum[$contact] ??= ['owes' => $zero, 'not_applied' => $zero, 'overdue' => $zero];
            $key = $owed ? 'owes' : 'not_applied';
            $sum[$contact][$key] = $sum[$contact][$key]->plus(Money::of($baseOpen, $base));
            if ($owed && $late) {
                $sum[$contact]['overdue'] = $sum[$contact]['overdue']->plus(Money::of($baseOpen, $base));
            }
            $each[$contact][$currency] ??= ['owes' => Money::zero($currency), 'not_applied' => Money::zero($currency), 'owes_count' => 0, 'not_applied_count' => 0,
                'owes_by_journal' => 0, 'not_applied_by_journal' => 0];
            $each[$contact][$currency][$key] = $each[$contact][$currency][$key]->plus(Money::of($open, $currency));
            $each[$contact][$currency]["{$key}_count"]++;
            if ($journal) {
                $each[$contact][$currency]["{$key}_by_journal"]++;
            }
        };
        $documents = $this->documents($companyId, [$s['owed'], $s['credit']], $asOf, [], null, $contactIds);
        $held = SettledBase::at($companyId, $base, $asOf, self::foreign($documents, $base));
        foreach ($documents as $d) {
            if ($d->contact_id !== null) {
                $add((string) $d->contact_id, $d->type === $s['owed'], self::documentBaseOpen($d, $base, $held[(string) $d->id] ?? null), (string) $d->open,
                    (string) $d->currency, (int) $d->days > 0, false);
            }
        }
        foreach ($this->payments($companyId, $asOf, $s['direction'], null, $contactIds) as $p) {
            $add((string) $p->contact_id, false, self::inBase($p->open, $p->currency, $p->fx_rate, $base), (string) $p->open, (string) $p->currency, false, false);
        }
        foreach ($this->journalItems($companyId, $asOf, $side, [], null, $contactIds) as $j) {
            $add((string) $j->contact_id, $j->direction === 'owed', self::journalBaseOpen($j, $base), (string) $j->open, trim((string) $j->currency), (int) $j->days > 0, true);
        }

        $out = [];
        foreach ($sum as $contact => $m) {
            $other = [];
            $currencies = [];
            foreach ($each[$contact] ?? [] as $currency => $f) {
                $currencies[$currency] = [
                    'owed' => ['count' => $f['owes_count'], 'amount' => $f['owes']->toDecimalString(), 'by_journal' => $f['owes_by_journal']],
                    'credits' => ['count' => $f['not_applied_count'], 'amount' => $f['not_applied']->toDecimalString(), 'by_journal' => $f['not_applied_by_journal']],
                ];
                if ($currency === $base || ($f['owes']->isZero() && $f['not_applied']->isZero())) {
                    continue;
                }
                $other[] = ['currency' => $currency, 'amount' => $f['owes']->minus($f['not_applied'])->toDecimalString(),
                    'owes' => $f['owes']->toDecimalString(), 'not_applied' => $f['not_applied']->toDecimalString(), 'count' => $f['owes_count']];
            }
            usort($other, fn (array $a, array $b) => $a['currency'] <=> $b['currency']);
            $out[$contact] = ['owes' => $m['owes']->toDecimalString(), 'not_applied' => $m['not_applied']->toDecimalString(),
                'net' => $m['owes']->minus($m['not_applied'])->toDecimalString(), 'overdue' => $m['overdue']->toDecimalString(), 'foreign' => $other,
                'currencies' => $currencies];
        }

        return $out;
    }

    /**
     * The quotes and orders of these customers (receivable: quotes and sales orders) or suppliers (payable: purchase
     * orders) still live at the date, per name, currency and kind, in one grouped query: sent or accepted (a sales order
     * confirmed, a purchase order issued), not yet converted, declined, expired or cancelled. A sent quote whose valid
     * until date (due_date) is before the date no longer counts, even before it is marked expired. Each kind: how many
     * and their total, in that currency. Nothing here is on the ledger.
     *
     * @param list<string> $contactIds
     * @return array<string, array<string, array{quotes?: array{count: int, amount: string}, orders?: array{count: int, amount: string}}>>
     */
    public function quotesAndOrders(string $companyId, string $side, string $asOf, array $contactIds): array
    {
        if ($contactIds === []) {
            return [];
        }
        $types = $side === 'receivable' ? ['quote', 'sales_order'] : ['purchase_order'];
        $in = implode(', ', array_fill(0, count($types), '?'));

        $rows = DB::select(<<<SQL
            SELECT d.contact_id, d.currency, d.type, count(*) AS n, sum(d.total)::text AS amount
              FROM documents d
             WHERE d.company_id = ?::uuid AND d.contact_id = ANY(?::uuid[]) AND d.type IN ({$in})
               AND d.status IN ('sent', 'accepted')
               AND NOT (d.type = 'quote' AND d.status = 'sent' AND d.due_date IS NOT NULL AND d.due_date < ?::date)
             GROUP BY d.contact_id, d.currency, d.type
            SQL, [$companyId, self::uuids($contactIds), ...$types, $asOf]);

        $out = [];
        foreach ($rows as $r) {
            $currency = trim((string) $r->currency);
            $out[(string) $r->contact_id][$currency][$r->type === 'quote' ? 'quotes' : 'orders'] = ['count' => (int) $r->n, 'amount' => Money::of($r->amount, $currency)->toDecimalString()];
        }

        return $out;
    }

    /**
     * What a customer or supplier has open in each currency, as the customer and supplier endpoints give it
     * (open_by_currency): one row for each currency with anything open, the company's own first, then the others by
     * code. Every amount is in the row's currency.
     *   owed     invoices (receivable) or bills (payable) still open, and journals' owed items: how many, what is open,
     *            and how many of them are a journal's (by_journal); the same open items the ageing and the balance read;
     *   credits  what is not applied: credit notes or supplier credits, payments (advances) not applied, and journals'
     *            credit items, the same way;
     *   net      owed less credits;
     *   quotes   live quotes (receivable only), and orders: open sales orders or purchase orders (quotesAndOrders()).
     *
     * @param ?array<string, mixed> $balance the name's row of balances(), or null when nothing is open
     * @param array<string, array<string, array{count: int, amount: string}>> $orders the name's row of quotesAndOrders()
     * @return list<array<string, mixed>>
     */
    public static function byCurrency(?array $balance, array $orders, string $base, string $side): array
    {
        $none = ['count' => 0, 'amount' => '0.00'];
        $open = $balance['currencies'] ?? [];
        $codes = array_values(array_unique([...array_keys($open), ...array_keys($orders)]));
        usort($codes, fn (string $a, string $b) => [$a !== $base, $a] <=> [$b !== $base, $b]);

        $rows = [];
        foreach ($codes as $currency) {
            $owed = $open[$currency]['owed'] ?? [...$none, 'by_journal' => 0];
            $credits = $open[$currency]['credits'] ?? [...$none, 'by_journal' => 0];
            $row = ['currency' => $currency, 'owed' => $owed, 'credits' => $credits,
                'net' => Money::of($owed['amount'], $currency)->minus(Money::of($credits['amount'], $currency))->toDecimalString()];
            if ($side === 'receivable') {
                $row['quotes'] = $orders[$currency]['quotes'] ?? $none;
            }
            $row['orders'] = $orders[$currency]['orders'] ?? $none;
            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * A name's balance as the customer and supplier endpoints give it. open_balance is the net figure (what the lists
     * and exports always read); owes and not_applied are its two parts, overdue the part of owes past due; open_foreign
     * is the net in each other currency, in that currency (left out when it nets to nothing), with count: how many
     * items are owed in it (invoices or bills, and journals' owed items).
     *
     * @param ?array<string, mixed> $balance one row of balances(), or null for a name with nothing open
     * @return array{open_balance: string, owes: string, not_applied: string, overdue: string, open_foreign: list<array{currency: string, amount: string, count: int}>}
     */
    public static function figures(?array $balance): array
    {
        $foreign = [];
        foreach ($balance['foreign'] ?? [] as $f) {
            if ($f['amount'] !== '0.00') {
                $foreign[] = ['currency' => $f['currency'], 'amount' => $f['amount'], 'count' => $f['count']];
            }
        }

        return ['open_balance' => $balance['net'] ?? '0.00', 'owes' => $balance['owes'] ?? '0.00', 'not_applied' => $balance['not_applied'] ?? '0.00',
            'overdue' => $balance['overdue'] ?? '0.00', 'open_foreign' => $foreign];
    }

    /** Ids as one bound PostgreSQL array value: each is checked to be a uuid first, so the text holds nothing else. */
    private static function uuids(array $ids): string
    {
        $ids = array_values(array_filter(array_map('strval', $ids), fn (string $id) => \Illuminate\Support\Str::isUuid($id)));

        return '{' . implode(',', $ids) . '}';
    }

    /**
     * @param ?array{posted: Money, held: Money} $held a document in another currency: what it posted and what the ledger
     *        held for it on the date (SettledBase)
     * @return array<string, mixed>
     */
    private function documentItem(object $d, string $base, int $interval, int $periods, ?array $held = null): array
    {
        $owed = in_array($d->type, ['invoice', 'bill'], true);
        $days = (int) $d->days;

        return [
            'kind' => $d->type, 'side' => $owed ? 'owed' : 'credit', 'id' => $d->id, 'number' => $d->number, 'reference' => $d->reference, 'memo' => $d->notes,
            'date' => $d->issue_date, 'due_date' => $d->due_date, 'contact_id' => $d->contact_id, 'currency' => $d->currency, 'fx_rate' => $d->fx_rate,
            'original' => $d->total, 'open' => Money::of($d->open, $d->currency)->toDecimalString(),
            'base_original' => $held !== null ? $held['posted']->toDecimalString() : self::inBase($d->total, $d->currency, $d->fx_rate, $base),
            'base_open' => self::documentBaseOpen($d, $base, $held),
            'days_past_due' => $owed ? $days : null, 'bucket' => $owed ? self::bucket($days, $interval, $periods) : null,
            'location' => $d->location, 'created_by' => $d->created_by, 'posted_by' => $d->posted_by,
        ];
    }

    /**
     * What a document has open, in the base currency (175): in another currency, what the ledger held for it on the date,
     * which is what it posted less every part that settled it by then, each as it moved (SettledBase); so a document paid
     * in parts is valued as the trial balance holds it, to the cent. In the company's currency, the open amount itself.
     *
     * @param ?array{posted: Money, held: Money} $held
     */
    public static function documentBaseOpen(object $d, string $base, ?array $held): string
    {
        return $held !== null ? $held['held']->toDecimalString() : self::inBase((string) $d->open, (string) $d->currency, (string) $d->fx_rate, $base);
    }

    /**
     * The ids of the documents in another currency than the company's.
     *
     * @param list<object> $documents
     * @return list<string>
     */
    private static function foreign(array $documents, string $base): array
    {
        return array_values(array_map(fn (object $d) => (string) $d->id, array_filter($documents, fn (object $d) => trim((string) $d->currency) !== $base)));
    }

    /** @return array<string, mixed> */
    private function paymentItem(object $p, string $base): array
    {
        return [
            'kind' => $p->direction === 'in' ? 'payment_received' : 'payment_made', 'side' => 'credit', 'id' => $p->id, 'number' => $p->reference, 'reference' => $p->reference,
            'memo' => null, 'date' => $p->date, 'due_date' => null, 'contact_id' => $p->contact_id, 'currency' => $p->currency, 'fx_rate' => $p->fx_rate,
            'original' => $p->total, 'open' => Money::of($p->open, $p->currency)->toDecimalString(),
            'base_original' => self::inBase($p->total, $p->currency, $p->fx_rate, $base), 'base_open' => self::inBase($p->open, $p->currency, $p->fx_rate, $base),
            'days_past_due' => null, 'bucket' => null, 'location' => null, 'created_by' => null, 'posted_by' => $p->posted_by,
        ];
    }

    /** @return array<string, mixed> */
    private function journalItem(object $j, string $base, ?string $displayNumber, int $interval, int $periods): array
    {
        $owed = $j->direction === 'owed';
        $days = (int) $j->days;
        $currency = trim((string) $j->currency);
        $open = Money::of($j->open, $currency);

        return [
            'kind' => 'journal', 'side' => $owed ? 'owed' : 'credit', 'id' => $j->id, 'journal_entry_id' => $j->journal_entry_id,
            'number' => EntryNumbers::label($displayNumber, $j->entry_number), 'reference' => null, 'memo' => $j->memo,
            'date' => $j->date, 'due_date' => $j->due_date, 'contact_id' => $j->contact_id, 'currency' => $currency, 'fx_rate' => $j->fx_rate,
            'original' => $j->total, 'open' => $open->toDecimalString(),
            'base_original' => Money::of($j->base_total, $base)->toDecimalString(), 'base_open' => self::journalBaseOpen($j, $base),
            'days_past_due' => $owed ? $days : null, 'bucket' => $owed ? self::bucket($days, $interval, $periods) : null,
            'location' => $j->location, 'created_by' => $j->posted_by, 'posted_by' => $j->posted_by,
        ];
    }

    /**
     * What a journal's item has open, in the base currency: wholly open, exactly what its line put on the ledger (a cent
     * of rounding on a foreign journal included); partly, the open amount at the journal's rate.
     */
    public static function journalBaseOpen(object $j, string $base): string
    {
        $currency = trim((string) $j->currency);

        return Money::of($j->open, $currency)->equals(Money::of($j->total, $currency))
            ? Money::of($j->base_total, $base)->toDecimalString()
            : self::inBase((string) $j->open, $currency, (string) $j->fx_rate, $base);
    }

    /** An amount in its own currency in the base currency at its own rate, rounded to the cent. */
    public static function inBase(string $amount, string $currency, string $rate, string $base): string
    {
        return Money::of($amount, $currency)->convertTo($base, $rate)->toDecimalString();
    }
}
