<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * What the assistant looks up for a person. One route: the documents that carry a number ("open invoice INV-0012",
 * "bill 45"), so the assistant can offer the document's own page. It reads and writes nothing else, keeps nothing of
 * what was asked, and shows no more than the lists of those documents already show: only the kinds the person's role
 * may open, and only this company's (the model's company scope, and row-level security behind it).
 */
final class AssistLookupController extends Controller
{
    /** The most documents one answer names. A number is unique within its kind, so more than a few is rare. */
    public const LIMIT = 10;

    /** Every kind of document that has a page of its own, and the permission that page asks for. */
    private const KINDS = [
        'invoice' => 'invoices.view', 'credit_note' => 'invoices.view', 'quote' => 'invoices.view',
        'sales_order' => 'invoices.view', 'sales_receipt' => 'invoices.view',
        'bill' => 'bills.view', 'vendor_credit' => 'bills.view', 'purchase_order' => 'bills.view',
        'expense' => 'expenses.view',
    ];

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
            'number' => ['required', 'string', 'max:40', 'regex:/^[A-Za-z0-9][A-Za-z0-9\/_.-]*$/'],
            'type' => ['nullable', 'string', Rule::in(array_keys(self::KINDS))],
        ]);

        // A kind that was named is checked as its own page checks it. With none named, the kinds this role may not
        // open are left out, and a role that may open none of them is answered with nothing.
        $named = $data['type'] ?? null;
        if ($named !== null) {
            $this->authorizeCompany(self::KINDS[$named]);
        }
        $membership = $this->current->membership();
        $kinds = array_keys(array_filter(self::KINDS, static fn (string $permission): bool => $membership->can($permission)));
        $kinds = $named !== null ? array_values(array_intersect($kinds, [$named])) : $kinds;
        if ($kinds === []) {
            return response()->json(['data' => [], 'more' => false]);
        }

        $typed = (string) $data['number'];
        $same = addcslashes($typed, '%_\\');   // the whole number, capitals or not: nothing in it is a wildcard
        // Only a figure was typed ("12", "0045"): also the numbers whose last run of digits is that figure, so 12 is
        // INV-2026-0012 and not INV-2026-0112. The pattern is made of the typed digits alone and is a bound value.
        $figure = ctype_digit($typed) ? '(^|[^0-9])0*' . (ltrim($typed, '0') === '' ? '0' : ltrim($typed, '0')) . '$' : null;

        $found = Document::query()
            ->whereIn('type', $kinds)
            ->where(function ($w) use ($same, $figure, $kinds): void {
                $w->where('number', 'ilike', $same);
                if ($figure !== null) {
                    $w->orWhere('number', '~', $figure);
                }
                if (in_array('bill', $kinds, true)) {
                    // A bill is also known by the supplier's own invoice number, as on the list of bills.
                    $w->orWhere(fn ($b) => $b->where('type', 'bill')->where('reference', 'ilike', $same));
                }
            })
            ->with('contact:id,name')
            ->orderByDesc('issue_date')->orderBy('id')
            ->limit(self::LIMIT + 1)
            ->get(['id', 'type', 'number', 'reference', 'issue_date', 'status', 'contact_id']);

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
