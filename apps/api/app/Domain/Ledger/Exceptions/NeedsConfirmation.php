<?php

declare(strict_types=1);

namespace App\Domain\Ledger\Exceptions;

use DomainException;

/**
 * The change touches something the person has not confirmed yet (schema 150): a completed reconciliation, a matched
 * statement line, closed books. Nothing was changed. Rendered as HTTP 409 with the warnings (bootstrap/app.php); the
 * client shows them and sends the same request again with `acknowledge` naming each kind.
 *
 * Not a LedgerException on purpose: that is a refusal (422), and code that catches a refusal must not swallow a
 * question.
 */
final class NeedsConfirmation extends DomainException
{
    /** @param  list<array<string, mixed>>  $warnings  as PostingService::editWarnings() gives them */
    public function __construct(public readonly array $warnings)
    {
        parent::__construct(self::say($warnings));
    }

    /** @param  list<array<string, mixed>>  $warnings */
    private static function say(array $warnings): string
    {
        $facts = [];
        foreach ($warnings as $w) {
            $account = trim(($w['account_code'] ?? '') . ' ' . ($w['account_name'] ?? ''));
            $facts[] = match ($w['kind'] ?? '') {
                'reconciled' => "{$account} is reconciled through " . ($w['statement_date'] ?? ''),
                'matched' => "a bank statement line of {$account} is matched to it",
                'closed_period' => 'the books are closed through ' . ($w['closed_until'] ?? ''),
                default => 'it is protected',
            };
        }

        return 'Confirm this change first: ' . implode('; ', array_values(array_unique($facts))) . '.';
    }
}
