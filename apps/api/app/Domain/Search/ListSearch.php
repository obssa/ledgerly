<?php

declare(strict_types=1);

namespace App\Domain\Search;

use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder;

/**
 * The search box of a list (step 13): what was typed, looked for in the list's own columns, capitals or not, anywhere
 * in them. Every list that has a search box narrows through apply(): invoices, quotes, sales orders, credit notes, cash
 * sales, payments received and made, expenses, purchase orders, supplier credits, bills, journal entries, deposits and
 * transfers.
 *
 * The columns and relations are named by the controller, never by the request. What was typed is a bound value with
 * LIKE's own characters (% _ \) escaped, so it is only ever text: "100%" finds "100%", never everything (CLAUDE.md rule 1).
 * A related row is read through its Eloquent relation, which keeps its company scope.
 */
final class ListSearch
{
    /** What a list's search box sent, trimmed: '' when nothing was typed. */
    public static function text(mixed $typed): string
    {
        return is_string($typed) ? trim($typed) : '';
    }

    /** The text as a LIKE pattern that matches only itself: the whole of it, capitals or not with ilike. */
    public static function literal(string $text): string
    {
        return addcslashes($text, '%_\\');
    }

    /** The text as a LIKE pattern that matches it anywhere. */
    public static function anywhere(string $text): string
    {
        return '%' . self::literal($text) . '%';
    }

    /**
     * The rows where the text is in one of $columns (any case), in a column of a related row (an Eloquent relation of
     * the list's model, "contact" or "allocations.document"), or where a column is exactly a value worked out from it
     * (a deposit's or a transfer's number, numbered()). Nothing typed: the query as it was.
     *
     * @template T of Builder|EloquentBuilder
     * @param  T  $query
     * @param  list<string>  $columns  fixed columns of the list's own query: "number", "d.memo"
     * @param  array<string, list<string>>  $related  on an Eloquent query only: relation => its fixed columns
     * @param  array<string, int|string>  $exact  fixed column => the value it must equal
     * @return T
     */
    public static function apply(Builder|EloquentBuilder $query, string $text, array $columns, array $related = [], array $exact = []): Builder|EloquentBuilder
    {
        if ($text === '') {
            return $query;
        }
        $like = self::anywhere($text);

        return $query->where(function ($w) use ($like, $columns, $related, $exact): void {
            foreach ($exact as $column => $value) {
                $w->orWhere($column, $value);
            }
            foreach ($columns as $column) {
                $w->orWhere($column, 'ilike', $like);
            }
            foreach ($related as $relation => $relatedColumns) {
                $w->orWhereHas($relation, function (EloquentBuilder $r) use ($like, $relatedColumns): void {
                    // Qualified with the related table's own name (or its alias, for a document's original document).
                    $qualified = array_map(fn (string $column): string => $r->qualifyColumn($column), $relatedColumns);
                    $r->where(function ($any) use ($like, $qualified): void {
                        foreach ($qualified as $column) {
                            $any->orWhere($column, 'ilike', $like);
                        }
                    });
                });
            }
        });
    }

    /**
     * A record numbered 1, 2, 3 … and shown with a prefix (DEP-12, TRF-12): the number typed, with its prefix or
     * without, capitals or not, leading zeros or not ("DEP-12", "dep-0012", "12" are all 12). Null when what was typed
     * is not such a number, or has more figures than a number of ours can.
     */
    public static function numbered(string $text, string $prefix): ?int
    {
        $digits = stripos($text, $prefix) === 0 ? substr($text, strlen($prefix)) : $text;

        return $digits !== '' && strlen($digits) <= 9 && ctype_digit($digits) ? (int) $digits : null;
    }
}
