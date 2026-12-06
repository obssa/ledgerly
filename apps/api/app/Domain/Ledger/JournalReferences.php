<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Manual journal numbers (130): the number a journal is given (JV-1809-001), unique among the company's standing manual
 * journals, letters compared without case. Every new manual journal has one: typed (the form suggests the next), or the
 * next one given here when a journal is made without (a recurring journal, a reclassification, an older client). The
 * database refuses a number another standing journal already has; posting with the next number tries the one after
 * when another journal took it in the meantime.
 */
final class JournalReferences
{
    /** The standing manual journal that already has this number (another than $except), or null. */
    public static function taken(string $companyId, string $reference, ?string $except = null): ?object
    {
        return DB::table('journal_entries')->where(['company_id' => $companyId, 'source_type' => 'manual', 'status' => 'posted'])
            ->where(DB::raw('lower(reference)'), mb_strtolower($reference))   // a fixed expression; the number is a bound value
            ->when($except !== null, fn ($q) => $q->where('id', '!=', $except))
            ->first(['id', 'number', 'entry_date', 'reference']);
    }

    /**
     * The number for a new journal: the one after the latest journal's number ("JE-0041" → "JE-0042", "7" → "8"), or 1
     * for the first; never one already used.
     */
    public static function next(string $companyId): string
    {
        $last = DB::table('journal_entries')->where(['company_id' => $companyId, 'source_type' => 'manual'])->whereNotNull('reference')
            ->orderByDesc('number')->value('reference');

        return ($last !== null ? self::following($companyId, (string) $last) : null)
            ?? (self::taken($companyId, '1') === null ? '1' : (string) (DB::table('journal_entries')->where('company_id', $companyId)->max('number') + 1));
    }

    /** The first free number counting on from $reference's last digits, keeping its prefix and width; null without digits. */
    public static function following(string $companyId, string $reference): ?string
    {
        if (! preg_match('/^(.*?)(\d+)(\D*)$/', $reference, $m)) {
            return null;
        }
        [$prefix, $digits, $suffix] = [$m[1], $m[2], $m[3]];
        $n = (int) $digits;
        for ($i = 1; $i <= 50; $i++) {
            $candidate = $prefix . str_pad((string) ($n + $i), strlen($digits), '0', STR_PAD_LEFT) . $suffix;
            if (mb_strlen($candidate) <= 40 && self::taken($companyId, $candidate) === null) {
                return $candidate;
            }
        }

        return null;
    }

    /** Whether the database refused a journal because another standing journal has its number (130). */
    public static function isTaken(QueryException $e): bool
    {
        return $e->getCode() === '23505' && str_contains($e->getMessage(), 'Journal no.');
    }

    /**
     * Post a journal with the next free number: $post receives the number. Each try is its own savepoint, so a number
     * taken in the meantime by another journal is followed by the next one, a few times at most.
     *
     * @template T
     * @param  callable(string): T  $post
     * @return T
     */
    public static function postWithNext(string $companyId, callable $post): mixed
    {
        for ($try = 1; ; $try++) {
            $reference = self::next($companyId);
            try {
                return DB::transaction(fn () => $post($reference));
            } catch (QueryException $e) {
                if ($try >= 5 || ! self::isTaken($e)) {
                    throw $e;
                }
            }
        }
    }
}
