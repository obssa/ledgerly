<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use Illuminate\Support\Facades\DB;

/**
 * The dates settlements count from (schema 139). A payment allocation or credit application is dated the later of the
 * dates it joins (the payment's or credit's own, the document's) and, applied later, the day it is applied; the
 * database refuses one dated earlier. A settlement removed (a payment reversed, a supplier credit voided) is logged on
 * the reversal's date, which the database reads from the transaction-local setting ledgerly.removed_on.
 */
final class ApplicationDates
{
    /** The latest of the dates given (Y-m-d strings compare as dates). */
    public static function latest(?string ...$dates): string
    {
        $dates = array_values(array_filter($dates, fn (?string $d) => $d !== null && $d !== ''));

        return max(array_map(fn (string $d) => substr($d, 0, 10), $dates));
    }

    /**
     * Runs $fn with the day settlements removed in it are logged on, then clears the setting. A bound value, never SQL.
     *
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    public static function removedOn(string $date, callable $fn): mixed
    {
        DB::select("SELECT set_config('ledgerly.removed_on', ?, true)", [substr($date, 0, 10)]);
        try {
            return $fn();
        } finally {
            try {
                DB::select("SELECT set_config('ledgerly.removed_on', '', true)");
            } catch (\Throwable) {
                // The transaction already failed and is rolled back, the setting with it: the first error is the one to see.
            }
        }
    }
}
