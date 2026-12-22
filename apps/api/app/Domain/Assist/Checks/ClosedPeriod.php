<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** A date on or before the day the company's books are closed up to: nothing dated then can be posted. */
final class ClosedPeriod implements Check
{
    public function key(): string
    {
        return 'closed_period';
    }

    public function run(CheckInput $in): array
    {
        $until = $in->company->books_closed_until?->format('Y-m-d');
        if ($until === null || $in->date > $until) {
            return [];
        }
        $draftable = in_array($in->form, ['invoice', 'bill', 'expense', 'sales_receipt'], true);

        return [[
            'message' => 'The books are closed up to ' . $until . ', so this cannot be posted on this date.' . ($draftable ? ' It can be kept as a draft.' : ''),
            'reason' => 'An owner or admin closed the books up to that date (Settings › Accounting).',
        ]];
    }
}
