<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** A manual journal line straight on a bank, cash or wallet account. */
final class JournalBank implements Check
{
    public function key(): string
    {
        return 'journal_bank';
    }

    public function run(CheckInput $in): array
    {
        if ($in->form !== 'journal') {
            return [];
        }

        return $in->lines()->filter(fn (array $l): bool => $l['account'] !== null && in_array($l['account']->subtype, ['bank', 'cash', 'mobile_money'], true))
            ->unique(fn (array $l) => $l['account']->getKey())->map(fn (array $l): array => [
                'message' => "{$l['account']->code} {$l['account']->name} is a money account. Money in or out is usually a payment, an expense, a transfer or a deposit.",
                'reason' => 'Those are matched to the bank statement and show who it was with; a journal is not.',
            ])->values()->all();
    }
}
