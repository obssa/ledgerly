<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Every account's balance in one company: debits less credits in the company's currency, and for an account kept in
 * another currency its balance in that currency too. The chart of accounts and the account pickers (step 9) read the
 * same sums, so the figure beside "Paid from" is the figure on the chart. Only fixed SQL; the company id is bound.
 */
final class AccountBalances
{
    /**
     * @param  Collection<int, \App\Domain\Ledger\Models\Account>  $accounts  the accounts to report on (the company's own)
     * @return array{balances: array<string, string>, foreign: array<string, string>, used: array<string, int>, foreign_ids: list<string>}
     */
    public static function of(string $companyId, Collection $accounts, string $baseCurrency): array
    {
        $balances = DB::table('account_balances')->where('company_id', $companyId)->groupBy('account_id')
            ->select('account_id')->selectRaw('sum(debit - credit)::numeric(20,2)::text AS balance')->pluck('balance', 'account_id')->all();
        $foreignIds = $accounts->filter(fn ($a) => $a->currency !== null && $a->currency !== $baseCurrency)->map->getKey()->values()->all();
        $foreign = $foreignIds === [] ? [] : DB::table('journal_lines')->where('company_id', $companyId)->whereIn('account_id', $foreignIds)
            ->groupBy('account_id')->select('account_id')->selectRaw('sum(amount_txn)::numeric(20,2)::text AS balance')->pluck('balance', 'account_id')->all();

        return ['balances' => $balances, 'foreign' => $foreign, 'used' => array_flip(array_keys($balances)), 'foreign_ids' => $foreignIds];
    }

    /** "1250.00" → "-1250.00" and back; zero stays "0.00". A decimal string from the sums above, never a float. */
    public static function negate(string $amount): string
    {
        if (str_starts_with($amount, '-')) {
            return substr($amount, 1);
        }

        return preg_match('/^0(\.0+)?$/', $amount) === 1 ? $amount : '-'.$amount;
    }
}
