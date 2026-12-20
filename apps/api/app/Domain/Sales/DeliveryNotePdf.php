<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Inventory\Models\Item;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Support\DateFormat;

/**
 * Module 2: a delivery note on paper, to go with the goods and come back signed. No prices, amounts, tax or totals:
 * what goes, to whom, and two signatures ("Delivered by", "Received by", received in good condition).
 *
 * Two kinds print here, on the same page:
 *   - from a posted invoice or cash sale: its goods, with its number and date as the reference. It moves nothing and
 *     posts nothing; the invoice or cash sale already took its stock out.
 *   - a stock-moving delivery note (DN-, 071): what left on it, with its sales order, waybill and warehouse. A void
 *     note still prints, marked VOID across the page with its reason, so a copy for the file never reads as live.
 *
 * The page is DocumentPdf's: the same letterhead (logo, names, TIN, address), styles and accent colour, rendered by
 * the same locked-down renderer (nothing fetched, no scripts). Every value is escaped. Nothing here writes.
 */
final class DeliveryNotePdf
{
    /** Item kinds a delivery note lists: goods (stock, non-stock and bundles). A service is not handed over. */
    private const GOODS = ['inventory', 'non_inventory', 'bundle'];

    /** @param array<string, mixed> $page from ofDocument() or ofNote() */
    public function render(Company $company, array $page): string
    {
        return DocumentPdf::pdf($this->html($company, $page));
    }

    /**
     * The page as a file to download, named after what it is for ("DN-00004.pdf", "Delivery-note-INV-00012.pdf").
     *
     * @param array<string, mixed> $page
     */
    public function download(Company $company, array $page, string $name): \Illuminate\Http\Response
    {
        return response($this->render($company, $page), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]+/', '-', $name) . '.pdf"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /**
     * The page for a posted invoice or cash sale: its goods lines (a line without a product is listed too, as it may
     * be goods; a service product's line is not). One with only services lists them all, and says so.
     *
     * @return array<string, mixed>
     */
    public function ofDocument(Company $company, Document $document): array
    {
        $document->loadMissing(['lines', 'contact:id,name,phone']);
        $items = Item::query()->whereIn('id', $document->lines->pluck('item_id')->filter()->unique()->values())->get(['id', 'name', 'type', 'unit'])->keyBy('id');
        $item = fn ($l) => $l->item_id !== null ? $items->get((string) $l->item_id) : null;
        $line = fn ($l) => [
            'item' => $item($l)?->name,
            'description' => (string) $l->description,
            'quantity' => (string) $l->quantity,
            'unit' => $l->unit_name ?? $item($l)?->unit,   // 072: the unit the line is in
        ];
        $goods = $document->lines->filter(fn ($l) => $l->item_id === null || in_array($item($l)?->type, self::GOODS, true));
        $cashSale = $document->type === 'sales_receipt';
        // The sales order it was made from, if any (056), through the company-scoped model.
        $order = $document->source_document_id ? Document::query()->where('type', 'sales_order')->whereKey($document->source_document_id)->value('number') : null;

        return [
            'number' => null,
            'reference' => array_filter([
                [$cashSale ? 'Cash sale' : 'Invoice', (string) $document->number],
                [$cashSale ? 'Date' : 'Invoice date', (string) DateFormat::format($document->issue_date, $company)],
                $order !== null ? ['Sales order', (string) $order] : null,
            ]),
            'customer' => (string) $document->contact?->name,
            'phone' => $document->contact?->phone,
            'address' => $document->shipping_address ?: $document->billing_address,
            'shipping' => array_filter([
                $document->ship_via ? ['Ship via', (string) $document->ship_via] : null,
                $document->ship_date ? ['Shipping date', (string) DateFormat::format($document->ship_date, $company)] : null,
                $document->tracking_number ? ['Tracking no.', (string) $document->tracking_number] : null,
            ]),
            'lines' => ($goods->isEmpty() ? $document->lines : $goods)->map($line)->values()->all(),
            'services_only' => $goods->isEmpty() && $document->lines->isNotEmpty(),
            'notes' => $document->notes,
            'void' => null,
        ];
    }

    /**
     * The page for a delivery note (071), as Delivering::find() reads it: what left on it, in the order lines' units.
     *
     * @param array<string, mixed> $note
     * @return array<string, mixed>
     */
    public function ofNote(Company $company, array $note): array
    {
        $order = Document::query()->with(['lines:id,document_id,unit_name', 'contact:id,name,phone'])
            ->findOrFail($note['sales_order_id'], ['id', 'contact_id', 'number', 'shipping_address', 'billing_address']);
        $units = $order->lines->pluck('unit_name', 'id');

        return [
            'number' => (string) $note['number'],
            'reference' => array_filter([
                ['Delivered on', (string) DateFormat::format((string) $note['delivered_on'], $company)],
                ['Sales order', (string) $note['order_number']],
                ($note['reference'] ?? null) ? ['Waybill or their order', (string) $note['reference']] : null,
                ['From', (string) $note['warehouse']],
            ]),
            'customer' => (string) $note['customer'],
            'phone' => $order->contact?->phone,
            'address' => $order->shipping_address ?: $order->billing_address,
            'shipping' => [],
            'lines' => array_map(fn (array $l) => [
                'item' => (string) $l['item_name'],
                'description' => (string) $l['description'],
                'quantity' => (string) $l['quantity'],
                'unit' => $units[$l['order_line_id']] ?? $l['unit'],
            ], $note['lines']),
            'services_only' => false,
            'notes' => $note['note'] ?? null,
            'void' => ($note['status'] ?? null) === 'void' ? (string) ($note['void_reason'] ?? '') : null,
        ];
    }

    /** @param array<string, mixed> $page */
    public function html(Company $company, array $page): string
    {
        $e = fn (?string $v) => DocumentPdf::escape($v);
        $qty = fn (string $q) => $e(str_contains($q, '.') ? rtrim(rtrim($q, '0'), '.') : $q);
        $template = \App\Http\Controllers\CompanySettingsController::template($company->settings['invoice_template'] ?? []);
        $pairs = fn (array $rows) => implode('', array_map(fn (array $r) => '<div>' . $e($r[0]) . ' ' . $e($r[1]) . '</div>', $rows));
        $void = $page['void'];

        $rows = '';
        foreach ($page['lines'] as $l) {
            // The product's name, and the line's own words when they say more than the name.
            $words = $l['description'] !== '' && $l['description'] !== $l['item'] ? $l['description'] : '';
            $rows .= '<tr><td>' . $e($l['item'] ?? '') . '</td><td>' . $e($words) . '</td><td class="n">' . $qty($l['quantity']) . '</td><td>' . $e($l['unit'] ?? '') . '</td></tr>';
        }
        $blank = '<td class="blank"></td>';
        $signature = fn (string $who, string $extra) => '<td class="sig"><strong>' . $who . '</strong>' . $extra
            . '<table class="fill"><tr><td class="lbl">Name</td>' . $blank . '</tr><tr><td class="lbl">Signature</td>' . $blank . '</tr><tr><td class="lbl">Date</td>' . $blank . '</tr></table></td>';

        return '<!doctype html><html><head><meta charset="utf-8"><style>' . DocumentPdf::styles(DocumentPdf::accent($company))
            . '.sig{border:none;vertical-align:top;width:50%;padding-right:18pt}.fill{margin-top:4pt}.fill td{border:none;padding:10pt 3pt 2pt}'
            . '.fill .lbl{width:58pt;color:#555}.fill .blank{border-bottom:0.5pt solid #777}.notes{border:0.5pt solid #ccc;min-height:44pt;padding:5pt;margin-top:4pt}'
            . '.void{position:fixed;top:250pt;left:0;width:100%;text-align:center;font-size:120pt;font-weight:bold;color:#b00020;opacity:0.15}.voided{color:#b00020;font-weight:bold}'
            . '</style></head><body>'
            . ($void !== null ? '<div class="void">VOID</div>' : '')
            . '<table style="margin:0"><tr><td style="border:none;vertical-align:top">' . DocumentPdf::letterhead($company, false) . '</td>'
            . '<td style="border:none;vertical-align:top;text-align:right"><h1>Delivery note' . ($page['number'] ? ' ' . $e($page['number']) : '') . '</h1>'
            . $pairs($page['reference']) . '</td></tr></table>'
            . ($void !== null ? '<p class="voided">VOID: this delivery note was voided' . ($void !== '' ? ' (' . $e($void) . ')' : '') . '. Its goods came back into stock.</p>' : '')
            . '<table style="margin:0"><tr><td style="border:none;vertical-align:top"><span class="muted">Deliver to</span><br><strong>' . $e($page['customer']) . '</strong>'
            . ($page['address'] ? '<br>' . nl2br($e((string) $page['address'])) : '')
            . ($page['phone'] ? '<br>' . $e((string) $page['phone']) : '') . '</td>'
            . ($page['shipping'] !== [] ? '<td style="border:none;vertical-align:top">' . $pairs($page['shipping']) . '</td>' : '')
            . '</tr></table>'
            . '<table><thead><tr><th>Product or service</th><th>Description</th><th class="n">Qty</th><th>Unit</th></tr></thead><tbody>' . $rows . '</tbody></table>'
            . ($page['services_only'] ? '<p class="muted">Only services are on it, so they are listed.</p>' : '')
            . '<p style="margin-bottom:0"><strong>Notes</strong></p><div class="notes">' . ($page['notes'] ? nl2br($e((string) $page['notes'])) : '') . '</div>'
            . '<table style="margin-top:18pt"><tr>' . $signature('Delivered by', '') . $signature('Received by', '<div>Received in good condition.</div>') . '</tr></table>'
            . ($template['footer'] ? '<p class="footer">' . $e($template['footer']) . '</p>' : '')
            . '</body></html>';
    }
}
