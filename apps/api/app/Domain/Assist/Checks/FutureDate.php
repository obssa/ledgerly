<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** A date after the company's today, on anything but a quote or an order, which can rightly be dated ahead. */
final class FutureDate implements Check
{
    public function key(): string
    {
        return 'future_date';
    }

    public function run(CheckInput $in): array
    {
        if (in_array($in->form, ['quote', 'sales_order', 'purchase_order'], true) || $in->date <= $in->today()) {
            return [];
        }
        $days = (int) (new \DateTimeImmutable($in->today()))->diff(new \DateTimeImmutable($in->date))->days;

        return [[
            'message' => 'The date is in the future: ' . ($days === 1 ? 'tomorrow' : "{$days} days from today") . '. Check the year and the month.',
            'reason' => 'It is counted in the books on that date, not today.',
        ]];
    }
}
