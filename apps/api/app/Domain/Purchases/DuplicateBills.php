<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Sales\Models\Document;
use Illuminate\Validation\ValidationException;

/**
 * The supplier's bill number (QuickBooks' "Bill no.", our documents.reference) and duplicate bills.
 *
 * Every supplier bill carries the number on the supplier's invoice, and no two live bills of one supplier share it
 * (case and spaces aside): the same bill entered twice is paid twice. When a supplier really did reuse a number, the
 * bill takes it with a suffix, which suggestion() offers ("1234-2"). A void bill frees its number. A staff expense
 * claim (083) is a bill to a colleague with no supplier invoice, so it needs no number, though one given must be free.
 * The database refuses the same (118); these checks say it in words first.
 *
 * Another bill from the same supplier with the same total on the same date is still only a warning: that happens.
 */
final class DuplicateBills
{
    public const MISSING = "Enter the supplier's bill number, as it is on their invoice.";

    /** @return list<array{type: string, message: string, bill_id: string}> */
    public function warnings(Document $bill): array
    {
        if ($bill->status === 'void') {
            return [];
        }

        $others = Document::query()->where(['type' => 'bill', 'contact_id' => $bill->contact_id])
            ->whereKeyNot($bill->getKey())->where('status', '<>', 'void')
            ->where(fn ($q) => $q
                // ilike with the wildcards escaped: a case-insensitive equal, and the reference never becomes SQL (CLAUDE.md rule 1).
                ->when($bill->reference !== null, fn ($w) => $w->orWhere('reference', 'ilike', self::literal((string) $bill->reference)))
                ->orWhere(fn ($w) => $w->where('total', $bill->total)->whereDate('issue_date', $bill->issue_date)))
            ->limit(5)->get(['id', 'number', 'reference', 'total', 'issue_date', 'currency']);

        return $others->map(fn (Document $o) => [
            'type' => 'possible_duplicate',
            'bill_id' => $o->getKey(),
            'message' => $bill->reference !== null && $o->reference !== null && mb_strtolower($o->reference) === mb_strtolower($bill->reference)
                ? "{$o->label()} from this supplier has the same bill no. {$o->reference}."
                : "{$o->label()} from this supplier has the same total {$o->total} {$o->currency} on the same date.",
        ])->values()->all();
    }

    /** The supplier's live bill that already has this number, if any. */
    public function clash(string $contactId, string $reference, ?string $exceptId = null): ?Document
    {
        $reference = trim($reference);
        if ($reference === '') {
            return null;
        }

        return Document::query()->where(['type' => 'bill', 'contact_id' => $contactId])->where('status', '<>', 'void')
            ->when($exceptId !== null, fn ($q) => $q->whereKeyNot($exceptId))
            ->where('reference', 'ilike', self::literal($reference))
            ->orderBy('created_at')->first(['id', 'number', 'reference', 'status']);
    }

    /** A free number for a bill whose supplier reused one: the number with -2, -3 ... (60 characters at most). */
    public function suggestion(string $contactId, string $reference, ?string $exceptId = null): string
    {
        $reference = trim($reference);
        $taken = Document::query()->where(['type' => 'bill', 'contact_id' => $contactId])->where('status', '<>', 'void')
            ->when($exceptId !== null, fn ($q) => $q->whereKeyNot($exceptId))
            ->where('reference', 'ilike', self::literal(mb_substr($reference, 0, 50)) . '%')
            ->pluck('reference')->map(fn ($r) => mb_strtolower(trim((string) $r)))->flip();
        for ($n = 2; ; $n++) {
            $candidate = mb_substr($reference, 0, 60 - strlen("-{$n}")) . "-{$n}";
            if (! $taken->has(mb_strtolower($candidate))) {
                return $candidate;
            }
        }
    }

    /**
     * Refuses a bill number that is missing (when required) or already another live bill's of the supplier, with the
     * free number to use instead.
     */
    public function assertUsable(string $contactId, ?string $reference, ?string $exceptId = null, bool $required = true, string $field = 'reference'): void
    {
        $reference = trim((string) $reference);
        if ($reference === '') {
            if ($required) {
                throw ValidationException::withMessages([$field => [self::MISSING]]);
            }

            return;
        }
        $other = $this->clash($contactId, $reference, $exceptId);
        if ($other !== null) {
            throw ValidationException::withMessages([$field => [self::clashMessage($other, $this->suggestion($contactId, $reference, $exceptId))]]);
        }
    }

    public static function clashMessage(Document $other, string $suggestion): string
    {
        $which = $other->number !== null ? "Bill {$other->number}" : 'A draft bill';

        return "{$which} from this supplier already has bill no. {$other->reference}. If the supplier reused the number, enter it as {$suggestion}.";
    }

    /** The text as an ilike pattern that matches only itself. */
    private static function literal(string $text): string
    {
        return addcslashes($text, '%_\\');
    }
}
