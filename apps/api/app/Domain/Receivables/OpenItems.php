<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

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
     * Each item: kind (invoice, bill, credit_note, vendor_credit, payment_received, payment_made), side (owed, credit),
     * id, number, reference, memo, date, due_date, contact_id, currency, fx_rate, original and open (its own currency),
     * base_original and base_open ($base, at its own rate), days_past_due and bucket (owed only), location, created_by,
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
        foreach ($this->documents($companyId, [$s['owed'], $s['credit']], $asOf, $dims) as $d) {
            $item = $this->documentItem($d, $base, $interval, $periods);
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
        usort($credits, fn (array $a, array $b) => [$a['date'], (string) $a['number']] <=> [$b['date'], (string) $b['number']]);

        return ['side' => $side, 'owed' => $owed, 'credits' => $credits];
    }

    /**
     * Documents of the types given still open at the date (in their own currency), oldest due first. Also what
     * revaluation reads (034): $notCurrency leaves out documents in that currency.
     *
     * @param list<string> $types
     * @param array{class_id?: string, location_id?: string} $dims
     * @return list<object>
     */
    public function documents(string $companyId, array $types, string $asOf, array $dims = [], ?string $notCurrency = null): array
    {
        if ($types === []) {
            return [];
        }
        [$and, $bind] = DimensionFilter::documentSql($dims);
        $in = implode(', ', array_fill(0, count($types), '?'));
        $currency = $notCurrency !== null ? ' AND d.currency <> ?' : '';

        $rows = DB::select(<<<SQL
            WITH ev AS (   -- settlements in effect only after the date (applied rows +, removed rows -)
                SELECT l.document_id, l.credit_id, l.amount
                  FROM application_log l
                  JOIN documents t ON t.company_id = l.company_id AND t.id = l.document_id
                  LEFT JOIN payments p ON p.company_id = l.company_id AND p.id = l.payment_id
                  LEFT JOIN documents c ON c.company_id = l.company_id AND c.id = l.credit_id
                 WHERE l.company_id = ?::uuid AND greatest(l.event_on, t.issue_date, p.payment_date, c.issue_date) > ?::date
            ), later AS (  -- per document, what was taken off after the date (added back to the amount due now)
                SELECT doc_id, sum(n) AS n FROM (
                    SELECT document_id AS doc_id, amount AS n FROM ev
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
     * @return list<object>
     */
    public function payments(string $companyId, string $asOf, ?string $direction = null, ?string $notCurrency = null): array
    {
        $directions = $direction === null ? ['in', 'out'] : [$direction];
        $in = implode(', ', array_fill(0, count($directions), '?'));
        $currency = $notCurrency !== null ? ' AND p.currency <> ?' : '';

        $rows = DB::select(<<<SQL
            WITH applied AS (   -- allocations in effect on the date (applied rows +, removed rows -)
                SELECT l.payment_id, sum(l.amount) AS n
                  FROM application_log l
                  JOIN documents t ON t.company_id = l.company_id AND t.id = l.document_id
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
                                                         AND v.source_id = p.journal_entry_id AND v.entry_date > ?::date)){$currency}
            ) q
             WHERE q.open::numeric <> 0
             ORDER BY q.date, q.reference
            SQL, [$companyId, $asOf, $companyId, $asOf, $asOf, $companyId, ...$directions, $asOf, $asOf, ...($notCurrency !== null ? [$notCurrency] : [])]);

        return $rows;
    }

    /** @return array<string, mixed> */
    private function documentItem(object $d, string $base, int $interval, int $periods): array
    {
        $owed = in_array($d->type, ['invoice', 'bill'], true);
        $days = (int) $d->days;

        return [
            'kind' => $d->type, 'side' => $owed ? 'owed' : 'credit', 'id' => $d->id, 'number' => $d->number, 'reference' => $d->reference, 'memo' => $d->notes,
            'date' => $d->issue_date, 'due_date' => $d->due_date, 'contact_id' => $d->contact_id, 'currency' => $d->currency, 'fx_rate' => $d->fx_rate,
            'original' => $d->total, 'open' => Money::of($d->open, $d->currency)->toDecimalString(),
            'base_original' => self::inBase($d->total, $d->currency, $d->fx_rate, $base), 'base_open' => self::inBase($d->open, $d->currency, $d->fx_rate, $base),
            'days_past_due' => $owed ? $days : null, 'bucket' => $owed ? self::bucket($days, $interval, $periods) : null,
            'location' => $d->location, 'created_by' => $d->created_by, 'posted_by' => $d->posted_by,
        ];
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

    /** An amount in its own currency in the base currency at its own rate, rounded to the cent. */
    public static function inBase(string $amount, string $currency, string $rate, string $base): string
    {
        return Money::of($amount, $currency)->convertTo($base, $rate)->toDecimalString();
    }
}
