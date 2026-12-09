<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The settlements standing on one record, for its page's "Applied" list: what it is applied to or what is applied to
 * it, each with the other side's number, the day, the amount, and the kind and id that un-apply it.
 *
 * Three kinds: payment allocations (006), credit applications not reversed (017, 141) and applications of journals'
 * open items not un-applied (141). Every query is the query builder with the company bound (CLAUDE.md rules 1 and 4).
 *
 * Each line: kind, id, role (what this record is in it: 'credit' or 'owed'), date, amount, currency, other {type, id,
 * number} (id: the document's, the payment's, or for a journal its entry's), can_unapply (false for a refund's
 * allocation: a refund is reversed on its own page).
 */
final class Applications
{
    /** @return list<array<string, mixed>> */
    public function ofDocument(Document $document): array
    {
        $companyId = (string) $document->company_id;
        $id = (string) $document->getKey();
        $currency = (string) $document->currency;
        $isCredit = in_array($document->type, ['credit_note', 'vendor_credit'], true);
        $out = [];

        // Payments that settle it (for a credit: the refunds that paid it out).
        $allocations = DB::table('payment_allocations as a')->join('payments as p', 'p.id', '=', 'a.payment_id')
            ->where(['a.company_id' => $companyId, 'a.document_id' => $id, 'p.company_id' => $companyId])
            ->orderBy('a.applied_on')->orderBy('a.id')->get(['a.id', 'a.amount', 'a.applied_on', 'p.id as payment_id', 'p.direction', 'p.kind', 'p.reference', 'p.payment_date']);
        foreach ($allocations as $a) {
            $out[] = self::line('payment_allocation', $a->id, 'owed', $a->applied_on, $a->amount, $currency, self::payment($a), $a->kind === 'payment');
        }

        // Credit applications: a credit lists what it settles, an invoice or bill the credits on it.
        $applications = DB::table('credit_applications as ca')
            ->join('documents as o', 'o.id', '=', $isCredit ? 'ca.invoice_id' : 'ca.credit_note_id')
            ->where(['ca.company_id' => $companyId, ($isCredit ? 'ca.credit_note_id' : 'ca.invoice_id') => $id, 'o.company_id' => $companyId])->whereNull('ca.reversed_at')
            ->orderBy('ca.applied_on')->orderBy('ca.id')->get(['ca.id', 'ca.amount', 'ca.applied_on', 'o.id as other_id', 'o.type', 'o.number']);
        foreach ($applications as $a) {
            $out[] = self::line('credit_application', $a->id, $isCredit ? 'credit' : 'owed', $a->applied_on, $a->amount, $currency,
                ['type' => (string) $a->type, 'id' => (string) $a->other_id, 'number' => (string) $a->number], true);
        }

        // Journals' open items: a credit item on an invoice or bill, or this credit on an owed item.
        $items = DB::table('open_item_applications')->where(['company_id' => $companyId, ($isCredit ? 'credit_document_id' : 'document_id') => $id])->whereNull('reversed_at')
            ->orderBy('applied_on')->orderBy('id')->get();
        $journals = $this->journals($companyId, $items->pluck($isCredit ? 'owed_item_id' : 'credit_item_id')->all());
        foreach ($items as $a) {
            $out[] = self::line('item_application', $a->id, $isCredit ? 'credit' : 'owed', $a->applied_on, $a->amount, $currency,
                $journals[$isCredit ? $a->owed_item_id : $a->credit_item_id] ?? ['type' => 'journal', 'id' => null, 'number' => ''], true);
        }

        return self::sorted($out);
    }

    /** @return list<array<string, mixed>> */
    public function ofPayment(Payment $payment): array
    {
        $companyId = (string) $payment->company_id;
        $currency = (string) $payment->currency;
        $out = [];
        $allocations = DB::table('payment_allocations as a')->join('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $companyId, 'a.payment_id' => $payment->getKey(), 'd.company_id' => $companyId])
            ->orderBy('a.applied_on')->orderBy('a.id')->get(['a.id', 'a.amount', 'a.applied_on', 'd.id as document_id', 'd.type', 'd.number', 'd.reference']);
        foreach ($allocations as $a) {
            $out[] = self::line('payment_allocation', $a->id, 'credit', $a->applied_on, $a->amount, $currency,
                ['type' => (string) $a->type, 'id' => (string) $a->document_id, 'number' => (string) ($a->number ?? $a->reference ?? '')], $payment->kind === 'payment' && $payment->status === 'posted');
        }
        $items = DB::table('open_item_applications')->where(['company_id' => $companyId, 'payment_id' => $payment->getKey()])->whereNull('reversed_at')
            ->orderBy('applied_on')->orderBy('id')->get();
        $journals = $this->journals($companyId, $items->pluck('owed_item_id')->all());
        foreach ($items as $a) {
            $out[] = self::line('item_application', $a->id, 'credit', $a->applied_on, $a->amount, $currency, $journals[$a->owed_item_id] ?? ['type' => 'journal', 'id' => null, 'number' => ''], true);
        }

        return self::sorted($out);
    }

    /**
     * The applications of a journal's open items, by the id of the item each belongs to.
     *
     * @return array<string, list<array<string, mixed>>> item id => lines
     */
    public function ofEntry(string $companyId, string $entryId): array
    {
        $mine = DB::table('journal_open_items')->where(['company_id' => $companyId, 'journal_entry_id' => $entryId])->get(['id', 'currency', 'direction'])->keyBy('id');
        if ($mine->isEmpty()) {
            return [];
        }
        $ids = $mine->keys()->all();
        $rows = DB::table('open_item_applications')->where('company_id', $companyId)->whereNull('reversed_at')
            ->where(fn ($w) => $w->whereIn('credit_item_id', $ids)->orWhereIn('owed_item_id', $ids))->orderBy('applied_on')->orderBy('id')->get();
        if ($rows->isEmpty()) {
            return [];
        }
        $journals = $this->journals($companyId, [...$rows->pluck('credit_item_id')->all(), ...$rows->pluck('owed_item_id')->all()]);
        $documents = DB::table('documents')->where('company_id', $companyId)
            ->whereIn('id', array_values(array_filter([...$rows->pluck('document_id')->all(), ...$rows->pluck('credit_document_id')->all()])))->get(['id', 'type', 'number'])->keyBy('id');
        $payments = DB::table('payments')->where('company_id', $companyId)->whereIn('id', array_values(array_filter($rows->pluck('payment_id')->all())))
            ->get(['id as payment_id', 'direction', 'kind', 'reference', 'payment_date'])->keyBy('payment_id');

        $out = [];
        foreach ($rows as $a) {
            foreach (['credit' => $a->credit_item_id, 'owed' => $a->owed_item_id] as $role => $itemId) {
                if ($itemId === null || ! isset($mine[$itemId])) {
                    continue;
                }
                // The other end: for a credit item what it settles, for an owed item what settles it.
                if ($role === 'credit') {
                    $other = $a->document_id !== null ? self::document($documents[$a->document_id] ?? null) : ($journals[$a->owed_item_id] ?? null);
                } elseif ($a->credit_item_id !== null) {
                    $other = $journals[$a->credit_item_id] ?? null;
                } elseif ($a->payment_id !== null) {
                    $other = isset($payments[$a->payment_id]) ? self::payment($payments[$a->payment_id]) : null;
                } else {
                    $other = self::document($documents[$a->credit_document_id] ?? null);
                }
                $out[$itemId][] = self::line('item_application', $a->id, $role, $a->applied_on, $a->amount, trim((string) $mine[$itemId]->currency),
                    $other ?? ['type' => 'journal', 'id' => null, 'number' => ''], true);
            }
        }

        return $out;
    }

    /**
     * Whether a document has a live application of a journal's open item (it then reads part paid: "un-apply it first").
     */
    public static function itemApplied(string $companyId, string $documentId): bool
    {
        return DB::table('open_item_applications')->where('company_id', $companyId)->whereNull('reversed_at')
            ->where(fn ($w) => $w->where('document_id', $documentId)->orWhere('credit_document_id', $documentId))->exists();
    }

    /**
     * Why a document cannot be voided or edited while a journal's open item is applied to it (or, for a credit note or
     * supplier credit, while it is applied to a journal's owed item), in words for the screen; null when none is. Said
     * before the state machine refuses the move in general terms: the settlement is un-applied on the journal's or the
     * document's Applied list first.
     */
    public static function journalBlock(Document $document): ?string
    {
        $companyId = (string) $document->company_id;
        $credit = in_array($document->type, ['credit_note', 'vendor_credit'], true);
        $rows = DB::table('open_item_applications')->where(['company_id' => $companyId, ($credit ? 'credit_document_id' : 'document_id') => $document->getKey()])
            ->whereNull('reversed_at')->orderBy('applied_on')->orderBy('id')->get(['amount', 'credit_item_id', 'owed_item_id']);
        if ($rows->isEmpty()) {
            return null;
        }
        $journals = (new self())->journals($companyId, $rows->pluck($credit ? 'owed_item_id' : 'credit_item_id')->all());
        $byJournal = [];
        foreach ($rows as $r) {
            $number = $journals[$credit ? $r->owed_item_id : $r->credit_item_id]['number'] ?? '';
            $byJournal[$number] = bcadd($byJournal[$number] ?? '0', (string) $r->amount, 2);
        }
        $parts = [];
        foreach ($byJournal as $number => $amount) {
            $parts[] = number_format((float) $amount, 2) . ($credit ? ' applied to journal ' : ' applied from journal ') . $number;
        }
        $label = $document->number ?? $document->reference ?? 'This document';

        return "{$label} has " . implode(' and ', $parts) . ': un-apply ' . (count($rows) > 1 ? 'them' : 'it') . ' first.';
    }

    /**
     * @param list<?string> $itemIds
     * @return array<string, array{type: string, id: string, number: string}> item id => its journal
     */
    private function journals(string $companyId, array $itemIds): array
    {
        $itemIds = array_values(array_unique(array_filter($itemIds)));
        if ($itemIds === []) {
            return [];
        }
        $items = DB::table('journal_open_items as i')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'i.company_id')->on('e.id', '=', 'i.journal_entry_id'))
            ->where('i.company_id', $companyId)->whereIn('i.id', $itemIds)->get(['i.id', 'i.journal_entry_id', 'e.number']);
        $numbers = EntryNumbers::for($companyId, $items->pluck('journal_entry_id')->all());

        return $items->mapWithKeys(fn ($i) => [(string) $i->id => ['type' => 'journal', 'id' => (string) $i->journal_entry_id,
            'number' => EntryNumbers::label($numbers[(string) $i->journal_entry_id]['display_number'] ?? null, $i->number)]])->all();
    }

    /** @return array{type: string, id: string, number: string} */
    private static function payment(object $p): array
    {
        $type = ($p->kind ?? 'payment') === 'refund' ? 'refund' : ($p->direction === 'in' ? 'payment_received' : 'payment_made');

        return ['type' => $type, 'id' => (string) $p->payment_id, 'number' => ApplyOpenItems::paymentLabel($p->reference, substr((string) $p->payment_date, 0, 10))];
    }

    /** @return ?array{type: string, id: string, number: string} */
    private static function document(?object $d): ?array
    {
        return $d === null ? null : ['type' => (string) $d->type, 'id' => (string) $d->id, 'number' => (string) $d->number];
    }

    /** @return array<string, mixed> */
    private static function line(string $kind, string $id, string $role, mixed $date, mixed $amount, string $currency, array $other, bool $canUnapply): array
    {
        return ['kind' => $kind, 'id' => $id, 'role' => $role, 'date' => substr((string) $date, 0, 10), 'amount' => (string) $amount, 'currency' => $currency,
            'other' => $other, 'can_unapply' => $canUnapply];
    }

    /**
     * @param list<array<string, mixed>> $lines
     * @return list<array<string, mixed>>
     */
    private static function sorted(array $lines): array
    {
        usort($lines, fn (array $a, array $b) => [$a['date'], $a['id']] <=> [$b['date'], $b['id']]);

        return $lines;
    }
}
