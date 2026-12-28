<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use App\Domain\Tenancy\Models\Company;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Which money account a payment may go through: one in the payment's own currency, or one in
 * the company's (a dollar invoice paid into a birr bank account, a dollar bill paid from it), never a third currency
 * (107). Through the company's currency, what the account moved for the whole payment (before the bank's fee) is in
 * that currency, and the payment's rate is that amount over the payment's (the rate the bank gave).
 */
final class PaymentAccount
{
    /**
     * What a payment in $currency through $account moved in the company's currency, and the rate it is booked at. Every
     * payment works this out the same way: received, made, refunded, confirmed from a plan or paid in a run.
     *
     * - In the account's own currency nothing is moved apart (null), and the rate is the one typed, else the day's.
     * - Through the company's currency, what the bank moved is the truth: given, the rate is it over the amount; not
     *   given, it is worked out from the rate typed, amount × rate rounded as the ledger rounds. With neither, it is
     *   asked for: a rate is never picked unseen for money that went through a bank.
     *
     * @return array{moved: ?Money, rate: string}
     */
    public static function through(ExchangeRates $rates, Account $account, Company $company, string $currency, Money $amount, string $date, mixed $accountAmount, mixed $fxRate, string $field = 'account_id'): array
    {
        // A number sent as a JSON number is read as its digits.
        [$accountAmount, $fxRate] = array_map(fn (mixed $v) => is_int($v) ? (string) $v : $v, [$accountAmount, $fxRate]);
        $held = self::held($account, $company, $currency, $field);
        if ($held === $currency) {
            return ['moved' => null, 'rate' => $rates->forDocument($company, $currency, $date, is_string($fxRate) ? $fxRate : null)];
        }
        if (self::given($accountAmount, 2)) {
            $moved = Money::of($accountAmount, $held);

            return ['moved' => $moved, 'rate' => self::rate($moved, $amount)];
        }
        if (self::given($fxRate, 6) && ! $amount->isZero()) {
            // The currency must still be one the company works in; the rate typed is kept as it was typed.
            $rate = $rates->forDocument($company, $currency, $date, $fxRate);

            return ['moved' => $amount->convertTo($held, $rate)->roundToCurrency(), 'rate' => $rate];
        }

        throw ValidationException::withMessages(['account_amount' => ["Enter what {$account->name} moved for the {$currency} payment in {$held}, or the rate."]]);
    }

    /** The rate the bank gave: what the account moved over the payment's amount, to 6 decimals. */
    public static function rate(Money $moved, Money $amount): string
    {
        return (string) $moved->amount->dividedBy($amount->amount, 6, Rounding::halfUp());
    }

    /**
     * What a payment's page shows of its money in the company's currency: what it came to there, what the account moved
     * when it went through the company's currency, and the exchange gain (above zero) or loss (below) its own entry booked
     * against the documents' rates. Null for a payment in the company's currency. Read only, from the posted entry.
     *
     * @return array{base_currency: string, base_amount: string, account_amount: ?string, exchange_difference: string}|null
     */
    public static function inBase(object $payment, Company $company): ?array
    {
        if ($payment->currency === $company->base_currency) {
            return null;
        }
        $base = $payment->account_amount !== null
            ? Money::of((string) $payment->account_amount, $company->base_currency)
            : Money::of((string) $payment->amount, $payment->currency)->convertTo($company->base_currency, (string) $payment->fx_rate)->roundToCurrency();
        $difference = BigDecimal::zero();
        if ($payment->journal_entry_id !== null) {
            $lines = DB::table('journal_lines')
                ->where(['journal_entry_id' => $payment->journal_entry_id, 'account_id' => Account::system('fx_gain_loss')->getKey()])
                ->get(['debit', 'credit']);
            foreach ($lines as $line) {
                $difference = $difference->plus((string) $line->credit)->minus((string) $line->debit);
            }
        }

        return ['base_currency' => $company->base_currency, 'base_amount' => (string) $base->amount->toScale(2, Rounding::halfUp()),
            'account_amount' => $payment->account_amount === null ? null : (string) $payment->account_amount,
            'exchange_difference' => (string) $difference->toScale(2, Rounding::halfUp())];
    }

    /** The account's currency, when a payment in $currency may go through it (its own or the company's). */
    private static function held(Account $account, Company $company, string $currency, string $field): string
    {
        $held = $account->currency ?? $company->base_currency;
        if ($held !== $currency && $held !== $company->base_currency) {
            throw ValidationException::withMessages([$field => ["{$account->name} is kept in {$held}: a {$currency} payment goes through an account in {$currency} or in {$company->base_currency}."]]);
        }

        return $held;
    }

    /** A positive amount with at most $decimals decimals, as the request rules take it. */
    private static function given(mixed $value, int $decimals): bool
    {
        return is_string($value) && preg_match('/^\d{1,18}(\.\d{1,' . $decimals . '})?$/', $value) === 1 && ! BigDecimal::of($value)->isZero();
    }
}
