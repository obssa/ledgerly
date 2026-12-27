<?php

declare(strict_types=1);

namespace App\Http\Controllers\Concerns;

use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * An edit, a void or a reversal of something the bank's statement agrees with, or dated in closed books, goes ahead
 * only once the person has confirmed what it touches (schema 150, EditGuard). The two things every such endpoint
 * does the same way: it reads the `acknowledge` list from the request, and its show response says what would be
 * asked, so the screen can ask before anything is typed.
 */
trait ConfirmsEdits
{
    /**
     * The kinds of warning the person confirmed: `acknowledge`, a list of reconciled, matched, closed_period, and on
     * the payment routes (`$also`) unallocated (UnallocatedMoney). Absent is none. Anything else is a validation
     * error, so a typing mistake in a client is not read as "nothing confirmed".
     *
     * @param  list<string>  $also  more kinds this route asks about
     * @return list<string>
     */
    protected function acknowledged(Request $request, array $also = []): array
    {
        $kinds = [...EditGuard::CONFIRMABLE, ...$also];
        $data = $request->validate([
            'acknowledge' => ['sometimes', 'array', 'max:' . count($kinds)],
            'acknowledge.*' => ['string', 'distinct', Rule::in($kinds)],
        ], ['acknowledge.*.in' => 'A change is confirmed as ' . implode(', ', $kinds) . '.']);

        return array_values($data['acknowledge'] ?? []);
    }

    /**
     * `edit_warnings` of a show response: what an edit, a void or a reversal of the record behind this entry would
     * ask the person to confirm (reconciled, matched to a statement line, dated in closed books), each with
     * `can_proceed` for this member. Empty when the entry does not stand or nothing applies. Loaded through the
     * company-scoped model.
     *
     * @param  list<string>  $except  kinds this record's actions do not ask about
     * @return list<array<string, mixed>>
     */
    protected function editWarnings(?string $entryId, array $except = []): array
    {
        $entry = $entryId === null ? null : JournalEntry::query()->with('lines')->find($entryId);

        return $entry === null ? [] : app(EditGuard::class)->preview([$entry], app(CurrentCompany::class)->membership(), null, $except);
    }
}
