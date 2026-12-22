<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Sales\Models\Document;

/**
 * Another live document of the same kind for the same customer or supplier that looks like this one: a bill with the
 * same bill no., or the same total within DAYS days. The document being edited is not compared with itself.
 */
final class LikelyDuplicate implements Check
{
    public const DAYS = 3;

    public function key(): string
    {
        return 'duplicate';
    }

    public function run(CheckInput $in): array
    {
        if (! in_array($in->form, ['invoice', 'bill', 'expense', 'sales_receipt'], true) || $in->contact === null) {
            return [];
        }
        $day = new \DateTimeImmutable($in->date);
        $reference = $in->form === 'bill' && $in->reference !== null && trim($in->reference) !== '' ? trim($in->reference) : null;
        if ($reference === null && ($in->total === null || bccomp($in->total, '0', 2) <= 0)) {
            return [];
        }
        $found = Document::query()->where(['type' => $in->form, 'contact_id' => $in->contact->getKey()])->where('status', '<>', 'void')
            ->when($in->documentId !== null, fn ($q) => $q->whereKeyNot($in->documentId))
            ->where(function ($w) use ($reference, $in, $day): void {
                if ($reference !== null) {
                    $w->orWhere('reference', 'ilike', addcslashes($reference, '%_\\'));
                }
                if ($in->total !== null && bccomp($in->total, '0', 2) > 0) {
                    $w->orWhere(fn ($t) => $t->where(['total' => $in->total, 'currency' => $in->currency])
                        ->whereBetween('issue_date', [$day->modify('-' . self::DAYS . ' days')->format('Y-m-d'), $day->modify('+' . self::DAYS . ' days')->format('Y-m-d')]));
                }
            })
            ->orderByDesc('issue_date')->limit(3)->get(['id', 'number', 'reference', 'total', 'currency', 'issue_date']);

        return $found->map(function (Document $d) use ($reference, $in): array {
            $same = $reference !== null && $d->reference !== null && mb_strtolower($d->reference) === mb_strtolower($reference);

            return [
                'message' => $same ? "{$d->number} from {$in->contact->name} already has bill no. {$d->reference}. Check this is not the same bill."
                    : "{$d->number} for {$in->contact->name} has the same total, {$d->total} {$d->currency}, on " . $d->issue_date?->format('Y-m-d') . '. Check this is not entered twice.',
                'reason' => $same ? 'A supplier gives each of its invoices its own number.' : 'Same ' . $in->party() . ', same total, within ' . self::DAYS . ' days.',
            ];
        })->values()->all();
    }
}
