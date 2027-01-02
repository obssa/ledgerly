<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Purchases\Actions\VoidSupplierCredit;
use App\Domain\Purchases\DuplicateBills;
use App\Domain\Purchases\ThreeWayMatch;
use App\Domain\Purchases\WithholdingBase;
use App\Domain\Sales\Actions\ApproveInvoice;
use App\Domain\Sales\Actions\EditPostedInvoice;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Http\Requests\SaveBillRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Module 3, bills: what suppliers invoice the company. Saved as a draft, optionally sent for approval, then posted
 * to accounts payable (Dr cost and input VAT, Cr payable) with the company's own gapless number; the supplier's
 * invoice number is kept as the reference. Posted bills are edited with history, or voided while unpaid.
 * Shares the document machinery with invoices; only the permissions (bills.*) and the accounts differ.
 */
final class BillController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly DuplicateBills $duplicates, private readonly CurrentCompany $current, private readonly ThreeWayMatch $match)
    {
    }

    private function present(Document $bill, int $status = 200): JsonResponse
    {
        $membership = $this->current->membership();
        $bill->loadMissing('withholdings');   // 180: the tax withheld on it, line by line
        $blocked = $bill->isPosted() ? app(EditPostedInvoice::class)->blockedReason($bill) : null;
        // 124: why a posted supplier credit cannot be voided now (a refund taken from it); null when it can.
        $voidBlocked = $bill->type === 'vendor_credit' ? app(VoidSupplierCredit::class)->blockedReason($bill) : null;
        // 168: brought in from the old books, and the opening balances are locked: it is never voided.
        $openingLocked = $bill->opening && \App\Domain\Ledger\OpeningLock::until((string) $bill->company_id) !== null;

        return response()->json([
            ...$bill->toArray(),
            // 141: the settlements standing on it (payments, credits, journals' open items), each with what un-applies it.
            // 180: what its posted supplier credits already credited of it, and gave back of the tax withheld on it.
            'withholding_credited' => bccomp((string) ($bill->withholding ?? '0'), '0', 2) > 0 ? \App\Domain\Tax\DocumentWithholding::creditedSoFar($bill) : null,
            // What a bill's tax withheld was worked out on (before VAT, goods and services), for its certificate, as an expense's (172).
            'withholding_base' => $bill->type === 'bill' && bccomp((string) ($bill->withholding ?? '0'), '0', 2) > 0
                ? app(\App\Domain\Purchases\WithholdingBase::class)->ofDocuments($this->current->id(), [$bill->getKey()])[$bill->getKey()] ?? null : null,
            'applications' => $bill->isPosted() ? app(\App\Domain\Receivables\Applications::class)->ofDocument($bill) : [],
            // 109: the term it is on, by name (a term turned off still reads back).
            'payment_terms' => $bill->payment_terms_id ? \App\Domain\Sales\Models\PaymentTerm::query()->find($bill->payment_terms_id, ['id', 'name'])?->only(['id', 'name']) : null,
            // Why it cannot be corrected in place (a payment, goods received…); null when it can.
            'correct_blocked' => $blocked,
            'void_blocked' => $voidBlocked,
            'opening_locked' => $openingLocked,
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched, closed books). Not refusals.
            'edit_warnings' => $bill->isPosted() ? $this->editWarnings($bill->journal_entry_id) : [],
            'warnings' => $bill->type === 'bill' ? $this->duplicates->warnings($bill) : [],
            // 069: against its purchase order and the goods received, line by line (warnings only).
            'match' => $this->match->forBill($bill),
            // 103: a payment scheduled for it and not confirmed yet (its day and amount), or null.
            'scheduled_payment' => $bill->type === 'bill' ? app(\App\Domain\Purchases\ScheduledPayments::class)->forBill($bill->getKey()) : null,
            'can' => [
                'edit' => (bool) $membership?->can($bill->isPosted() ? 'transactions.edit' : 'bills.create'),
                // A posted bill corrected in place (EditPostedInvoice): allowed for this member, and nothing in the way.
                'correct' => $bill->isPosted() && $bill->type === 'bill' && (bool) $membership?->can('transactions.edit') && $blocked === null,
                // The supplier's number (Bill no.) changed after posting, kept in its history (117).
                'renumber' => (bool) $membership?->can('transactions.edit') && \App\Domain\Sales\Actions\RenumberDocument::possible($bill),
                // 181: the certificate number of its tax withheld, entered once it is known: paid ones too.
                'certificate' => (bool) $membership?->can('transactions.edit') && \App\Domain\Tax\WithholdingCertificateNumber::possible($bill),
                'approve' => (bool) $membership?->can('bills.approve'),
                'void' => ! $openingLocked && (bool) $membership?->can('transactions.edit') && $voidBlocked === null,
                'credit' => (bool) $membership?->can('bills.create'),
                'apply' => (bool) $membership?->can('payments.pay'),
                'refund' => (bool) $membership?->can('payments.receive'),   // a supplier paying credit back
            ],
        ], $status);
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('bills.view');
        $range = $this->dateRange($request);
        $filters = $request->validate([
            'status' => ['nullable', 'in:draft,awaiting_approval,posted,part_paid,paid,void'],
            'contact_id' => ['nullable', 'uuid'],
            'open' => ['nullable', 'boolean'],   // posted and not fully paid: what a payment can settle
            'search' => ['nullable', 'string', 'max:60'],   // our bill number, the supplier's invoice number or the supplier's name
            'currency' => ['nullable', \Illuminate\Validation\Rule::in(\App\Domain\Ledger\Currency::all())],   // only documents in that currency
        ]);
        $search = ListSearch::text($filters['search'] ?? null);

        $bills = Document::query()
            ->where('type', 'bill')
            ->with('contact:id,name')
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->when($filters['contact_id'] ?? null, fn ($q, $id) => $q->where('contact_id', $id))
            ->when($filters['currency'] ?? null, fn ($q, $currency) => $q->where('currency', $currency))
            ->when($filters['open'] ?? false, fn ($q) => $q->whereIn('status', ['posted', 'part_paid']))
            ->when($search !== '', fn ($q) => ListSearch::apply($q, $search, ['reference', 'number'], ['contact' => ['name']]))
            ->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))   // the period asked for (FiltersByDate)
            // Open bills by due date (the order they are paid in); otherwise newest first.
            ->when($filters['open'] ?? false,
                fn ($q) => $q->orderByRaw('due_date asc nulls last')->orderBy('issue_date'),
                fn ($q) => $q->orderByDesc('issue_date'))
            ->orderBy('id')
            ->cursorPaginate(50);
        // The goods part of each bill's subtotal: withholding has one threshold for goods and another for services.
        // And the part that was bought: a line that repays a loan or records drawings is outside withholding (LineAccounts).
        $base = app(WithholdingBase::class);
        $goods = $base->goodsSubtotals($this->current->id(), $bills->getCollection()->modelKeys());
        $other = $base->notPurchasedSubtotals($this->current->id(), $bills->getCollection()->modelKeys());
        $bills->through(fn (Document $b) => $b->setAttribute('goods_subtotal', $goods[$b->getKey()] ?? '0.00')
            ->setAttribute('purchase_subtotal', bcsub((string) $b->subtotal, $other[$b->getKey()] ?? '0', 2)));

        return response()->json($bills);
    }

    /**
     * 180: what the country's rules say about withholding on a bill from this supplier (the rate, the threshold, an
     * exemption), for the suggestion on the form, as an expense's (ExpenseController). Whoever records bills may ask.
     */
    public function withholding(\App\Domain\Sales\Models\Contact $supplier, \App\Domain\Purchases\WithholdingAdvice $advice): JsonResponse
    {
        $this->authorizeCompany('bills.create');
        if (! $supplier->is_vendor) {
            throw new \Symfony\Component\HttpKernel\Exception\NotFoundHttpException();
        }

        return response()->json($advice->for($this->current->get(), $supplier));
    }

    public function show(Document $bill): JsonResponse
    {
        $this->authorizeCompany('bills.view');

        return $this->present($bill->load(['lines', 'contact:id,name,tax_id,email,payout', 'original:id,number,reference']));
    }

    /**
     * Whether the supplier's bill number is free for this supplier, and the number to use when it is not ("1234-2"):
     * the bill form asks as the number is typed. The same check refuses the bill when it is saved.
     */
    public function referenceCheck(Request $request): JsonResponse
    {
        $this->authorizeCompany('bills.create');
        $data = $request->validate([
            'contact_id' => ['required', 'uuid'],
            'reference' => ['required', 'string', 'max:60'],
            'bill_id' => ['nullable', 'uuid'],   // the bill being edited, which may keep its own number
        ]);
        $other = $this->duplicates->clash($data['contact_id'], $data['reference'], $data['bill_id'] ?? null);
        if ($other === null) {
            return response()->json(['free' => true, 'suggestion' => null, 'message' => null]);
        }
        $suggestion = $this->duplicates->suggestion($data['contact_id'], $data['reference'], $data['bill_id'] ?? null);

        return response()->json(['free' => false, 'suggestion' => $suggestion, 'message' => DuplicateBills::clashMessage($other, $suggestion)]);
    }

    public function store(SaveBillRequest $request, SaveInvoiceDraft $save): JsonResponse
    {
        $this->authorizeCompany('bills.create');

        return $this->present($save->handle($request->validated(), null, $request->user()->getKey(), newType: 'bill'), 201);
    }

    /** Drafts are saved directly; posted bills go through EditPostedInvoice, which keeps their history. */
    public function update(SaveBillRequest $request, Document $bill, SaveInvoiceDraft $save, EditPostedInvoice $edit): JsonResponse
    {
        if (! $bill->isPosted()) {
            $this->authorizeCompany('bills.create');

            return $this->present($save->handle($request->validated(), $bill, $request->user()->getKey()));
        }

        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return $this->present($edit->handle($bill, $request->validated(), $reason, $request->user()->getKey(), $this->current->membership(), $this->acknowledged($request)));
    }

    public function submit(Request $request, Document $bill, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('bills.create');

        return $this->present($workflow->submitForApproval($bill, $request->user()->getKey()));
    }

    public function reject(Request $request, Document $bill, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('bills.approve');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return $this->present($workflow->reject($bill, $reason, $request->user()->getKey()));
    }

    public function approve(Request $request, Document $bill, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('bills.approve');
        $version = $request->validate(['lock_version' => ['nullable', 'integer', 'min:1']])['lock_version'] ?? null;

        return $this->present($approve->handle($bill, $request->user()->getKey(), $version === null ? null : (int) $version));
    }

    /**
     * Void a posted, unpaid bill: its entry is reversed, the number is kept, the reason is audited. A draft is voided
     * the same way (nothing was posted). A posted supplier credit is voided even though it is applied: its applications
     * are reversed first (VoidSupplierCredit).
     */
    public function void(Request $request, Document $bill, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];
        $acknowledge = $this->acknowledged($request);
        if ($bill->type === 'vendor_credit' && $bill->isPosted()) {
            // 124: applied to its bill when it was posted; the applications are reversed with it, the bills owe that again.
            return $this->present(app(VoidSupplierCredit::class)->handle($bill, $reason, $request->user()->getKey(), $this->current->membership(), $acknowledge));
        }

        return $this->present($workflow->void($bill, $reason, $request->user()->getKey(), $this->current->membership(), $acknowledge));
    }

    /** Every saved version and every audit record for this bill, newest first. */
    public function history(Document $bill, \App\Domain\Audit\DocumentHistory $history): JsonResponse
    {
        $this->authorizeCompany('bills.view');

        return response()->json($history->for($bill));
    }
}
