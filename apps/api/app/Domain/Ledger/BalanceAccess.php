<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;

/**
 * Who sees an account's balance when choosing the account on a form ("Balance ETB 790,490.00" under Paid from).
 *
 * Owners and admins always do. Anyone else only when an owner or admin has ticked their name (memberships.sees_balances,
 * 160) or their role (companies.settings.balance_roles). Nobody else, whatever their role lets them do elsewhere: the
 * Banking pages, the chart of accounts and the reports keep their own permissions.
 */
final class BalanceAccess
{
    /** The roles that always see balances, and so are not offered as a choice. */
    public const ALWAYS = ['owner', 'admin'];

    /** The roles an owner or admin may tick. A custom role is ticked person by person. */
    public const ROLES = ['accountant', 'bookkeeper', 'sales', 'purchasing', 'approver', 'viewer'];

    public static function allows(CurrentCompany $current): bool
    {
        $member = $current->membership();

        return $member !== null && self::for($member, $current->get());
    }

    public static function for(Membership $member, Company $company): bool
    {
        if (in_array($member->role, self::ALWAYS, true) || (bool) $member->getAttribute('sees_balances')) {
            return true;
        }

        return in_array($member->role, self::roles($company), true);
    }

    /** @return list<string> the roles ticked in this company's settings */
    public static function roles(Company $company): array
    {
        $chosen = $company->settings['balance_roles'] ?? [];

        return is_array($chosen) ? array_values(array_intersect(self::ROLES, $chosen)) : [];
    }
}
