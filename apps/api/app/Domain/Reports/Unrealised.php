<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use Illuminate\Support\Facades\DB;

/**
 * What a revaluation of foreign balances holds on a control account for each customer or supplier at a date: the
 * revaluation's entries and their reversals (fx_revaluations names both), so the unrealised exchange difference of a
 * month end. It is in the ledger but in no open item (those keep their own documents' rates), so the aged reports and
 * the payables and receivables check name it apart instead of leaving it unexplained. Bound values only; the company is
 * on every table.
 */
final class Unrealised
{
    /** @return array<string, string> debit less credit, by contact id; contacts with none are left out */
    public static function byContact(string $companyId, string $accountId, string $asOf): array
    {
        $entries = DB::table('fx_revaluations')->where('company_id', $companyId)->select('journal_entry_id')
            ->union(DB::table('fx_revaluations')->where('company_id', $companyId)->whereNotNull('reversal_entry_id')->select('reversal_entry_id'));

        return DB::table('journal_lines')->where(['company_id' => $companyId, 'account_id' => $accountId])->whereNotNull('contact_id')
            ->where('entry_date', '<=', $asOf)->whereIn('journal_entry_id', $entries)
            ->groupBy('contact_id')->select('contact_id')->selectRaw('sum(debit - credit)::text AS balance')
            ->pluck('balance', 'contact_id')->map(fn ($b) => (string) $b)
            ->reject(fn (string $b) => preg_match('/^-?0+(\.0+)?$/', $b) === 1)->all();
    }
}
