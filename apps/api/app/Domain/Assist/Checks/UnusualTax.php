<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Assist\Suggestions;

/**
 * A tax on the form other than the one every one of this contact's recent posted documents had (at least three of
 * them, all agreeing; each counted by its largest line).
 */
final class UnusualTax implements Check
{
    public const AT_LEAST = 3;

    public function __construct(private readonly Suggestions $suggestions)
    {
    }

    public function key(): string
    {
        return 'unusual_tax';
    }

    public function run(CheckInput $in): array
    {
        if (! $in->isDocument() || $in->contact === null || $in->lines === []) {
            return [];
        }
        $tax = $this->suggestions->for($in->contact, $in->seen, false)['tax'];
        if ($tax === null || $tax['uses'] < self::AT_LEAST || $tax['uses'] !== $tax['of']) {
            return [];
        }
        $other = $in->lines()->first(fn (array $l): bool => ($l['tax'] === null ? null : (string) $l['tax']->id) !== $tax['id']);
        if ($other === null) {
            return [];
        }
        $usual = $tax['id'] === null ? 'no tax' : $tax['name'];
        $here = $other['tax'] === null ? 'no tax' : (string) $other['tax']->name;

        return [[
            'message' => "A line has {$here}; {$in->contact->name}'s {$in->documents()} have had {$usual}. Check the tax.",
            'reason' => "All of their last {$tax['of']} posted {$in->documents()} had {$usual}.",
        ]];
    }
}
