<?php

namespace App\Domain\Sales;

use App\Domain\Inventory\Models\Item;
use App\Domain\Ledger\Money;
use Illuminate\Validation\ValidationException;

/**
 * Negative lines (27 Dec 2026, step 2 of the money plan). A line below zero is allowed on invoices, bills, expenses,
 * cash sales, quotes and orders: a discount given, a deposit already taken, a bottle returned. Two things stay out, said
 * in words here before posting or the database would refuse them with a server error:
 *
 *  - a total below zero (an expense or a cash sale: zero or below), which is a credit note's or a supplier credit's job;
 *  - a negative quantity on a stock item or a bundle, which would take stock in or out at the wrong cost. Goods coming
 *    back go on a credit note (or going back, a supplier credit), where the stock and its cost are put right.
 *
 * Credit notes, supplier credits and requisitions refuse a negative line in their own rules: they already take away.
 * The web form says all of this while the line is typed (apps/web/src/lib/lineSigns.ts), in the same words.
 */
final class LineSigns
{
    /** Documents that record money paid or received at once: their total is above zero. */
    private const PAID_AT_ONCE = ['expense', 'sales_receipt'];

    private const PURCHASES = ['bill', 'expense', 'purchase_order', 'requisition'];

    /** The words for a line on a credit note or a supplier credit that is not above zero. */
    public const CREDIT_LINE = 'A credit line is above zero: the credit itself takes the amount away.';

    /** The words for a requisition line below zero. */
    public const REQUISITION_LINE = 'A requisition asks for what is needed: its quantity is above zero and its price zero or more.';

    /**
     * @param list<array<string, mixed>> $lines the lines as validated
     * @throws ValidationException naming the first line with a negative quantity of a stock item
     */
    public static function assertStockQuantities(string $type, array $lines): void
    {
        $negative = [];
        foreach (array_values($lines) as $i => $line) {
            if (! empty($line['item_id']) && bccomp((string) ($line['quantity'] ?? '0'), '0', 2) < 0) {
                $negative[$i] = (string) $line['item_id'];
            }
        }
        if ($negative === []) {
            return;
        }
        // Company-scoped: an item of another company is not found, and is refused where the line's item is checked.
        $stock = Item::query()->whereIn('id', array_values(array_unique($negative)))->whereIn('type', ['inventory', 'bundle'])
            ->pluck('id')->map(fn ($id) => (string) $id)->all();
        foreach ($negative as $i => $itemId) {
            if (in_array($itemId, $stock, true)) {
                throw ValidationException::withMessages(["lines.{$i}.quantity" => [self::stockMessage($type)]]);
            }
        }
    }

    /** @throws ValidationException when the document's total is below zero, or not above it for an expense or a cash sale */
    public static function assertTotal(string $type, string $total): void
    {
        $sign = bccomp($total, '0', 2);
        if ($sign > 0 || ($sign === 0 && ! in_array($type, self::PAID_AT_ONCE, true))) {
            return;
        }
        $shown = ($sign < 0 ? '−' : '') . self::grouped(ltrim($total, '-'));
        $why = match (true) {
            $sign === 0 && $type === 'expense' => 'An expense is money paid, so its total is above zero.',
            $sign === 0 => 'A cash sale is money received, so its total is above zero.',
            in_array($type, ['invoice', 'sales_receipt'], true) => 'Record a credit note instead.',
            in_array($type, ['bill', 'expense'], true) => 'Record a supplier credit instead.',
            default => 'It cannot be below zero.',
        };
        throw ValidationException::withMessages(['lines' => ["The total is {$shown}. {$why}"]]);
    }

    /** 1234567.5 as 1,234,567.50, from the decimal string, never through a float. */
    private static function grouped(string $amount): string
    {
        [$whole, $cents] = array_pad(explode('.', $amount, 2), 2, '');

        return ltrim(strrev(chunk_split(strrev($whole), 3, ',')), ',') . '.' . str_pad(substr($cents, 0, 2), 2, '0');
    }

    public static function stockMessage(string $type): string
    {
        return in_array($type, self::PURCHASES, true)
            ? 'Goods going back go on a supplier credit, so stock and cost stay right.'
            : 'Goods coming back go on a credit note, so stock and cost stay right.';
    }
}
