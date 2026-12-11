<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use InvalidArgumentException;

/**
 * The person was told what an edit, a void or a reversal touches and went ahead (schema 150): which kinds of warning
 * they confirmed, why, and who they are. PostingService::replace() and reverse() take one; it is written to
 * edit_overrides before anything it allows, and what it does not name is refused as if there were none.
 *
 * Made by EditGuard from the request's `acknowledge` list, once every warning that applies is in it. With no kinds it
 * acknowledges nothing (there was nothing to warn about) and is the same as none.
 */
final readonly class Acknowledged
{
    public const RECONCILED = 'reconciled';       // ticked in a completed reconciliation, or dated inside a reconciled period

    public const MATCHED = 'matched';             // a bank statement line is explained by the entry

    public const CLOSED_PERIOD = 'closed_period'; // dated on or before books_closed_until (the callers reopen and close again)

    public const CLOSED_YEAR = 'closed_year';     // inside a closed fiscal year (a later step re-posts the closing entry)

    /** The kinds the database knows (edit_overrides.kinds), in the order they are stored. */
    public const KINDS = [self::RECONCILED, self::MATCHED, self::CLOSED_PERIOD, self::CLOSED_YEAR];

    /** When the person confirmed in the warning and typed no reason of their own. */
    public const DEFAULT_REASON = 'Confirmed after the warning';

    /** @var list<string> */
    public array $kinds;

    public string $reason;

    /** @param  list<string>  $kinds */
    public function __construct(array $kinds, string $reason, public string $userId)
    {
        $unknown = array_diff($kinds, self::KINDS);
        if ($unknown !== []) {
            throw new InvalidArgumentException('Unknown kind of acknowledgement: ' . implode(', ', array_map('strval', $unknown)));
        }
        $reason = trim($reason);
        if ($kinds !== [] && (mb_strlen($reason) < 3 || mb_strlen($reason) > 500)) {
            throw new InvalidArgumentException('An acknowledgement carries a reason of 3 to 500 characters.');
        }
        $this->kinds = array_values(array_intersect(self::KINDS, $kinds));
        $this->reason = $reason;
    }

    public function covers(string $kind): bool
    {
        return in_array($kind, $this->kinds, true);
    }

    /** The kinds as edit_overrides stores them (text[]): only the constants above, so nothing here is quoted. */
    public function kindsLiteral(): string
    {
        return '{' . implode(',', $this->kinds) . '}';
    }
}
