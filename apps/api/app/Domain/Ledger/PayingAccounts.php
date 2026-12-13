<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;

/**
 * The accounts suppliers' bills are paid from (152): the bank, wallet and cash accounts, and the other balance sheet
 * accounts an owner or admin marks as ones that can pay bills (an owner paying from their own pocket, a lender paying a
 * supplier directly). The database checks the same (accounts_pays_bills, payments_paid_from).
 */
final class PayingAccounts
{
    /** Money itself: always paid from. */
    public const MONEY = ['bank', 'cash', 'mobile_money'];

    /** The kinds that can be marked; an account with no kind (General) can too. */
    public const MARKABLE = ['prepayment', 'deposit', 'accrual', 'loan', 'capital', 'drawings'];

    public static function isMoney(Account $account): bool
    {
        return in_array($account->subtype, self::MONEY, true);
    }

    public static function pays(Account $account): bool
    {
        return self::isMoney($account) || (bool) $account->pays_bills;
    }

    /** Whether an account of this type and kind can be marked, and it is not a system account. */
    public static function markable(string $type, ?string $kind, ?string $systemKey): bool
    {
        return $systemKey === null && in_array($type, ['asset', 'liability', 'equity'], true)
            && ($kind === null || in_array($kind, self::MARKABLE, true));
    }
}
