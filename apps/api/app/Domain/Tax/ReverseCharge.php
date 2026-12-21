<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Ledger\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * 164: VAT reverse charge on imported services. A service bought from a supplier abroad carries no VAT on its invoice;
 * the buyer accounts for it: VAT owed to the authority (VAT payable) and, when registered for VAT on the bill's date,
 * the same amount reclaimed (VAT receivable), otherwise kept in the cost. The supplier is owed the price only.
 *
 * A VAT rate marked reverse_charge is used on purchase lines only (bill, expense, supplier credit, purchase order) and
 * charges no tax on the document; ApproveInvoice posts the VAT worked out at the rate. Switched off (config
 * tax.reverse_charge) until the tax adviser confirms the rule; the database keeps the same rules (schema 164).
 */
final class ReverseCharge
{
    /** The documents a reverse-charge rate may be used on. */
    public const PURCHASES = ['bill', 'expense', 'vendor_credit', 'purchase_order'];

    public static function enabled(): bool
    {
        return (bool) config('tax.reverse_charge');
    }

    /**
     * The reverse-charge rates among these, by id, with their rate.
     *
     * @param list<string|null> $rateIds
     * @return array<string, string>
     */
    public static function rates(array $rateIds): array
    {
        $ids = array_values(array_unique(array_filter($rateIds, 'is_string')));

        return $ids === [] ? [] : DB::table('tax_rates')->whereIn('id', $ids)->where('reverse_charge', true)
            ->pluck('rate', 'id')->map(fn ($r) => (string) $r)->all();
    }

    /**
     * Refuses a reverse-charge rate on a document it does not belong on, or while reverse charge is switched off.
     *
     * @param list<array<string, mixed>> $lines
     */
    public static function assertLines(string $type, array $lines): void
    {
        $rates = self::rates(array_column($lines, 'tax_rate_id'));
        if ($rates === []) {
            return;
        }
        foreach (array_values($lines) as $i => $line) {
            if (! isset($rates[$line['tax_rate_id'] ?? ''])) {
                continue;
            }
            if (! self::enabled()) {
                throw ValidationException::withMessages(["lines.{$i}.tax_rate_id" => ['Reverse charge is not switched on yet: choose another rate.']]);
            }
            if (! in_array($type, self::PURCHASES, true)) {
                throw ValidationException::withMessages(["lines.{$i}.tax_rate_id" => ['A reverse-charge rate is for services bought from abroad: use it on bills, expenses and supplier credits only.']]);
            }
        }
    }

    /** The VAT the buyer accounts for on a line: its amount before tax at the rate, rounded to the currency. */
    public static function vat(string $lineSubtotal, string $rate, string $currency): Money
    {
        return Money::of($lineSubtotal, $currency)->multipliedBy($rate)->roundToCurrency();
    }
}
