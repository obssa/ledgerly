<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\Money;
use App\Domain\Sales\Models\Document;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * What the ledger holds for a document in another currency, in the company's currency, and what each part that settles
 * it moves there (175).
 *
 * A document sits on its control account at what it posted: the receivable or payable line of its own entry (an
 * invoice's is the sum of its lines, each converted on its own, so it can be a cent away from its total at the rate).
 * Every part that lowered what it owes took something off that: a payment's allocation, a credit applied (on either
 * side), a journal's item applied, a bad debt written off. Each keeps what it moved (175); a part made before that moved
 * the part at the document's rate, rounded to the cent, and reads as that. What the ledger still holds for the document
 * is what it posted less every part standing; a part taken back drops out, as its effect on the ledger does.
 *
 * The part that leaves nothing due moves what the ledger still holds, so a document settled in parts clears to the
 * cent; the cent of rounding goes to exchange gain or loss in the same entry. Every other part moves the part at the
 * document's rate. Retention is held in the company's currency only (Retention), so it never takes part here.
 *
 * Static SQL with bound values and the company bound on every table (CLAUDE.md rule 1).
 */
final class SettledBase
{
    /** A part at the document's own rate, rounded to the cent: what every part but the last moves. */
    public static function atRate(Money $amount, string $rate, string $base): Money
    {
        return $amount->currency === $base ? $amount : $amount->convertTo($base, $rate)->roundToCurrency();
    }

    /**
     * What $amount of $doc moves on its control account, in the company's currency. $due: what the document owes before
     * this part (its amount due as loaded, when not given; load it locked). The part that leaves nothing due moves what
     * the ledger still holds for the document, when that is more than nothing; any other part, the part at its rate.
     */
    public static function part(Document $doc, Money $amount, string $base, ?Money $due = null): Money
    {
        $atRate = self::atRate($amount, (string) $doc->fx_rate, $base);
        if ($amount->currency === $base) {
            return $atRate;
        }
        $due ??= Money::of((string) $doc->amount_due, $amount->currency);
        if (! $due->equals($amount)) {
            return $atRate;
        }
        $held = self::now((string) $doc->company_id, $base, [(string) $doc->getKey()])[(string) $doc->getKey()]['held'] ?? null;

        return $held === null || $held->isZero() || $held->isNegative() ? $atRate : $held;
    }

    /**
     * What each document posted and what the ledger still holds for it, in the company's currency, every part standing
     * counted. One query whatever the number of documents; those in the company's currency are left out.
     *
     * @param list<string> $ids
     * @return array<string, array{posted: Money, held: Money}>
     */
    public static function now(string $companyId, string $base, array $ids): array
    {
        return self::read($companyId, $base, $ids, null);
    }

    /**
     * The same at a date: a part that took effect after it (or was taken back after it) counts as OpenItems counts it
     * there, on the same days, so what a document has open on the date and what the ledger holds for it go together.
     *
     * @param list<string> $ids
     * @return array<string, array{posted: Money, held: Money}>
     */
    public static function at(string $companyId, string $base, string $asOf, array $ids): array
    {
        return self::read($companyId, $base, $ids, $asOf);
    }

    /**
     * @param list<string> $ids
     * @return array<string, array{posted: Money, held: Money}>
     */
    private static function read(string $companyId, string $base, array $ids, ?string $asOf): array
    {
        $ids = array_values(array_filter(array_map('strval', $ids), fn (string $id) => Str::isUuid($id)));
        if ($ids === []) {
            return [];
        }

        $rows = DB::select(<<<'SQL'
            WITH d AS (   -- the documents asked for, in another currency than the company's
                SELECT d.id, d.type, d.fx_rate, d.total, d.journal_entry_id
                  FROM documents d
                 WHERE d.company_id = ?::uuid AND d.id = ANY(?::uuid[]) AND d.currency <> ?
            ), posted AS (   -- what each put on its control account: its own entry's line there
                SELECT d.id, sum(CASE WHEN d.type IN ('invoice', 'vendor_credit') THEN l.debit - l.credit ELSE l.credit - l.debit END) AS n
                  FROM d
                  JOIN journal_lines l ON l.company_id = ?::uuid AND l.journal_entry_id = d.journal_entry_id
                  JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
                 WHERE a.system_key IN ('accounts_receivable', 'accounts_payable')
                 GROUP BY d.id
            ), parts AS (   -- every part standing: what it moved, or, kept none, the part at the document's rate
                SELECT x.id, sum(x.n) AS n FROM (
                    SELECT d.id, coalesce(a.base_amount, round(a.amount * d.fx_rate, 2)) AS n
                      FROM payment_allocations a JOIN d ON d.id = a.document_id
                     WHERE a.company_id = ?::uuid
                    UNION ALL SELECT d.id, coalesce(c.owed_base, round(c.amount * d.fx_rate, 2))
                      FROM credit_applications c JOIN d ON d.id = c.invoice_id
                     WHERE c.company_id = ?::uuid AND c.reversed_at IS NULL
                    UNION ALL SELECT d.id, coalesce(c.credit_base, round(c.amount * d.fx_rate, 2))
                      FROM credit_applications c JOIN d ON d.id = c.credit_note_id
                     WHERE c.company_id = ?::uuid AND c.reversed_at IS NULL
                    UNION ALL SELECT d.id, coalesce(o.base_amount, round(o.amount * d.fx_rate, 2))
                      FROM open_item_applications o JOIN d ON d.id IN (o.document_id, o.credit_document_id)
                     WHERE o.company_id = ?::uuid AND o.reversed_at IS NULL
                    UNION ALL SELECT d.id, coalesce(w.base_amount, round(w.amount * d.fx_rate, 2))
                      FROM invoice_write_offs w JOIN d ON d.id = w.document_id
                     WHERE w.company_id = ?::uuid AND w.reversed_on IS NULL
                ) x GROUP BY x.id
            ), later AS (   -- at a date only: what took effect after it (applied +, taken back -), the rows and days OpenItems::documents reads
                SELECT x.id, sum(x.n) AS n FROM (
                    SELECT d.id, CASE WHEN d.id = l.document_id
                                      THEN coalesce(CASE l.kind WHEN 'payment_allocation' THEN l.base_amount
                                                                WHEN 'credit_application' THEN sign(l.amount) * ca.owed_base
                                                                ELSE sign(l.amount) * o.base_amount END, round(l.amount * d.fx_rate, 2))
                                      ELSE coalesce(CASE l.kind WHEN 'credit_application' THEN sign(l.amount) * ca.credit_base
                                                                WHEN 'item_application' THEN sign(l.amount) * o.base_amount END, round(l.amount * d.fx_rate, 2))
                                 END AS n
                      FROM application_log l
                      JOIN d ON d.id IN (l.document_id, l.credit_id)
                      LEFT JOIN documents t ON t.company_id = l.company_id AND t.id = l.document_id
                      LEFT JOIN payments p ON p.company_id = l.company_id AND p.id = l.payment_id
                      LEFT JOIN documents c ON c.company_id = l.company_id AND c.id = l.credit_id
                      LEFT JOIN credit_applications ca ON ca.company_id = l.company_id AND ca.id = l.application_id
                      LEFT JOIN open_item_applications o ON o.company_id = l.company_id AND o.id = l.item_application_id
                     WHERE l.company_id = ?::uuid AND greatest(l.event_on, t.issue_date, p.payment_date, c.issue_date) > ?::date
                    UNION ALL SELECT d.id, CASE WHEN w.reversed_on IS NULL THEN 1 ELSE -1 END * coalesce(w.base_amount, round(w.amount * d.fx_rate, 2))
                      FROM invoice_write_offs w JOIN d ON d.id = w.document_id
                     WHERE w.company_id = ?::uuid
                       AND ((w.reversed_on IS NULL AND w.written_off_on > ?::date) OR (w.written_off_on <= ?::date AND w.reversed_on > ?::date))
                ) x GROUP BY x.id
            )
            SELECT d.id, coalesce(p.n, round(d.total * d.fx_rate, 2))::text AS posted,
                   (coalesce(p.n, round(d.total * d.fx_rate, 2)) - coalesce(s.n, 0) + coalesce(z.n, 0))::text AS held
              FROM d
              LEFT JOIN posted p ON p.id = d.id
              LEFT JOIN parts s ON s.id = d.id
              LEFT JOIN later z ON z.id = d.id
            SQL, [$companyId, '{' . implode(',', $ids) . '}', $base, $companyId, $companyId, $companyId, $companyId, $companyId, $companyId,
            $companyId, $asOf, $companyId, $asOf, $asOf, $asOf]);

        $out = [];
        foreach ($rows as $r) {
            $out[(string) $r->id] = ['posted' => Money::of((string) $r->posted, $base), 'held' => Money::of((string) $r->held, $base)];
        }

        return $out;
    }
}
