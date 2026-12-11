<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Support\Facades\DB;

/**
 * The journal number people see for an entry; the entry's own number (journal_entries.number) is internal and never
 * shown. A manual journal shows the number it was given (JV-1809-001); an entry made by a document shows the
 * document's number (BILL-09-2018-0001, INV-0042); a bank deposit's shows DEP- and the deposit's number; a transfer's
 * shows TRF- and the transfer's number (148); a payment's shows the payment's reference. Anything else (a reversal, a
 * year-end close, an old manual journal without a number) has none here (null): the screens then show JE- and the
 * entry's number (label()).
 *
 * Every lookup is the query builder with bound values, always within the company.
 */
final class EntryNumbers
{
    /**
     * For each entry id: its journal number (null when it has none of its own) and its `source`, the one block every
     * screen links a ledger line with: ['type' => …, 'id' => …, 'number' => …].
     *
     * type: the record that made the entry: a document's type (invoice, credit_note, bill, vendor_credit, expense,
     * sales_receipt), payment_received, payment_made, refund (either direction), deposit, transfer; else the entry's own
     * kind (goods_receipt, delivery_note, depreciation, asset_disposal, asset_revaluation, asset_impairment, lease,
     * lease_payment, tax_settlement, closing, manual, reversal, opening …).
     * id: the record a page can show: the document, payment, refund, deposit or transfer; the asset; the lease; the tax return;
     * the fiscal year; the goods received or delivery note. Null when the kind has no record of its own: the screens then
     * open the journal entry.
     * number: the record's number when it has one.
     *
     * @param  iterable<string|null>  $ids
     * @return array<string, array{display_number: ?string, source: array{type: string, id: ?string, number: ?string}}>
     */
    public static function for(string $companyId, iterable $ids): array
    {
        $ids = array_values(array_unique(array_filter(array_map(fn ($id) => $id === null ? null : (string) $id, is_array($ids) ? $ids : iterator_to_array($ids, false)))));
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (array_chunk($ids, 2000) as $chunk) {
            $out += self::chunk($companyId, $chunk);
        }

        return $out;
    }

    /**
     * A line's `source` from what for() gave: the block, or null when the entry is not one of this company's.
     *
     * @param  array<string, array{display_number: ?string, source: array{type: string, id: ?string, number: ?string}}>  $numbers
     * @return ?array{type: string, id: ?string, number: ?string}
     */
    public static function sourceOf(array $numbers, ?string $entryId): ?array
    {
        return $entryId === null ? null : ($numbers[$entryId]['source'] ?? null);
    }

    /**
     * The source of a record that is listed as itself, not through its entry (a document on a document list, a payment
     * on a payment list): the same block, from the row's own type, id and number.
     *
     * @return array{type: string, id: ?string, number: ?string}
     */
    public static function sourceFor(string $type, ?string $id, ?string $number): array
    {
        return ['type' => $type, 'id' => $id, 'number' => $number === '' ? null : $number];
    }

    /** One entry's journal number, or null (see for()). */
    public static function of(string $companyId, ?string $id): ?string
    {
        return $id === null ? null : (self::for($companyId, [$id])[$id]['display_number'] ?? null);
    }

    /** What a screen or a message shows for an entry: its journal number, else JE- and the entry's number. */
    public static function label(?string $displayNumber, int|string|null $number): string
    {
        return $displayNumber !== null && $displayNumber !== '' ? $displayNumber : 'JE-' . (int) $number;
    }

    /** The label of one entry, looked up (for messages). */
    public static function labelOf(string $companyId, string $id, int|string|null $number): string
    {
        return self::label(self::of($companyId, $id), $number);
    }

    /**
     * @param  list<string>  $ids
     * @return array<string, array{display_number: ?string, source: array{type: string, id: ?string, number: ?string}}>
     */
    private static function chunk(string $companyId, array $ids): array
    {
        $entries = DB::table('journal_entries')->where('company_id', $companyId)->whereIn('id', $ids)
            ->get(['id', 'number', 'source_type', 'source_id', 'reference']);
        if ($entries->isEmpty()) {
            return [];
        }
        // The document an entry was made by: its source (an invoice's, a bill's entry, each version of it), or the
        // document whose entry it is (an opening balance, a written-off debt).
        $documentIds = $entries->filter(fn ($e) => in_array($e->source_type, EntryReference::DOCUMENT_TYPES, true) && $e->source_id !== null)
            ->pluck('source_id')->unique()->values()->all();
        $documents = DB::table('documents')->where('company_id', $companyId)
            ->where(fn ($q) => $q->whereIn('id', $documentIds)->orWhereIn('journal_entry_id', $ids))
            ->orderBy('id')->get(['id', 'type', 'number', 'journal_entry_id']);
        $byId = $documents->keyBy('id');
        $byEntry = $documents->filter(fn ($d) => $d->journal_entry_id !== null)->groupBy('journal_entry_id')->map->first();
        $payments = DB::table('payments')->where('company_id', $companyId)->whereIn('journal_entry_id', $ids)
            ->orderBy('id')->get(['id', 'direction', 'kind', 'reference', 'journal_entry_id'])->groupBy('journal_entry_id')->map->first();
        $deposits = DB::table('bank_deposits')->where('company_id', $companyId)->whereIn('journal_entry_id', $ids)
            ->get(['id', 'number', 'journal_entry_id'])->keyBy('journal_entry_id');

        $related = self::related($companyId, $entries);

        $out = [];
        foreach ($entries as $e) {
            $document = (in_array($e->source_type, EntryReference::DOCUMENT_TYPES, true) && $e->source_id !== null ? ($byId[$e->source_id] ?? null) : null)
                ?? ($byEntry[$e->id] ?? null);
            $payment = $document === null ? ($payments[$e->id] ?? null) : null;
            $deposit = $document === null && $payment === null ? ($deposits[$e->id] ?? null) : null;
            $record = match (true) {
                $document !== null => ['type' => (string) $document->type, 'id' => (string) $document->id, 'number' => $document->number],
                $payment !== null => ['type' => $payment->kind === 'refund' ? 'refund' : ($payment->direction === 'in' ? 'payment_received' : 'payment_made'),
                    'id' => (string) $payment->id, 'number' => $payment->reference],
                $deposit !== null => ['type' => 'deposit', 'id' => (string) $deposit->id, 'number' => 'DEP-' . $deposit->number],
                default => null,
            };
            $number = $record !== null && $record['number'] !== null && $record['number'] !== '' ? (string) $record['number'] : null;
            if ($number === null && $e->source_type === 'manual' && $e->reference !== null && $e->reference !== '') {
                $number = (string) $e->reference;
            }
            $source = $record ?? self::other($e, $related, $number);
            // A transfer's entries show the transfer's own number (148), as a deposit's shows the deposit's.
            $out[(string) $e->id] = ['display_number' => $number ?? ($source['type'] === 'transfer' ? $source['number'] : null), 'source' => $source];
        }

        return $out;
    }

    /** Where the record behind some kinds of entry is read from: [table, the column wanted], by the entry's source id. */
    private const LOOKUPS = [
        'asset_revaluation' => ['asset_revaluations', 'asset_id'],
        'asset_impairment' => ['asset_impairments', 'asset_id'],
        'lease_payment' => ['lease_payments', 'lease_id'],
        'goods_receipt' => ['goods_receipts', 'number'],
        'delivery_note' => ['delivery_notes', 'number'],
        'transfer' => ['transfers', 'number'],
    ];

    /**
     * What the entries that no document, payment or deposit made point at, read in bulk: the asset of a revaluation or
     * an impairment, the lease of a lease payment, the number of a goods received note or a delivery note. Table and
     * column names are the fixed ones of LOOKUPS; the ids are the entries' own source ids, bound, within the company.
     *
     * @return array<string, array<string, ?string>> by entry kind, then by the entry's source id
     */
    private static function related(string $companyId, \Illuminate\Support\Collection $entries): array
    {
        $out = [];
        foreach (self::LOOKUPS as $type => [$table, $column]) {
            $ids = $entries->filter(fn ($e) => $e->source_type === $type && $e->source_id !== null)->pluck('source_id')->unique()->values()->all();
            if ($ids === []) {
                continue;
            }
            $out[$type] = DB::table($table)->where('company_id', $companyId)->whereIn('id', $ids)->pluck($column, 'id')
                ->map(fn ($v) => $v === null ? null : (string) $v)->all();
        }

        return $out;
    }

    /**
     * The source of an entry that no document, payment or deposit made: its kind, the record a page can show when there
     * is one (an asset, a lease, a tax return, a fiscal year, a goods received note, a delivery note), and a number when
     * it has one. Any other kind (a manual journal, a reversal, opening balances, a depreciation run of many assets …)
     * has no record: id null, and the screens open the journal entry itself.
     *
     * @param  array<string, array<string, ?string>>  $related
     * @return array{type: string, id: ?string, number: ?string}
     */
    private static function other(object $e, array $related, ?string $number): array
    {
        $type = (string) $e->source_type;
        $sourceId = $e->source_id === null ? null : (string) $e->source_id;
        $found = $sourceId === null ? null : ($related[$type][$sourceId] ?? null);

        return match ($type) {
            // TRANSFERS: a transfer has a record of its own (148) and its entries name it: the screens open the transfer,
            // the version this entry belongs to, under its TRF number. Not found (within the company): the journal entry.
            'transfer' => ['type' => $type, 'id' => $found === null ? null : $sourceId, 'number' => $found === null ? null : 'TRF-' . $found],
            // The record is the entry's own source: the asset disposed of, the lease, the tax return, the fiscal year.
            'asset_disposal', 'lease', 'tax_settlement', 'closing' => ['type' => $type, 'id' => $sourceId, 'number' => null],
            'asset_revaluation', 'asset_impairment', 'lease_payment' => ['type' => $type, 'id' => $found, 'number' => null],
            // Shown only when the note is still there to open (within the company): else the journal entry.
            'goods_receipt', 'delivery_note' => ['type' => $type, 'id' => $found === null ? null : $sourceId, 'number' => $found],
            default => ['type' => $type, 'id' => null, 'number' => $number],
        };
    }
}
