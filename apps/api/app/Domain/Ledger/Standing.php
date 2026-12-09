<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The entries that stand (schema 142). An edit leaves the old entry and the entry that cancels it in the books, both
 * with status 'replaced', and the corrected entry in their place under the same number. Everything that LISTS entries
 * or lines shows only the entries that stand: only() is that one condition. Everything that ADDS UP needs nothing: the
 * old entry and its mirror come to nothing on one date for every account, name and dimension (the database checks it),
 * so a total with them is the total without them.
 *
 * A reversed entry and its reversal stand: someone reversed or voided, and that is meant to be seen.
 *
 * Every lookup is the query builder with bound values, within the company.
 */
final class Standing
{
    /** The status an edit leaves on the entry it replaced and on the entry that cancels it. */
    public const REPLACED = 'replaced';

    /** The aliases journal_entries goes by in the queries that list it. Fixed: an alias is never taken from a request. */
    private const ALIASES = ['e', 'je', 'j', 'v', 'journal_entries'];

    /** An edit chain is a handful of versions; this stops a walk that would never end. */
    private const MAX_STEPS = 500;

    /**
     * Leaves the entries an edit replaced (and the entries that cancel them) out of a query that reads journal_entries
     * under $alias.
     *
     * @template T of Builder|EloquentBuilder
     * @param  T  $query
     * @return T
     */
    public static function only(Builder|EloquentBuilder $query, string $alias = 'e'): Builder|EloquentBuilder
    {
        if (! in_array($alias, self::ALIASES, true)) {
            throw new InvalidArgumentException("Unknown alias for journal_entries: {$alias}");
        }

        return $query->where("{$alias}.status", '<>', self::REPLACED);
    }

    /**
     * The entry that stands for $entryId today: itself when it was never edited since, else the last entry written in
     * its place (for an entry that cancels an edited one: what stands in place of that one).
     *
     * @return ?array{id: string, number: int} null when the entry is not the company's
     */
    public static function of(string $companyId, string $entryId): ?array
    {
        $row = DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $entryId])->first(['id', 'number', 'status', 'source_type', 'source_id']);
        if ($row === null) {
            return null;
        }
        if ($row->status === self::REPLACED && $row->source_type === 'reversal' && $row->source_id !== null) {
            $row = DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $row->source_id])->first(['id', 'number', 'status']) ?? $row;
        }
        for ($i = 0; $i < self::MAX_STEPS && $row->status === self::REPLACED; $i++) {
            $next = DB::table('journal_entries')->where(['company_id' => $companyId, 'replaces_id' => $row->id])->first(['id', 'number', 'status']);
            if ($next === null) {
                break;
            }
            $row = $next;
        }

        return ['id' => (string) $row->id, 'number' => (int) $row->number];
    }

    /**
     * Every version of the entry, first to last (the entries that cancel them left out): what its attachments, tags
     * and history are kept against. An entry never edited is its own chain.
     *
     * @return list<string>
     */
    public static function chain(string $companyId, string $entryId): array
    {
        $row = DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $entryId])->first(['id', 'status', 'source_type', 'source_id', 'replaces_id']);
        if ($row === null) {
            return [];
        }
        if ($row->status === self::REPLACED && $row->source_type === 'reversal' && $row->source_id !== null) {
            $row = DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $row->source_id])->first(['id', 'replaces_id']) ?? $row;
        }
        $ids = [(string) $row->id];
        // Back to the first version.
        for ($i = 0, $at = $row->replaces_id; $i < self::MAX_STEPS && $at !== null && ! in_array((string) $at, $ids, true); $i++) {
            array_unshift($ids, (string) $at);
            $at = DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $at])->value('replaces_id');
        }
        // Forward to the one that stands.
        for ($i = 0, $at = (string) $row->id; $i < self::MAX_STEPS; $i++) {
            $next = DB::table('journal_entries')->where(['company_id' => $companyId, 'replaces_id' => $at])->value('id');
            if ($next === null || in_array((string) $next, $ids, true)) {
                break;
            }
            $ids[] = $at = (string) $next;
        }

        return $ids;
    }
}
