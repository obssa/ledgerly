<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Exceptions\OpeningLocked;
use Illuminate\Support\Facades\DB;

/**
 * Whether a company's opening balances are locked (168), and the rules that follow: nothing dated on or before the
 * conversion date is posted, changed or voided once they are, and what only the opening balances enter (the balances,
 * open invoices and bills, opening credits and opening stock) is entered no more. The database refuses the same; this
 * says it first, in words a person can act on.
 */
final class OpeningLock
{
    /** The conversion date (Y-m-d) of a company whose opening balances are locked; null while they are open. */
    public static function until(string $companyId): ?string
    {
        $row = DB::table('companies')->where('id', $companyId)->first(['conversion_date', 'opening_locked_at']);
        if ($row === null || $row->opening_locked_at === null || $row->conversion_date === null) {
            return null;
        }

        return substr((string) $row->conversion_date, 0, 10);
    }

    /** Refused when the opening balances are locked and the date is on or before the conversion date. */
    public static function assertAfter(string $companyId, string $date, ?string $what = null): void
    {
        $until = self::until($companyId);
        if ($until !== null && substr($date, 0, 10) <= $until) {
            throw OpeningLocked::asAt($until, $what);
        }
    }

    /**
     * Refused whenever the opening balances are locked: for what only the opening balances enter. $instead says what
     * to do now; ":date" in it is the conversion date.
     */
    public static function assertOpen(string $companyId, string $instead = 'Record the correction dated after :date.'): void
    {
        $until = self::until($companyId);
        if ($until !== null) {
            throw OpeningLocked::finished($until, $instead);
        }
    }
}
