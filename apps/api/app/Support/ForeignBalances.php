<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * What customers or suppliers owe, or are owed, in currencies other than the company's, in those currencies: the
 * open invoices (or bills) of each contact, by currency. The open balance in the company's currency (each document
 * at its own rate) stays the total; this says what it is in the currency the contact actually pays in, as
 * QuickBooks shows a foreign customer's balance in their currency beside the home-currency figure.
 */
final class ForeignBalances
{
    /**
     * @param  list<string>  $contactIds
     * @param  'invoice'|'bill'  $type
     * @return array<string, list<array{currency: string, amount: string}>>  by contact id; contacts with none are left out
     */
    public static function of(array $contactIds, string $type, string $baseCurrency): array
    {
        if ($contactIds === []) {
            return [];
        }
        $rows = DB::table('documents')
            ->whereIn('contact_id', $contactIds)->where('type', $type)->whereIn('status', ['posted', 'part_paid'])
            ->where('currency', '<>', $baseCurrency)
            ->groupBy('contact_id', 'currency')
            ->orderBy('currency')
            ->selectRaw('contact_id, currency, sum(amount_due)::numeric(20,2)::text as amount')
            ->get();
        $out = [];
        foreach ($rows as $r) {
            if ($r->amount === '0.00') {
                continue;
            }
            $out[(string) $r->contact_id][] = ['currency' => (string) $r->currency, 'amount' => (string) $r->amount];
        }

        return $out;
    }
}
