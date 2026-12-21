<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Ledger\Models\Account;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Validation\ValidationException;

/**
 * 163: the rates an expense claim pays mileage and daily allowance at, and the expense account each goes to, set once
 * by an owner or admin (Settings, Expense claims) in the company's own currency. The claimant enters only the distance
 * or the days; the amount is worked out here from the rate in force, and the line keeps that rate. A kind with no rate
 * is not offered.
 */
final class ClaimRates
{
    /** Each kind: what it counts, in which unit, and the words for it. */
    public const KINDS = [
        'mileage' => ['label' => 'Mileage', 'unit' => 'km', 'counts' => 'distance'],
        'per_diem' => ['label' => 'Daily allowance', 'unit' => 'day', 'counts' => 'days'],
    ];

    /** @return array{mileage: array{rate: ?string, account_id: ?string}, per_diem: array{rate: ?string, account_id: ?string}} */
    public static function settingsOf(Company $company): array
    {
        $kept = (array) ($company->settings['claims'] ?? []);
        $out = [];
        foreach (array_keys(self::KINDS) as $kind) {
            $rate = $kept[$kind]['rate'] ?? null;
            $account = $kept[$kind]['account_id'] ?? null;
            $out[$kind] = ['rate' => $rate === null ? null : (string) $rate, 'account_id' => $account === null ? null : (string) $account];
        }

        return $out;
    }

    /**
     * The settings as they will be kept, from what was sent: a rate with its expense account (one of the company's own,
     * in use), or neither. Throws a validation error naming the field.
     *
     * @param array<string, mixed> $sent
     * @return array<string, array{rate: ?string, account_id: ?string}>
     */
    public static function merge(Company $company, array $sent): array
    {
        $now = self::settingsOf($company);
        foreach ($sent as $kind => $given) {
            if (! isset(self::KINDS[$kind]) || ! is_array($given)) {
                continue;
            }
            $rate = isset($given['rate']) && $given['rate'] !== '' ? (string) $given['rate'] : null;
            $account = isset($given['account_id']) && $given['account_id'] !== '' ? (string) $given['account_id'] : null;
            if ($rate === null) {
                $now[$kind] = ['rate' => null, 'account_id' => null];
                continue;
            }
            // Loaded through the company-scoped model: one of the company's own expense accounts, in use.
            if ($account === null || ! Account::query()->whereKey($account)->where(['type' => 'expense', 'is_active' => true])->exists()) {
                throw ValidationException::withMessages(["claims.{$kind}.account_id" => [self::KINDS[$kind]['label'] . ' goes to one of the company\'s expense accounts.']]);
            }
            $now[$kind] = ['rate' => bcadd($rate, '0', 2), 'account_id' => $account];
        }

        return $now;
    }

    /**
     * A line of the kind for so many kilometres or days: its quantity, the rate it is paid at, its account and amount.
     *
     * @return array{quantity: string, unit_price: string, account_id: string, amount: string}
     */
    public static function line(Company $company, string $kind, string $count, string $field): array
    {
        $set = self::settingsOf($company)[$kind] ?? null;
        if ($set === null || $set['rate'] === null || $set['account_id'] === null) {
            throw ValidationException::withMessages([$field => [self::KINDS[$kind]['label'] . ' is not set up: an owner or admin sets its rate in Settings, Expense claims.']]);
        }

        return ['quantity' => bcadd($count, '0', 2), 'unit_price' => $set['rate'], 'account_id' => $set['account_id'],
            'amount' => bcadd(bcmul($count, $set['rate'], 4), '0.005', 2)];
    }
}
