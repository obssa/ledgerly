<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\CountryPack;
use Illuminate\Support\Facades\DB;

/**
 * Before a tax return is filed (step 8 of the assistant): what in the period's documents is worth a look, read from
 * them. It changes nothing and blocks nothing. A finding that rests on a rule of the country pack says so, because a
 * licensed tax adviser must confirm every rate and threshold of the pack before it is relied on.
 *
 *   vat_without_tin   VAT claimed on a bill or expense from a supplier with no tax number recorded
 *   zero_or_exempt    sales at a 0% or exempt VAT rate, which need their evidence kept (export papers, exemption)
 *   drafts            documents dated in the period and not posted: not in the return until they are
 *   withholding       payments to suppliers above the country's threshold with nothing withheld
 *
 * Every query is the query builder with bound values.
 */
final class TaxPreCheck
{
    /** The documents named in a finding; the finding counts them all. */
    public const LISTED = 5;

    private const ADVISER = 'From the country pack: your tax adviser is to confirm this rule.';

    /** @return list<array{key: string, message: string, reason: string, adviser: bool, items: list<array{label: string, note: string, link: string}>}> */
    public function for(Company $company, string $kind, string $from, string $to): array
    {
        $id = (string) $company->getKey();
        $out = [];
        if ($kind === 'vat') {
            $out[] = $this->vatWithoutTin($id, $company->base_currency, $from, $to);
            $out[] = $this->zeroOrExempt($id, $company->base_currency, $from, $to);
        }
        $out[] = $this->drafts($id, $from, $to);
        if ($kind === 'vat' || $kind === 'withholding') {
            $out[] = $this->withholding($company, $from, $to);
        }

        return array_values(array_filter($out));
    }

    private function vatWithoutTin(string $id, string $base, string $from, string $to): ?array
    {
        $rows = DB::table('documents as d')
            ->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'd.company_id')->on('c.id', '=', 'd.contact_id'))
            ->join('document_lines as l', fn ($j) => $j->on('l.company_id', '=', 'd.company_id')->on('l.document_id', '=', 'd.id'))
            ->join('tax_rates as t', fn ($j) => $j->on('t.company_id', '=', 'l.company_id')->on('t.id', '=', 'l.tax_rate_id'))
            ->where('d.company_id', $id)->whereIn('d.type', ['bill', 'expense'])->whereIn('d.status', ['posted', 'part_paid', 'paid'])
            ->whereBetween('d.issue_date', [$from, $to])->where('t.kind', 'vat')->where('l.line_tax', '>', 0)
            ->where(fn ($q) => $q->whereNull('c.tax_id')->orWhere('c.tax_id', ''))
            ->groupBy('d.id', 'd.type', 'd.number', 'd.issue_date', 'c.name')->orderBy('d.issue_date')
            ->select(['d.id', 'd.type', 'd.number', 'c.name'])->selectRaw('sum(l.line_tax * d.fx_rate)::numeric(20,2)::text AS vat')->get();
        if ($rows->isEmpty()) {
            return null;
        }
        $vat = $rows->reduce(fn (string $s, $r) => bcadd($s, (string) $r->vat, 2), '0.00');

        return ['key' => 'vat_without_tin', 'message' => "{$vat} {$base} of VAT is claimed on {$rows->count()} " . ($rows->count() === 1 ? 'bill or expense' : 'bills and expenses') . ' from suppliers with no tax number recorded.',
            'reason' => "VAT paid is usually claimed back only with a tax invoice that shows the supplier's TIN. Add each supplier's TIN from their invoice, or take the VAT out of the claim.",
            'adviser' => false,
            'items' => $rows->take(self::LISTED)->map(fn ($r) => ['label' => trim("{$r->number} {$r->name}"), 'note' => "{$r->vat} {$base} VAT",
                'link' => ($r->type === 'expense' ? '/expenses/' : '/bills/') . $r->id])->values()->all()];
    }

    private function zeroOrExempt(string $id, string $base, string $from, string $to): ?array
    {
        $rows = DB::table('documents as d')
            ->join('document_lines as l', fn ($j) => $j->on('l.company_id', '=', 'd.company_id')->on('l.document_id', '=', 'd.id'))
            ->join('tax_rates as t', fn ($j) => $j->on('t.company_id', '=', 'l.company_id')->on('t.id', '=', 'l.tax_rate_id'))
            ->where('d.company_id', $id)->whereIn('d.type', ['invoice', 'sales_receipt'])->whereIn('d.status', ['posted', 'part_paid', 'paid'])
            ->whereBetween('d.issue_date', [$from, $to])->where('t.kind', 'vat')->where('t.rate', 0)
            ->groupBy('t.code', 't.name')->orderBy('t.code')
            ->select(['t.code', 't.name'])->selectRaw('count(DISTINCT d.id) AS documents, sum(l.line_subtotal * d.fx_rate)::numeric(20,2)::text AS amount')->get();
        if ($rows->isEmpty()) {
            return null;
        }
        $n = (int) $rows->sum('documents');

        return ['key' => 'zero_or_exempt', 'message' => "{$n} sale" . ($n === 1 ? ' is' : 's are') . ' at a 0% or exempt VAT rate.',
            'reason' => 'Each needs its evidence kept with it: export papers for a zero-rated sale, the exemption for an exempt one. Check the rate is the right one for each.',
            'adviser' => true,
            'items' => $rows->map(fn ($r) => ['label' => (string) $r->name, 'note' => "{$r->documents} document" . ((int) $r->documents === 1 ? '' : 's') . ", {$r->amount} {$base}",
                'link' => "/reports/sales?range=custom&from={$from}&to={$to}"])->values()->all()];
    }

    private function drafts(string $id, string $from, string $to): ?array
    {
        $rows = DB::table('documents')->where('company_id', $id)->whereIn('type', ['invoice', 'credit_note', 'sales_receipt', 'bill', 'vendor_credit', 'expense'])
            ->whereIn('status', ['draft', 'awaiting_approval'])->whereBetween('issue_date', [$from, $to])
            ->groupBy('type')->select('type')->selectRaw('count(*) AS n')->orderBy('type')->get();
        if ($rows->isEmpty()) {
            return null;
        }
        $n = (int) $rows->sum('n');
        $names = ['invoice' => 'invoice', 'credit_note' => 'credit note', 'sales_receipt' => 'cash sale', 'bill' => 'bill', 'vendor_credit' => 'supplier credit', 'expense' => 'expense'];
        $links = ['invoice' => '/invoices', 'credit_note' => '/invoices', 'sales_receipt' => '/sales-receipts?status=draft', 'bill' => '/bills', 'vendor_credit' => '/bills', 'expense' => '/expenses?status=draft'];

        return ['key' => 'drafts', 'message' => "{$n} document" . ($n === 1 ? ' is' : 's are') . ' dated in the period and not posted.',
            'reason' => 'A draft or a document waiting for approval is not in the books, so it is not in this return. Post it, or move its date, before filing.',
            'adviser' => false,
            'items' => $rows->map(fn ($r) => ['label' => "{$r->n} " . $names[$r->type] . ((int) $r->n === 1 ? '' : 's'), 'note' => 'not posted', 'link' => $links[$r->type]])->values()->all()];
    }

    private function withholding(Company $company, string $from, string $to): ?array
    {
        $rule = CountryPack::load($company->country_code)->rules['withholding'] ?? null;
        $above = is_array($rule) ? array_values(array_filter([$rule['services_above'] ?? null, $rule['goods_above'] ?? null], fn ($v) => is_string($v))) : [];
        if ($above === []) {
            return null;
        }
        usort($above, fn (string $a, string $b) => bccomp($a, $b, 2));
        $base = $company->base_currency;
        $rows = DB::table('payments as p')->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'p.company_id')->on('c.id', '=', 'p.contact_id'))
            ->where('p.company_id', (string) $company->getKey())->where(['p.direction' => 'out', 'p.status' => 'posted'])->where('p.withholding', 0)
            // 180: a payment of a bill that carries its withholding has it already: on the bill, not on the payment.
            ->whereNotExists(fn ($q) => $q->from('payment_allocations as a')
                ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'a.company_id')->on('d.id', '=', 'a.document_id'))
                ->whereColumn('a.company_id', 'p.company_id')->whereColumn('a.payment_id', 'p.id')->where('d.withholding', '>', 0))
            ->where('c.withholding_exempt', false)->whereBetween('p.payment_date', [$from, $to])
            ->whereRaw('p.amount * p.fx_rate > ?', [$above[0]])
            ->orderBy('p.payment_date')->get(['p.id', 'p.payment_date', 'p.amount', 'p.currency', 'c.name']);
        if ($rows->isEmpty()) {
            return null;
        }
        $limits = is_array($rule) ? trim((isset($rule['services_above']) ? "{$rule['services_above']} {$base} for services" : '') . (isset($rule['services_above'], $rule['goods_above']) ? ' or ' : '')
            . (isset($rule['goods_above']) ? "{$rule['goods_above']} {$base} for goods" : '')) : '';

        return ['key' => 'withholding', 'message' => "{$rows->count()} payment" . ($rows->count() === 1 ? '' : 's') . " to suppliers above {$above[0]} {$base} had nothing withheld.",
            'reason' => "Withholding is usually due on one payment above {$limits}, unless the supplier holds an exemption. Check each, and record what was withheld on the payment.",
            'adviser' => true,
            'items' => $rows->take(self::LISTED)->map(fn ($r) => ['label' => (string) $r->name, 'note' => "{$r->amount} {$r->currency} on " . substr((string) $r->payment_date, 0, 10),
                'link' => "/payments-made/{$r->id}"])->values()->all()];
    }

    /** The words for a finding that rests on a country rule. */
    public static function adviserNote(): string
    {
        return self::ADVISER;
    }
}
