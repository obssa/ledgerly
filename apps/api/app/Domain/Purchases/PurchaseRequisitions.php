<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Audit\AuditLogger;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Actions\SaveQuote;
use App\Domain\Sales\DocumentNumbers;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Module 3: purchase requisitions (084, 132). A member asks for something to be bought, on a numbered requisition with
 * lines like a purchase order's (an expense account and perhaps an item, quantity, estimated price, VAT, project, class,
 * location) and, if they know one, a supplier. It is a draft its requester may change until it is submitted; then
 * someone who approves bills approves or rejects it, never the person who asked; someone who enters bills turns an
 * approved one into a draft purchase order, each line keeping its account, tax and dimensions. Amounts are worked out as
 * a bill's (SaveInvoiceDraft::calculate). Every step is audited; nothing posts.
 */
final class PurchaseRequisitions
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly SaveQuote $orders,
        private readonly SaveInvoiceDraft $drafts,
        private readonly DocumentNumbers $numbers,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * A new requisition (a draft, or submitted at once), or a draft changed by its requester.
     *
     * @param array<string, mixed> $data validated by PurchaseRequisitionController::rules()
     * @return array<string, mixed>
     */
    public function save(array $data, ?string $id, string $userId, bool $submit): array
    {
        SaveInvoiceDraft::refuseBundlesBought('purchase_order', $data['lines']);
        $companyId = $this->current->id();
        \App\Domain\Tax\ReverseCharge::assertLines('purchase_order', $data['lines'] ?? []);   // 164: what it becomes
        $calc = $this->drafts->calculate([...$data, 'contact_id' => $data['contact_id'] ?? null, 'issue_date' => $this->current->today()]);
        $notes = isset($data['notes']) ? trim((string) $data['notes']) : '';
        $header = [
            'reason' => trim((string) $data['reason']),
            'needed_by' => $data['needed_by'] ?? null,
            'contact_id' => $data['contact_id'] ?? null,
            'currency' => $data['currency'],
            'fx_rate' => $calc['header']['fx_rate'],
            'tax_mode' => SaveInvoiceDraft::taxMode($data),
            'class_id' => $calc['header']['class_id'],
            'location_id' => $calc['header']['location_id'],
            'notes' => $notes !== '' ? $notes : null,
            ...$calc['totals'],
        ];

        return DB::transaction(function () use ($data, $id, $userId, $submit, $companyId, $calc, $header) {
            if ($id === null) {
                $id = (string) Str::uuid7();
                DB::table('purchase_requisitions')->insert([...$header, 'id' => $id, 'company_id' => $companyId, 'requested_by' => $userId,
                    'number' => $this->number($data), 'status' => 'draft']);
                $this->writeLines($id, $calc['lines']);
                $this->audit->record($companyId, 'requisition_drafted', 'purchase_requisition', $id, null,
                    ['reason' => $header['reason'], 'lines' => count($calc['lines']), 'total' => $header['total']], userId: $userId);
            } else {
                $r = $this->lock($id);
                if ($r->status !== 'draft' || $r->requested_by !== $userId) {
                    throw ValidationException::withMessages(['status' => ['Only a draft of yours is changed: a submitted requisition stays as it was asked for.']]);
                }
                DB::table('purchase_requisition_lines')->where('requisition_id', $id)->delete();
                DB::table('purchase_requisitions')->where('id', $id)->update($header);
                $this->writeLines($id, $calc['lines']);
                $this->audit->record($companyId, 'requisition_edited', 'purchase_requisition', $id,
                    ['reason' => $r->reason, 'total' => (string) $r->total], ['reason' => $header['reason'], 'total' => $header['total']], userId: $userId);
            }
            if ($submit) {
                $this->submitLocked($id, $userId);
            }

            return $this->find($id);
        });
    }

    /** @return array<string, mixed> */
    public function submit(string $id, string $userId): array
    {
        return DB::transaction(function () use ($id, $userId) {
            $this->submitLocked($id, $userId);

            return $this->find($id);
        });
    }

    private function submitLocked(string $id, string $userId): void
    {
        $r = $this->lock($id);
        if ($r->status !== 'draft' || $r->requested_by !== $userId) {
            throw ValidationException::withMessages(['status' => ['Only a draft of yours is submitted.']]);
        }
        if (! DB::table('purchase_requisition_lines')->where('requisition_id', $id)->exists()) {
            throw ValidationException::withMessages(['lines' => ['Add what is to be bought first.']]);
        }
        DB::table('purchase_requisitions')->where('id', $id)->update(['status' => 'requested']);
        $this->audit->record($this->current->id(), 'requisition_requested', 'purchase_requisition', $id, ['status' => 'draft'],
            ['status' => 'requested', 'number' => $r->number, 'reason' => $r->reason, 'total' => (string) $r->total], userId: $userId);
    }

    /** @return array<string, mixed> */
    public function decide(string $id, bool $approve, ?string $note, string $userId): array
    {
        return DB::transaction(function () use ($id, $approve, $note, $userId) {
            $r = $this->lock($id);
            if ($r->status !== 'requested') {
                throw ValidationException::withMessages(['status' => ["This requisition is {$r->status}: it is not waiting for a decision."]]);
            }
            if ($r->requested_by === $userId) {
                throw ValidationException::withMessages(['status' => ['You asked for this: someone else approves or rejects it.']]);
            }
            $status = $approve ? 'approved' : 'rejected';
            DB::table('purchase_requisitions')->where('id', $id)->update(['status' => $status, 'decided_by' => $userId, 'decided_at' => now(), 'decision_note' => $note]);
            $this->audit->record($this->current->id(), "requisition_{$status}", 'purchase_requisition', $id, ['status' => 'requested'], ['status' => $status], $note, $userId);

            return $this->find($id);
        });
    }

    /** A draft, or a request still waiting for a decision, withdrawn by the person who made it. */
    public function withdraw(string $id, string $userId): array
    {
        return DB::transaction(function () use ($id, $userId) {
            $r = $this->lock($id);
            if ($r->requested_by !== $userId || ! in_array($r->status, ['draft', 'requested'], true)) {
                throw ValidationException::withMessages(['status' => ['Only a requisition of yours not yet decided is withdrawn.']]);
            }
            DB::table('purchase_requisitions')->where('id', $id)->update(['status' => 'withdrawn']);
            $this->audit->record($this->current->id(), 'requisition_withdrawn', 'purchase_requisition', $id, ['status' => $r->status], ['status' => 'withdrawn'], userId: $userId);

            return $this->find($id);
        });
    }

    /**
     * Turns an approved requisition into a draft purchase order: to its supplier (or the one chosen), in its currency and
     * tax mode, needed by its date, each line with its own account, tax, project, class and location, at the price given
     * (the estimate by default). A line asked for before 132 has no account and takes the one chosen.
     *
     * @param array{contact_id?: ?string, account_id?: ?string, warehouse_id?: ?string, prices?: array<int, ?string>} $data
     * @return array<string, mixed>
     */
    public function order(string $id, array $data, string $userId): array
    {
        return DB::transaction(function () use ($id, $data, $userId) {
            $r = $this->lock($id);
            if ($r->status !== 'approved') {
                throw ValidationException::withMessages(['status' => ["This requisition is {$r->status}: only an approved one is ordered."]]);
            }
            $supplierId = ($data['contact_id'] ?? null) ?: $r->contact_id;
            // Company-scoped: another company's supplier is simply not found.
            $supplier = $supplierId ? Contact::query()->where(['is_vendor' => true, 'is_active' => true])->find($supplierId) : null;
            if ($supplier === null) {
                throw ValidationException::withMessages(['contact_id' => ['Choose an active supplier of this company.']]);
            }
            $lines = $this->lineRows($id);
            if ($lines === []) {
                $lines = $this->legacyLines($r->lines);
            }
            foreach ($lines as $l) {
                if ($l['account_id'] === null && empty($data['account_id'])) {
                    throw ValidationException::withMessages(['account_id' => ['Choose what these are bought as.']]);
                }
            }
            $today = $this->current->today();
            $order = $this->orders->handle([
                'contact_id' => $supplier->getKey(), 'issue_date' => $today, 'currency' => $r->currency,
                ...($r->currency !== $this->current->get()->base_currency ? ['fx_rate' => (string) $r->fx_rate] : []),
                'tax_mode' => $r->tax_mode,
                // Needed by: the order's due date, unless that day has already passed.
                'due_date' => $r->needed_by !== null && $r->needed_by >= $today ? $r->needed_by : null,
                'class_id' => $r->class_id, 'location_id' => $r->location_id,
                'warehouse_id' => $data['warehouse_id'] ?? null,
                'notes' => mb_substr("From requisition {$r->number}: {$r->reason}", 0, 2000),
                'lines' => array_map(fn (array $l, int $i) => array_filter([
                    'description' => $l['description'], 'quantity' => $l['quantity'],
                    'unit_price' => (string) ($data['prices'][$i] ?? $l['unit_price']),
                    'account_id' => $l['account_id'] ?? $data['account_id'], 'item_id' => $l['item_id'],
                    'tax_rate_id' => $l['tax_rate_id'], 'project_id' => $l['project_id'],
                    'class_id' => $l['class_id'], 'location_id' => $l['location_id'],
                ], fn ($v) => $v !== null), $lines, array_keys($lines)),
            ], 'purchase_order', null, $userId);
            DB::table('purchase_requisitions')->where('id', $id)->update(['status' => 'ordered', 'purchase_order_id' => $order->getKey()]);
            $this->audit->record($this->current->id(), 'requisition_ordered', 'purchase_requisition', $id, ['status' => 'approved'],
                ['status' => 'ordered', 'purchase_order_id' => $order->getKey(), 'supplier' => $supplier->name], userId: $userId);

            return $this->find($id);
        });
    }

    /** @return array<string, mixed> */
    public function find(string $id): array
    {
        $r = DB::table('purchase_requisitions as r')->join('users as u', 'u.id', '=', 'r.requested_by')->leftJoin('users as d', 'd.id', '=', 'r.decided_by')
            ->leftJoin('documents as o', 'o.id', '=', 'r.purchase_order_id')->leftJoin('contacts as c', 'c.id', '=', 'r.contact_id')
            ->leftJoin('dimensions as cl', 'cl.id', '=', 'r.class_id')->leftJoin('dimensions as lo', 'lo.id', '=', 'r.location_id')
            ->where('r.id', $id)
            ->first(['r.id', 'r.number', 'r.status', 'r.reason', 'r.needed_by', 'r.created_at', 'r.updated_at', 'r.requested_by', 'r.decided_by', 'r.decided_at',
                'r.decision_note', 'r.purchase_order_id', 'r.contact_id', 'r.currency', 'r.fx_rate', 'r.tax_mode', 'r.class_id', 'r.location_id', 'r.notes',
                'r.subtotal', 'r.tax_total', 'r.total', 'r.lines as legacy_lines',
                'u.name as requested_by_name', 'd.name as decided_by_name', 'o.number as purchase_order_number', 'c.name as supplier_name',
                'cl.name as class_name', 'lo.name as location_name']) ?? abort(404);
        $lines = $this->lineRows($id, true);
        $row = array_diff_key((array) $r, ['legacy_lines' => true]);

        return [...$row, 'fx_rate' => (string) $r->fx_rate, 'subtotal' => (string) $r->subtotal, 'tax_total' => (string) $r->tax_total, 'total' => (string) $r->total,
            'lines' => $lines !== [] ? $lines : $this->legacyLines($r->legacy_lines)];
    }

    /**
     * The requisition's lines; with what each names (account, item, tax, dimensions) when $named.
     *
     * @return list<array<string, mixed>>
     */
    private function lineRows(string $id, bool $named = false): array
    {
        $q = DB::table('purchase_requisition_lines as l')->where('l.requisition_id', $id)->orderBy('l.line_no');
        $columns = ['l.line_no', 'l.item_id', 'l.account_id', 'l.description', 'l.quantity', 'l.unit_price', 'l.tax_rate_id', 'l.project_id', 'l.class_id',
            'l.location_id', 'l.line_subtotal', 'l.line_tax'];
        if ($named) {
            $q->leftJoin('accounts as a', 'a.id', '=', 'l.account_id')->leftJoin('items as i', 'i.id', '=', 'l.item_id')
                ->leftJoin('tax_rates as t', 't.id', '=', 'l.tax_rate_id')->leftJoin('dimensions as p', 'p.id', '=', 'l.project_id')
                ->leftJoin('dimensions as cl', 'cl.id', '=', 'l.class_id')->leftJoin('dimensions as lo', 'lo.id', '=', 'l.location_id');
            $columns = [...$columns, 'i.name as item_name', 'a.code as account_code', 'a.name as account_name', 't.name as tax_rate_name', 't.rate as tax_rate',
                'p.name as project_name', 'cl.name as class_name', 'lo.name as location_name'];
        }

        return $q->get($columns)->map(fn ($l) => [...(array) $l, 'line_no' => (int) $l->line_no, 'quantity' => (string) $l->quantity,
            'unit_price' => (string) $l->unit_price, 'line_subtotal' => (string) $l->line_subtotal, 'line_tax' => (string) $l->line_tax])->all();
    }

    /**
     * The lines of a requisition written straight into the table with its lines in `lines` (jsonb), as before 132: no
     * account, tax or dimension; the estimate is the price.
     *
     * @return list<array<string, mixed>>
     */
    private function legacyLines(mixed $raw): array
    {
        $lines = $raw === null ? [] : (array) json_decode((string) $raw, true, 512, JSON_THROW_ON_ERROR);

        return array_values(array_map(fn (array $l, int $i) => [
            'line_no' => $i + 1, 'item_id' => $l['item_id'] ?? null, 'account_id' => null, 'description' => (string) ($l['description'] ?? ''),
            'quantity' => (string) ($l['quantity'] ?? '1'), 'unit_price' => (string) ($l['estimated_price'] ?? '0'),
            'tax_rate_id' => null, 'project_id' => null, 'class_id' => null, 'location_id' => null,
            'line_subtotal' => bcmul((string) ($l['quantity'] ?? '1'), (string) ($l['estimated_price'] ?? '0'), 2), 'line_tax' => '0.00',
        ], $lines, array_keys($lines)));
    }

    /** @param list<array<string, mixed>> $lines as SaveInvoiceDraft::calculate gives them */
    private function writeLines(string $id, array $lines): void
    {
        if ($lines === []) {
            return;
        }
        DB::table('purchase_requisition_lines')->insert(array_map(fn (array $l) => [
            'company_id' => $this->current->id(), 'requisition_id' => $id, 'line_no' => $l['line_no'],
            'item_id' => $l['item_id'], 'account_id' => $l['account_id'], 'description' => trim((string) $l['description']),
            'quantity' => $l['quantity'], 'unit_price' => $l['unit_price'], 'tax_rate_id' => $l['tax_rate_id'], 'project_id' => $l['project_id'],
            'class_id' => $l['class_id'], 'location_id' => $l['location_id'], 'line_subtotal' => $l['line_subtotal'], 'line_tax' => $l['line_tax'],
        ], $lines));
    }

    /**
     * The next number in the sequence, taken in this saving transaction; or the person's own (Custom transaction
     * numbers, allowed per type), unique whatever its letter case. Manual numbering: always typed.
     */
    private function number(array $data): string
    {
        $typed = isset($data['number']) && trim((string) $data['number']) !== '' ? trim((string) $data['number']) : null;
        $company = $this->current->get();
        $settings = $this->numbers->settings($company->getKey(), 'purchase_requisition');
        $automatic = $settings['mode'] === 'automatic';
        if ($typed === null) {
            if (! $automatic) {
                throw ValidationException::withMessages(['number' => ['Type the requisition number.']]);
            }

            return $this->numbers->take($company, 'purchase_requisition', new DateTimeImmutable($this->current->today()));
        }
        if ($automatic && ! $settings['allow_custom']) {
            throw ValidationException::withMessages(['number' => ['Requisitions are numbered in sequence here: keep the number shown, or allow custom numbers in Settings, Numbering.']]);
        }
        if (! $this->numbers->isFree($company->getKey(), 'purchase_requisition', $typed)) {
            throw ValidationException::withMessages(['number' => ["{$typed} is already used by another requisition: every requisition number is different."]]);
        }

        return $typed;
    }

    private function lock(string $id): object
    {
        return DB::table('purchase_requisitions')->where('id', $id)->lockForUpdate()->first() ?? abort(404);
    }
}
