<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use Illuminate\Database\Query\Builder;
use InvalidArgumentException;

/**
 * Every kind of entry the books hold (journal_entries.source_type) in one list: what one is called, and the group a
 * list of them puts it under. The journal list, the journal report, the general ledger, the transaction list and the
 * profit and loss all narrow by a key of this list, so a kind the ledger writes can never be missing from one of them
 * (tests/Unit/JournalSourcesTest.php reads the posting code and fails when a kind is written that is not here).
 *
 * A payment is one kind of entry for money in, money out and a refund. People look for them apart, so the filter also
 * takes `payment_received`, `payment_made` and `refund`: the entry's own payment decides (the rule EntryNumbers names
 * a payment's entry by).
 *
 * The kind is always a bound value, the alias one of the fixed lists below, and a payment's kind and direction the
 * constants of this class. Nothing from a request is ever SQL (CLAUDE.md rule 1).
 */
final class JournalSources
{
    public const GROUPS = ['Sales', 'Purchases', 'Payments', 'Banking', 'Inventory', 'Fixed assets and leases', 'Tax and currency', 'Journals and period end'];

    /** kind => [what one is called inside a sentence, its group], in the order a list shows them. */
    public const ALL = [
        'invoice' => ['invoice', 'Sales'],
        'credit_note' => ['credit note', 'Sales'],
        'sales_receipt' => ['cash sale', 'Sales'],
        'delivery_note' => ['delivery note', 'Sales'],
        'retention' => ['retention', 'Sales'],
        'bad_debt' => ['bad debt written off', 'Sales'],

        'bill' => ['bill', 'Purchases'],
        'vendor_credit' => ['supplier credit', 'Purchases'],
        'expense' => ['expense', 'Purchases'],
        'goods_receipt' => ['goods received note', 'Purchases'],
        'landed_cost' => ['landed cost', 'Purchases'],

        'payment' => ['payment', 'Payments'],
        'payment_allocation' => ['payment applied later', 'Payments'],
        'open_item_application' => ['credit applied', 'Payments'],
        'bounced_cheque' => ['bounced cheque', 'Payments'],

        'transfer' => ['transfer', 'Banking'],
        'deposit' => ['deposit', 'Banking'],
        'bank_transaction' => ['bank statement line', 'Banking'],
        'cash_count' => ['cash count', 'Banking'],

        'stock_adjustment' => ['stock adjustment', 'Inventory'],
        'stock_count' => ['stock count', 'Inventory'],
        'stock_issue' => ['stock issue', 'Inventory'],

        'depreciation' => ['depreciation', 'Fixed assets and leases'],
        'asset_disposal' => ['asset disposal', 'Fixed assets and leases'],
        'asset_revaluation' => ['asset revaluation', 'Fixed assets and leases'],
        'asset_impairment' => ['asset impairment', 'Fixed assets and leases'],
        'lease' => ['lease', 'Fixed assets and leases'],
        'lease_payment' => ['lease payment', 'Fixed assets and leases'],

        'tax_settlement' => ['tax settlement', 'Tax and currency'],
        'withholding_cleared' => ['withholding tax cleared', 'Tax and currency'],   // 172: tax customers withheld, used or written off
        'revaluation' => ['currency revaluation', 'Tax and currency'],
        'fx_remainder' => ['exchange difference cleared', 'Tax and currency'],

        'manual' => ['manual journal', 'Journals and period end'],
        'reversal' => ['reversal', 'Journals and period end'],
        'opening' => ['opening balances', 'Journals and period end'],
        'opening_equity' => ['opening balance equity moved', 'Journals and period end'],   // 168: as the opening balances are locked
        'adjustment' => ['audit adjustment', 'Journals and period end'],
        'closing' => ['year-end close', 'Journals and period end'],
    ];

    /** The kinds of payment the filter tells apart: key => the entry's own payment's kind and direction (null: either way). */
    private const PAYMENT_KINDS = [
        'payment_received' => ['kind' => 'payment', 'direction' => 'in'],
        'payment_made' => ['kind' => 'payment', 'direction' => 'out'],
        'refund' => ['kind' => 'refund', 'direction' => null],
    ];

    /** The aliases journal_entries goes by where a filter is applied. Fixed: an alias is never taken from a request. */
    private const ALIASES = ['e', 'je', 'xe', 'se'];

    /** The aliases journal_lines goes by where a filter is applied. */
    private const LINE_ALIASES = ['l'];

    /** Every key a filter takes: the kinds of entry, and the three kinds of payment. @return list<string> */
    public static function filters(): array
    {
        return [...array_keys(self::ALL), ...array_keys(self::PAYMENT_KINDS)];
    }

    /** What a kind of entry is called inside a sentence ("made by a supplier credit"); an unknown kind in its own words. */
    public static function label(string $type): string
    {
        return self::ALL[$type][0] ?? str_replace('_', ' ', $type);
    }

    /**
     * Narrows a query that reads journal_entries under $alias to one filter key. Query builder only: the kind, and a
     * payment's kind and direction, are bound values.
     */
    public static function narrow(Builder $query, string $filter, string $alias = 'e'): Builder
    {
        self::check($filter, $alias);
        $payment = self::PAYMENT_KINDS[$filter] ?? null;
        $query->where("{$alias}.source_type", $payment === null ? $filter : 'payment');
        if ($payment !== null) {
            $query->whereExists(fn (Builder $s) => $s->from('payments as sp')
                ->whereColumn('sp.company_id', "{$alias}.company_id")->whereColumn('sp.id', "{$alias}.source_id")
                ->where('sp.kind', $payment['kind'])
                ->when($payment['direction'] !== null, fn (Builder $w) => $w->where('sp.direction', $payment['direction'])));
        }

        return $query;
    }

    /** The same for a query that reads journal_lines under $lines: the lines of the entries of that kind. */
    public static function narrowLines(Builder $query, string $filter, string $lines = 'l'): Builder
    {
        self::checkLines($lines);

        return $query->whereExists(fn (Builder $s) => self::narrow($s->from('journal_entries as se')
            ->whereColumn('se.company_id', "{$lines}.company_id")->whereColumn('se.id', "{$lines}.journal_entry_id"), $filter, 'se'));
    }

    /**
     * " AND EXISTS (...)" for the reports written as fixed SQL over journal_lines under $lines, with its one binding.
     *
     * @return array{0: string, 1: list<string>}
     */
    public static function linesSql(string $filter, string $lines = 'l'): array
    {
        self::checkLines($lines);
        [$sql, $type] = self::condition($filter, 'se');

        return [" AND EXISTS (SELECT 1 FROM journal_entries se WHERE se.company_id = {$lines}.company_id AND se.id = {$lines}.journal_entry_id AND {$sql})", [$type]];
    }

    /**
     * The condition on journal_entries under $alias as fixed SQL, and the one value it binds at $placeholder ("?" or a
     * named one). A payment's kind and direction are the constants above, written as literals.
     *
     * @return array{0: string, 1: string}
     */
    public static function condition(string $filter, string $alias = 'e', string $placeholder = '?'): array
    {
        self::check($filter, $alias);
        if ($placeholder !== '?' && preg_match('/^:[a-z_]+$/', $placeholder) !== 1) {
            throw new InvalidArgumentException('placeholder');
        }
        $payment = self::PAYMENT_KINDS[$filter] ?? null;
        if ($payment === null) {
            return ["{$alias}.source_type = {$placeholder}", $filter];
        }
        $which = "sp.kind = '{$payment['kind']}'" . ($payment['direction'] === null ? '' : " AND sp.direction = '{$payment['direction']}'");

        return ["({$alias}.source_type = {$placeholder} AND EXISTS (SELECT 1 FROM payments sp WHERE sp.company_id = {$alias}.company_id"
            . " AND sp.id = {$alias}.source_id AND {$which}))", 'payment'];
    }

    private static function check(string $filter, string $alias): void
    {
        if (! in_array($alias, self::ALIASES, true)) {
            throw new InvalidArgumentException("Unknown alias for journal_entries: {$alias}");
        }
        if (! isset(self::ALL[$filter]) && ! isset(self::PAYMENT_KINDS[$filter])) {
            throw new InvalidArgumentException("Unknown kind of entry: {$filter}");
        }
    }

    private static function checkLines(string $lines): void
    {
        if (! in_array($lines, self::LINE_ALIASES, true)) {
            throw new InvalidArgumentException("Unknown alias for journal_lines: {$lines}");
        }
    }
}
