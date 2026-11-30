<?php

declare(strict_types=1);

namespace App\Domain\Identity;

use App\Domain\Tenancy\Models\Company;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Who must use an authenticator app to work in a company (SECURITY.md S2), chosen by its owners and admins in Settings:
 *
 *   owners_admins  owners and admins must; everyone else chooses for themselves (the default: the accounts that can
 *                  change everything stay protected unless the company turns it off on purpose)
 *   everyone       every member must
 *   optional       nobody must; each person turns theirs on or off
 *
 * Whoever is not required may still set one up, and is then asked for a code at every sign-in. Kept in the company's
 * settings, so a change is audited with them (CompanySettingsController).
 */
final class AuthenticatorPolicy
{
    public const EVERYONE = 'everyone';
    public const OWNERS_ADMINS = 'owners_admins';
    public const OPTIONAL = 'optional';
    public const POLICIES = [self::OWNERS_ADMINS, self::EVERYONE, self::OPTIONAL];
    public const DEFAULT = self::OWNERS_ADMINS;

    /** @param array<string, mixed>|null $settings a company's settings */
    public static function of(?array $settings): string
    {
        $policy = $settings['authenticator'] ?? null;

        return in_array($policy, self::POLICIES, true) ? $policy : self::DEFAULT;
    }

    public static function forCompany(Company $company): string
    {
        return self::of($company->settings);
    }

    /** Whether a member with this role must have an authenticator app under this policy. */
    public static function requires(string $policy, string $role): bool
    {
        return match ($policy) {
            self::EVERYONE => true,
            self::OPTIONAL => false,
            default => in_array($role, (array) config('security.mfa.required_roles'), true),
        };
    }

    /**
     * The companies where this person must keep an authenticator app (their active memberships whose policy requires
     * it for their role), by name. Read with the person's own rights: their memberships, and the companies those open.
     *
     * @return list<string>
     */
    public static function companiesRequiring(User $user): array
    {
        if (DemoAccounts::isDemo($user)) {
            return [];
        }
        $rows = DB::table('memberships as m')->join('companies as c', 'c.id', '=', 'm.company_id')
            ->where('m.user_id', $user->getKey())->where('m.status', 'active')
            ->orderBy('c.legal_name')->limit(200)
            ->get(['m.role', 'c.legal_name', 'c.trading_name', 'c.settings']);

        $names = [];
        foreach ($rows as $row) {
            $settings = is_string($row->settings) ? json_decode($row->settings, true) : (array) $row->settings;
            if (self::requires(self::of(is_array($settings) ? $settings : null), (string) $row->role)) {
                $names[] = (string) ($row->trading_name ?? $row->legal_name);
            }
        }

        return $names;
    }
}
