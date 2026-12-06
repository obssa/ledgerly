<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Support\Facades\DB;

/**
 * The journal number people see for an entry; the entry's own number (journal_entries.number) is internal and never
 * shown. A manual journal shows the number it was given (JV-1809-001); an entry made by a document shows the
 * document's number (BILL-09-2018-0001, INV-0042); a bank deposit's shows DEP- and the deposit's number; a payment's
 * shows the payment's reference. Anything else (a transfer, a reversal, a year-end close, an old manual journal
 * without a number) has none here (null): the screens then show JE- and the entry's number (label()).
 *
 * Every lookup is the query builder with bound values, always within the company.
 */
final class EntryNumbers
{
    /**
     * For each entry id: its journal number (null when it has none of its own) and the record that made it, as
     * ['type' => invoice|bill|… |payment_received|payment_made|refund|deposit, 'id' => …, 'number' => …] or null.
     *
     * @param  iterable<string|null>  $ids
     * @return array<string, array{display_number: ?string, source: ?array{type: string, id: string, number: ?string}}>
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
     * @return array<string, array{display_number: ?string, source: ?array{type: string, id: string, number: ?string}}>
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

        $out = [];
        foreach ($entries as $e) {
            $document = (in_array($e->source_type, EntryReference::DOCUMENT_TYPES, true) && $e->source_id !== null ? ($byId[$e->source_id] ?? null) : null)
                ?? ($byEntry[$e->id] ?? null);
            $payment = $document === null ? ($payments[$e->id] ?? null) : null;
            $deposit = $document === null && $payment === null ? ($deposits[$e->id] ?? null) : null;
            $source = match (true) {
                $document !== null => ['type' => (string) $document->type, 'id' => (string) $document->id, 'number' => $document->number],
                $payment !== null => ['type' => $payment->kind === 'refund' ? 'refund' : ($payment->direction === 'in' ? 'payment_received' : 'payment_made'),
                    'id' => (string) $payment->id, 'number' => $payment->reference],
                $deposit !== null => ['type' => 'deposit', 'id' => (string) $deposit->id, 'number' => 'DEP-' . $deposit->number],
                default => null,
            };
            $number = $source !== null && $source['number'] !== null && $source['number'] !== '' ? (string) $source['number'] : null;
            if ($number === null && $e->source_type === 'manual' && $e->reference !== null && $e->reference !== '') {
                $number = (string) $e->reference;
            }
            $out[(string) $e->id] = ['display_number' => $number, 'source' => $source];
        }

        return $out;
    }
}
