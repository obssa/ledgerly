<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\SubAccounts;
use Closure;
use Illuminate\Contracts\Validation\DataAwareRule;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Database\Query\Builder;

/**
 * Which accounts a purchase line may use, in one place (25 Dec 2026), and what each line is to the books.
 *
 * A bill, an expense or a supplier credit line may use any active account kept in the company's currency: a cost
 * (every expense kind, a fixed asset, a prepayment, any other asset), a liability (Accrued expenses, a loan, wages and
 * other payables, deferred income), equity (capital, drawings, reserves) or income. So a bill clears a cost accrued
 * at the month end, repays a loan or records what the owner took out, as the supplier's invoice says.
 *
 * Refused, each with what to use instead: the accounts the documents themselves keep (receivables, payables, stock,
 * goods received not invoiced, retention, customer deposits), money accounts (a bank, cash or wallet line would count
 * the cost again as cash and leave a bank movement no payment explains), the VAT and turnover tax accounts (the tax code
 * on the line posts them), undeposited funds, money between currencies, the year-end and opening balance equity, and
 * accounts that only reduce another asset.
 *
 * The two withholding accounts (172) are open to a bill's or an expense's line. Above zero, a line on withholding
 * payable is tax withheld paid to the tax authority, and one on withholding receivable is tax paid in advance (at
 * customs, say). Both are settlements, outside the withholding base. Below zero, a line on withholding payable is tax
 * withheld from the supplier (2 Jan 2027): it credits that account and the supplier is owed, or paid, the rest. It is
 * kept with the tax withheld, as one added with Add withholding is (DocumentWithholding::fromLines). A line below zero
 * on withholding receivable is refused: tax paid in advance is never below zero. A supplier credit and a supplier's
 * usual account keep refusing both accounts.
 *
 * Orders, requisitions, staff expense claims and a product's own accounts stay costs only: what is ordered or claimed
 * is a cost, never a settlement.
 *
 * Each line is one of three kinds to what reads bills (the VAT return, withholding, purchases reports, landed costs):
 * - cost: an expense, an asset bought, or an accrued cost now billed (the purchase it always was);
 * - settlement: a loan repaid, drawings, a deposit paid, other liabilities and equity: money moved, not a purchase;
 * - income: an amount the supplier gives back against the company's own income.
 * A tax code is taken only on a cost line.
 */
final class LineAccounts
{
    /** What a line is on: a bill, expense or supplier credit; a supplier's usual account; or an order or claim (costs only). */
    public const BILL = 'bill';

    public const CREDIT = 'credit';

    public const SUPPLIER = 'supplier';

    public const COST = 'cost';

    /** The accounts the code and the documents keep by their single key, with what to do instead. */
    public const REFUSED_KEYS = [
        'accounts_receivable' => 'it is kept by invoices and customer payments',
        'accounts_payable' => 'the bill itself owes the supplier there',
        'grni' => 'goods received are matched to their bill by the order; bill the order\'s lines instead',
        'undeposited_funds' => 'it holds payments waiting for the bank; record a deposit instead',
        'retained_earnings' => 'the year-end close keeps it; use a journal entry',
        'opening_balance_equity' => 'the opening balances keep it; use Opening balances',
        'customer_deposits' => 'it is kept by customer advances and their invoices',
        'retention_receivable' => 'it is kept by retention on invoices',
        'currency_transit' => 'it is kept by transfers between currencies',
        'vat_payable' => 'put the tax code on the line, and the VAT goes there by itself',
        'vat_receivable' => 'put the tax code on the line, and the VAT goes there by itself',
        'tot_payable' => 'put the tax code on the line, and the turnover tax goes there by itself',
        'withholding_payable' => 'withholding is added with Add withholding, or taken when the bill is paid',
        'withholding_receivable' => 'it is kept by withholding on customer payments and cash sales',
    ];

    /** 172: the withholding accounts a bill's or an expense's line may use (see the class). */
    public const WITHHOLDING_KEYS = ['withholding_payable', 'withholding_receivable'];

    /** Kinds the documents keep (an inventory line goes there by itself, from its product). */
    public const KEPT_KINDS = ['receivable' => 'it is kept by invoices and customer payments', 'payable' => 'the bill itself owes the supplier there',
        'inventory' => 'a stock product\'s line goes to stock by itself; choose the product on the line'];

    /** Kinds that are never a line's account, with why. */
    public const OTHER_REFUSED_KINDS = [
        'contra_asset' => 'it only reduces another asset, such as accumulated depreciation; use a journal entry',
        'retained_earnings' => 'the year-end close keeps it; use a journal entry',
        'opening_balance' => 'the opening balances keep it; use Opening balances',
    ];

    /** Asset kinds that are money moved, not something bought. */
    public const SETTLEMENT_ASSETS = ['deposit', 'tax_receivable'];

    /** The documents whose lines follow this rule. A sale's lines go to income and are always counted whole. */
    public const PURCHASE_DOCUMENTS = ['bill', 'vendor_credit', 'expense'];

    /** The cost kinds an order, requisition, staff claim or product may use beside the expense accounts. */
    public const COST_ASSETS = ['fixed_asset', 'prepayment'];

    /** A validation rule for one line's account (or a supplier's usual account). */
    public static function rule(string $use, string $baseCurrency, ?string $keep = null): ValidationRule
    {
        return new class ($use, $baseCurrency, $keep) implements ValidationRule, DataAwareRule {
            /** @var array<string, mixed> */
            private array $data = [];

            /** @var array<string, Account|null> */
            private array $seen = [];

            public function __construct(private readonly string $use, private readonly string $base, private readonly ?string $keep)
            {
            }

            public function setData(array $data): static
            {
                $this->data = $data;

                return $this;
            }

            public function validate(string $attribute, mixed $value, Closure $fail): void
            {
                if (! is_string($value) || $value === $this->keep) {
                    return;   // the uuid rule answers a bad id; a supplier's account saved before stays
                }
                // Through the company-scoped model (CLAUDE.md rule 4): another company's account is not found.
                $account = $this->seen[$value] ??= Account::query()->find($value);
                $why = LineAccounts::refusal($account, $this->use, $this->base);
                if ($why !== null) {
                    $fail($why);

                    return;
                }
                // 172: tax paid in advance is above zero. Below zero, withholding payable is the account meant: tax withheld
                // from the supplier (DocumentWithholding::fromLines).
                if (preg_match('/^lines\.(\d+)\.account_id$/', $attribute, $m) === 1 && $account->system_key === 'withholding_receivable'
                    && LineAccounts::belowZero($this->data['lines'][(int) $m[1]] ?? [])) {
                    $fail("A line on {$account->code} {$account->name} is never below zero: it is tax you paid in advance. "
                        . 'Tax you withhold from a supplier goes on the withholding tax payable account.');

                    return;
                }
                // A tax code only on a cost line: a loan repaid or drawings are not a purchase.
                if (preg_match('/^lines\.(\d+)\.account_id$/', $attribute, $m) === 1 && LineAccounts::kind($account) !== LineAccounts::COST
                    && ! empty($this->data['lines'][(int) $m[1]]['tax_rate_id'] ?? null)) {
                    $fail("A line on {$account->code} {$account->name} carries no tax: it is not a purchase. Take the tax code off the line, or choose a cost account.");
                }
            }
        };
    }

    /** Why the account cannot be used, in a sentence; null when it can. */
    public static function refusal(?Account $account, string $use, string $base): ?string
    {
        if ($account === null || ! $account->is_active) {
            return 'Choose an active account of this company.';
        }
        $name = "{$account->code} {$account->name}";
        if ($account->currency !== null && $account->currency !== $base) {
            // 137: a line on a foreign account would put this amount into its foreign balance.
            return "{$name} is kept in {$account->currency}. Choose an account kept in {$base}.";
        }
        $inventory = $account->system_key === 'inventory' || $account->subtype === 'inventory';
        if ($inventory && in_array($use, [self::CREDIT, self::SUPPLIER], true)) {
            return null;   // goods returned go back to stock (059); a supplier of stock is billed there
        }
        if ($use === self::BILL && in_array($account->system_key, self::WITHHOLDING_KEYS, true)) {
            return null;   // 172: paying the authority or tax paid in advance; below zero, tax withheld (rule())
        }
        if ($use === self::COST) {
            $cost = $account->type === 'expense' || ($account->type === 'asset' && in_array($account->subtype, self::COST_ASSETS, true));

            return $cost ? null : "Choose an expense account, or a fixed asset or prepayment account: {$name} is not a cost to order or claim.";
        }
        $why = self::REFUSED_KEYS[(string) $account->system_key] ?? self::KEPT_KINDS[(string) $account->subtype]
            ?? self::OTHER_REFUSED_KINDS[(string) $account->subtype] ?? null;
        if ($why === null && in_array($account->subtype, SubAccounts::MONEY, true)) {
            $why = 'it is a money account; record the payment, or an expense paid from it';
        }
        if ($why === null && $use === self::SUPPLIER && $account->type === 'income') {
            $why = 'a supplier\'s bills are not income; choose the account on a line when the supplier gives money back';
        }

        return $why === null ? null : "{$name} can't be used here: {$why}.";
    }

    /** Whether a line, as sent, comes to less than zero (quantity times price). */
    public static function belowZero(mixed $line): bool
    {
        $quantity = is_array($line) ? ($line['quantity'] ?? null) : null;
        $price = is_array($line) ? ($line['unit_price'] ?? null) : null;
        if (! is_numeric($quantity) || ! is_numeric($price)) {
            return false;   // the line's own rules answer it
        }

        return bccomp(bcmul((string) $quantity, (string) $price, 6), '0', 6) < 0;
    }

    /** What a line on the account is to the books: a cost, a settlement or income (see the class). */
    public static function kind(?Account $account): string
    {
        return match (true) {
            $account === null => self::COST,
            $account->type === 'income' => 'income',
            $account->type === 'expense' => self::COST,
            $account->type === 'asset' => in_array($account->subtype, self::SETTLEMENT_ASSETS, true) ? 'settlement' : self::COST,
            $account->type === 'liability' => $account->subtype === 'accrual' ? self::COST : 'settlement',
            default => 'settlement',
        };
    }

    /**
     * Narrows a query of document lines to cost lines (or lines with no account), as kind() decides: `$alias` is the
     * accounts table joined on the line's account (left join). Fixed columns and bound values only.
     */
    public static function whereCost(Builder $query, string $alias): Builder
    {
        return $query->where(fn (Builder $w) => $w->whereNull("{$alias}.id")
            ->orWhere("{$alias}.type", 'expense')
            ->orWhere(fn (Builder $a) => $a->where("{$alias}.type", 'asset')
                ->where(fn (Builder $s) => $s->whereNull("{$alias}.subtype")->orWhereNotIn("{$alias}.subtype", self::SETTLEMENT_ASSETS)))
            ->orWhere(fn (Builder $l) => $l->where("{$alias}.type", 'liability')->where("{$alias}.subtype", 'accrual')));
    }

    /** The opposite of whereCost: settlement and income lines, which are not purchases. */
    public static function whereNotCost(Builder $query, string $alias): Builder
    {
        return $query->whereNotNull("{$alias}.id")->where(fn (Builder $w) => $w->whereIn("{$alias}.type", ['income', 'equity'])
            ->orWhere(fn (Builder $a) => $a->where("{$alias}.type", 'asset')->whereIn("{$alias}.subtype", self::SETTLEMENT_ASSETS))
            ->orWhere(fn (Builder $l) => $l->where("{$alias}.type", 'liability')
                ->where(fn (Builder $s) => $s->whereNull("{$alias}.subtype")->orWhere("{$alias}.subtype", '<>', 'accrual'))));
    }
}
