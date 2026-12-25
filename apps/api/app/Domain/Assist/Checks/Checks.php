<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/**
 * The checks made before a form is saved (step 6 of the assistant), in the order their findings are shown. Each can be
 * switched off for the company (assistant.checks_off). They read only and never stop a save.
 */
final class Checks
{
    /** Each check's name and what it looks for, in the words Settings shows. */
    public const LABELS = [
        'duplicate' => 'Possibly entered twice: the same bill no., or the same total within three days',
        'closed_period' => 'Dated in a period whose books are closed',
        'future_date' => 'Dated in the future',
        'old_date' => 'Dated more than 90 days ago',
        'unusual_amount' => "Far from what the customer's or supplier's documents usually come to",
        'new_account' => 'An account never used for this supplier before',
        'unusual_tax' => 'A tax other than the one their documents always had',
        'vat_without_tin' => 'VAT claimed from a supplier with no tax number',
        'rate_off' => "An exchange rate more than 5% from the day's rate",
        'credit_limit' => 'Over the customer\'s credit limit',
        'journal_bank' => 'A journal straight to a bank, cash or wallet account',
        'journal_party' => 'A journal that changes what a customer or supplier owes',
        'settlement_line' => 'A bill or expense line on a liability, equity or income account, and more billed than was accrued',
    ];

    /** @var list<Check> */
    private array $checks;

    public function __construct(
        LikelyDuplicate $duplicate, ClosedPeriod $closed, FutureDate $future, OldDate $old, UnusualAmount $amount, NewAccount $account,
        UnusualTax $tax, VatWithoutTin $vat, RateOff $rate, CreditLimit $credit, JournalBank $bank, JournalParty $party,
        SettlementLine $settlement,
    ) {
        $this->checks = [$duplicate, $closed, $future, $old, $amount, $account, $tax, $vat, $rate, $credit, $bank, $party, $settlement];
    }

    /**
     * @param list<string> $off the checks the company switched off
     * @return list<array{check: string, message: string, reason: string}>
     */
    public function run(CheckInput $in, array $off): array
    {
        $found = [];
        foreach ($this->checks as $check) {
            if (in_array($check->key(), $off, true)) {
                continue;
            }
            foreach ($check->run($in) as $f) {
                $found[] = ['check' => $check->key(), ...$f];
            }
        }

        return $found;
    }
}
