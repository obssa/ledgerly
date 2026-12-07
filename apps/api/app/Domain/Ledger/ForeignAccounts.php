<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Support\Facades\DB;

/**
 * Accounts kept in another currency (137). Only money-like accounts are: bank, wallet, cash, loan, deposit, and General
 * (no kind) asset and liability accounts. A fixed asset, contra asset, prepayment or stock is non-monetary: the
 * accounting standard keeps it at its cost in the company's currency on the day, so it never is. A line on an account
 * kept in another currency carries an amount in that currency, or none (a change in value only).
 */
final class ForeignAccounts
{
    /** The kinds an account kept in another currency may have; General (no kind) too. */
    public const KINDS = ['bank', 'mobile_money', 'cash', 'loan', 'deposit'];

    public static function mayBeForeign(?string $kind): bool
    {
        return $kind === null || in_array($kind, self::KINDS, true);
    }

    /** Why an account of this kind is not kept in another currency, in the words the chart uses. */
    public static function refusal(?string $kind, string $base): string
    {
        $what = ucfirst(SubAccounts::kindAccount($kind));

        return "{$what} is kept in {$base}: only bank, wallet, cash, loan, deposit and General accounts are kept in another currency. "
            . 'A fixed asset, a prepayment or stock is kept at what it cost in ' . $base . ' on the day.';
    }

    /**
     * An accounts query (or an exists rule's) narrowed to accounts kept in the company's currency.
     *
     * @template T of object
     * @param T $query
     * @return T
     */
    public static function inBase(object $query, string $base, string $column = 'currency'): object
    {
        return $query->where(fn ($q) => $q->whereNull($column)->orWhere($column, $base));
    }

    /**
     * The given accounts that are kept in another currency, id => [code, name, currency].
     *
     * @param list<string> $ids
     * @return array<string, object{code: string, name: string, currency: string}>
     */
    public static function among(string $companyId, string $base, array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        return DB::table('accounts')->where('company_id', $companyId)->whereIn('id', array_values(array_unique($ids)))
            ->whereNotNull('currency')->where('currency', '<>', $base)->get(['id', 'code', 'name', 'currency'])->keyBy('id')->all();
    }

    /**
     * A posting of value only in the company's currency (depreciation, a landed cost moved onto stock): a line on an
     * account kept in another currency carries no foreign amount, so the foreign balance is left as it is. Only an
     * account kept so before 137 can be one here: new ones are refused where they are chosen.
     */
    public static function valueOnly(JournalDraft $draft): JournalDraft
    {
        $foreign = self::among($draft->companyId, $draft->baseCurrency, array_map(fn (JournalLineDraft $l) => $l->accountId, $draft->lines()));
        if ($foreign === []) {
            return $draft;
        }

        return $draft->mapLines(fn (JournalLineDraft $l) => isset($foreign[$l->accountId]) ? $l->withoutForeignAmount() : $l);
    }
}
