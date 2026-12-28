<?php

declare(strict_types=1);

namespace App\Domain\Ledger\Exceptions;

/**
 * The opening balances are locked (168): nothing on or before the conversion date is posted, changed or voided, by
 * anyone, and what only the opening balances enter is entered no more. Rendered as HTTP 422 with type OpeningLocked,
 * so the forms can say it plainly.
 */
final class OpeningLocked extends LedgerException
{
    /** Something dated on or before the conversion date. */
    public static function asAt(string $conversionDate, ?string $what = null): self
    {
        $date = self::day($conversionDate);

        return new self(($what !== null ? "{$what}: " : '')
            . "the opening balances are locked as at {$date}, so nothing on or before that date can be posted, changed or voided. Record the correction dated after it.");
    }

    /** Something only the opening balances enter; $instead says what to do now (":date" is the conversion date). */
    public static function finished(string $conversionDate, string $instead): self
    {
        $date = self::day($conversionDate);

        return new self("The opening balances were finished and locked as at {$date}. " . str_replace(':date', $date, $instead));
    }

    private static function day(string $date): string
    {
        return (new \DateTimeImmutable($date))->format('d/m/Y');
    }
}
