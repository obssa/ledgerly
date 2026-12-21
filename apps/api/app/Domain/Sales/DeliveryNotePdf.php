<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Inventory\Models\Item;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Support\DateFormat;
use Illuminate\Support\Facades\DB;

/**
 * Module 2: a delivery note on paper, to go with the goods and come back signed. No prices, amounts, tax or money
 * totals: what goes, to whom, how, and two signatures ("Delivered by", "Received by", received in good condition).
 *
 * Two kinds print here, on the same page:
 *   - from a posted invoice or cash sale: its goods, with its number and date as the reference. It moves nothing and
 *     posts nothing; the invoice or cash sale already took its stock out.
 *   - a stock-moving delivery note (DN-, 071): what left on it, with its sales order, waybill and warehouse, and for
 *     each line what was ordered, what this note delivers and what is still to come after it. Its address, packages,
 *     weight, driver and vehicle are the note's own (156). A void note still prints, marked VOID across the page with
 *     its reason, so a copy for the file never reads as live.
 *
 * Every line shows its item code when the product has one; the quantities are totalled at the foot. The page is
 * DocumentPdf's: the same letterhead, styles, accent colour and "Page X of Y", rendered by the same locked-down
 * renderer (nothing fetched, no scripts). Every value is escaped. Nothing here writes.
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

    /** The file's name, after what it is for ("DN-00004.pdf", "Delivery-note-INV-00012.pdf"). */
    public static function fileName(string $name): string
    {
        return (preg_replace('/[^A-Za-z0-9._-]+/', '-', $name) ?: 'delivery-note') . '.pdf';
    }

    /**
     * The page as a file to download.
     *
     * @param array<string, mixed> $page
     */
    public function download(Company $company, array $page, string $name): \Illuminate\Http\Response
    {
        return response($this->render($company, $page), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . self::fileName($name) . '"',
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
        $items = Item::query()->whereIn('id', $document->lines->pluck('item_id')->filter()->unique()->values())->get(['id', 'name', 'type', 'unit', 'sku'])->keyBy('id');
        $item = fn ($l) => $l->item_id !== null ? $items->get((string) $l->item_id) : null;
        $line = fn ($l) => [
            'code' => $item($l)?->sku,
            'item' => $item($l)?->name,
            'description' => (string) $l->description,
            'quantity' => (string) $l->quantity,
            'unit' => $l->unit_name ?? $item($l)?->unit,   // 072: the unit the line is in
        ];
        $goods = $document->lines->sortBy('line_no')->filter(fn ($l) => $l->item_id === null || in_array($item($l)?->type, self::GOODS, true));
        $cashSale = $document->type === 'sales_receipt';
        // The sales order it was made from, if any (056), through the company-scoped model.
        $order = $document->source_document_id ? Document::query()->where('type', 'sales_order')->whereKey($document->source_document_id)->value('number') : null;

        return [
            'number' => null,
            'reference' => array_values(array_filter([
                [$cashSale ? 'Cash sale' : 'Invoice', (string) $document->number],
                [$cashSale ? 'Date' : 'Invoice date', (string) DateFormat::format($document->issue_date, $company)],
                $order !== null ? ['Sales order', (string) $order] : null,
                $document->reference ? ["Customer's PO no.", (string) $document->reference] : null,
            ])),
            'customer' => (string) $document->contact?->name,
            'phone' => $document->contact?->phone,
            'address' => $document->shipping_address ?: $document->billing_address,
            'shipping' => array_values(array_filter([
                $document->ship_via ? ['Ship via', (string) $document->ship_via] : null,
                $document->ship_date ? ['Shipping date', (string) DateFormat::format($document->ship_date, $company)] : null,
                $document->tracking_number ? ['Tracking no.', (string) $document->tracking_number] : null,
            ])),
            'ordered' => false,
            'lines' => ($goods->isEmpty() ? $document->lines->sortBy('line_no') : $goods)->map($line)->values()->all(),
            'services_only' => $goods->isEmpty() && $document->lines->isNotEmpty(),
            'notes' => $document->notes,
            'void' => null,
        ];
    }

    /**
     * The page for a delivery note (071), as Delivering::find() reads it: what left on it, in the order lines' units,
     * with each line's ordered quantity and what is still to deliver after this note (the posted notes of the order up
     * to this one, by date and number; a void note counts itself, as it was).
     *
     * @param array<string, mixed> $note
     * @return array<string, mixed>
     */
    public function ofNote(Company $company, array $note): array
    {
        $order = Document::query()->with(['lines:id,document_id,unit_name,quantity', 'contact:id,name,phone'])
            ->findOrFail($note['sales_order_id'], ['id', 'contact_id', 'number', 'reference', 'shipping_address', 'billing_address']);
        $lines = $order->lines->keyBy(fn ($l) => (string) $l->getKey());
        $codes = Item::query()->whereIn('id', array_column($note['lines'], 'item_id'))->pluck('sku', 'id');
        $date = (string) $note['delivered_on'];
        $number = (string) $note['number'];
        $upTo = DB::table('delivery_note_lines as dl')->join('delivery_notes as d', 'd.id', '=', 'dl.delivery_note_id')
            ->where(['d.company_id' => $company->getKey(), 'd.sales_order_id' => $order->getKey(), 'd.status' => 'posted'])
            ->where(fn ($w) => $w->where('d.delivered_on', '<', $date)->orWhere(fn ($v) => $v->where('d.delivered_on', $date)->where('d.number', '<=', $number)))
            ->groupBy('dl.order_line_id')->selectRaw('dl.order_line_id, sum(dl.quantity)::text AS delivered')->pluck('delivered', 'order_line_id');
        $void = ($note['status'] ?? null) === 'void';
        $weight = $note['weight_kg'] ?? null;

        return [
            'number' => $number,
            'reference' => array_values(array_filter([
                ['Delivered on', (string) DateFormat::format($date, $company)],
                ['Sales order', (string) $note['order_number']],
                $order->reference ? ["Customer's PO no.", (string) $order->reference] : null,
                ($note['reference'] ?? null) ? ['Waybill or their order', (string) $note['reference']] : null,
                ['From', (string) $note['warehouse']],
            ])),
            'customer' => (string) $note['customer'],
            'phone' => $order->contact?->phone,
            // 156: the address kept on the note; a note recorded before it kept none reads its order's.
            'address' => ($note['delivery_address'] ?? null) ?: ($order->shipping_address ?: $order->billing_address),
            'shipping' => array_values(array_filter([
                ($note['packages'] ?? null) ? ['Packages', (string) $note['packages']] : null,
                $weight !== null && $weight !== '' ? ['Gross weight', self::quantity((string) $weight) . ' kg'] : null,
                ($note['driver'] ?? null) ? ['Driver', (string) $note['driver']] : null,
                ($note['vehicle'] ?? null) ? ['Vehicle', (string) $note['vehicle']] : null,
            ])),
            // 162: who received the goods and when, as recorded: printed in the Received by box.
            'received' => ($note['received_by'] ?? null) ? [
                'name' => (string) $note['received_by'],
                'at' => \Carbon\CarbonImmutable::parse((string) $note['received_at'])->setTimezone($company->timezone ?: 'UTC'),
                'note' => $note['received_note'] ?? null,
            ] : null,
            'ordered' => true,
            'lines' => array_map(function (array $l) use ($lines, $codes, $upTo, $void) {
                $ordered = (string) ($lines[$l['order_line_id']]->quantity ?? $l['quantity']);
                $delivered = bcadd((string) ($upTo[$l['order_line_id']] ?? '0'), $void ? (string) $l['quantity'] : '0', 2);
                $left = bcsub($ordered, $delivered, 2);

                return [
                    'code' => $codes[$l['item_id']] ?? null,
                    'item' => (string) $l['item_name'],
                    'description' => (string) $l['description'],
                    'ordered' => $ordered,
                    'quantity' => (string) $l['quantity'],
                    'outstanding' => bccomp($left, '0', 2) > 0 ? $left : '0',
                    'unit' => ($lines[$l['order_line_id']]->unit_name ?? null) ?? $l['unit'],
                ];
            }, $note['lines']),
            'services_only' => false,
            'notes' => $note['note'] ?? null,
            'void' => $void ? (string) ($note['void_reason'] ?? '') : null,
        ];
    }

    /** A quantity as people write it: no trailing zeros ("6", "2.5"). */
    private static function quantity(string $q): string
    {
        return str_contains($q, '.') ? rtrim(rtrim($q, '0'), '.') : $q;
    }

    /** @param array<string, mixed> $page */
    public function html(Company $company, array $page): string
    {
        $e = fn (?string $v) => DocumentPdf::escape($v);
        $qty = fn (string $q) => $e(self::quantity($q));
        $template = \App\Http\Controllers\CompanySettingsController::template($company->settings['invoice_template'] ?? []);
        $pairs = fn (array $rows) => implode('', array_map(fn (array $r) => '<div>' . $e($r[0]) . ' ' . $e($r[1]) . '</div>', $rows));
        $void = $page['void'];
        $ordered = (bool) $page['ordered'];
        $showCode = collect($page['lines'])->contains(fn (array $l) => ($l['code'] ?? '') !== '');

        $rows = '';
        $total = '0';
        foreach ($page['lines'] as $i => $l) {
            // The product's name, and the line's own words under it when they say more than the name.
            $name = (string) ($l['item'] ?? '');
            $words = $l['description'] !== '' && $l['description'] !== $name ? $l['description'] : '';
            $described = $name !== '' ? '<strong>' . $e($name) . '</strong>' . ($words !== '' ? '<div class="muted">' . nl2br($e($words)) . '</div>' : '') : nl2br($e($words));
            $total = bcadd($total, (string) $l['quantity'], 2);
            $rows .= '<tr><td class="muted">' . ($i + 1) . '</td>' . ($showCode ? '<td>' . $e($l['code'] ?? '') . '</td>' : '') . '<td>' . $described . '</td>'
                . ($ordered ? '<td class="n">' . $qty($l['ordered']) . '</td>' : '')
                . '<td class="n">' . $qty($l['quantity']) . '</td>'
                . ($ordered ? '<td class="n">' . $qty($l['outstanding']) . '</td>' : '')
                . '<td>' . $e($l['unit'] ?? '') . '</td></tr>';
        }
        $head = '<tr><th>#</th>' . ($showCode ? '<th>Item code</th>' : '') . '<th>Description</th>'
            . ($ordered ? '<th class="n">Ordered</th><th class="n">Delivered</th><th class="n">Outstanding</th>' : '<th class="n">Qty</th>') . '<th>Unit</th></tr>';
        $before = 2 + ($showCode ? 1 : 0) + ($ordered ? 1 : 0);
        $foot = '<tr class="total"><td colspan="' . $before . '">Total quantity</td><td class="n">' . $qty($total) . '</td><td colspan="' . ($ordered ? 2 : 1) . '"></td></tr>';

        $blank = '<td class="blank"></td>';
        $signature = fn (string $who, string $extra, ?string $name = null, ?string $date = null) => '<td class="sig"><strong>' . $who . '</strong>' . $extra
            . '<table class="fill"><tr><td class="lbl">Name</td>' . ($name !== null ? '<td class="blank">' . $e($name) . '</td>' : $blank) . '</tr><tr><td class="lbl">Signature</td>' . $blank . '</tr>'
            . '<tr><td class="lbl">Date</td>' . ($date !== null ? '<td class="blank">' . $e($date) . '</td>' : $blank) . '</tr></table></td>';
        // 162: a note whose receipt is recorded prints who received it and when; the signature stays the customer's own.
        $got = $page['received'] ?? null;
        $receivedBy = $got === null ? $signature('Received by', '<div>Received in good condition.</div>')
            : $signature('Received by', '<div>Received in good condition.</div>' . ($got['note'] ? '<div class="muted">' . $e((string) $got['note']) . '</div>' : ''),
                (string) $got['name'], DateFormat::format($got['at']->format('Y-m-d'), $company) . ' ' . $got['at']->format('H:i'));

        return '<!doctype html><html><head><meta charset="utf-8"><style>' . DocumentPdf::styles(DocumentPdf::accent($company))
            . '.sig{border:none;vertical-align:top;width:50%;padding-right:18pt}.fill{margin-top:4pt}.fill td{border:none;padding:10pt 3pt 2pt}'
            . '.fill .lbl{width:58pt;color:#555}.fill .blank{border-bottom:0.5pt solid #777}.notes{border:0.5pt solid #ccc;min-height:44pt;padding:5pt;margin-top:4pt}'
            . '.voided{color:#b00020;font-weight:bold}'
            . '</style></head><body>'
            . ($void !== null ? '<div class="mark">VOID</div>' : '')
            . '<table style="margin:0"><tr><td style="border:none;vertical-align:top">' . DocumentPdf::letterhead($company, false) . '</td>'
            . '<td style="border:none;vertical-align:top;text-align:right"><h1>Delivery note' . ($page['number'] ? ' ' . $e($page['number']) : '') . '</h1>'
            . $pairs($page['reference']) . '</td></tr></table>'
            . ($void !== null ? '<p class="voided">VOID: this delivery note was voided' . ($void !== '' ? ' (' . $e($void) . ')' : '') . '. Its goods came back into stock.</p>' : '')
            . '<table style="margin:10pt 0 0"><tr><td style="border:none;vertical-align:top;width:50%"><span class="label">Deliver to</span><br><strong>' . $e($page['customer']) . '</strong>'
            . ($page['address'] ? '<br>' . nl2br($e((string) $page['address'])) : '')
            . ($page['phone'] ? '<br>' . $e((string) $page['phone']) : '') . '</td>'
            . '<td style="border:none;vertical-align:top;width:50%">' . ($page['shipping'] !== [] ? '<span class="label">Shipment</span>' . $pairs($page['shipping']) : '') . '</td>'
            . '</tr></table>'
            . '<table><thead>' . $head . '</thead><tbody>' . $rows . $foot . '</tbody></table>'
            . ($page['services_only'] ? '<p class="muted">Only services are on it, so they are listed.</p>' : '')
            . '<p style="margin-bottom:0"><strong>Notes</strong></p><div class="notes">' . ($page['notes'] ? nl2br($e((string) $page['notes'])) : '') . '</div>'
            . '<table style="margin-top:18pt"><tr>' . $signature('Delivered by', '') . $receivedBy . '</tr></table>'
            . ($template['footer'] ? '<p class="footer">' . $e($template['footer']) . '</p>' : '')
            . '</body></html>';
    }
}
