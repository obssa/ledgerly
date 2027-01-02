<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Inventory\Models\Item;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\DocumentNumbers;
use App\Domain\Sales\Models\PaymentTerm;
use App\Domain\Sales\PaymentTerms;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Models\Document;
use App\Domain\Tax\TaxCalculator;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\QueryException;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Creates or replaces a draft invoice, credit note or bill: recalculates every line with the TaxCalculator on the
 * server, so totals never depend on what the browser sent.
 */
final class SaveInvoiceDraft
{
    public function __construct(
        private readonly CurrentCompany $company,
        private readonly TaxCalculator $tax,
        private readonly ExchangeRates $rates,
        private readonly DocumentNumbers $numbers,
        private readonly \App\Domain\Inventory\DocumentWarehouse $warehouses,
    ) {
    }

    /**
     * @param array{contact_id: string, number: string, issue_date: string, due_date?: ?string, currency: string,
     *              fx_rate?: ?string, prices_include_tax?: bool, language?: string, notes?: ?string,
     *              lines: list<array{description: string, quantity: string, unit_price: string, discount_rate?: string,
     *                                account_id: string, tax_rate_id?: ?string, item_id?: ?string}>} $data
     */
    public function handle(array $data, ?Document $document = null, ?string $userId = null, ?Document $original = null, string $newType = 'invoice'): Document
    {
        if ($document && ! $document->isEditable()) {
            throw new LedgerException('Posted invoices are edited through EditPostedInvoice, which keeps their history.');
        }

        return DB::transaction(function () use ($data, $document, $userId, $original, $newType) {
            // A credit note corrects one invoice, a supplier credit one bill: its contact, currency and rate are the original's.
            if ($original === null && in_array($document?->type, ['credit_note', 'vendor_credit'], true)) {
                $original = Document::query()->findOrFail($document->original_document_id);
            }
            $type = $original !== null ? self::creditFor($original) : ($document->type ?? $newType);
            // Tax withheld typed as a line below zero on withholding payable is kept with the tax withheld, not with the lines.
            $data = \App\Domain\Tax\DocumentWithholding::fromLines($type, $data, $document);
            if ($original !== null) {
                $data['contact_id'] = $original->contact_id;
                $data['currency'] = $original->currency;
                $data['fx_rate'] = (string) $original->fx_rate;
                $data['salesperson_id'] = $original->salesperson_id;   // a credit note takes back the sale of whoever made it
                $data['warehouse_id'] = $original->warehouse_id;   // returned goods come back where they left from (058)
            }
            $data['salesperson_id'] = in_array($type, ['invoice', 'credit_note', 'sales_receipt'], true) ? $this->salesperson($data, $document, $original) : null;

            // 151: stock lines always have a warehouse in use, the main one when none is named. A credit keeps its original's.
            if ($original === null && in_array($type, ['invoice', 'sales_receipt', 'bill', 'expense'], true)) {
                $data['warehouse_id'] = $this->warehouses->resolve($data['lines'] ?? [], $data['warehouse_id'] ?? null);
            }

            self::refuseBundlesBought($type, $data['lines'] ?? []);
            // 113: a discount on sales documents, a deposit on an invoice only.
            if (! in_array($type, self::DISCOUNTED, true)) {
                unset($data['discount_type'], $data['discount_value']);
            }
            if ($type !== 'invoice') {
                unset($data['deposit_amount'], $data['deposit_account_id']);
            }
            \App\Domain\Tax\ReverseCharge::assertLines($type, $data['lines'] ?? []);   // 164: purchases only, and only once switched on
            \App\Domain\Tax\VatRegistration::assertSale($this->company->get(), $type, $data, $document?->issue_date?->format('Y-m-d'));
            \App\Domain\Sales\LineSigns::assertStockQuantities($type, $data['lines'] ?? []);   // goods coming back go on a credit
            $calc = $this->calculate($data);
            \App\Domain\Sales\LineSigns::assertTotal($type, $calc['totals']['total']);   // negative lines, never a negative total
            if (in_array($type, ['bill', 'expense'], true)) {   // step 10: an expense buys stock items as a bill does
                $calc['lines'] = $this->stockLinesToInventory($calc['lines']);
            }
            if ($type === 'vendor_credit') {
                $calc['lines'] = $this->creditedStockLines($calc['lines'], (bool) ($data['restock'] ?? $document?->restock ?? false));
            }
            $calc['header']['number'] = $this->draftNumber($data, $document, $type);
            if ($original !== null) {
                $this->assertCreditable($original, $calc['totals']['total'], $document);
            }

            $before = null;
            if ($document) {
                $document = Document::query()->lockForUpdate()->findOrFail($document->getKey());
                $document->assertVersion(isset($data['lock_version']) ? (int) $data['lock_version'] : null);
                if (! $document->isEditable()) {
                    throw new LedgerException('Posted invoices are edited through EditPostedInvoice, which keeps their history.');
                }
                $before = self::auditFields($document->load('lines'));
            }

            $document ??= new Document(['type' => $type, 'created_by' => $userId, 'original_document_id' => $original?->getKey()]);
            $document->fill($calc['header']);
            if ($type === 'bill') {
                // The supplier's bill number, one of a kind per supplier; required on the form (SaveBillRequest) and at
                // approval, not here, so a bill made from a purchase order or a staff claim can be saved first.
                app(\App\Domain\Purchases\DuplicateBills::class)->assertUsable((string) $document->contact_id, $document->reference, $document->getKey(), required: false);
            }
            if (in_array($type, ['credit_note', 'vendor_credit'], true) && array_key_exists('restock', $data)) {
                $document->restock = (bool) $data['restock'];   // the goods came back into stock (058), or went back to the supplier (059)
            }
            $document->status = 'draft'; // a change while awaiting approval sends it back to draft
            $document->forceFill($calc['totals']);
            // 172: an expense's or a cash sale's tax withheld, checked against the total and the supplier it is saved with.
            // 179: line by line; the lines are written after the document, and the database adds them up at the end.
            // 180: a bill's and an invoice's too; a credit's is worked out from the document it corrects.
            $withheld = \App\Domain\Tax\DocumentWithholding::resolve($type, $data, $document, (string) $calc['totals']['total'], (string) $document->contact_id, $original);
            $document->forceFill($withheld['fields']);
            // 180: what is due on a bill, an invoice or a credit is its total less the tax withheld.
            $document->amount_due = \App\Domain\Tax\DocumentWithholding::due($type, (string) $calc['totals']['total'], $withheld['fields']['withholding'] ?? null);
            if ($type === 'invoice' && bccomp((string) ($document->deposit_amount ?? '0'), (string) $document->amount_due, 2) > 0) {
                throw ValidationException::withMessages(['deposit_amount' => ['The deposit is more than the invoice total less the tax withheld.']]);
            }
            $document->save();

            self::writeLines($document, $calc['lines']);
            \App\Domain\Tax\DocumentWithholding::write($document, $withheld['lines']);
            $document = $document->refresh()->load('lines'); // refresh: the database bumped lock_version

            // Who made it and who changed it, field by field (audit_log; posted documents keep versions too).
            $after = self::auditFields($document);
            $audit = app(\App\Domain\Audit\AuditLogger::class);
            if ($before === null) {
                $action = match ($type) { 'credit_note' => 'credit_note_created', 'vendor_credit' => 'supplier_credit_created', default => 'created' };
                $audit->record($this->company->id(), $action, $type, $document->getKey(), null, $after,
                    in_array($type, ['credit_note', 'vendor_credit'], true) ? ($document->notes ?: null) : null, $userId);
            } elseif (($changes = \App\Domain\Audit\AuditLogger::diff($before, $after)) !== []) {
                $audit->record($this->company->id(), 'draft_saved', $type, $document->getKey(),
                    array_map(fn ($c) => $c['old'], $changes), array_map(fn ($c) => $c['new'], $changes), null, $userId);
            }

            return $document;
        });
    }

    /** What a draft's history shows: the header people read, and each line in a few words. */
    private static function auditFields(Document $d): array
    {
        $date = fn ($v) => $v instanceof \DateTimeInterface ? $v->format('Y-m-d') : $v;

        return [
            'number' => $d->number, 'contact_id' => $d->contact_id, 'issue_date' => $date($d->issue_date), 'due_date' => $date($d->due_date),
            'currency' => $d->currency, 'total' => (string) $d->total, 'notes' => $d->notes,
            // 172: on an expense and a cash sale always; 180: on a bill, an invoice and a credit when there is any.
            ...(in_array($d->type, \App\Domain\Tax\DocumentWithholding::SPOT, true)
                || (in_array($d->type, \App\Domain\Tax\DocumentWithholding::TYPES, true) && bccomp((string) ($d->withholding ?? '0'), '0', 2) > 0)
                ? ['withholding' => (string) $d->withholding, 'withholding_certificate' => $d->withholding_certificate,
                    // 179: each line in a few words, when it has any.
                    ...(($said = \App\Domain\Tax\DocumentWithholding::inWords($d)) !== [] ? ['withholdings' => $said] : [])] : []),
            'lines' => $d->lines->sortBy('line_no')->map(fn ($l) => trim("{$l->description} × {$l->quantity} @ {$l->unit_price}"))->values()->all(),
        ];
    }

    /** The salesperson named: an active member of the company, or the one the document already had (who may have left); not sent, unchanged. */
    public function salesperson(array $data, ?Document $document, ?Document $original = null): ?string
    {
        if (! array_key_exists('salesperson_id', $data)) {
            return $document?->salesperson_id;   // not sent: unchanged
        }
        $id = isset($data['salesperson_id']) && $data['salesperson_id'] !== '' ? (string) $data['salesperson_id'] : null;
        if ($id === null || $id === $document?->salesperson_id || ($original !== null && $id === $original->salesperson_id)) {
            return $id;
        }
        if (! DB::table('memberships')->where(['company_id' => $this->company->id(), 'user_id' => $id, 'status' => 'active'])->exists()) {
            throw ValidationException::withMessages(['salesperson_id' => ['Choose a salesperson from the people of this company.']]);
        }

        return $id;
    }

    /**
     * The number a document is saved with: the one it has already; the next in the sequence
     * when none is typed (taken now, in this saving transaction); or the person's own ("Custom transaction numbers",
     * allowed per type), unique whatever its letter case. Manual numbering (pre-printed books): always typed.
     */
    public function draftNumber(array $data, ?Document $document, string $type = 'invoice'): ?string
    {
        $number = isset($data['number']) && trim((string) $data['number']) !== '' ? trim((string) $data['number']) : null;
        $companyId = $this->company->id();
        $settings = $this->numbers->settings($companyId, $type);
        // A bill carries the supplier's number (its reference, the "Bill no."); ours is only for the records, so it
        // is always given from the sequence, never typed from a book.
        $automatic = $settings['mode'] === 'automatic' || $type === 'bill';
        $noun = \App\Domain\Sales\DocumentNumbers::noun($type);

        // A document saved before keeps its number unless another is typed.
        if ($document?->number !== null && ($number === null || $number === $document->number)) {
            return $document->number;
        }
        if ($number === null) {
            if (! $automatic) {
                throw ValidationException::withMessages(['number' => ["Type the {$noun} number."]]);
            }

            return $this->numbers->take($this->company->get(), $type, new DateTimeImmutable((string) ($data['issue_date'] ?? $this->company->today())));
        }
        if ($automatic && ! $settings['allow_custom']) {
            throw ValidationException::withMessages(['number' => [ucfirst($noun) . 's are numbered in sequence here: keep the number shown, or allow custom numbers in Settings, Numbering.']]);
        }
        if (! $this->numbers->isFree($companyId, $type, $number, $document?->getKey())) {
            throw ValidationException::withMessages(['number' => [\App\Domain\Sales\DocumentNumbers::takenMessage($type, $number)]]);
        }

        return $number;
    }

    /**
     * A bill line with a stock item is inventory, not an expense: its account is the inventory account, whatever was
     * chosen, and posting brings the goods in (DocumentStock).
     *
     * @param list<array<string, mixed>> $lines
     * @return list<array<string, mixed>>
     */
    public function stockLinesToInventory(array $lines): array
    {
        $stock = Item::query()->whereIn('id', array_filter(array_column($lines, 'item_id')))->where('type', 'inventory')->pluck('id')->all();
        if ($stock === []) {
            return $lines;
        }
        $inventory = Account::system('inventory')->getKey();

        return array_map(fn (array $l) => in_array($l['item_id'], $stock, true) ? [...$l, 'account_id' => $inventory] : $l, $lines);
    }

    /**
     * A supplier credit's lines on the inventory account (059). Goods that went back to the supplier stay on it: they
     * leave the stock, and the credit leaves the account. A credit on goods kept (a price correction), or an inventory
     * line without a stock item, goes to inventory adjustment instead, so the inventory account still equals the stock.
     *
     * @param list<array<string, mixed>> $lines
     * @return list<array<string, mixed>>
     */
    private function creditedStockLines(array $lines, bool $returned): array
    {
        $inventory = Account::system('inventory')->getKey();
        if (! in_array($inventory, array_column($lines, 'account_id'), true) && ! $returned) {
            return $lines;
        }
        $stock = Item::query()->whereIn('id', array_filter(array_column($lines, 'item_id')))->where('type', 'inventory')->pluck('id')->all();
        $adjustment = Account::system('inventory_adjustment')->getKey();

        return array_map(function (array $l) use ($stock, $returned, $inventory, $adjustment) {
            $goods = $l['item_id'] !== null && in_array($l['item_id'], $stock, true);
            if ($returned && $goods) {
                return [...$l, 'account_id' => $inventory];
            }

            return $l['account_id'] === $inventory ? [...$l, 'account_id' => $adjustment] : $l;
        }, $lines);
    }

    /** The kind of credit that corrects a document: a credit note for an invoice, a supplier credit for a bill. */
    public static function creditFor(Document $original): string
    {
        return $original->type === 'bill' ? 'vendor_credit' : 'credit_note';
    }

    /**
     * The credits of one invoice or bill never add up to more than it (also a database rule, 017 and 022).
     */
    public function assertCreditable(Document $original, string $total, ?Document $except = null): void
    {
        $credited = (string) (Document::query()->where(['type' => self::creditFor($original), 'original_document_id' => $original->getKey()])
            ->whereIn('status', ['posted', 'part_paid', 'paid'])
            ->when($except, fn ($q) => $q->whereKeyNot($except->getKey()))
            ->sum('total'));
        $left = Money::of((string) $original->total, $original->currency)->minus(Money::of($credited, $original->currency));
        if ($left->minus(Money::of($total, $original->currency))->isNegative()) {
            throw ValidationException::withMessages(['lines' => ["{$original->number} can be credited by {$left->toDecimalString()} at most."]]);
        }
    }

    /**
     * Server-side recalculation of an invoice from the submitted data. Shared by draft saving and by
     * EditPostedInvoice, so a draft and an edited posted invoice always compute the same way.
     *
     * @return array{header: array<string, mixed>, lines: list<array<string, mixed>>, totals: array{subtotal: string, tax_total: string, total: string}}
     */
    /** 113: the documents a discount may be given on (sales forms). */
    public const DISCOUNTED = ['invoice', 'sales_receipt', 'quote', 'sales_order'];

    /** 112: the document's own addresses, email, shipping and statement message. */
    public const CONTACT_FIELDS = ['billing_address', 'shipping_address', 'email_to', 'email_cc', 'email_bcc', 'ship_via', 'ship_date', 'tracking_number', 'message_on_statement'];

    /**
     * The deposit taken with an invoice (113): no more than its total, into one of the company's active bank, cash or
     * mobile-money accounts in the invoice's currency (row-level security scopes the lookup).
     *
     * @return array{amount: string, account_id: ?string}
     */
    private function deposit(array $data, string $currency, Money $total): array
    {
        $amount = isset($data['deposit_amount']) && $data['deposit_amount'] !== '' ? Money::of((string) $data['deposit_amount'], $currency)->roundToCurrency() : Money::zero($currency);
        if ($amount->isZero()) {
            return ['amount' => '0.00', 'account_id' => null];
        }
        if ($total->minus($amount)->isNegative()) {
            throw ValidationException::withMessages(['deposit_amount' => ['The deposit is more than the invoice total.']]);
        }
        $account = \App\Domain\Ledger\Models\Account::query()->where('is_active', true)->whereIn('subtype', ['bank', 'cash', 'mobile_money'])->find($data['deposit_account_id'] ?? null);
        if ($account === null || ($account->currency ?? $this->company->get()->base_currency) !== $currency) {
            throw ValidationException::withMessages(['deposit_account_id' => ["Choose a bank, cash or mobile-money account in {$currency} for the deposit."]]);
        }

        return ['amount' => $amount->toDecimalString(), 'account_id' => $account->getKey()];
    }

    /** Exclusive, inclusive or out of scope (110): tax_mode when given, else prices_include_tax. */
    public static function taxMode(array $data): string
    {
        $mode = $data['tax_mode'] ?? null;

        return in_array($mode, ['exclusive', 'inclusive', 'out_of_scope'], true) ? $mode : (! empty($data['prices_include_tax']) ? 'inclusive' : 'exclusive');
    }

    public function calculate(array $data): array
    {
        $currency = $data['currency'];
        // 110: the tax mode (Amounts are). Out of scope of tax: no rate and no tax on any line, whatever was sent.
        $mode = self::taxMode($data);
        // 111: classes and locations as the company tracks them (off, one per transaction, one per line), and its custom fields.
        $form = \App\Domain\Sales\FormContent::of($this->company->get());
        $perLine = fn (string $k) => $form[$k] === 'line';
        $perDocument = fn (string $k) => $form[$k] === 'transaction';
        $inclusive = $mode === 'inclusive';
        $outOfScope = $mode === 'out_of_scope';
        // 164: a reverse-charge rate charges no tax on the document (the supplier is owed the price); the VAT at its rate
        // is accounted for when the bill is posted (ApproveInvoice).
        $rates = DB::table('tax_rates')
            ->whereIn('id', array_filter(array_column($data['lines'], 'tax_rate_id')))
            ->get(['id', 'rate', 'reverse_charge'])->mapWithKeys(fn ($r) => [$r->id => $r->reverse_charge ? '0' : (string) $r->rate]);

        $amounts = [];
        $lineRows = [];
        $lineRates = [];
        foreach (array_values($data['lines']) as $i => $line) {
            if ($outOfScope) {
                $line['tax_rate_id'] = null;
            }
            $rate = isset($line['tax_rate_id']) ? (string) ($rates[$line['tax_rate_id']] ?? '0') : '0';
            $lineRates[] = $rate;
            $result = $this->tax->line(
                Money::of($line['unit_price'], $currency),
                (string) $line['quantity'],
                (string) ($line['discount_rate'] ?? '0'),
                $rate,
                $inclusive,
            );
            $amounts[] = $result;
            $lineRows[] = [
                'line_no' => $i + 1,
                'item_id' => $line['item_id'] ?? null,
                'description' => $line['description'],
                'quantity' => (string) $line['quantity'],
                'unit_price' => (string) $line['unit_price'],
                'discount_rate' => (string) ($line['discount_rate'] ?? '0'),
                'tax_rate_id' => $line['tax_rate_id'] ?? null,
                'account_id' => $line['account_id'],
                'project_id' => $line['project_id'] ?? null,
                'source_line_id' => $line['source_line_id'] ?? null,
                'unit_id' => $line['unit_id'] ?? null,   // 072: another unit of the item; quantity and price are in it
                'batch_number' => isset($line['batch_number']) && trim((string) $line['batch_number']) !== '' ? trim((string) $line['batch_number']) : null,   // 074
                'batch_expires_on' => isset($line['batch_number']) && trim((string) $line['batch_number']) !== '' ? ($line['batch_expires_on'] ?? null) : null,
                'service_date' => $line['service_date'] ?? null,   // 111: Service date
                'class_id' => $perLine('track_classes') ? ($line['class_id'] ?? null) : null,
                'location_id' => $perLine('track_locations') ? ($line['location_id'] ?? null) : null,
                'line_subtotal' => $result->subtotal->toDecimalString(),
                'line_tax' => $result->tax->toDecimalString(),
            ];
        }

        // 113: a discount on the whole document, before tax, shared out over the lines (TaxCalculator::discount).
        if (($data['discount_type'] ?? null) === 'percent' && bccomp((string) ($data['discount_value'] ?? '0'), '100', 6) > 0) {
            throw ValidationException::withMessages(['discount_value' => ['A discount is at most 100%.']]);
        }
        $discount = $this->tax->discount($amounts, $lineRates, $data['discount_type'] ?? null,
            isset($data['discount_value']) && $data['discount_value'] !== '' ? (string) $data['discount_value'] : null, $currency);
        if (! $discount['discount']->isZero()) {
            $amounts = $discount['lines'];
            foreach ($lineRows as $i => $row) {
                $lineRows[$i] = [...$row, 'line_subtotal' => $amounts[$i]->subtotal->toDecimalString(), 'line_tax' => $amounts[$i]->tax->toDecimalString(),
                    'discount_share' => $discount['shares'][$i]->toDecimalString()];
            }
        }
        $totals = $this->tax->document($amounts, $currency);
        $deposit = $this->deposit($data, $currency, $totals->total);

        return [
            'header' => [
                'contact_id' => $data['contact_id'],
                'issue_date' => $data['issue_date'],
                // 109: the term given sets the due date when none is typed; a typed date stands, the term with it.
                'due_date' => $data['due_date'] ?? (empty($data['payment_terms_id']) ? null
                    : PaymentTerms::dueDate($data['issue_date'], PaymentTerm::query()->findOrFail($data['payment_terms_id'])->only(['kind', 'days', 'day_of_month', 'next_month_within']),
                        (string) $this->company->get()->calendar)),
                'payment_terms_id' => $data['payment_terms_id'] ?? null,
                'currency' => $currency,
                // 1 for the base currency; else the rate given, or the company's rate for the issue date.
                'fx_rate' => $this->rates->forDocument($this->company->get(), $currency, $data['issue_date'], isset($data['fx_rate']) ? (string) $data['fx_rate'] : null),
                'prices_include_tax' => $inclusive,
                'out_of_scope' => $outOfScope,
                'language' => $data['language'] ?? 'en',
                'notes' => $data['notes'] ?? null,
                'reference' => isset($data['reference']) && trim((string) $data['reference']) !== '' ? trim((string) $data['reference']) : null,
                // An expense says where it was paid from and how (021); other documents leave these empty.
                'paid_from_account_id' => $data['paid_from_account_id'] ?? null,
                'payment_method' => $data['payment_method'] ?? null,
                // 173: which of the company's methods (the kind's built-in when only the kind came).
                'payment_method_id' => isset($data['payment_method']) ? \App\Domain\Banking\PaymentMethods::idFor($data['payment_method_id'] ?? null, $data['payment_method']) : null,
                'warehouse_id' => $data['warehouse_id'] ?? null,   // where stock lines leave from or arrive in (025)
                'salesperson_id' => $data['salesperson_id'] ?? null,   // sales documents only (044)
                'class_id' => $perDocument('track_classes') ? ($data['class_id'] ?? null) : null,
                'location_id' => $perDocument('track_locations') ? ($data['location_id'] ?? null) : null,
                // 112: addresses as printed, who it is emailed to, how it ships, the statement's message; empty is none.
                // Only those sent: a field the form does not show leaves what the draft has.
                ...array_map(fn ($v) => $v === null || trim((string) $v) === '' ? null : trim((string) $v), array_intersect_key($data, array_flip(self::CONTACT_FIELDS))),
                // 113: the discount as asked for and as given, and the deposit with the account it went into.
                'discount_type' => $discount['discount']->isZero() ? null : $data['discount_type'],
                'discount_value' => $discount['discount']->isZero() ? null : (string) $data['discount_value'],
                'discount_total' => $discount['discount']->toDecimalString(),
                'deposit_amount' => $deposit['amount'],
                'deposit_account_id' => $deposit['account_id'],
                // Only the custom fields the company has, each a short text; empty ones are not kept.
                'custom_fields' => array_filter(array_intersect_key(array_map(fn ($v) => $v === null ? '' : trim((string) $v), (array) ($data['custom_fields'] ?? [])),
                    array_flip(array_column($form['custom_fields'], 'name'))), fn (string $v) => $v !== ''),
            ],
            'lines' => $lineRows,
            'totals' => [
                'subtotal' => $totals->subtotal->toDecimalString(),
                'tax_total' => $totals->tax->toDecimalString(),
                'total' => $totals->total->toDecimalString(),
            ],
        ];
    }

    /**
     * Replaces a document's lines. A line delivering a sales order line (067) that the database refuses (more than was
     * ordered, or another order's line) is a validation error, not a failure.
     *
     * @param list<array<string, mixed>> $lines
     */
    /**
     * 073: a bundle is sold, not bought; a bill, supplier credit, expense or purchase order names its parts instead.
     *
     * @param list<array<string, mixed>> $lines
     */
    public static function refuseBundlesBought(string $type, array $lines): void
    {
        if (! in_array($type, ['bill', 'vendor_credit', 'expense', 'purchase_order'], true)) {
            return;
        }
        $bundles = \App\Domain\Inventory\Models\Item::query()->whereIn('id', array_filter(array_column($lines, 'item_id')))->where('type', 'bundle')->pluck('id')->all();
        foreach (array_values($lines) as $i => $l) {
            if (in_array($l['item_id'] ?? null, $bundles, true)) {
                throw ValidationException::withMessages(["lines.{$i}.item_id" => ['A bundle is sold, not bought: buy its parts instead.']]);
            }
        }
    }

    public static function writeLines(Document $document, array $lines): void
    {
        $document->lines()->delete();
        try {
            $document->lines()->createMany($lines);
        } catch (QueryException $e) {
            // 067 (delivering an order line) and 072 (a line's unit) said in words: a 422 on the lines, not a 500.
            if ($e->getCode() === '23514' && preg_match('/(More would be delivered than was ordered \([^)]*\)|An invoice line delivers [^\r\n"]*'
                . '|A line\'s unit is one of its own item\'s units|The unit [^\r\n"]* is archived|A line made from an order line is in the order line\'s unit)/', $e->getMessage(), $m)) {
                throw ValidationException::withMessages(['lines' => [rtrim($m[1], '. ') . '.']]);
            }
            throw $e;
        }
    }
}
