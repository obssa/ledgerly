<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Database\Query\Builder;

/**
 * A journal entry's own reference, as a register shows it: the transaction's type (Invoice, Payment,
 * Expense, Refund …) and its number: the document's number, the payment's reference, a bank deposit's DEP- number, a transfer's TRF- number or a manual
 * journal's own number, as EntryNumbers gives them. The entry number is internal.
 */
final class EntryReference
{
    /** The documents that post: their entry's source_id is the document. */
    public const DOCUMENT_TYPES = ['invoice', 'credit_note', 'bill', 'vendor_credit', 'sales_receipt', 'expense'];

    /**
     * Adds `ref_type` and `ref_number` to a query whose journal entries are aliased `e` and whose columns are already
     * chosen with select() (a later get([...]) would ignore its own list). Fixed SQL: nothing from the request.
     */
    public static function add(Builder $q): Builder
    {
        return $q
            ->leftJoin('documents as rd', fn ($j) => $j->on('rd.company_id', '=', 'e.company_id')->on('rd.id', '=', 'e.source_id')
                ->whereIn('e.source_type', self::DOCUMENT_TYPES))
            // The payment by a subquery, not a join: nothing stops two payments sharing an entry, and a join would repeat the line.
            ->selectRaw("coalesce(rd.type, (SELECT CASE WHEN rp.kind = 'refund' THEN 'refund' WHEN rp.direction = 'in' THEN 'payment_received' WHEN rp.direction = 'out' THEN 'payment_made' END FROM payments rp
                WHERE rp.company_id = e.company_id AND rp.journal_entry_id = e.id ORDER BY rp.id LIMIT 1), e.source_type) AS ref_type")
            ->selectRaw("coalesce(rd.number, (SELECT rp.reference FROM payments rp
                WHERE rp.company_id = e.company_id AND rp.journal_entry_id = e.id ORDER BY rp.id LIMIT 1),
                (SELECT 'DEP-' || rb.number FROM bank_deposits rb WHERE rb.company_id = e.company_id AND rb.journal_entry_id = e.id),
                (SELECT 'TRF-' || rt.number FROM transfers rt WHERE e.source_type = 'transfer' AND rt.company_id = e.company_id AND rt.id = e.source_id),
                CASE WHEN e.source_type = 'manual' THEN e.reference END) AS ref_number");
    }
}
