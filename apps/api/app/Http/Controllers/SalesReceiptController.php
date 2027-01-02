<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Actions\ApproveInvoice;
use App\Domain\Sales\Actions\EditPostedInvoice;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Models\Document;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 2, sales receipts (070): the cash sale, paid at once by cash, card, transfer or wallet. Recorded and posted in
 * one step (Dr the money account it went into, Cr income and tax payable; stock items leave at their cost), with the
 * company's own number (SR-). It is a sale and money received in one, so recording it takes both invoices.create and
 * payments.receive. A mistake is voided (the entry is reversed, the goods come back) and entered again.
 *
 * Save as draft (E1): intent=draft keeps it unposted, as a bill draft is; it is changed (update) and posted later
 * (post), or voided. A draft touches no ledger and no stock. Posted (155), it is edited in place with a reason, as an
 * expense is: it keeps its number, the version before is kept in its history, its entry is replaced and its goods move
 * again (EditPostedInvoice). Registered with the tax authority, it is corrected with a credit note.
 */
final class SalesReceiptController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    private function present(Document $receipt, int $status = 200): JsonResponse
    {
        $membership = $this->current->membership();
        // A draft is changed and posted by whoever may record a cash sale (both permissions, as recording it takes).
        $records = (bool) $membership?->can('invoices.create') && (bool) $membership?->can('payments.receive');
        $posted = $receipt->isPosted();
        $blocked = $posted ? app(EditPostedInvoice::class)->blockedReason($receipt) : null;
        $receipt->loadMissing('withholdings');   // 179: the tax the customer withheld, line by line

        return response()->json([
            ...$receipt->toArray(),
            // Why a posted cash sale cannot be edited in place (registered with the tax authority, credited…); null when it can.
            'correct_blocked' => $blocked,
            // A draft wanting more than its warehouse holds: said before posting it is refused.
            'warnings' => $receipt->status === 'draft' && (bool) $membership?->can('inventory.view')
                ? app(\App\Domain\Inventory\StockShortage::class)->warnings($receipt->loadMissing('lines')) : [],
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched to a bank statement line,
            // closed books). These are not refusals: can.correct stays true, and the screen asks.
            'edit_warnings' => $posted ? $this->editWarnings($receipt->journal_entry_id) : [],
            'can' => ['void' => $receipt->status !== 'void' && (bool) $membership?->can('transactions.edit'),
                // 082: a registered cash sale is corrected with a credit note.
                'credit' => in_array($receipt->status, ['posted', 'paid'], true) && (bool) $membership?->can('invoices.create'),
                'edit' => $receipt->isEditable() && $records,
                'post' => $receipt->isEditable() && $records,
                // A posted cash sale edited in place (EditPostedInvoice): allowed for this member, and nothing in the way.
                'correct' => $posted && (bool) $membership?->can('transactions.edit') && $blocked === null,
                // 177: another number for a posted cash sale, the old one kept in its history (RenumberDocument).
                'renumber' => (bool) $membership?->can('transactions.edit') && \App\Domain\Sales\Actions\RenumberDocument::possible($receipt),
                // 181: the certificate number of its tax withheld, entered once it is known.
                'certificate' => (bool) $membership?->can('transactions.edit') && \App\Domain\Tax\WithholdingCertificateNumber::possible($receipt)],
        ], $status);
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('invoices.view');
        $range = $this->dateRange($request);
        $q = $request->validate(['contact_id' => ['nullable', 'uuid'], 'status' => ['nullable', 'in:draft,posted,paid,void'],
            'search' => ['nullable', 'string', 'max:60']]);   // the number, the till slip or transaction number, or the customer's name
        $search = ListSearch::text($q['search'] ?? null);

        return response()->json(Document::query()->where('type', 'sales_receipt')
            ->with(['contact:id,name', 'paidFrom:id,code,name'])
            ->when($search !== '', fn ($b) => ListSearch::apply($b, $search, ['number', 'reference'], ['contact' => ['name']]))
            ->when($q['contact_id'] ?? null, fn ($b, $id) => $b->where('contact_id', $id))
            ->when($q['status'] ?? null, fn ($b, $status) => $b->where('status', $status))
            ->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('issue_date')->orderByDesc('created_at')
            ->cursorPaginate(50));
    }

    public function show(Document $salesReceipt): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return $this->present($salesReceipt->load(['lines', 'contact:id,name,tax_id,email', 'paidFrom:id,code,name', 'einvoiceSubmissions']));
    }

    /** Who made the cash sale and when, who changed it last, and everything that happened to it. */
    public function history(Document $salesReceipt, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return response()->json($history->document($salesReceipt));
    }

    /**
     * 153: a delivery note for a posted cash sale, on paper (DeliveryNotePdf): its goods, no prices, two signatures. It
     * moves and posts nothing: the cash sale already took its stock out.
     */
    public function deliveryNote(Document $salesReceipt, \App\Domain\Sales\DeliveryNotePdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('invoices.view');
        abort_unless($salesReceipt->type === 'sales_receipt', 404);
        if (! $salesReceipt->isPosted()) {
            throw ValidationException::withMessages(['sales_receipt' => [$salesReceipt->status === 'void'
                ? 'A void cash sale has no delivery note.' : 'Only a posted cash sale prints a delivery note: post it first.']]);
        }
        $company = $this->current->get();

        return $pdf->download($company, $pdf->ofDocument($company, $salesReceipt), 'Delivery note ' . $salesReceipt->number);
    }

    /**
     * The cash sale on paper, as a sales receipt (DocumentPdf): the goods and services sold, the totals, what was paid
     * and how, and the amount in words. A draft is marked DRAFT, a void one VOID. Posts nothing.
     */
    public function pdf(Document $salesReceipt, \App\Domain\Documents\DocumentPdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('invoices.view');
        abort_unless($salesReceipt->type === 'sales_receipt', 404);

        return response($pdf->render($this->current->get(), $salesReceipt), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . \App\Domain\Documents\DocumentPdf::fileName($salesReceipt) . '"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** Saves and posts at once (the money has already been received), or saves a draft with intent=draft. */
    public function store(Request $request, SaveInvoiceDraft $save, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        $this->authorizeCompany('payments.receive');
        $data = $this->validated($request);

        $userId = $request->user()->getKey();
        $draft = $save->handle($data, null, $userId, newType: 'sales_receipt');
        $saved = $data['intent'] === 'draft' ? $draft : $approve->handle($draft, $userId);

        return $this->present($saved->load(['lines', 'contact:id,name,tax_id,email', 'paidFrom:id,code,name']), 201);
    }

    /**
     * A draft changed (with the lock_version it was read at), and posted too with intent=post: whoever may record a
     * cash sale (invoices.create and payments.receive).
     *
     * A posted cash sale edited in place, with a reason: transactions.edit, as for a posted invoice or expense (in a
     * closed period, an owner or admin; reconciled or matched, once confirmed). It is checked as a new cash sale is,
     * keeps its number, and the version before is kept in its history (EditPostedInvoice). It is never saved back as a
     * draft. A void cash sale is not changed.
     */
    public function update(Request $request, Document $salesReceipt, SaveInvoiceDraft $save, ApproveInvoice $approve, EditPostedInvoice $edit): JsonResponse
    {
        if ($salesReceipt->isPosted()) {
            $this->authorizeCompany('transactions.edit');
            if ($request->input('intent') === 'draft') {
                throw new LedgerException("Cash sale {$salesReceipt->number} is posted: it is not saved back as a draft. Edit it with a reason, or void it.");
            }
            $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];
            $data = $this->validated($request, keep: $salesReceipt->payment_method_id);

            return $this->present($edit->handle($salesReceipt, $data, $reason, $request->user()->getKey(), $this->current->membership(), $this->acknowledged($request))
                ->load(['lines', 'contact:id,name,tax_id,email', 'paidFrom:id,code,name', 'einvoiceSubmissions']));
        }
        $this->authorizeCompany('invoices.create');
        $this->authorizeCompany('payments.receive');
        if (! $salesReceipt->isEditable()) {
            throw new LedgerException("Cash sale {$salesReceipt->number} is {$salesReceipt->status}: it is not changed. Record it again.");
        }
        $data = $this->validated($request, draft: true, keep: $salesReceipt->payment_method_id);

        $userId = $request->user()->getKey();
        $saved = $save->handle($data, $salesReceipt, $userId);
        if ($data['intent'] === 'post') {
            $saved = $approve->handle($saved, $userId);
        }

        return $this->present($saved->load(['lines', 'contact:id,name,tax_id,email', 'paidFrom:id,code,name', 'einvoiceSubmissions']));
    }

    /** Post a draft: the entry (and any stock out) is made as recording it would have, and it keeps its number. */
    public function post(Request $request, Document $salesReceipt, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        $this->authorizeCompany('payments.receive');
        $version = $request->validate(['lock_version' => ['nullable', 'integer', 'min:1']])['lock_version'] ?? null;
        if ($salesReceipt->isEditable() && ! $salesReceipt->lines()->exists()) {
            throw ValidationException::withMessages(['lines' => ['Add what was sold before posting the cash sale.']]);
        }

        return $this->present($approve->handle($salesReceipt, $request->user()->getKey(), $version === null ? null : (int) $version)
            ->load(['lines', 'contact:id,name,tax_id,email', 'paidFrom:id,code,name', 'einvoiceSubmissions']));
    }

    /** Void a cash sale: its entry is reversed, its goods come back, the number is kept, the reason is audited. A draft is voided as it is. */
    public function void(Request $request, Document $salesReceipt, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return $this->present($workflow->void($salesReceipt, $reason, $request->user()->getKey(), $this->current->membership(), $this->acknowledged($request)));
    }

    /**
     * The cash sale as sent, checked: a customer, one of the company's money accounts in the sale's currency or the
     * company's, income lines. A draft is checked the same way, so posting it later needs nothing more. An exempt
     * customer's lines sent without a tax choice take the VAT exempt rate (CustomerExemption).
     * intent: draft or post (store: post when not sent; update: draft when not sent).
     *
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $draft = false, ?string $keep = null): array
    {
        $data = $request->validate([
            'intent' => ['nullable', Rule::in(['draft', 'post'])],
            'lock_version' => ['nullable', 'integer', 'min:1'],
            'contact_id' => ['required', 'uuid', Rule::exists('contacts', 'id')->where('is_customer', true)],
            'paid_from_account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')
                ->where(fn (Builder $q) => $q->where('is_active', true)->whereIn('subtype', ['bank', 'cash', 'mobile_money']))],
            ...PaymentMethods::rules('payment_method'),   // 173: one of the company's methods
            'reference' => ['nullable', 'string', 'max:60'],   // a till slip or transaction number
            // The sale's own number: the next in the sequence when none is typed, or the person's own, each once
            // (SaveInvoiceDraft::draftNumber). Without this rule a number typed on the form never reached it.
            'number' => ['nullable', 'string', 'max:40'],
            'issue_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'prices_include_tax' => ['boolean'],
            // 110: the tax mode (Amounts are). Given, it decides; else prices_include_tax does (exclusive or inclusive).
            'tax_mode' => ['nullable', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            'notes' => ['nullable', 'string', 'max:2000'],
            // 172: the tax the customer withheld (less than the total: DocumentWithholding) and the number of the
            // withholding certificate they gave for it. The sale's total does not change. 179: a line for each tax.
            ...\App\Domain\Tax\DocumentWithholding::rules(),
            'warehouse_id' => ['nullable', 'uuid', Rule::exists('warehouses', 'id')->where('is_active', true)],   // for stock lines
            'salesperson_id' => ['nullable', 'uuid'],   // an active member of the company: checked in SaveInvoiceDraft (044)
            'lines' => ['required', 'array', 'min:1', 'max:100'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            // As on an invoice, a line may be below zero; the total is above zero and a stock item's quantity is not below it
            // (LineSigns, in SaveInvoiceDraft).
            'lines.*.quantity' => ['required', 'decimal:0,2', 'not_in:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2'],
            'lines.*.discount_rate' => ['nullable', 'decimal:0,6', 'between:0,1'],
            'lines.*.account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')->where(fn (Builder $q) => $q->where('is_active', true)->where('type', 'income'))],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', \App\Http\Requests\SaveInvoiceRequest::rateOfCompany()->whereIn('kind', ['vat', 'tot'])],
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')->where('is_active', true)],
            'lines.*.unit_id' => ['nullable', 'uuid', Rule::exists('item_units', 'id')->where('is_active', true)],   // 072
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
            ...\App\Http\Requests\Concerns\DocumentFieldRules::rules(),   // 111: class, location, custom fields, service date
            'lines.*.batch_number' => ['nullable', 'string', 'max:2000'],   // 096: the serial numbers (or batch) sold; empty takes the oldest
        ], ['lines.*.account_id.exists' => 'Choose an income account.']);
        // A change keeps a method since switched off ($keep).
        $data = PaymentMethods::resolve($data, 'payment_method', keep: $keep);

        // Loaded through the company-scoped model (CLAUDE.md rule 4); the account's currency is the sale's.
        $account = Account::query()->findOrFail($data['paid_from_account_id']);
        // In its currency or the company's: a dollar sale through a birr account moves the total at
        // the sale's rate in birr.
        $held = $account->currency ?? $this->current->get()->base_currency;
        if ($held !== $data['currency'] && $held !== $this->current->get()->base_currency) {
            throw ValidationException::withMessages(['paid_from_account_id' => ["{$account->name} is kept in {$held}: a {$data['currency']} sale goes through an account in {$data['currency']} or in {$this->current->get()->base_currency}."]]);
        }

        $data['intent'] ??= $draft ? 'draft' : 'post';

        return \App\Domain\Tax\CustomerExemption::withDefaults($this->current->get(), $data);
    }
}
