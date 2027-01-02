<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Sales\Actions\ApproveInvoice;
use App\Domain\Sales\Actions\EditPostedInvoice;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\CreditCheck;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Http\Requests\SaveInvoiceRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class InvoiceController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly CreditCheck $credit, private readonly CurrentCompany $current)
    {
    }

    /**
     * An invoice as the screens use it: the document, warnings that do not block (credit limit), and what the
     * signed-in member may do with it (the API checks again on every call).
     */
    private function present(Document $invoice, int $status = 200): JsonResponse
    {
        $membership = $this->current->membership();
        $invoice->loadMissing('withholdings');   // 180: the tax withheld on it, line by line
        // Worked out per call: the route keeps one controller across requests, so nothing about a document is kept on it.
        $blocked = $invoice->isPosted() ? app(EditPostedInvoice::class)->blockedReason($invoice) : null;
        // 168: brought in from the old books, and the opening balances are locked: it is never voided or renumbered.
        $openingLocked = $invoice->opening && \App\Domain\Ledger\OpeningLock::until((string) $invoice->company_id) !== null;

        return response()->json([
            ...$invoice->toArray(),
            // 141: the settlements standing on it (payments, credits, journals' open items), each with what un-applies it.
            'applications' => $invoice->isPosted() ? app(\App\Domain\Receivables\Applications::class)->ofDocument($invoice) : [],
            // 120: what it is called on paper, as on its PDF: "Tax invoice" while the company is registered for VAT.
            'title' => \App\Domain\Sales\InvoicePdf::title($this->current->get(), $invoice),
            // 109: the term it is on, by name (a term turned off still reads back).
            'payment_terms' => $invoice->payment_terms_id ? \App\Domain\Sales\Models\PaymentTerm::query()->find($invoice->payment_terms_id, ['id', 'name'])?->only(['id', 'name']) : null,
            // The salesperson's name only (044): read directly, not as a User model with its sign-in fields.
            'salesperson' => $invoice->salesperson_id ? DB::table('users')->where('id', $invoice->salesperson_id)->first(['id', 'name']) : null,
            // The quote or sales order it was made from (056), through the company-scoped model.
            'source' => $invoice->source_document_id ? Document::query()->find($invoice->source_document_id, ['id', 'type', 'number'])?->only(['id', 'type', 'number']) : null,
            // 161: a draft made from a sales order: what of the order's deposits it will use when approved.
            'order_deposit' => app(\App\Domain\Sales\OrderDeposits::class)->waitingFor($invoice),
            'warnings' => $invoice->type !== 'invoice' || in_array($invoice->status, ['void', 'paid'], true) ? [] : [
                ...$this->credit->warnings($this->current->get(), $invoice),
                // Not yet posted and wanting more than its warehouse holds: said before its approval is refused.
                ...($invoice->isEditable() && (bool) $membership?->can('inventory.view') ? app(\App\Domain\Inventory\StockShortage::class)->warnings($invoice->loadMissing('lines')) : []),
            ],
            'can' => [
                'edit' => (bool) $membership?->can($invoice->isPosted() ? 'transactions.edit' : 'invoices.create'),
                // A posted document corrected in place (EditPostedInvoice): allowed for this member, and nothing in the way.
                'correct' => $invoice->isPosted() && (bool) $membership?->can('transactions.edit') && $blocked === null,
                // Another number, kept in its history (117): paid ones too; not once registered with the tax authority.
                'renumber' => (bool) $membership?->can('transactions.edit') && \App\Domain\Sales\Actions\RenumberDocument::possible($invoice),
                // 181: the certificate number of its tax withheld, entered once it is known: paid ones too.
                'certificate' => (bool) $membership?->can('transactions.edit') && \App\Domain\Tax\WithholdingCertificateNumber::possible($invoice),
                'approve' => (bool) $membership?->can('invoices.approve'),
                'void' => ! $openingLocked && (bool) $membership?->can('transactions.edit'),
                'credit' => (bool) $membership?->can('invoices.create'),
                'apply' => (bool) $membership?->can('payments.receive'),
                'refund' => (bool) $membership?->can('payments.pay'),   // paying a customer's credit back
                'remind' => (bool) $membership?->can('invoices.create'),
                'email' => (bool) $membership?->can('invoices.create'),
                'retain' => (bool) $membership?->can('payments.receive'),
            ],
            // Why it cannot be corrected in place (a payment, stock, the tax authority…); null when it can.
            'correct_blocked' => $blocked,
            'opening_locked' => $openingLocked,
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched, closed books). Not refusals.
            'edit_warnings' => $invoice->isPosted() ? $this->editWarnings($invoice->journal_entry_id) : [],
            // 180: what its posted credit notes already credited of it, and gave back of the tax withheld on it: a new
            // one gives back its part of the rest (the form shows it before it is saved).
            'withholding_credited' => bccomp((string) ($invoice->withholding ?? '0'), '0', 2) > 0 ? \App\Domain\Tax\DocumentWithholding::creditedSoFar($invoice) : null,
            'retentions' => $invoice->type === 'invoice' ? app(\App\Domain\Sales\Retention::class)->of($invoice->getKey()) : [],
            'reminders' => $invoice->type === 'invoice' ? app(\App\Domain\Sales\InvoiceReminders::class)->sentFor($invoice->getKey()) : [],
        ], $status);
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('invoices.view');
        $range = $this->dateRange($request);
        $filters = $request->validate([
            'status' => ['nullable', 'in:draft,awaiting_approval,posted,part_paid,paid,void'],
            'contact_id' => ['nullable', 'uuid'],
            'open' => ['nullable', 'boolean'],   // posted and not fully paid: what a payment can settle
            'currency' => ['nullable', \Illuminate\Validation\Rule::in(\App\Domain\Ledger\Currency::all())],   // only documents in that currency
            'search' => ['nullable', 'string', 'max:60'],   // the invoice number, the customer's PO number or the customer's name
        ]);
        $search = ListSearch::text($filters['search'] ?? null);

        $invoices = Document::query()
            ->where('type', 'invoice')
            ->with('contact:id,name')
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->when($filters['contact_id'] ?? null, fn ($q, $id) => $q->where('contact_id', $id))
            ->when($filters['currency'] ?? null, fn ($q, $currency) => $q->where('currency', $currency))
            ->when($filters['open'] ?? false, fn ($q) => $q->whereIn('status', ['posted', 'part_paid']))
            ->when($request->boolean('overdue'), fn ($q) => $q->where('amount_due', '>', 0)->whereDate('due_date', '<', now()))
            ->when($search !== '', fn ($q) => ListSearch::apply($q, $search, ['number', 'reference'], ['contact' => ['name']]))
            ->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))   // the period asked for (FiltersByDate)
            // Open invoices oldest first (the order a payment settles them in); otherwise newest first.
            ->orderBy('issue_date', ($filters['open'] ?? false) ? 'asc' : 'desc')->orderBy('id')
            ->cursorPaginate(50);
        // 172: on the open list Receive payment reads, the goods part of each invoice's subtotal, so the tax a customer
        // usually withholds can be suggested with the country's goods and services thresholds (as a bill's, BillController).
        if ($filters['open'] ?? false) {
            $goods = app(\App\Domain\Purchases\WithholdingBase::class)->goodsSubtotals($this->current->id(), $invoices->getCollection()->modelKeys());
            $invoices->through(fn (Document $i) => $i->setAttribute('goods_subtotal', $goods[$i->getKey()] ?? '0.00'));
        }

        return response()->json($invoices);
    }

    /**
     * 180: what the country's rules say customers usually withhold (the rate, the thresholds), for the suggestion on the
     * invoice form, as Receive payment's (PaymentReceivedController). Whoever records invoices may ask.
     */
    public function withholding(\App\Domain\Purchases\WithholdingAdvice $advice): JsonResponse
    {
        $this->authorizeCompany('invoices.create');

        return response()->json($advice->received($this->current->get()));
    }

    public function show(Document $invoice): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return $this->present($invoice->load(['lines', 'contact:id,name,tax_id,email,phone', 'einvoiceSubmissions', 'original:id,number']));
    }

    public function store(SaveInvoiceRequest $request, SaveInvoiceDraft $save): JsonResponse
    {
        $this->authorizeCompany('invoices.create');

        return $this->present($save->handle($this->exemptByDefault($request->validated()), null, $request->user()->getKey()), 201);
    }

    /** Drafts are saved directly; posted invoices go through EditPostedInvoice, which keeps their history. */
    public function update(SaveInvoiceRequest $request, Document $invoice, SaveInvoiceDraft $save, EditPostedInvoice $edit): JsonResponse
    {
        if (! $invoice->isPosted()) {
            $this->authorizeCompany('invoices.create');

            return $this->present($save->handle($this->exemptByDefault($request->validated(), $invoice), $invoice, $request->user()->getKey()));
        }

        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return $this->present($edit->handle(
            $invoice, $this->exemptByDefault($request->validated(), $invoice), $reason, $request->user()->getKey(), app(CurrentCompany::class)->membership(),
            $this->acknowledged($request),
        ));
    }

    /**
     * An exempt customer's lines sent without a tax choice take the VAT exempt rate (CustomerExemption). A credit
     * note is the customer's of the invoice it corrects, whatever was sent.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function exemptByDefault(array $data, ?Document $invoice = null): array
    {
        $contact = $invoice !== null && $invoice->type === 'credit_note' ? (string) $invoice->contact_id : null;

        return \App\Domain\Tax\CustomerExemption::withDefaults($this->current->get(), $data, $contact);
    }

    /** Every saved version and every audit record for this document, newest first. */
    public function history(Document $invoice, \App\Domain\Audit\DocumentHistory $history): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return response()->json($history->for($invoice));
    }

    public function submit(Request $request, Document $invoice, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('invoices.create');

        return response()->json($workflow->submitForApproval($invoice, $request->user()->getKey()));
    }

    public function reject(Request $request, Document $invoice, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('invoices.approve');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return response()->json($workflow->reject($invoice, $reason, $request->user()->getKey()));
    }

    public function approve(Request $request, Document $invoice, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('invoices.approve');
        $version = $request->validate(['lock_version' => ['nullable', 'integer', 'min:1']])['lock_version'] ?? null;

        return $this->present($approve->handle($invoice, $request->user()->getKey(), $version === null ? null : (int) $version));
    }

    /** Void a posted, unpaid invoice: its entry is reversed, the number is kept, the reason is audited. */
    /** Module 9a: retention the customer holds back on this invoice (050): an amount, or a share of the invoice total. */
    public function retain(Request $request, Document $invoice, \App\Domain\Sales\Retention $retention): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        abort_unless($invoice->type === 'invoice', 404);
        $data = $request->validate([
            'amount' => ['required_without:percent', 'nullable', 'decimal:0,2', 'gt:0'],
            'percent' => ['required_without:amount', 'nullable', 'decimal:0,2', 'gt:0', 'max:100'],
            'held_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
        ]);
        // A share of the invoice total, rounded half up to the cent.
        $amount = $data['amount'] ?? bcadd(bcdiv(bcmul((string) $invoice->total, (string) $data['percent'], 6), '100', 6), '0.005', 2);
        if (bccomp($amount, (string) $invoice->amount_due, 2) > 0) {
            throw \Illuminate\Validation\ValidationException::withMessages(['amount' => ["The invoice still owes {$invoice->amount_due}: retention cannot be more."]]);
        }
        $retention->hold($this->current->get(), $invoice, $amount, $data['held_on'], $request->user()->getKey());

        return $this->present($invoice->refresh(), 201);
    }

    /** Releases the retention held on this invoice: the customer owes it again. */
    public function releaseRetention(Request $request, Document $invoice, \App\Domain\Sales\Retention $retention): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        abort_unless($invoice->type === 'invoice', 404);
        $data = $request->validate(['released_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()]]);
        $retention->release($this->current->get(), $invoice, $data['released_on'], $request->user()->getKey());

        return $this->present($invoice->refresh());
    }

    /**
     * Module 2: the posted invoice (or credit note) sent to the customer by email, its lines and totals in the message.
     * At most once in five minutes for the same document; recorded in the audit log.
     */
    public function email(Request $request, Document $invoice): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        abort_unless(in_array($invoice->type, ['invoice', 'credit_note'], true), 404);
        // "to": an address typed when sending, for this email only (a posted invoice itself stays as it is).
        $data = $request->validate(['note' => ['nullable', 'string', 'max:500'], 'to' => ['nullable', 'string', 'max:500', \App\Http\Requests\Concerns\DocumentFieldRules::emails()]]);
        if (! in_array($invoice->status, ['posted', 'part_paid', 'paid'], true)) {
            throw \Illuminate\Validation\ValidationException::withMessages(['invoice' => ['Only a posted document is sent: post it first.']]);
        }
        $company = $this->current->get();
        $contact = DB::table('contacts')->where(['company_id' => $company->getKey(), 'id' => $invoice->contact_id])->first(['name', 'email']);
        // 112: the address typed when sending, else the invoice's own To, else the customer's; with its Cc and Bcc.
        $who = \App\Domain\Sales\DocumentRecipients::for($invoice, $contact->email ?? null, $data['to'] ?? null);
        $recipients = $who->to;
        if ($recipients === []) {
            throw \Illuminate\Validation\ValidationException::withMessages(['invoice' => ['The customer has no email address: add one to send the invoice.']]);
        }
        $key = 'invoice-email:' . $invoice->getKey();
        if (\Illuminate\Support\Facades\RateLimiter::tooManyAttempts($key, 1)) {
            throw \Illuminate\Validation\ValidationException::withMessages(['invoice' => ['It was sent a moment ago: wait a few minutes before sending it again.']]);
        }
        \Illuminate\Support\Facades\RateLimiter::hit($key, 300);

        $invoice->load(['lines', 'einvoiceSubmissions']);
        $money = fn ($v) => number_format((float) $v, 2);
        $clearance = $invoice->einvoiceSubmissions->firstWhere('status', 'cleared')?->clearance_number;
        \Illuminate\Support\Facades\Notification::route('mail', array_fill_keys($recipients, (string) $contact->name))->notify(new \App\Notifications\InvoiceSent(
            company: (string) ($company->trading_name ?: $company->legal_name), companyTin: $company->tin ? (string) $company->tin : null,
            replyTo: $company->email ? (string) $company->email : null, customer: (string) $contact->name, number: (string) $invoice->number,
            kind: $invoice->type, issueDate: (string) \App\Support\DateFormat::format($invoice->issue_date, $company), dueDate: \App\Support\DateFormat::format($invoice->due_date, $company), currency: (string) $invoice->currency,
            lines: $invoice->lines->map(fn ($l) => ['description' => (string) $l->description, 'quantity' => rtrim(rtrim((string) $l->quantity, '0'), '.'),
                'unit_price' => $money($l->unit_price), 'amount' => $money(bcadd((string) $l->line_subtotal, (string) $l->line_tax, 2))])->values()->all(),
            subtotal: $money($invoice->subtotal), tax: $money($invoice->tax_total), total: $money($invoice->total), amountDue: $money($invoice->amount_due),
            clearance: $clearance ? (string) $clearance : null, note: $data['note'] ?? null,
            pdf: app(\App\Domain\Sales\InvoicePdf::class)->render($company, $invoice),   // the invoice itself, attached
            cc: $who->cc, bcc: $who->bcc,
        ));
        app(\App\Domain\Audit\AuditLogger::class)->record($company->getKey(), 'invoice_emailed', $invoice->type, $invoice->getKey(), null,
            [...$who->forAudit(), 'number' => $invoice->number], userId: $request->user()->getKey());

        return response()->json(['sent_to' => $who->sentTo()]);
    }

    /**
     * Module 2: an invoice or credit note as a PDF file, as printed (InvoicePdf). Print opens it, whatever the state: a
     * draft or one awaiting approval is marked DRAFT across the page, a void one VOID, so neither reads as live.
     */
    public function pdf(Document $invoice, \App\Domain\Sales\InvoicePdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('invoices.view');
        $name = \App\Domain\Documents\DocumentPdf::fileName($invoice);

        return response($pdf->render($this->current->get(), $invoice), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /**
     * 153: a delivery note for a posted invoice, on paper (DeliveryNotePdf): its goods, no prices, two signatures. It
     * moves and posts nothing: the invoice already took its stock out. A credit note has none.
     */
    public function deliveryNote(Document $invoice, \App\Domain\Sales\DeliveryNotePdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('invoices.view');
        abort_unless($invoice->type === 'invoice', 404);
        if (! $invoice->isPosted()) {
            throw \Illuminate\Validation\ValidationException::withMessages(['invoice' => [$invoice->status === 'void'
                ? 'A void invoice has no delivery note.' : 'Only a posted invoice prints a delivery note: post it first.']]);
        }
        $company = $this->current->get();

        return $pdf->download($company, $pdf->ofDocument($company, $invoice), 'Delivery note ' . $invoice->number);
    }

    /** Module 2: a payment reminder by email to the customer, sent by hand (048). */
    public function remind(Request $request, Document $invoice, \App\Domain\Sales\InvoiceReminders $reminders): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        abort_unless($invoice->type === 'invoice', 404);
        // The assistant's wording (Who to chase first, step 10): friendly, firm or final, only while it is offered.
        $stage = $request->validate(['stage' => ['nullable', \Illuminate\Validation\Rule::in(
            \App\Domain\Assist\AssistantSetting::offered($this->current->membership(), $this->current->get()) ? \App\Domain\Assist\ReminderWording::STAGES : [])]])['stage'] ?? null;
        $reminders->send($this->current->get(), $invoice, 'manual', null, $request->user()->getKey(), $stage);

        return $this->present($invoice->refresh());
    }

    public function void(Request $request, Document $invoice, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return response()->json($workflow->void($invoice, $reason, $request->user()->getKey(), app(CurrentCompany::class)->membership(), $this->acknowledged($request)));
    }
}
