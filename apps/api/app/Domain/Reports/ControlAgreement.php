<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\OpenItems;
use Illuminate\Support\Facades\DB;

/**
 * Do the aged reports and the customer and supplier lists agree with the trial balance? The control account's balance
 * at a date, every line on it counted as the trial balance counts them, next to what the report or the list adds up to.
 * A difference is explained on the payables and receivables check (ControlCheck). Bound values only.
 */
final class ControlAgreement
{
    /** The control account's balance at the date in its natural sign: the receivable as a debit, the payable as a credit. */
    public static function ledger(string $companyId, string $accountId, string $base, string $asOf, bool $payable): string
    {
        $balance = (string) DB::table('journal_lines')->where(['company_id' => $companyId, 'account_id' => $accountId])->where('entry_date', '<=', $asOf)
            ->selectRaw('coalesce(sum(debit - credit), 0)::text AS balance')->value('balance');
        $money = Money::of($balance, $base);

        return ($payable ? $money->negated() : $money)->toDecimalString();
    }

    /**
     * For a list of customers (receivable) or suppliers (payable): the ledger at today against every name's balance
     * there (their open items, archived names included), which is what the list shows one by one.
     *
     * @param  array<string, array<string, mixed>>  $balances  OpenItems::balances for every name (null ids)
     * @return array{as_of: string, ledger: string, balances: string, difference: string}
     */
    public static function forList(string $companyId, string $side, string $base, string $today, array $balances): array
    {
        $account = Account::query()->where(['company_id' => $companyId, 'system_key' => $side === 'payable' ? 'accounts_payable' : 'accounts_receivable'])->first();
        $ledger = Money::of($account === null ? '0' : self::ledger($companyId, (string) $account->getKey(), $base, $today, $side === 'payable'), $base);
        $listed = array_reduce($balances, fn (Money $s, array $b) => $s->plus(Money::of((string) $b['net'], $base)), Money::zero($base));

        return ['as_of' => $today, 'ledger' => $ledger->toDecimalString(), 'balances' => $listed->toDecimalString(), 'difference' => $ledger->minus($listed)->toDecimalString()];
    }

    /** @return array<string, array<string, mixed>> every name's open balance on the side at the date */
    public static function balances(string $companyId, string $side, string $base, string $asOf): array
    {
        return app(OpenItems::class)->balances($companyId, $side, $base, $asOf);
    }
}
