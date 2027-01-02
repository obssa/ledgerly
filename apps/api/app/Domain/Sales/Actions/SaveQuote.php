<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;

/**
 * Module 2: saves a quote or a sales order (056). Lines and totals are calculated on the server exactly as an
 * invoice's (SaveInvoiceDraft::calculate). Neither posts anything and neither is owed: amount_due stays 0.
 *
 * A quote can be revised while it waits for the customer's answer, a sales order after it is confirmed: the
 * version the customer saw is kept first in document_versions, with the reason, and the number stays unless another
 * is typed: a free one is taken, on the terms of a renumber (177), so the earlier number is in that version.
 */
final class SaveQuote
{
    /** The states each type can be edited in; after the first, an edit keeps the earlier version. */
    public const EDITABLE = ['quote' => ['draft', 'sent'], 'sales_order' => ['draft', 'accepted'], 'purchase_order' => ['draft', 'accepted']];

    public function __construct(
        private readonly CurrentCompany $company,
        private readonly SaveInvoiceDraft $drafts,
        private readonly AuditLogger $audit,
        private readonly \App\Domain\Inventory\DocumentWarehouse $warehouses,
    ) {
    }

    /** @param array<string, mixed> $data validated by SaveInvoiceRequest, plus an optional reason for a revision */
    public function handle(array $data, string $type, ?Document $document, string $userId, ?Document $source = null): Document
    {
        return DB::transaction(function () use ($data, $type, $document, $userId, $source) {
            if ($document !== null) {
                $document = Document::query()->lockForUpdate()->findOrFail($document->getKey());
                $document->assertVersion(isset($data['lock_version']) ? (int) $data['lock_version'] : null);
                $type = (string) $document->type;
                if (! in_array($document->status, self::EDITABLE[$type], true)) {
                    throw new LedgerException(self::noun($type) . ' ' . ($document->number ?? '') . " is {$document->status}; it can no longer be changed.");
                }
                // 067, 068: the lines its invoices deliver, or its bills bill, stay as they were ordered.
                if (in_array($type, ['sales_order', 'purchase_order'], true) && Document::query()->where('source_document_id', $document->getKey())->exists()) {
                    $made = $type === 'purchase_order' ? 'bills' : 'invoices';
                    throw new LedgerException(self::noun($type) . " {$document->number} has {$made} made from it; it can no longer be changed. Close it and make a new order for the rest.");
                }
                // 071: the delivery notes name its lines.
                if ($type === 'sales_order' && DB::table('delivery_notes')->where('sales_order_id', $document->getKey())->exists()) {
                    throw new LedgerException("Sales order {$document->number} has goods delivered against it; it can no longer be changed. Close it and make a new order for the rest.");
                }
                // 069: the goods received notes name its lines.
                if ($type === 'purchase_order' && DB::table('goods_receipts')->where('purchase_order_id', $document->getKey())->exists()) {
                    throw new LedgerException("Purchase order {$document->number} has goods received against it; it can no longer be changed. Close it and make a new order for the rest.");
                }
            }
            // A quote's or an order's own lines deliver nothing. A deposit is an invoice's (113); an order's is taken as a
            // payment (161), never stored on it.
            unset($data['deposit_amount'], $data['deposit_account_id']);
            $data['lines'] = array_map(fn (array $l) => array_diff_key($l, ['source_line_id' => true]), $data['lines']);

            $data['salesperson_id'] = $type === 'purchase_order' ? null : $this->drafts->salesperson($data, $document);
            SaveInvoiceDraft::refuseBundlesBought($type, $data['lines'] ?? []);   // 073
            \App\Domain\Tax\ReverseCharge::assertLines($type, $data['lines'] ?? []);   // 164: a purchase order may carry one
            \App\Domain\Tax\VatRegistration::assertSale($this->company->get(), $type, $data, $document?->issue_date?->format('Y-m-d'));
            // 151: a quote or an order with stock lines names its warehouse from the start, the main one when none is chosen.
            $data['warehouse_id'] = $this->warehouses->resolve($data['lines'], $data['warehouse_id'] ?? null);
            \App\Domain\Sales\LineSigns::assertStockQuantities($type, $data['lines']);
            $calc = $this->drafts->calculate($data);
            \App\Domain\Sales\LineSigns::assertTotal($type, $calc['totals']['total']);   // a line may be below zero, the total not
            // A saved one keeps its number unless another is typed (draftNumber): each number once, and only where the
            // company allows its own numbers. That holds once it has gone to the customer or been confirmed too (below).
            $calc['header']['number'] = $this->drafts->draftNumber($data, $document, $type);
            // The customer's PO number (reference) stays on a quote or an order: it prints and carries to the invoice (step 6).
            unset($calc['header']['paid_from_account_id'], $calc['header']['payment_method'], $calc['header']['payment_method_id']);

            $revised = $document !== null && $document->status !== 'draft';
            $before = $document?->only(['number', 'status', 'total']);
            if ($revised) {
                $version = [
                    'document_id' => $document->getKey(),
                    'version' => (int) DocumentVersion::query()->where('document_id', $document->getKey())->max('version') + 1,
                    'snapshot' => $document->load('lines')->toArray(),   // what the customer saw
                    'reason' => isset($data['reason']) && mb_strlen(trim((string) $data['reason'])) >= 3 ? trim((string) $data['reason']) : 'Revised',
                    'edited_by' => $userId,
                ];
                if ($calc['header']['number'] !== $document->number) {
                    // Another number typed on a revision (177). The database lets a number change past draft only as a
                    // renumber: the version holding the old number saved in this transaction, at the database's own time
                    // (created_at defaults to now(), which is how 117 knows it), and then the number alone. The rest of
                    // the revision follows as for any other.
                    DB::table('document_versions')->insert(['company_id' => $document->company_id,
                        ...$version, 'snapshot' => json_encode($version['snapshot'], JSON_THROW_ON_ERROR)]);
                    $document->number = $calc['header']['number'];
                    $document->save();
                } else {
                    DocumentVersion::query()->create($version);
                }
            }

            $document ??= new Document(['type' => $type, 'created_by' => $userId]);
            if ($source !== null) {
                $document->forceFill(['source_document_id' => $source->getKey()]);
            }
            $document->fill($calc['header']);
            $document->forceFill($calc['totals']);
            $document->amount_due = '0.00';   // nothing is owed on a quote or an order (056)
            $document->save();

            SaveInvoiceDraft::writeLines($document, $calc['lines']);   // a refused line (a unit not its item's, 072) is a 422
            $document->refresh()->load('lines');

            $this->audit->record($this->company->id(), $revised ? "{$type}_revised" : "{$type}_saved", $type, $document->getKey(),
                $before, $document->only(['number', 'status', 'total', 'source_document_id']), userId: $userId);

            return $document;
        });
    }

    public static function noun(string $type): string
    {
        return match ($type) { 'sales_order' => 'Sales order', 'purchase_order' => 'Purchase order', default => 'Quote' };
    }
}
