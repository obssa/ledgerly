<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** A date more than DAYS before the company's today. */
final class OldDate implements Check
{
    public const DAYS = 90;

    public function key(): string
    {
        return 'old_date';
    }

    public function run(CheckInput $in): array
    {
        $today = new \DateTimeImmutable($in->today());
        if ($in->date >= $today->modify('-' . self::DAYS . ' days')->format('Y-m-d')) {
            return [];
        }
        $days = (int) $today->diff(new \DateTimeImmutable($in->date))->days;

        return [[
            'message' => "The date is {$days} days ago. Check the year and the month.",
            'reason' => 'It goes into the period of that date, which may already be reported or reconciled.',
        ]];
    }
}
