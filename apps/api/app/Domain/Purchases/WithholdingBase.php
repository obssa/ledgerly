<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Ledger\Rounding;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/**
 * What withholding tax is worked out on: the price before VAT, split into goods and services, because a country pack
 * may set a different threshold for each (Ethiopia: goods above ETB 20,000, services above ETB 10,000).
 *
 * A bill line is goods when its product is one (stock, non-stock or a bundle), or, with no product, when it goes to
 * stock, cost of sales or a fixed asset. Every other cost line (a service product, an expense category, an accrued
 * cost now billed) is a service. A line that is not a purchase (a loan repaid, drawings: LineAccounts) is outside the
 * base altogether.
 *
 * For a payment, each bill's share is what was paid on it times the bill's purchase subtotal (or goods part) over its total,
 * cut to the cent, as the payment forms suggest it (apps/web/src/lib/payments.ts withholdingBasis). An advance (paid
 * and on no bill) has no VAT to take out: it counts in full, as a service.
 */
final class WithholdingBase
{
    public const GOODS_ITEM_TYPES = ['inventory', 'non_inventory', 'bundle'];

    public const GOODS_ACCOUNT_SUBTYPES = ['inventory', 'cogs', 'fixed_asset'];

    /**
     * The goods part of each document's subtotal, in the document's currency.
     *
     * @param list<string> $documentIds the company's own (already loaded through a company-scoped query)
     * @return array<string, string> document id => goods subtotal ("0.00" when it has no goods)
     */
    public function goodsSubtotals(string $companyId, array $documentIds): array
    {
        if ($documentIds === []) {
            return [];
        }
        $goods = DB::table('document_lines as dl')
            ->leftJoin('items as i', fn ($j) => $j->on('i.company_id', '=', 'dl.company_id')->on('i.id', '=', 'dl.item_id'))
            ->join('accounts as a', fn ($j) => $j->on('a.company_id', '=', 'dl.company_id')->on('a.id', '=', 'dl.account_id'))
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'dl.company_id')->on('d.id', '=', 'dl.document_id'))
            ->where('dl.company_id', $companyId)->whereIn('dl.document_id', $documentIds)
            // On a purchase, only cost lines are bought; a sale's lines (on income accounts) all count, as before.
            ->where(fn ($q) => $q->whereNotIn('d.type', LineAccounts::PURCHASE_DOCUMENTS)->orWhere(fn ($q) => LineAccounts::whereCost($q, 'a')))
            ->where(fn ($q) => $q->whereIn('i.type', self::GOODS_ITEM_TYPES)
                ->orWhere(fn ($q) => $q->whereNull('dl.item_id')->whereIn('a.subtype', self::GOODS_ACCOUNT_SUBTYPES)))
            ->groupBy('dl.document_id')
            ->select('dl.document_id')->selectRaw('sum(dl.line_subtotal)::numeric(20,2)::text AS goods')
            ->pluck('goods', 'document_id')->all();

        return array_map(fn (string $id) => (string) ($goods[$id] ?? '0.00'), array_combine($documentIds, $documentIds));
    }

    /**
     * The part of each document's subtotal that is not a purchase (a loan repaid, drawings, income given back: the
     * settlement and income lines of LineAccounts), in the document's currency; "0.00" for a bill of costs only, and
     * always for a sale, whose lines are all on income accounts and all count.
     *
     * @param list<string> $documentIds the company's own (already loaded through a company-scoped query)
     * @return array<string, string>
     */
    public function notPurchasedSubtotals(string $companyId, array $documentIds): array
    {
        if ($documentIds === []) {
            return [];
        }
        $query = DB::table('document_lines as dl')
            ->join('accounts as a', fn ($j) => $j->on('a.company_id', '=', 'dl.company_id')->on('a.id', '=', 'dl.account_id'))
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'dl.company_id')->on('d.id', '=', 'dl.document_id'))
            ->where('dl.company_id', $companyId)->whereIn('dl.document_id', $documentIds)->whereIn('d.type', LineAccounts::PURCHASE_DOCUMENTS);
        $other = LineAccounts::whereNotCost($query, 'a')
            ->groupBy('dl.document_id')
            ->select('dl.document_id')->selectRaw('sum(dl.line_subtotal)::numeric(20,2)::text AS other')
            ->pluck('other', 'document_id')->all();

        return array_map(fn (string $id) => (string) ($other[$id] ?? '0.00'), array_combine($documentIds, $documentIds));
    }

    /**
     * 172: the base of each expense or cash sale, in its own currency: its subtotal (before VAT, after any discount: the
     * lines keep their share of it) less what is not a purchase (a loan repaid, a payment to the tax authority), as goods
     * and services.
     *
     * @param list<string> $documentIds the company's own
     * @return array<string, array{base: string, goods: string, services: string}>
     */
    public function ofDocuments(string $companyId, array $documentIds): array
    {
        if ($documentIds === []) {
            return [];
        }
        $documents = DB::table('documents')->where('company_id', $companyId)->whereIn('id', $documentIds)->get(['id', 'subtotal']);
        $goodsOf = $this->goodsSubtotals($companyId, $documentIds);
        $otherOf = $this->notPurchasedSubtotals($companyId, $documentIds);

        $out = [];
        foreach ($documents as $d) {
            $base = BigDecimal::of((string) $d->subtotal)->minus($otherOf[$d->id] ?? '0');
            $base = $base->isNegative() ? BigDecimal::zero() : $base;
            $goods = BigDecimal::of($goodsOf[$d->id] ?? '0');
            $goods = $goods->isGreaterThan($base) ? $base : $goods;
            $out[$d->id] = ['base' => (string) $base->toScale(2), 'goods' => (string) $goods->toScale(2), 'services' => (string) $base->minus($goods)->toScale(2)];
        }

        return $out;
    }

    /**
     * The base of each payment, in the payment's currency: before VAT, as goods and services.
     *
     * @param list<string> $paymentIds the company's own
     * @return array<string, array{base: string, goods: string, services: string}>
     */
    public function ofPayments(string $companyId, array $paymentIds): array
    {
        if ($paymentIds === []) {
            return [];
        }
        $payments = DB::table('payments')->where('company_id', $companyId)->whereIn('id', $paymentIds)->get(['id', 'amount', 'withholding'])->keyBy('id');
        $allocations = DB::table('payment_allocations as pa')
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'pa.company_id')->on('d.id', '=', 'pa.document_id'))
            ->where('pa.company_id', $companyId)->whereIn('pa.payment_id', $paymentIds)
            ->get(['pa.payment_id', 'pa.document_id', 'pa.amount', 'd.subtotal', 'd.total']);
        $documents = array_values(array_unique($allocations->pluck('document_id')->all()));
        $goodsOf = $this->goodsSubtotals($companyId, $documents);
        $otherOf = $this->notPurchasedSubtotals($companyId, $documents);

        $out = [];
        foreach ($payments as $id => $p) {
            $base = BigDecimal::zero();
            $goods = BigDecimal::zero();
            $allocated = BigDecimal::zero();
            foreach ($allocations->where('payment_id', $id) as $a) {
                $allocated = $allocated->plus((string) $a->amount);
                $total = BigDecimal::of((string) $a->total);
                if (! $total->isPositive()) {
                    continue;
                }
                $purchased = BigDecimal::of((string) $a->subtotal)->minus($otherOf[$a->document_id] ?? '0');
                $base = $base->plus(BigDecimal::of((string) $a->amount)->multipliedBy($purchased)->dividedBy($total, 2, Rounding::down()));
                $goods = $goods->plus(BigDecimal::of((string) $a->amount)->multipliedBy($goodsOf[$a->document_id] ?? '0')->dividedBy($total, 2, Rounding::down()));
            }
            $advance = BigDecimal::of((string) $p->amount)->plus((string) ($p->withholding ?? '0'))->minus($allocated);
            if ($advance->isPositive()) {
                $base = $base->plus($advance);
            }
            $out[$id] = ['base' => (string) $base->toScale(2), 'goods' => (string) $goods->toScale(2), 'services' => (string) $base->minus($goods)->toScale(2)];
        }

        return $out;
    }
}
