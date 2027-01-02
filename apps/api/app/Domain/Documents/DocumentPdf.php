<?php

declare(strict_types=1);

namespace App\Domain\Documents;

use App\Domain\Banking\PaymentMethods;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\PaymentTerm;
use App\Domain\Tenancy\Models\Company;
use App\Http\Controllers\CompanySettingsController;
use App\Support\AmountInWords;
use App\Support\DateFormat;
use Brick\Math\BigDecimal;
use Dompdf\Dompdf;
use Dompdf\Options;
use Illuminate\Support\Facades\DB;

/**
 * One printed layout for the company's documents: invoices, credit notes, quotes, sales orders, cash sales (printed as
 * a sales receipt) and purchase orders. The page is built here from the company's own records, every value escaped,
 * and rendered with nothing fetched from anywhere: no remote files, no scripts, no PHP, fonts from the library only.
 * In order:
 *
 *  1. the letterhead (logo, names, TIN, VAT number, address), then the title, number, dates, the customer's PO number
 *     and the currency;
 *  2. Bill to and Ship to (a purchase order: the supplier, and where the goods are to be delivered);
 *  3. the lines: #, item code, description, quantity, unit, unit price, discount, tax, amount, class and location (a
 *     column nothing fills is left out; a line without its own class or location shows the document's); the money
 *     columns name the currency, "Unit price (USD)";
 *  4. the totals: subtotal, the document's discount, tax for each rate, the total in its currency, the total in the
 *     company's own currency when it is foreign, the deposit (161: a sales order's deposits received), what is still due (a sales receipt: what was paid, and
 *     how), and the total in words;
 *  5. notes, the terms and conditions for that kind of document, how to pay;
 *  6. a place to sign: a quote "Accepted by", a sales order and a purchase order "Authorised by", a sales receipt
 *     "Received by";
 *  7. the footer, and "Page X of Y" on every page. A draft is marked DRAFT across the page, a void one VOID.
 */
final class DocumentPdf
{
    /** 100: whether the logo is drawn (images need PHP's GD); null asks the host. Set only by tests of the page itself. */
    public static ?bool $drawImages = null;

    /** The kinds this layout prints, and what each is called on paper (an invoice's name depends on VAT: title()). */
    public const KINDS = ['invoice', 'credit_note', 'quote', 'sales_order', 'sales_receipt', 'purchase_order'];

    /** Statuses printed with a mark across the page: what is not, or no longer, a live document. */
    private const DRAFTS = ['draft', 'awaiting_approval'];

    /** The terms printed on each kind, from the company's template (CompanySettingsController::template). */
    public const TERMS = ['invoice' => 'terms_invoice', 'credit_note' => 'terms_invoice', 'quote' => 'terms_quote', 'sales_order' => 'terms_sales_order',
        'purchase_order' => 'terms_purchase_order'];

    /** Each kind's built-in method, by name (PaymentMethods::NAMES); a row's own method prints by its name (173). */
    public const METHODS = PaymentMethods::NAMES;

    public function render(Company $company, Document $document): string
    {
        return self::pdf($this->html($company, $document));
    }

    /** The file's name: its number, or what it is when it has none yet ("Quote-draft.pdf"). */
    public static function fileName(Document $document): string
    {
        $number = $document->number !== null && $document->number !== '' ? (string) $document->number
            : ucfirst(str_replace('_', '-', (string) $document->type)) . '-draft';

        return (preg_replace('/[^A-Za-z0-9._-]+/', '-', $number) ?: 'document') . '.pdf';
    }

    /**
     * A page of this layout as a PDF file, with "Page X of Y" at the foot of each page (drawn by the renderer after
     * the layout, so no script runs).
     */
    public static function pdf(string $html): string
    {
        $options = new Options();
        $options->setIsRemoteEnabled(false);
        $options->setIsPhpEnabled(false);
        $options->setIsJavascriptEnabled(false);
        $options->setIsHtml5ParserEnabled(true);
        $options->setDefaultFont('Helvetica');
        $options->setChroot([sys_get_temp_dir()]);   // nothing outside is ever read
        $dompdf = new Dompdf($options);
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper('A4');
        $dompdf->render();
        $canvas = $dompdf->getCanvas();
        $font = $dompdf->getFontMetrics()->getFont('Helvetica');
        if ($font !== null) {
            $canvas->page_text($canvas->get_width() - 100, $canvas->get_height() - 28, 'Page {PAGE_NUM} of {PAGE_COUNT}', $font, 8, [0.33, 0.33, 0.33]);
        }

        return (string) $dompdf->output();
    }

    /** Every value on the page goes through this: escaped as text, never markup. */
    public static function escape(?string $v): string
    {
        return htmlspecialchars((string) $v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /** The accent colour of the company's template (validated as #RRGGBB when saved). */
    public static function accent(Company $company): string
    {
        return CompanySettingsController::template($company->settings['invoice_template'] ?? [])['accent'] ?? '#111111';
    }

    /** The page's styles, in the accent colour. */
    public static function styles(string $accent): string
    {
        return '@page{margin:36pt 36pt 48pt}body{font-family:Helvetica,sans-serif;font-size:10pt;color:#111}h1{font-size:18pt;margin:0 0 4pt}.muted{color:#555}'
            . 'table{width:100%;border-collapse:collapse;margin-top:12pt}th,td{padding:4pt 3pt;border-bottom:0.5pt solid #ccc;text-align:left;vertical-align:top}'
            . 'th{font-size:8.5pt;color:#555}.n{text-align:right}.totals{width:48%;margin-left:52%}.totals td{border:none;padding:2pt 3pt}.total td{font-weight:bold;border-top:1pt solid ' . $accent . '}'
            . 'h1{color:' . $accent . '}thead th{border-bottom:1pt solid ' . $accent . '}.footer{margin-top:18pt;font-size:9pt;color:#555;text-align:center}'
            . '.label{font-size:8.5pt;color:#555;text-transform:uppercase;letter-spacing:0.5pt}.words{margin-top:6pt;font-style:italic}'
            . '.sign td{border:none;padding-top:28pt}.line{border-top:0.5pt solid #111;padding-top:2pt;font-size:8.5pt;color:#555}'
            . '.mark{position:fixed;top:260pt;left:0;width:100%;text-align:center;font-size:110pt;font-weight:bold;color:#888;opacity:0.12}';
    }

    /**
     * Who it is from, at the top left of the page: the logo, the company's names, its TIN (and VAT registration number
     * when $vat), its address and how to reach it.
     */
    public static function letterhead(Company $company, bool $vat): string
    {
        $e = fn (?string $v) => self::escape($v);
        $registration = implode(' · ', array_filter([$company->tin ? 'TIN ' . $e($company->tin) : null, $vat && $company->vat_number ? 'VAT ' . $e($company->vat_number) : null]));
        $address = implode(', ', array_filter([$company->address_line1 ?? null, $company->address_line2 ?? null, $company->city ?? null]));
        $contactLine = implode(' · ', array_filter([$company->phone ?? null, $company->email ?? null]));
        // 100: the logo, from the company's own row, as a data: URI (nothing is fetched); only where images can be drawn.
        $logo = (self::$drawImages ?? extension_loaded('gd')) ? app(\App\Domain\Tenancy\CompanyLogo::class)->dataUri((string) $company->getKey()) : null;

        return ($logo ? '<img src="' . $e($logo) . '" style="max-height:48pt;max-width:160pt;margin-bottom:4pt"><br>' : '')
            . '<h1>' . $e((string) ($company->trading_name ?: $company->legal_name)) . '</h1>'
            . ($company->trading_name ? '<div>' . $e($company->legal_name) . '</div>' : '')
            . ($registration !== '' ? '<div>' . $registration . '</div>' : '')
            . ($address !== '' ? '<div class="muted">' . $e($address) . '</div>' : '')
            . ($contactLine !== '' ? '<div class="muted">' . $e($contactLine) . '</div>' : '');
    }

    /**
     * What the document is called on paper: a credit note, a quote, a sales order, or (120) a tax invoice when the
     * company is registered for VAT on its date, else an invoice. The PDF and the page on screen say the same.
     */
    public static function title(Company $company, Document $document): string
    {
        return match ($document->type) {
            'credit_note' => 'Credit note',
            'quote' => 'Quote',
            'sales_order' => 'Sales order',
            'sales_receipt' => 'Sales receipt',
            'purchase_order' => 'Purchase order',
            default => \App\Domain\Tax\VatRegistration::on($company, $document->issue_date->format('Y-m-d')) ? 'Tax invoice' : 'Invoice',
        };
    }

    public function html(Company $company, Document $document): string
    {
        $document->loadMissing(['lines', 'contact:id,name,tax_id', 'einvoiceSubmissions']);
        $e = fn (?string $v) => self::escape($v);
        $money = fn ($v) => number_format((float) $v, 2);
        $date = fn ($v) => $e((string) DateFormat::format($v, $company));
        $type = (string) $document->type;
        $invoice = $type === 'invoice';
        $purchase = $type === 'purchase_order';
        $receipt = $type === 'sales_receipt';
        // 120: a company registered for VAT on the document's date prints its VAT registration number.
        $vat = \App\Domain\Tax\VatRegistration::on($company, $document->issue_date->format('Y-m-d'));
        $title = self::title($company, $document);
        $clearance = $document->einvoiceSubmissions->firstWhere('status', 'cleared')?->clearance_number;
        $template = CompanySettingsController::template($company->settings['invoice_template'] ?? []);
        $base = (string) $company->base_currency;
        $foreign = $document->currency !== $base && bccomp((string) $document->fx_rate, '1', 6) !== 0;

        // 1. Who it is to, what it is, its dates.
        [$dated, $until] = match ($type) {
            'quote' => ['Quote date', 'Expiration date'],
            'sales_order' => ['Order date', 'Delivery date'],
            'purchase_order' => ['Order date', 'Expected date'],
            'credit_note', 'sales_receipt' => ['Date', null],
            default => ['Invoice date', 'Due date'],
        };
        // 111: the custom fields set to print, each with its value.
        $printed = implode('', array_map(fn (array $f) => '<div>' . $e($f['name']) . ' ' . $e((string) $document->custom_fields[$f['name']]) . '</div>',
            array_filter(\App\Domain\Sales\FormContent::of($company)['custom_fields'], fn (array $f) => $f['print'] && ($document->custom_fields[$f['name']] ?? '') !== '')));
        // 109: the term it is on, printed beside the due date (a term turned off still reads).
        $termName = $document->payment_terms_id ? PaymentTerm::query()->whereKey($document->payment_terms_id)->value('name') : null;
        // 173: the company's method by its name (one switched off since still reads); a built-in one in a sentence in small letters.
        $methodName = $document->payment_method ? PaymentMethods::name($document->payment_method_id, $document->payment_method) : null;
        $paidBy = $methodName === null ? null : ($methodName === PaymentMethods::kindName($document->payment_method) ? strtolower($methodName) : $methodName);
        $original = $document->original_document_id ? DB::table('documents')->where(['company_id' => $company->getKey(), 'id' => $document->original_document_id])->value('number') : null;
        $heading = '<h1>' . $title . ($document->number ? ' ' . $e($document->number) : '') . '</h1>'
            . '<div>' . $dated . ' ' . $date($document->issue_date) . '</div>'
            . ($termName !== null ? '<div>Terms ' . $e($termName) . '</div>' : '')
            . ($until !== null && $document->due_date ? '<div>' . $until . ' ' . $date($document->due_date) . '</div>' : '')
            . ($document->reference && $type !== 'credit_note' ? '<div>' . ($purchase || $receipt ? 'Reference ' : "Customer's PO no. ") . $e($document->reference) . '</div>' : '')
            . ($receipt && $methodName !== null ? '<div>Payment method ' . $e($methodName) . '</div>' : '')
            . '<div>Currency ' . $e($document->currency) . '</div>'
            . $printed
            . ($original ? '<div>Corrects invoice ' . $e($original) . '</div>' : '');

        // 2. Bill to with its address as printed, and Ship to with how it ships, side by side. A purchase order is to the
        //    supplier, for goods delivered to the company: its own address on the order, else the warehouse they go to.
        if ($purchase) {
            $warehouse = $document->warehouse_id ? DB::table('warehouses')->where(['company_id' => $company->getKey(), 'id' => $document->warehouse_id])->value('name') : null;
            $ours = implode("\n", array_filter([(string) ($company->trading_name ?: $company->legal_name), $warehouse,
                implode(', ', array_filter([$company->address_line1 ?? null, $company->address_line2 ?? null, $company->city ?? null]))]));
            $deliverTo = $document->shipping_address ?: $ours;
        }
        $parties = '<table style="margin:10pt 0 0"><tr><td style="border:none;width:50%"><span class="label">' . ($purchase ? 'Supplier' : ($receipt ? 'Sold to' : 'Bill to')) . '</span><br><strong>' . $e($document->contact?->name) . '</strong>'
            . ($document->contact?->tax_id ? '<br>TIN ' . $e($document->contact->tax_id) : '')
            . ($document->billing_address ? '<br>' . nl2br($e($document->billing_address)) : '') . '</td>'
            . ($purchase
                ? '<td style="border:none;width:50%"><span class="label">Deliver to</span><br>' . nl2br($e($deliverTo)) . '</td>'
                : ($document->shipping_address || $document->ship_via || $document->tracking_number
                ? '<td style="border:none;width:50%"><span class="label">Ship to</span><br>' . nl2br($e((string) ($document->shipping_address ?: $document->billing_address)))
                    . ($document->ship_via ? '<br>Ship via ' . $e($document->ship_via) : '')
                    . ($document->ship_date ? '<br>Shipping date ' . $date($document->ship_date) : '')
                    . ($document->tracking_number ? '<br>Tracking no. ' . $e($document->tracking_number) : '') . '</td>'
                : '<td style="border:none;width:50%"></td>'))
            . '</tr></table>';

        // 3. The lines. A column nothing fills is left out.
        $lines = $document->lines->sortBy('line_no')->values();
        $itemIds = $lines->pluck('item_id')->filter()->unique()->values()->all();
        $items = $itemIds === [] ? collect() : DB::table('items')->where('company_id', $company->getKey())->whereIn('id', $itemIds)->get(['id', 'sku', 'unit'])->keyBy('id');
        $rateIds = $lines->pluck('tax_rate_id')->filter()->unique()->values()->all();
        $rates = $rateIds === [] ? collect() : DB::table('tax_rates')->where('company_id', $company->getKey())->whereIn('id', $rateIds)->get(['id', 'name'])->keyBy('id');
        $code = fn ($l) => $l->item_id ? ($items[$l->item_id]->sku ?? null) : null;
        $unit = fn ($l) => $l->unit_name ?? ($l->item_id ? ($items[$l->item_id]->unit ?? null) : null);
        $showCode = $lines->contains(fn ($l) => $code($l) !== null && $code($l) !== '');
        $showUnit = $lines->contains(fn ($l) => $unit($l) !== null && $unit($l) !== '');
        $showDiscount = $lines->contains(fn ($l) => bccomp((string) $l->discount_rate, '0', 6) > 0);
        $showTax = ! $document->out_of_scope && $lines->contains(fn ($l) => $l->tax_rate_id !== null);
        // Step 8: the class and location of each line, else the document's (one to each transaction, or before).
        $classOf = fn ($l) => $l->class_id ?? $document->class_id;
        $locationOf = fn ($l) => $l->location_id ?? $document->location_id;
        $dimIds = $lines->flatMap(fn ($l) => [$classOf($l), $locationOf($l)])->filter()->unique()->values()->all();
        $dims = $dimIds === [] ? collect() : DB::table('dimensions')->where('company_id', $company->getKey())->whereIn('id', $dimIds)->pluck('name', 'id');
        $showClass = $lines->contains(fn ($l) => $classOf($l) !== null);
        $showLocation = $lines->contains(fn ($l) => $locationOf($l) !== null);
        $cur = $e((string) $document->currency);
        $qty = fn ($v) => $e(rtrim(rtrim((string) $v, '0'), '.'));
        $rows = '';
        foreach ($lines as $i => $l) {
            $rows .= '<tr><td class="muted">' . ($i + 1) . '</td>'
                . ($showCode ? '<td>' . $e($code($l)) . '</td>' : '')
                // 111: the service date under the description.
                . '<td>' . nl2br($e($l->description)) . ($l->service_date ? '<div class="muted">Service date ' . $date($l->service_date) . '</div>' : '') . '</td>'
                . '<td class="n">' . $qty($l->quantity) . '</td>'
                . ($showUnit ? '<td>' . $e($unit($l)) . '</td>' : '')
                . '<td class="n">' . $money($l->unit_price) . '</td>'
                . ($showDiscount ? '<td class="n">' . (bccomp((string) $l->discount_rate, '0', 6) > 0 ? $qty(bcmul((string) $l->discount_rate, '100', 4)) . '%' : '') . '</td>' : '')
                . ($showTax ? '<td>' . $e($l->tax_rate_id ? ($rates[$l->tax_rate_id]->name ?? '') : 'No tax') . '</td>' : '')
                . '<td class="n">' . $money($l->line_subtotal) . '</td>'
                . ($showClass ? '<td>' . $e($classOf($l) ? ($dims[$classOf($l)] ?? '') : '') . '</td>' : '')
                . ($showLocation ? '<td>' . $e($locationOf($l) ? ($dims[$locationOf($l)] ?? '') : '') . '</td>' : '')
                . '</tr>';
        }
        $head = '<tr><th>#</th>' . ($showCode ? '<th>Item code</th>' : '') . '<th>Description</th><th class="n">Qty</th>' . ($showUnit ? '<th>Unit</th>' : '')
            . '<th class="n">Unit price (' . $cur . ')</th>' . ($showDiscount ? '<th class="n">Discount</th>' : '') . ($showTax ? '<th>Tax</th>' : '') . '<th class="n">Amount (' . $cur . ')</th>'
            . ($showClass ? '<th>Class</th>' : '') . ($showLocation ? '<th>Location</th>' : '') . '</tr>';

        // 4. The totals. 113: a discount before tax shows the subtotal before it, the discount, and what tax is on.
        $totals = bccomp((string) $document->discount_total, '0', 2) > 0
            ? '<tr><td>Subtotal</td><td class="n">' . $money(bcadd((string) $document->subtotal, (string) $document->discount_total, 2)) . '</td></tr>'
                . '<tr><td>Discount' . ($document->discount_type === 'percent' ? ' (' . $qty($document->discount_value) . '%)' : '') . '</td><td class="n">-' . $money($document->discount_total) . '</td></tr>'
                . '<tr><td>Taxable subtotal</td><td class="n">' . $money($document->subtotal) . '</td></tr>'
            : '<tr><td>Subtotal</td><td class="n">' . $money($document->subtotal) . '</td></tr>';
        // 180: the tax withheld on a bill, an invoice or a credit, line by line under the subtotal, as on the screen.
        $withheldOn = (string) ($document->withholding ?? '0');
        $lessWithheld = in_array($type, ['invoice', 'bill', 'credit_note', 'vendor_credit'], true) && bccomp($withheldOn, '0', 2) > 0;
        if ($lessWithheld) {
            foreach ($document->withholdings()->get() as $w) {
                $totals .= '<tr><td>' . $e($w->name) . ($w->base !== null ? ' on ' . $money($w->base) : '') . '</td><td class="n">-' . $money($w->amount) . '</td></tr>';
            }
        }
        if ($document->out_of_scope) {
            $totals .= '<tr><td>Out of scope of tax</td><td class="n"></td></tr>';   // 110: said instead of a tax line
        } else {
            // Tax for each rate, as the lines carry it; one line "Tax" when no rate is named.
            $byRate = [];
            foreach ($lines as $l) {
                if ($l->tax_rate_id !== null) {
                    $byRate[$l->tax_rate_id] = bcadd($byRate[$l->tax_rate_id] ?? '0', (string) $l->line_tax, 2);
                }
            }
            if ($byRate !== [] && bccomp(array_reduce($byRate, fn ($t, $v) => bcadd($t, $v, 2), '0'), (string) $document->tax_total, 2) === 0) {
                foreach ($byRate as $id => $amount) {
                    $totals .= '<tr><td>' . $e($rates[$id]->name ?? 'Tax') . '</td><td class="n">' . $money($amount) . '</td></tr>';
                }
            } else {
                $totals .= '<tr><td>Tax</td><td class="n">' . $money($document->tax_total) . '</td></tr>';
            }
        }
        $totals .= '<tr class="total"><td>Total</td><td class="n">' . $e($document->currency) . ' ' . $money($document->total) . '</td></tr>';
        if ($foreign) {
            $inBase = (string) BigDecimal::of((string) $document->total)->multipliedBy((string) $document->fx_rate)->toScale(2, \App\Domain\Ledger\Rounding::halfUp());
            $totals .= '<tr><td class="muted">Total in ' . $e($base) . ' (rate ' . $e(rtrim(rtrim((string) $document->fx_rate, '0'), '.')) . ')</td><td class="n muted">' . $e($base) . ' ' . $money($inBase) . '</td></tr>';
        }
        // 180: the total stays what was sold or bought; what is due is the rest after the tax withheld.
        if ($lessWithheld) {
            $totals .= '<tr><td>Less tax withheld' . ($document->withholding_certificate ? ' (certificate ' . $e($document->withholding_certificate) . ')' : '') . '</td>'
                . '<td class="n">-' . $money($withheldOn) . '</td></tr>';
            if (! ($invoice && in_array($document->status, ['posted', 'part_paid', 'paid'], true))) {   // a posted invoice says its balance due below
                $totals .= '<tr><td><strong>Total less tax withheld</strong></td><td class="n"><strong>' . $e($document->currency) . ' '
                    . $money(bcsub((string) $document->total, $withheldOn, 2)) . '</strong></td></tr>';
            }
        }
        // A cash sale was paid in full when it was made: its receipt says so, and how.
        if ($receipt && in_array($document->status, ['posted', 'part_paid', 'paid'], true)) {
            // 172: the tax the customer withheld, with their certificate's number, and the rest paid.
            $withheld = (string) ($document->withholding ?? '0');
            if (bccomp($withheld, '0', 2) > 0) {
                $totals .= '<tr><td>Tax withheld by you' . ($document->withholding_certificate ? ' (certificate ' . $e($document->withholding_certificate) . ')' : '') . '</td>'
                    . '<td class="n">' . $e($document->currency) . ' ' . $money($withheld) . '</td></tr>';
            }
            $totals .= '<tr><td>Paid' . ($paidBy !== null ? ' by ' . $e($paidBy) : '') . '</td>'
                . '<td class="n">' . $e($document->currency) . ' ' . $money(bcsub((string) $document->total, bccomp($withheld, '0', 2) > 0 ? $withheld : '0', 2)) . '</td></tr>'
                . '<tr><td><strong>Balance due</strong></td><td class="n"><strong>' . $e($document->currency) . ' 0.00</strong></td></tr>';
        }
        // 113: the deposit taken with it, above what is still due.
        if (bccomp((string) $document->deposit_amount, '0', 2) > 0) {
            $totals .= '<tr><td>Deposit</td><td class="n">-' . $money($document->deposit_amount) . '</td></tr>';
        }
        // 161: a sales order's deposits received (not reversed), and what is still to be paid.
        if ($document->type === 'sales_order') {
            $paid = app(\App\Domain\Sales\OrderDeposits::class)->of($document);
            if (bccomp($paid['received'], '0', 2) > 0) {
                $totals .= '<tr><td>Deposit received</td><td class="n">-' . $money($paid['received']) . '</td></tr>'
                    . '<tr><td><strong>Still to pay</strong></td><td class="n"><strong>' . $e($document->currency) . ' ' . $money($paid['still_to_pay']) . '</strong></td></tr>';
            }
        }
        if ($invoice && in_array($document->status, ['posted', 'part_paid', 'paid'], true)) {
            $totals .= '<tr><td><strong>Balance due</strong></td><td class="n"><strong>' . $e($document->currency) . ' ' . $money($document->amount_due) . '</strong></td></tr>';
        }
        $words = bccomp((string) $document->total, '0', 2) >= 0
            ? '<p class="words">' . $e(AmountInWords::amount(number_format((float) $document->total, 2, '.', ''), (string) $document->currency)) . '</p>' : '';

        // 5. Notes, terms, how to pay.
        $terms = $template[self::TERMS[$type] ?? 'terms_invoice'] ?? null;
        $after = ($clearance ? '<p>Registered with the tax authority: ' . $e((string) $clearance) . '</p>' : '')
            . ($document->notes ? '<p class="muted">' . nl2br($e($document->notes)) . '</p>' : '')
            . ($terms ? '<p><strong>Terms and conditions</strong><br>' . nl2br($e($terms)) . '</p>' : '')
            . ($template['payment_details'] && $invoice ? '<p><strong>How to pay</strong><br>' . nl2br($e($template['payment_details'])) . '</p>' : '');

        // 6. A place to sign.
        $signer = match ($type) { 'quote' => 'Accepted by', 'sales_order', 'purchase_order' => 'Authorised by', 'sales_receipt' => 'Received by', default => null };
        $sign = $signer === null ? '' : '<table class="sign"><tr><td style="width:46%"><strong>' . $signer . '</strong></td><td style="width:8%"></td><td style="width:46%"></td></tr>'
            . '<tr><td><div class="line">Name and signature</div></td><td></td><td><div class="line">Date</div></td></tr></table>';

        // 7. The mark across a draft or a void document, and the footer.
        $mark = $document->status === 'void' ? 'VOID' : (in_array($document->status, self::DRAFTS, true) ? 'DRAFT' : null);

        return '<!doctype html><html><head><meta charset="utf-8"><style>' . self::styles(self::accent($company)) . '</style></head><body>'
            . ($mark !== null ? '<div class="mark">' . $mark . '</div>' : '')
            . '<table style="margin:0"><tr><td style="border:none">' . self::letterhead($company, $vat) . '</td><td style="border:none;text-align:right">' . $heading . '</td></tr></table>'
            . $parties
            . '<table><thead>' . $head . '</thead><tbody>' . $rows . '</tbody></table>'
            . '<table class="totals">' . $totals . '</table>'
            . $words
            . $after
            . $sign
            . ($template['footer'] ? '<p class="footer">' . $e($template['footer']) . '</p>' : '')
            . '</body></html>';
    }
}
