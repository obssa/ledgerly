<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\Exceptions\NeedsConfirmation;
use App\Domain\Ledger\Money;

/**
 * Money a payment leaves unallocated becomes the customer's credit (or the advance to a supplier), and their balance
 * shows it until it is used. Left over by accident it is a credit nobody meant, so a payment recorded on the payment
 * forms asks for it to be kept on purpose: the request names `unallocated` in `acknowledge` (the tick on the form).
 * Not confirmed, it answers NeedsConfirmation (409) and nothing is written.
 *
 * Asked by the payment routes only (PaymentReceivedController, PaymentMadeController, and the edit of a posted payment).
 * The code that records a payment on purpose without allocating it, an order's deposit, a post-dated cheque, is not
 * asked: it calls the actions directly.
 */
final class UnallocatedMoney
{
    public const KIND = 'unallocated';

    /**
     * What a payment being recorded leaves unallocated: the amount plus the tax withheld, less what it settles (its
     * documents and its amounts owed by journal), as compute() worked them out.
     *
     * @param  array{amount: Money, withholding: Money, currency: string, allocations: list<array{amount: Money}>, items: list<array{amount: Money}>}  $c
     */
    public static function left(array $c, ?Money $refunded = null): Money
    {
        $left = $c['amount']->plus($c['withholding']);
        foreach ([...$c['allocations'], ...$c['items']] as $a) {
            $left = $left->minus($a['amount']);
        }

        return $refunded === null ? $left : $left->minus($refunded);
    }

    /**
     * Refuses to go on while money is left unallocated that the person has not confirmed keeping. An edit (`$before`,
     * what the payment leaves unallocated as it stands) asks only when it leaves more than that: the credit was kept
     * on purpose once already.
     *
     * @param  list<string>  $acknowledge  the request's `acknowledge`
     *
     * @throws NeedsConfirmation
     */
    public static function confirm(Money $left, string $direction, string $contactName, array $acknowledge, ?Money $before = null): void
    {
        if ($left->isZero() || $left->isNegative() || in_array(self::KIND, $acknowledge, true)) {
            return;
        }
        if ($before !== null && ! $before->minus($left)->isNegative()) {
            return;
        }

        throw new NeedsConfirmation([[
            'kind' => self::KIND,
            'amount' => $left->toDecimalString(),
            'currency' => $left->currency,
            'contact_name' => $contactName,
            'as' => $direction === 'in' ? 'credit' : 'advance',
            'can_proceed' => true,
        ]]);
    }

    /** "ETB 2,000.00 is not allocated. Saved like this it becomes a credit for Abebe Trading" (no full stop). */
    public static function say(array $warning): string
    {
        $amount = ($warning['currency'] ?? '') . ' ' . self::grouped((string) ($warning['amount'] ?? '0.00'));
        $who = (string) ($warning['contact_name'] ?? '');

        return ($warning['as'] ?? 'credit') === 'advance'
            ? "{$amount} is not allocated to a bill. Saved like this it becomes an advance to {$who}, and their balance shows it until it is used"
            : "{$amount} is not allocated to an invoice. Saved like this it becomes a credit for {$who}, and their balance shows it until it is used";
    }

    /** 2000.00 as 2,000.00: exact, on the decimal string. */
    private static function grouped(string $decimal): string
    {
        [$whole, $cents] = array_pad(explode('.', $decimal, 2), 2, '00');
        $sign = str_starts_with($whole, '-') ? '-' : '';
        $digits = ltrim($whole, '-');

        return $sign . (string) preg_replace('/\B(?=(\d{3})+(?!\d))/', ',', $digits) . '.' . $cents;
    }
}
