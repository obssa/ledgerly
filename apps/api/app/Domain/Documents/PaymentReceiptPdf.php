<?php

declare(strict_types=1);

namespace App\Domain\Documents;

use App\Domain\Banking\PaymentMethods;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Company;
use App\Support\AmountInWords;
use App\Support\DateFormat;
use Illuminate\Support\Facades\DB;

/**
 * A payment received, on paper: the receipt the customer is given. The same letterhead, styles, accent colour and
 * "Page X of Y" as every printed document (DocumentPdf), and in order:
 *
 *  1. "Payment receipt", its date, how it was paid, its reference (and cheque number), the currency;
 *  2. who it was received from;
 *  3. what it paid: each invoice with its date, its total and the amount of this payment applied to it, and what was
 *     applied to amounts owed by journal;
 *  4. the amount received, the tax the customer withheld, what is not applied yet (the customer's credit), and the
 *     amount received in words;
 *  5. a place for whoever received it to sign. A reversed payment prints marked VOID, with the day it was reversed.
 *
 * Built from the company's own records through company-scoped queries; every value escaped. Nothing here writes.
 */
final class PaymentReceiptPdf
{
    public function render(Company $company, Payment $payment): string
    {
        return DocumentPdf::pdf($this->html($company, $payment));
    }

    /** "Receipt-2026-11-12-Kaldis-Coffee.pdf": a payment has no number of its own, so its date and who paid. */
    public static function fileName(Payment $payment): string
    {
        $name = 'Receipt-' . $payment->payment_date->format('Y-m-d') . '-' . (string) ($payment->contact?->name ?? 'customer');

        return trim((string) preg_replace('/[^A-Za-z0-9._-]+/', '-', $name), '-') . '.pdf';
    }

    public function html(Company $company, Payment $payment): string
    {
        $payment->loadMissing('contact:id,name,tax_id');
        $e = fn (?string $v) => DocumentPdf::escape($v);
        $money = fn ($v) => number_format((float) $v, 2);
        $date = fn ($v) => $e((string) DateFormat::format($v, $company));
        $currency = (string) $payment->currency;
        $companyId = (string) $company->getKey();
        $vat = \App\Domain\Tax\VatRegistration::on($company, $payment->payment_date->format('Y-m-d'));
        $template = \App\Http\Controllers\CompanySettingsController::template($company->settings['invoice_template'] ?? []);

        // 1. What it is.
        $heading = '<h1>Payment receipt</h1>'
            . '<div>Date ' . $date($payment->payment_date) . '</div>'
            . '<div>Payment method ' . $e(PaymentMethods::name($payment->payment_method_id, $payment->method)) . '</div>'   // 173: by the company's name for it
            . ($payment->reference ? '<div>Reference ' . $e((string) $payment->reference) . '</div>' : '')
            . ($payment->cheque_number ? '<div>Cheque no. ' . $e((string) $payment->cheque_number) . '</div>' : '')
            . '<div>Currency ' . $e($currency) . '</div>';

        // 2. From whom.
        $from = '<table style="margin:10pt 0 0"><tr><td style="border:none"><span class="label">Received from</span><br><strong>' . $e($payment->contact?->name) . '</strong>'
            . ($payment->contact?->tax_id ? '<br>TIN ' . $e((string) $payment->contact->tax_id) : '') . '</td></tr></table>';

        // 3. What it paid.
        $paid = DB::table('payment_allocations as a')->join('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $companyId, 'a.payment_id' => $payment->getKey(), 'd.company_id' => $companyId])
            ->orderBy('d.issue_date')->orderBy('d.number')
            ->get(['d.number', 'd.type', 'd.issue_date', 'd.total', 'd.currency', 'a.amount']);
        $onItems = (string) DB::table('open_item_applications')->where(['company_id' => $companyId, 'payment_id' => $payment->getKey()])->whereNull('reversed_at')->sum('amount');
        $rows = '';
        $applied = '0';
        foreach ($paid as $i => $p) {
            $applied = bcadd($applied, (string) $p->amount, 2);
            $rows .= '<tr><td class="muted">' . ($i + 1) . '</td><td>' . ($p->type === 'invoice' ? 'Invoice ' : '') . $e((string) $p->number) . '</td><td>' . $date($p->issue_date) . '</td>'
                . '<td class="n">' . $e((string) $p->currency) . ' ' . $money($p->total) . '</td><td class="n">' . $money($p->amount) . '</td></tr>';
        }
        if (bccomp($onItems, '0', 2) > 0) {
            $applied = bcadd($applied, $onItems, 2);
            $rows .= '<tr><td class="muted">' . ($paid->count() + 1) . '</td><td colspan="3">Amounts owed by journal entry</td><td class="n">' . $money($onItems) . '</td></tr>';
        }
        $table = $rows === '' ? '<p class="muted">' . $e("Not applied to an invoice: it is the customer's credit.") . '</p>'
            : '<table><thead><tr><th>#</th><th>Paid for</th><th>Dated</th><th class="n">Total</th><th class="n">Paid now</th></tr></thead><tbody>' . $rows . '</tbody></table>';

        // 4. The amounts.
        $reversed = $payment->status !== 'posted';
        $left = $reversed ? '0.00' : $payment->unallocated();
        $totals = '<tr class="total"><td>Amount received</td><td class="n">' . $e($currency) . ' ' . $money($payment->amount) . '</td></tr>'
            . (bccomp((string) $payment->withholding, '0', 2) > 0 ? '<tr><td>Tax withheld by the customer</td><td class="n">' . $money($payment->withholding) . '</td></tr>' : '')
            . ($rows !== '' ? '<tr><td>Applied</td><td class="n">' . $money($applied) . '</td></tr>' : '')
            . (bccomp($left, '0', 2) > 0 ? '<tr><td>Not applied yet (credit)</td><td class="n">' . $money($left) . '</td></tr>' : '');
        $words = '<p class="words">' . $e(AmountInWords::amount(number_format((float) $payment->amount, 2, '.', ''), $currency)) . '</p>';

        // 5. A place to sign, and the mark on a reversed payment.
        $sign = '<table class="sign"><tr><td style="width:46%"><strong>Received by</strong></td><td style="width:8%"></td><td style="width:46%"></td></tr>'
            . '<tr><td><div class="line">Name and signature</div></td><td></td><td><div class="line">Date</div></td></tr></table>';

        return '<!doctype html><html><head><meta charset="utf-8"><style>' . DocumentPdf::styles(DocumentPdf::accent($company)) . '</style></head><body>'
            . ($reversed ? '<div class="mark">VOID</div>' : '')
            . '<table style="margin:0"><tr><td style="border:none">' . DocumentPdf::letterhead($company, $vat) . '</td><td style="border:none;text-align:right">' . $heading . '</td></tr></table>'
            . ($reversed ? '<p style="color:#b00020;font-weight:bold">VOID: this payment was reversed' . ($payment->bounced_on ? ' (the cheque bounced on ' . $date($payment->bounced_on) . ')' : '') . '.</p>' : '')
            . $from
            . $table
            . '<table class="totals">' . $totals . '</table>'
            . $words
            . $sign
            . ($template['footer'] ? '<p class="footer">' . $e($template['footer']) . '</p>' : '')
            . '</body></html>';
    }
}
