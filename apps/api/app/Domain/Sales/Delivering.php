<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Audit\AuditLogger;
use App\Domain\Inventory\DocumentStock;
use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\StockLedger;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Module 2: delivery notes (071). What of a confirmed sales order left for the customer, and when. Its stock lines
 * leave the warehouse that day at their cost (the database decides it), and the cost of goods sold is recorded then:
 * one entry, Dr Cost of goods sold, Cr Inventory. The order's invoices then bill those goods without moving them again
 * (DocumentStock). 097: a bundle leaves as its stock parts, each its quantity per bundle times the bundles delivered.
 * A note is kept; voiding it brings its goods back at the cost they left with and reverses its entry.
 * A note whose goods are invoiced is not voided until the invoice is. Every query is the company's own under row-level
 * security.
 */
final class Delivering
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly StockLedger $stock,
        private readonly PostingService $posting,
        private readonly AuditLogger $audit,
        private readonly DeliveredGoods $delivered,
        private readonly \App\Domain\Inventory\DocumentWarehouse $warehouses,
        private readonly EditGuard $guard,
    ) {
    }

    /**
     * Records what left: $quantities is order line id => quantity (zero for a line that did not go). $details are what
     * the paper copy carries (156): delivery_address (kept on the note; the order's ship-to, else its bill-to, when none
     * is given), packages, weight_kg, driver and vehicle, each optional.
     *
     * @param array<string, string> $quantities
     * @param array{delivery_address?: ?string, packages?: ?int, weight_kg?: ?string, driver?: ?string, vehicle?: ?string} $details
     * @return array<string, mixed> the note
     */
    public function deliver(Document $order, array $quantities, string $date, ?string $warehouseId, ?string $reference, ?string $note, string $userId, array $details = []): array
    {
        $company = $this->current->get();
        $base = $company->base_currency;

        return DB::transaction(function () use ($order, $quantities, $date, $warehouseId, $reference, $note, $userId, $company, $base, $details) {
            $order = Document::query()->lockForUpdate()->with('lines')->findOrFail($order->getKey());
            if ($order->type !== 'sales_order' || $order->status !== 'accepted') {
                throw new LedgerException('Goods are delivered against a confirmed sales order.');
            }
            if ($date < $order->issue_date->format('Y-m-d') || $date > $this->current->today()) {
                throw ValidationException::withMessages(['delivered_on' => ["Dated from the order's date ({$order->issue_date->format('Y-m-d')}) to today."]]);
            }
            $warehouse = $this->warehouses->forMove($warehouseId, $order->warehouse_id);   // 151: the note's, the order's, the main one
            if ($warehouse === null) {
                throw ValidationException::withMessages(['warehouse_id' => ['Choose the warehouse the goods leave from.']]);
            }

            $lines = $order->lines->keyBy(fn ($l) => (string) $l->getKey());
            $stock = Item::query()->whereIn('id', $order->lines->pluck('item_id')->filter())->whereIn('type', ['inventory', 'bundle'])->get()->keyBy('id');
            $parts = $this->delivered->stockParts($stock->where('type', 'bundle')->keys()->map(fn ($id) => (string) $id)->values()->all());   // 097
            $done = $this->delivered->byLine((string) $order->getKey());
            $invoicedOut = DB::table('stock_moves as m')->join('documents as i', 'i.id', '=', 'm.document_id')
                ->where(['m.kind' => 'sale', 'i.type' => 'invoice', 'i.source_document_id' => $order->getKey()])->where('i.status', '<>', 'void')
                ->distinct()->pluck('m.item_id')->map(fn ($id) => (string) $id)->all();

            $take = [];
            foreach ($quantities as $lineId => $quantity) {
                $line = $lines[$lineId] ?? null;
                if ($line === null) {
                    throw ValidationException::withMessages(['lines' => ['A line given is not a line of this order.']]);
                }
                if (bccomp((string) $quantity, '0', 2) <= 0) {
                    continue;
                }
                if (! isset($stock[$line->item_id])) {
                    throw ValidationException::withMessages(['lines' => ["Line {$line->line_no} is not a stock item: only stock is delivered on a note; it is invoiced as it is."]]);
                }
                $bundle = $stock[$line->item_id]->type === 'bundle';
                if ($bundle && ! isset($parts[(string) $line->item_id])) {
                    throw ValidationException::withMessages(['lines' => ["Line {$line->line_no}: {$stock[$line->item_id]->name} has no stock part, so nothing of it leaves on a note; it is invoiced as it is."]]);
                }
                $taken = $bundle ? array_column($parts[(string) $line->item_id], 'item_id') : [(string) $line->item_id];
                if (array_intersect($taken, $invoicedOut) !== []) {
                    throw ValidationException::withMessages(['lines' => ["Line {$line->line_no}: an invoice of this order already took {$stock[$line->item_id]->name}" . ($bundle ? "'s parts" : '') . ' out.']]);
                }
                $left = bcsub((string) $line->quantity, $done[$lineId]['delivered'] ?? '0', 2);
                if (bccomp((string) $quantity, $left, 2) > 0) {
                    throw ValidationException::withMessages(['lines' => ["Line {$line->line_no}: only {$left} is still to deliver."]]);
                }
                $take[$lineId] = (string) $quantity;
            }
            if ($take === []) {
                throw ValidationException::withMessages(['lines' => ['Nothing was delivered: give the quantity that left.']]);
            }

            // 156: where the goods go, kept on the note as recorded, and what the paper copy says about the load.
            $blank = fn ($v) => $v === null || trim((string) $v) === '' ? null : trim((string) $v);
            $kept = [
                'delivery_address' => $blank($details['delivery_address'] ?? null) ?? $blank($order->shipping_address) ?? $blank($order->billing_address),
                'packages' => isset($details['packages']) ? (int) $details['packages'] : null,
                'weight_kg' => $blank($details['weight_kg'] ?? null),
                'driver' => $blank($details['driver'] ?? null),
                'vehicle' => $blank($details['vehicle'] ?? null),
            ];
            $id = (string) Str::uuid7();
            $number = 'DN-' . str_pad((string) $this->posting->nextNumber($company->getKey(), 'delivery_note'), 5, '0', STR_PAD_LEFT);
            $at = new DateTimeImmutable($date);
            DB::table('delivery_notes')->insert([
                'id' => $id, 'company_id' => $company->getKey(), 'sales_order_id' => $order->getKey(), 'number' => $number, 'delivered_on' => $date,
                'warehouse_id' => $warehouse->getKey(), 'reference' => $reference, 'note' => $note, 'created_by' => $userId,
                ...$kept,
            ]);
            $cost = Money::zero($base);
            foreach ($take as $lineId => $quantity) {
                $line = $lines[$lineId];
                DB::table('delivery_note_lines')->insert([
                    'id' => (string) Str::uuid7(), 'company_id' => $company->getKey(), 'delivery_note_id' => $id, 'order_line_id' => $lineId,
                    'item_id' => $line->item_id, 'quantity' => $quantity,
                ]);
                $own = DocumentStock::baseQuantity((object) ['quantity' => $quantity, 'unit_factor' => $line->unit_factor]);   // 072
                // 097: a bundle's stock parts leave in its place, each its quantity per bundle times the bundles delivered.
                $leaving = isset($parts[(string) $line->item_id])
                    ? array_map(fn (array $p) => [$p['item_id'], bcmul($own, $p['quantity'], 2)], $parts[(string) $line->item_id])
                    : [[(string) $line->item_id, $own]];
                foreach ($leaving as [$itemId, $out]) {
                    if (bccomp($out, '0', 2) === 0) {
                        continue;
                    }
                    $move = $this->stock->move($company->getKey(), $base, $itemId, $warehouse->getKey(), $at, 'sale', '-' . $out, '0',
                        $number, null, $userId, deliveryNoteId: $id);
                    $cost = $cost->plus($move['amount']->negated());
                }
            }

            $entryId = null;
            if (! $cost->isZero()) {
                $draft = new JournalDraft($company->getKey(), $at, $base, $base, '1', "Goods delivered {$number} on {$order->number}", 'delivery_note', $id);
                $draft->add(JournalLineDraft::debit(Account::system('cogs')->getKey(), $cost, null, "Cost of goods delivered, {$number}"));
                $draft->add(JournalLineDraft::credit(Account::system('inventory')->getKey(), $cost, null, "Goods delivered, {$number}"));
                $entryId = $this->posting->post($draft, $userId)->getKey();
                DB::table('delivery_notes')->where('id', $id)->update(['journal_entry_id' => $entryId]);
            }

            $this->audit->record($company->getKey(), 'goods_delivered', 'sales_order', $order->getKey(), null,
                ['delivery_note_id' => $id, 'number' => $number, 'delivered_on' => $date, 'warehouse_id' => $warehouse->getKey(), 'reference' => $reference,
                    ...array_filter($kept, fn ($v) => $v !== null), 'delivered' => $take, 'cost' => $cost->toDecimalString(), 'journal_entry_id' => $entryId], userId: $userId);

            return $this->find($id);
        });
    }

    /** Voids a note: its goods come back at the cost they left with, its entry is reversed. Refused while they are invoiced. */
    /**
     * What a void touches that the person confirms first (150, EditGuard): closed books (the void is then dated the first
     * open day, owner or admin only) and, if its entry is on a reconciled account, the reconciliation. Without
     * `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed.
     *
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (150)
     */
    public function void(string $noteId, ?string $reason, string $userId, array $acknowledge = []): array
    {
        $company = $this->current->get();
        $base = $company->base_currency;

        return DB::transaction(function () use ($noteId, $reason, $userId, $company, $base, $acknowledge) {
            $note = DB::table('delivery_notes')->where('id', $noteId)->lockForUpdate()->first();
            if ($note === null) {
                abort(404);
            }
            if ($note->status !== 'posted') {
                throw new LedgerException("{$note->number} is already void.");
            }
            $lines = DB::table('delivery_note_lines')->where('delivery_note_id', $noteId)->get();
            $done = $this->delivered->byLine((string) $note->sales_order_id);
            foreach ($lines->groupBy('order_line_id') as $lineId => $mine) {
                $without = bcsub($done[$lineId]['delivered'] ?? '0', $mine->reduce(fn (string $s, $l) => bcadd($s, (string) $l->quantity, 2), '0'), 2);
                if (bccomp($done[$lineId]['matched'] ?? '0', $without, 2) > 0) {
                    throw ValidationException::withMessages(['delivery_note' => ["The goods on {$note->number} are invoiced: void that invoice first."]]);
                }
            }

            $closedUntil = $company->books_closed_until?->format('Y-m-d');
            $inClosedPeriod = $closedUntil !== null && $note->delivered_on <= $closedUntil;
            if ($inClosedPeriod && ! $this->current->membership()?->can('periods.reopen')) {
                throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can void {$note->number}.");
            }
            $date = $inClosedPeriod ? (new DateTimeImmutable($closedUntil))->modify('+1 day') : new DateTimeImmutable($note->delivered_on);

            // Every refusal is behind us: what the void touches, confirmed or asked (150). The reversal is the one entry
            // written, on $date, so the reconciled days are asked of that day.
            $entry = $note->journal_entry_id ? JournalEntry::query()->with('lines')->find($note->journal_entry_id) : null;
            $warnings = $entry === null ? [] : $this->guard->warnings([$entry], ['reversed_on' => $date->format('Y-m-d')]);
            if ($inClosedPeriod) {
                $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
            }
            $ack = $this->guard->decide($warnings, $this->current->membership(), $acknowledge, $userId, $reason, "void {$note->number}");
            $reversalId = $note->journal_entry_id ? $this->posting->reverse($note->journal_entry_id, $date, $userId, false, $ack)->getKey() : null;
            // Back in at the cost they left with: the reversal puts back exactly that.
            $moves = DB::table('stock_moves')->where(['company_id' => $company->getKey(), 'delivery_note_id' => $noteId, 'kind' => 'sale'])->orderBy('seq')->get();
            foreach ($moves as $m) {
                $this->stock->move($company->getKey(), $base, (string) $m->item_id, (string) $m->warehouse_id, $date, 'sale_return',
                    ltrim((string) $m->quantity, '-'), '0', "Void of {$note->number}", null, $userId, ltrim((string) $m->amount, '-'), deliveryNoteId: $noteId, batchId: $m->batch_id);
            }

            DB::table('delivery_notes')->where('id', $noteId)->update(['status' => 'void', 'void_reason' => $reason, 'voided_by' => $userId, 'voided_at' => now()]);
            $this->audit->record($company->getKey(), 'delivery_note_voided', 'sales_order', (string) $note->sales_order_id,
                ['delivery_note_id' => $noteId, 'number' => $note->number, 'status' => 'posted'], ['status' => 'void', 'reversal_entry_id' => $reversalId,
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], $reason, $userId);

            return $this->find($noteId);
        });
    }

    /** @return array<string, mixed> a note with its lines and the order it delivered */
    /**
     * 162: proof of delivery: who received the goods, when, and a note. Recorded while the note stands, and corrected
     * the same way, every change audited against the order with what it was before. Not before the goods left, nor
     * later than now.
     *
     * @return array<string, mixed> the note as find() gives it
     */
    public function received(string $id, string $by, string $at, ?string $note, string $userId): array
    {
        $company = $this->current->get();

        return DB::transaction(function () use ($id, $by, $at, $note, $userId, $company) {
            $row = DB::table('delivery_notes')->where('id', $id)->lockForUpdate()->first();
            if ($row === null) {
                abort(404);
            }
            if ($row->status !== 'posted') {
                throw ValidationException::withMessages(['received_by' => ["Delivery note {$row->number} is void: record the proof on the note that replaced it."]]);
            }
            // Typed as the company's local time (a date and a time, no zone); kept as an instant.
            $when = \Carbon\CarbonImmutable::createFromFormat('Y-m-d\\TH:i', $at, $company->timezone ?: 'UTC');
            if ($when->toDateString() < (string) $row->delivered_on) {
                throw ValidationException::withMessages(['received_at' => ['The goods were received on or after the day they left (' . $row->delivered_on . ').']]);
            }
            if ($when->isFuture()) {
                throw ValidationException::withMessages(['received_at' => ['Not later than now.']]);
            }
            $before = $row->received_by === null ? null
                : ['received_by' => $row->received_by, 'received_at' => (string) $row->received_at, 'received_note' => $row->received_note];
            DB::table('delivery_notes')->where('id', $id)->update([
                'received_by' => $by, 'received_at' => $when->utc()->format('Y-m-d H:i:sP'), 'received_note' => $note, 'received_recorded_by' => $userId,
            ]);
            $this->audit->record($company->getKey(), $before === null ? 'delivery_received' : 'delivery_receipt_corrected', 'sales_order', (string) $row->sales_order_id,
                $before === null ? null : ['delivery_note_id' => $id, ...$before],
                ['delivery_note_id' => $id, 'number' => $row->number, 'received_by' => $by, 'received_at' => $when->toIso8601String(), 'received_note' => $note],
                userId: $userId);

            return $this->find($id);
        });
    }

    public function find(string $id): array
    {
        $note = DB::table('delivery_notes as d')->join('documents as o', 'o.id', '=', 'd.sales_order_id')
            ->join('contacts as c', 'c.id', '=', 'o.contact_id')->join('warehouses as w', 'w.id', '=', 'd.warehouse_id')
            ->leftJoin('users as r', 'r.id', '=', 'd.received_recorded_by')   // 162: who recorded the proof, by name
            ->where('d.id', $id)
            ->first(['d.id', 'd.number', 'd.delivered_on', 'd.reference', 'd.note', 'd.delivery_address', 'd.packages', 'd.weight_kg', 'd.driver', 'd.vehicle', 'd.status', 'd.journal_entry_id', 'd.void_reason', 'd.voided_at', 'd.created_at',
                'd.sales_order_id', 'o.number as order_number', 'o.contact_id', 'c.name as customer', 'd.warehouse_id', 'w.name as warehouse',
                'd.received_by', 'd.received_at', 'd.received_note', 'r.name as received_recorded_by']);
        if ($note === null) {
            abort(404);
        }
        $cost = DB::table('stock_moves')->where(['delivery_note_id' => $id, 'kind' => 'sale'])->groupBy('item_id')->selectRaw('item_id, (-sum(amount))::numeric(20,2)::text AS cost')
            ->pluck('cost', 'item_id');
        $lines = DB::table('delivery_note_lines as dl')->join('document_lines as l', 'l.id', '=', 'dl.order_line_id')->join('items as i', 'i.id', '=', 'dl.item_id')
            ->where('dl.delivery_note_id', $id)->orderBy('l.line_no')
            ->get(['dl.id', 'dl.order_line_id', 'l.line_no', 'l.description', 'dl.item_id', 'i.name as item_name', 'i.unit', 'dl.quantity']);

        return [...(array) $note, 'cost' => $cost->reduce(fn (string $s, $v) => bcadd($s, (string) $v, 2), '0.00'),
            'lines' => $lines->map(fn ($l) => (array) $l)->all()];
    }
}
