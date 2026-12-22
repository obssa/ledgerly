<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Assist\Suggestions;

/**
 * A total far from what this customer's or supplier's documents usually come to: more than three times their usual and
 * above their largest, or under a third of their usual and below their smallest. Only with at least three of their
 * posted documents in the same currency to go by.
 */
final class UnusualAmount implements Check
{
    public const AT_LEAST = 3;

    public function __construct(private readonly Suggestions $suggestions)
    {
    }

    public function key(): string
    {
        return 'unusual_amount';
    }

    public function run(CheckInput $in): array
    {
        if (! $in->isDocument() || $in->contact === null || $in->total === null || bccomp($in->total, '0', 2) <= 0) {
            return [];
        }
        $usual = $this->suggestions->for($in->contact, $in->seen, false)['amounts'];
        if ($usual === null || $usual['of'] < self::AT_LEAST || $usual['currency'] !== $in->currency) {
            return [];
        }
        $range = "usually {$usual['typical']} {$usual['currency']}, from {$usual['low']} to {$usual['high']}";
        $reason = "Counted from their {$usual['of']} posted {$in->documents()} of the last two years.";
        $name = $in->contact->name;
        if (bccomp($in->total, $usual['high'], 2) > 0 && bccomp($in->total, bcmul($usual['typical'], '3', 2), 2) > 0) {
            return [['message' => "{$in->total} {$in->currency} is much more than {$name}'s {$in->documents()} come to: {$range}. Check the amounts and the quantities.", 'reason' => $reason]];
        }
        if (bccomp($in->total, $usual['low'], 2) < 0 && bccomp(bcmul($in->total, '3', 2), $usual['typical'], 2) < 0) {
            return [['message' => "{$in->total} {$in->currency} is much less than {$name}'s {$in->documents()} come to: {$range}. Check nothing is missing.", 'reason' => $reason]];
        }

        return [];
    }
}
