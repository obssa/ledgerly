<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Sales\Models\Document;
use App\Domain\Search\FindByNumber;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * What the assistant looks up for a person. One route: the documents that carry a number ("open invoice INV-0012",
 * "bill 45"), so the assistant can offer the document's own page. It reads and writes nothing else, keeps nothing of
 * what was asked, and shows no more than the lists of those documents already show: only the kinds the person's role
 * may open, and only this company's (the model's company scope, and row-level security behind it). The matching is
 * FindByNumber's, the same as Ctrl+K's (SearchController), which does not need the assistant.
 */
final class AssistLookupController extends Controller
{
    /** The most documents one answer names (as many as Ctrl+K names). */
    public const LIMIT = FindByNumber::LIMIT;

    /** Every kind of document that has a page of its own, and the permission that page asks for. */
    private const KINDS = FindByNumber::DOCUMENTS;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function documents(Request $request): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        if (! AssistantSetting::offered($this->current->membership(), $this->current->get())) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        $data = $request->validate([
            // A document number as the app writes them (INV-2026-0012) or as people say them (12): no spaces, no wildcards.
            'number' => FindByNumber::RULE,
            'type' => ['nullable', 'string', Rule::in(array_keys(self::KINDS))],
        ]);

        // A kind that was named is checked as its own page checks it. With none named, the kinds this role may not
        // open are left out, and a role that may open none of them is answered with nothing.
        $named = $data['type'] ?? null;
        if ($named !== null) {
            $this->authorizeCompany(self::KINDS[$named]);
        }
        $kinds = FindByNumber::kindsFor($this->current->membership(), self::KINDS);
        $kinds = $named !== null ? array_values(array_intersect($kinds, [$named])) : $kinds;
        if ($kinds === []) {
            return response()->json(['data' => [], 'more' => false]);
        }

        // The whole number, capitals or not, or only its figure; a bill also by the supplier's own number (FindByNumber).
        $found = FindByNumber::documents($kinds, (string) $data['number'], self::LIMIT + 1);

        return response()->json([
            'data' => $found->take(self::LIMIT)->map(static fn (Document $d): array => [
                'id' => (string) $d->getKey(),
                'type' => $d->type,
                'number' => $d->number,
                'reference' => $d->type === 'bill' ? $d->reference : null,
                'issue_date' => $d->issue_date?->format('Y-m-d'),
                'status' => $d->status,
                'contact' => $d->contact?->name,
            ])->values(),
            'more' => $found->count() > self::LIMIT,
        ]);
    }
}
