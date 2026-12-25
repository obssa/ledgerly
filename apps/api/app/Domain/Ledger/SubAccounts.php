<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Where a sub-account may sit and what kind it is (schema 133, 134, 135): under a main account with a kind it takes that
 * kind; under a General one its kind is free; nothing new goes under an account the code reads by its single id; a
 * branch never goes deeper than four levels. The database checks every rule again; this class answers first, in words.
 * Every account is read through the company-scoped model (CLAUDE.md rule 4).
 */
final class SubAccounts
{
    /**
     * System accounts that invoices, bills, tax returns, stock and the year end read by their single id, with what reads
     * them: a sub-account under one would be left out, so none goes there (135 holds the same list).
     */
    public const NO_SUB_ACCOUNTS = [
        'accounts_receivable' => 'invoices, customer payments and the ageing report',
        'accounts_payable' => 'bills, supplier payments and the ageing report',
        'inventory' => 'stock valuation and every stock movement',
        'grni' => 'goods received and the bills that follow them',
        'vat_payable' => 'the VAT return',
        'vat_receivable' => 'the VAT return',
        'withholding_payable' => 'the withholding tax return',
        'withholding_receivable' => 'the withholding tax return',
        'tot_payable' => 'the turnover tax return',
        'undeposited_funds' => 'payments waiting to be deposited',
        'retained_earnings' => 'the year-end close',
        'opening_balance_equity' => 'the opening balances',
        'currency_transit' => 'transfers between currencies',
        'retention_receivable' => 'retention held back on invoices',
    ];

    /** Bank, wallet and cash: 133 and 134 decide where they sit. */
    public const MONEY = ['bank', 'mobile_money', 'cash'];

    /** Kinds kept by their documents (invoices, bills, stock): never given to an account by a rule, never changed. */
    public const KEPT = ['receivable', 'payable', 'inventory'];

    /** What each kind does, in a line (the chart shows it under the Kind field). */
    public const NOTES = [
        'fixed_asset' => 'Equipment, vehicles and buildings: offered in the asset register and on bills, shown with fixed assets.',
        'contra_asset' => 'Reduces an asset, such as accumulated depreciation: shown against the assets it reduces.',
        'prepayment' => 'Paid before you receive it, such as rent in advance: offered on bills and expenses.',
        'deposit' => 'Money held for someone, or by someone for you, such as a rent deposit.',
        'tax_receivable' => 'Tax you can claim back: shown with taxes on the balance sheet.',
        'accrual' => 'A cost you owe but have not been billed for yet: when the bill comes, a line on this account clears it.',
        'loan' => 'Money borrowed: shown with loans, and with financing in the cash flow. A bill can repay it on a line of its own.',
        'deferred_income' => 'Money received for work not done yet.',
        'tax_payable' => 'Tax you owe: shown with taxes on the balance sheet.',
        'payroll' => 'Wages and the taxes and contributions that go with them.',
        'capital' => 'Money the owners put into the business.',
        'drawings' => 'Money the owners take out of the business.',
        'reserve' => 'Profit set aside and kept in the business.',
        'sales' => 'Income from what you sell: offered on invoices and sales receipts.',
        'other_income' => 'Income outside your main trade, such as interest received.',
        'contra_income' => 'Reduces income, such as discounts given.',
        'operating' => 'Day-to-day running costs: offered on bills and expenses.',
        'cogs' => 'The cost of what you sold: shown above gross profit.',
        'depreciation' => 'The part of your fixed assets used up each period.',
        'finance_cost' => 'Interest and other costs of borrowing.',
        'income_tax' => 'Tax on the company\'s profit.',
        'bank' => 'Money in a bank account: paid from and into, and reconciled with the statement.',
        'mobile_money' => 'Money in a mobile-money wallet: paid from and into, and reconciled.',
        'cash' => 'Cash on hand or petty cash: paid from and into, and counted.',
        'receivable' => 'What customers owe: kept by invoices and payments.',
        'payable' => 'What you owe suppliers: kept by bills and payments.',
        'inventory' => 'Stock on hand: kept by stock movements.',
        'retained_earnings' => 'Profit kept in the business from earlier years.',
        'opening_balance' => 'The other side of the balances the company started with.',
        'fx' => 'Gains and losses when exchange rates move.',
    ];

    /** A kind in words, inside a sentence: "fixed asset", "cost of sales". */
    public static function word(?string $kind): string
    {
        return match ($kind) {
            null => 'General',
            'cogs' => 'cost of sales',
            'mobile_money' => 'mobile-money wallet',
            'fx' => 'exchange differences',
            default => str_replace('_', ' ', $kind),
        };
    }

    /** "a fixed asset account", "an inventory account", "a General account (no kind)". */
    public static function kindAccount(?string $kind): string
    {
        if ($kind === null) {
            return 'a General account (no kind)';
        }
        $word = self::word($kind);

        return (in_array($word[0], ['a', 'e', 'i', 'o', 'u'], true) ? 'an ' : 'a ') . $word . ' account';
    }

    /** A kind as the chart labels it: "Fixed asset", "General". */
    public static function label(?string $kind): string
    {
        return ucfirst(self::word($kind));
    }

    /** Why no sub-account goes under this account, or null when one may. */
    public static function refusal(Account $parent): ?string
    {
        $readers = self::NO_SUB_ACCOUNTS[$parent->system_key ?? ''] ?? null;

        return $readers === null ? null
            : "{$parent->code} {$parent->name} is read on its own by {$readers}: a sub-account under it would not be counted there, so none goes under it.";
    }

    /** How many levels the account is down the chart: 1 at the top. */
    public static function level(Account $account): int
    {
        $level = 1;
        $up = $account->parent_id;
        while ($up !== null && $level <= 10) {
            $level++;
            $up = Account::query()->whereKey($up)->value('parent_id');
        }

        return $level;
    }

    /**
     * Every account below this one, each with whether it has entries.
     *
     * @return Collection<int, Account>
     */
    public static function below(Account $account): Collection
    {
        $out = collect();
        $level = [$account->getKey()];
        for ($n = 0; $level !== [] && $n < 10; $n++) {
            $rows = Account::query()->whereIn('parent_id', $level)->orderBy('code')->get();
            $out = $out->concat($rows);
            $level = $rows->map->getKey()->all();
        }

        return $out->values();
    }

    /** How many levels of sub-accounts sit below the account: 0 for none. */
    public static function height(Account $account): int
    {
        $height = 0;
        $level = [$account->getKey()];
        while ($height < 10) {
            $level = Account::query()->whereIn('parent_id', $level)->pluck('id')->all();
            if ($level === []) {
                break;
            }
            $height++;
        }

        return $height;
    }

    /** Whether the account has entries. */
    public static function used(Account $account): bool
    {
        return DB::table('journal_lines')->where(['company_id' => $account->company_id, 'account_id' => $account->getKey()])->exists();
    }

    /**
     * Why the accounts below one cannot take a new kind, or null when they all can. Where it sits already, coming into
     * line with its main account, sub-accounts with entries follow too; a kind chosen freely (at the top, under a
     * General account, or by a move) leaves the entries of a sub-account of another kind as they were made, so that
     * sub-account stops it.
     */
    public static function blockedBelow(Account $account, string $kind, bool $inLine): ?string
    {
        $below = self::below($account)->filter(fn (Account $a) => $a->subtype !== $kind);
        if ($below->isEmpty()) {
            return null;
        }
        $used = DB::table('journal_lines')->where('company_id', $account->company_id)->whereIn('account_id', $below->map->getKey()->all())
            ->distinct()->pluck('account_id')->flip();
        foreach ($below as $a) {
            $why = match (true) {
                $a->system_key !== null => 'it is a system account, so its kind stays',
                in_array($a->subtype, self::MONEY, true) => 'it is a ' . self::word($a->subtype) . ' account, so its kind stays',
                in_array($a->subtype, self::KEPT, true) => 'its kind, ' . self::word($a->subtype) . ', is kept by its documents',
                ! $inLine && $a->subtype !== null && isset($used[$a->getKey()]) => 'it has entries made as ' . self::kindAccount($a->subtype),
                default => null,
            };
            if ($why !== null) {
                return "Sub-account {$a->code} {$a->name} cannot become " . self::kindAccount($kind) . ": {$why}. Move it out from under {$account->code} first.";
            }
        }

        return null;
    }

    /**
     * Accounts the chart should show the user: sub-accounts under a control account, sub-accounts out of line with their
     * main account's kind (ones the one-time alignment could not change), any deeper than four levels, and (137) an
     * account kept in another currency that is not money-like (a fixed asset in dollars, from before the rule). Each
     * with what is wrong and what to do.
     *
     * @param Collection<int, Account> $accounts the company's active accounts
     * @param array<string, int> $depth account id => depth (0 at the top)
     * @param ?string $base the company's currency, to list accounts kept in another one that may not be
     * @return list<array{id: string, code: string, name: string, problem: string, fix: string}>
     */
    public static function needsAttention(Collection $accounts, array $depth, ?string $base = null): array
    {
        $out = self::outOfLineAttention($accounts, $depth);
        if ($base === null) {
            return $out;
        }
        $listed = array_flip(array_column($out, 'id'));
        foreach ($accounts as $a) {
            if ($a->currency === null || $a->currency === $base || ForeignAccounts::mayBeForeign($a->subtype) || isset($listed[$a->getKey()])) {
                continue;
            }
            $kind = self::kindAccount($a->subtype);
            $out[] = ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name,
                'problem' => "Kept in {$a->currency}, but " . ($a->type === 'asset' || $a->type === 'liability' ? $kind : "an {$a->type} account")
                    . " is kept in {$base}: its {$a->currency} balance means nothing (only bank, wallet, cash, loan, deposit and General accounts are kept in another currency).",
                'fix' => "With no entries, open it and set Currency to {$base}. With entries, open a new account like it in {$base}, move the balance across "
                    . "with a journal in {$a->currency} (this account on one line, the new one on the other), then archive this one.", 'move_to' => null];
        }

        return $out;
    }

    /**
     * @param Collection<int, Account> $accounts
     * @param array<string, int> $depth
     * @return list<array{id: string, code: string, name: string, problem: string, fix: string, move_to: ?string}>
     */
    private static function outOfLineAttention(Collection $accounts, array $depth): array
    {
        $byId = $accounts->keyBy(fn (Account $a) => $a->getKey());
        $out = [];
        foreach ($accounts as $a) {
            $parent = $a->parent_id !== null ? $byId->get($a->parent_id) : null;
            $item = null;
            if ($parent !== null && ($readers = self::NO_SUB_ACCOUNTS[$parent->system_key ?? ''] ?? null) !== null) {
                // Under accounts receivable or payable: a balance here belongs on a customer's or supplier's account, and
                // MoveToControl puts it there when asked (move_to says which side the chart offers).
                $side = \App\Domain\Receivables\JournalItems::CONTROL[$parent->system_key] ?? null;
                $word = $side === null ? null : \App\Domain\Receivables\JournalItems::WORDS[$side];
                $item = ["Sits under {$parent->code} {$parent->name}, which is read on its own by {$readers}: this sub-account is not counted there.",
                    $side !== null
                        ? "If it holds a balance that belongs to a {$word}, use Move to " . MoveToControl::LABELS[$side] . " to put it on that {$word}'s account, then archive this one. Otherwise open it and choose another place under Under (the top of the chart, or another main account)."
                        : "Open it and choose another place under Under (the top of the chart, or another main account). If it holds a balance that belongs to {$parent->code}, ask your accountant how to move it before you archive this one.",
                    $side];
            } elseif ($parent !== null && $parent->subtype !== null && $a->subtype !== $parent->subtype) {
                $item = self::outOfLine($a, $parent);
            } elseif (($depth[$a->getKey()] ?? 0) >= 4) {
                $item = ['Sits five or more levels deep: the chart goes at most four levels deep.',
                    'Open it, or the account above it, and choose a main account higher up the chart under Under.'];
            }
            if ($item !== null) {
                $out[] = ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'problem' => $item[0], 'fix' => $item[1], 'move_to' => $item[2] ?? null];
            }
        }

        return $out;
    }

    /** @return array{0: string, 1: string} what is wrong with a sub-account of another kind than its main account's, and what to do */
    private static function outOfLine(Account $a, Account $parent): array
    {
        $said = 'Its kind is ' . self::label($a->subtype) . ", but the kind of {$parent->code} {$parent->name} is " . self::label($parent->subtype) . '.';

        return match (true) {
            $a->system_key !== null => ["{$said} A system account keeps its kind.", 'Open it and move it to the top of the chart under Under.'],
            in_array($a->subtype, self::MONEY, true) => ["{$said} A bank, wallet or cash account keeps its kind.",
                'Open it and move it to the top of the chart, or under an account of its own kind.'],
            in_array($parent->subtype, self::MONEY, true) => ["{$said} It has entries made as " . self::kindAccount($a->subtype) . ', so it could not become a bank, wallet or cash account.',
                "Open it and move it out from under {$parent->code}. To keep this money with the bank, open a new account under {$parent->code} from Banking and cash and move the balance across with a transfer."],
            in_array($a->subtype, self::KEPT, true) || in_array($parent->subtype, [...self::KEPT, 'retained_earnings', 'opening_balance'], true) =>
                ["{$said} Kinds kept by their documents (receivable, payable, inventory) and the equity system kinds are never changed or given for you.",
                    'Open it and move it to the top of the chart, or under a General main account.'],
            default => ["{$said} An account below it could not take that kind, so it was left as it is.",
                "Move that account out from under it, then open this one and save it: it takes the kind of {$parent->code}."],
        };
    }
}
