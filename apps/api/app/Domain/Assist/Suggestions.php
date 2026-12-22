<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentLine;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * What a form is likely to need for one customer or supplier, learned from the company's own posted documents with
 * them: the account and the tax their documents usually go to, the terms, class and location they usually carry, the
 * size of their documents, and the last one (to fill a new one like it). Every figure is counted here from the books;
 * nothing is guessed. A suggestion is made only when most of the documents agree (more than half, and at least two).
 *
 * Each document has one say per suggestion: its largest line decides its account and its tax, so a bill of one big
 * line and three small ones counts once, as the big one. An account is learned only from lines without a product,
 * because a product brings its own account. A contact's own saved default comes first: the form already uses it, so
 * no account is suggested over it.
 *
 * Read only, within the company (the models' company scope, and row-level security behind it). The queries are built
 * from constants and ids the database gave; nothing from the request becomes SQL.
 */
final class Suggestions
{
    /** How far back documents are read. */
    public const MONTHS = 24;

    /** How many of the most recent documents are read. */
    public const LAST = 20;

    /** The fewest documents that must agree before something is suggested. */
    public const AT_LEAST = 2;

    /** A part dismissed this many times more than it was used, for a contact, is no longer offered to that person. */
    public const DISMISSED = 3;

    /** The parts of a suggestion a person can use or dismiss one by one. */
    public const PARTS = ['account', 'tax', 'terms', 'class', 'location', 'last'];

    /** Statuses of a document that has posted and is not void. */
    private const POSTED = ['posted', 'part_paid', 'paid'];

    /**
     * @param list<string> $types the kinds of past document to learn from (already checked against the person's role)
     * @param list<string> $hidden the parts this person has dismissed too often for this contact
     * @return array<string, mixed>
     */
    public function for(Contact $contact, array $types, bool $learnAccount, array $hidden = []): array
    {
        $since = now()->subMonths(self::MONTHS)->format('Y-m-d');
        $documents = $types === [] ? collect() : Document::query()
            ->whereIn('type', $types)->where('contact_id', $contact->getKey())->whereIn('status', self::POSTED)
            ->where('issue_date', '>=', $since)
            ->orderByDesc('issue_date')->orderByDesc('created_at')->orderBy('id')
            ->limit(self::LAST)
            ->with(['lines' => fn ($q) => $q->orderBy('line_no')])
            ->get(['id', 'type', 'number', 'issue_date', 'currency', 'total', 'payment_terms_id', 'class_id', 'location_id', 'contact_id']);

        $of = $documents->count();
        $largest = $documents->mapWithKeys(fn (Document $d): array => [(string) $d->getKey() => $this->largestLine($d->lines)]);

        $saved = $contact->default_expense_account_id ? (string) $contact->default_expense_account_id : null;
        $account = $learnAccount && $saved === null
            ? $this->agreed($documents->map(function (Document $d) use ($largest): ?string {
                $line = $largest[(string) $d->getKey()];

                return $line !== null && $line->item_id === null ? (string) $line->account_id : null;
            }), $of)
            : null;
        // No tax on a line is a choice too, and is said as such.
        $tax = $this->agreed($documents->map(function (Document $d) use ($largest): ?string {
            $line = $largest[(string) $d->getKey()];

            return $line === null ? null : ($line->tax_rate_id === null ? 'none' : (string) $line->tax_rate_id);
        }), $of);
        $terms = $this->agreed($documents->map(fn (Document $d): ?string => $d->payment_terms_id ? (string) $d->payment_terms_id : null), $of);
        $class = $this->agreed($documents->map(fn (Document $d): ?string => $d->class_id ? (string) $d->class_id : null), $of);
        $location = $this->agreed($documents->map(fn (Document $d): ?string => $d->location_id ? (string) $d->location_id : null), $of);
        // The usual terms are already the contact's own: nothing to suggest.
        if ($terms !== null && (string) $contact->payment_terms_id === $terms['id']) {
            $terms = null;
        }

        $names = $this->names(
            array_filter([$account['id'] ?? null, $saved]),
            array_filter([($tax['id'] ?? 'none') === 'none' ? null : $tax['id']]),
            array_filter([$terms['id'] ?? null]),
            array_filter([$class['id'] ?? null, $location['id'] ?? null]),
        );
        $last = $documents->first();

        $out = [
            'contact' => ['id' => (string) $contact->getKey(), 'name' => $contact->name],
            'documents' => $of,
            'saved' => ['account' => $saved !== null && isset($names['accounts'][$saved]) ? ['id' => $saved, ...$names['accounts'][$saved]] : null],
            'account' => $account !== null && isset($names['accounts'][$account['id']]) ? [...$account, ...$names['accounts'][$account['id']]] : null,
            'tax' => $tax === null ? null : ($tax['id'] === 'none' ? [...$tax, 'id' => null, 'name' => 'No tax']
                : (isset($names['taxes'][$tax['id']]) ? [...$tax, ...$names['taxes'][$tax['id']]] : null)),
            'terms' => $terms !== null && isset($names['terms'][$terms['id']]) ? [...$terms, ...$names['terms'][$terms['id']]] : null,
            'class' => $class !== null && isset($names['dimensions'][$class['id']]) ? [...$class, ...$names['dimensions'][$class['id']]] : null,
            'location' => $location !== null && isset($names['dimensions'][$location['id']]) ? [...$location, ...$names['dimensions'][$location['id']]] : null,
            'amounts' => $this->amounts($documents),
            'last' => $last === null ? null : [
                'id' => (string) $last->getKey(), 'type' => $last->type, 'number' => $last->number,
                'date' => $last->issue_date?->format('Y-m-d'), 'currency' => $last->currency, 'total' => (string) $last->total,
                'lines' => $last->lines->map(fn (DocumentLine $l): array => [
                    'item_id' => $l->item_id === null ? null : (string) $l->item_id,
                    'unit_id' => $l->unit_id === null ? null : (string) $l->unit_id,
                    'description' => (string) $l->description,
                    'quantity' => (string) $l->quantity,
                    'unit_price' => (string) $l->unit_price,
                    'account_id' => (string) $l->account_id,
                    'tax_rate_id' => $l->tax_rate_id === null ? null : (string) $l->tax_rate_id,
                ])->values()->all(),
            ],
        ];
        foreach ($hidden as $part) {
            if (in_array($part, self::PARTS, true)) {
                $out[$part] = null;
            }
        }

        return $out;
    }

    /** The line that decides a document's account and tax: the largest by its amount before tax, the first of equals. */
    private function largestLine(Collection $lines): ?DocumentLine
    {
        $best = null;
        foreach ($lines as $line) {
            $size = ltrim((string) $line->line_subtotal, '-');
            if ($best === null || bccomp($size, ltrim((string) $best->line_subtotal, '-'), 2) > 0) {
                $best = $line;
            }
        }

        return $best;
    }

    /**
     * The value most documents agree on, when more than half of them do and at least AT_LEAST: how many used it, and
     * of how many documents read.
     *
     * @param Collection<int, ?string> $votes
     * @return array{id: string, uses: int, of: int}|null
     */
    private function agreed(Collection $votes, int $of): ?array
    {
        $counts = $votes->filter(fn (?string $v): bool => $v !== null)->countBy();
        if ($counts->isEmpty()) {
            return null;
        }
        // Most uses first; of equals, the one the most recent document used.
        $order = $votes->filter()->unique()->values()->flip();
        $top = $counts->keys()->sortBy(fn ($v) => [-$counts[$v], $order[$v]])->first();
        $uses = (int) $counts[$top];

        return $uses >= self::AT_LEAST && $uses * 2 > $of ? ['id' => (string) $top, 'uses' => $uses, 'of' => $of] : null;
    }

    /**
     * The size of the contact's documents, in the currency most of them are in: the smallest, the largest and the
     * middle one. Only when at least AT_LEAST documents are in that currency.
     *
     * @param Collection<int, Document> $documents
     * @return array{currency: string, low: string, typical: string, high: string, of: int}|null
     */
    private function amounts(Collection $documents): ?array
    {
        $currency = $documents->countBy('currency')->sortDesc()->keys()->first();
        $totals = $documents->where('currency', $currency)->map(fn (Document $d): string => (string) $d->total)
            ->sort(fn (string $a, string $b): int => bccomp($a, $b, 2))->values();
        if ($totals->count() < self::AT_LEAST) {
            return null;
        }

        return ['currency' => (string) $currency, 'low' => $totals->first(), 'typical' => $totals[intdiv($totals->count() - 1, 2)],
            'high' => $totals->last(), 'of' => $totals->count()];
    }

    /**
     * Names for the ids found, read within the company.
     *
     * @param array<int, string> $accounts
     * @param array<int, string> $taxes
     * @param array<int, string> $terms
     * @param array<int, string> $dimensions
     * @return array{accounts: array<string, array{code: string, name: string}>, taxes: array<string, array{name: string}>, terms: array<string, array{name: string}>, dimensions: array<string, array{name: string}>}
     */
    private function names(array $accounts, array $taxes, array $terms, array $dimensions): array
    {
        $read = fn (string $table, array $ids, array $columns) => $ids === [] ? collect()
            : DB::table($table)->whereIn('id', array_values($ids))->get(['id', ...$columns])->keyBy(fn ($r) => (string) $r->id);

        return [
            'accounts' => $read('accounts', $accounts, ['code', 'name'])->map(fn ($r) => ['code' => (string) $r->code, 'name' => (string) $r->name])->all(),
            'taxes' => $read('tax_rates', $taxes, ['name'])->map(fn ($r) => ['name' => (string) $r->name])->all(),
            'terms' => $read('payment_terms', $terms, ['name'])->map(fn ($r) => ['name' => (string) $r->name])->all(),
            'dimensions' => $read('dimensions', $dimensions, ['name'])->map(fn ($r) => ['name' => (string) $r->name])->all(),
        ];
    }
}
