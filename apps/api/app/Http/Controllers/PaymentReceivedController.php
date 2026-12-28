<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\ChequeNumbers;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Receivables\UnallocatedMoney;
use App\Domain\Sales\Actions\AllocatePayment;
use App\Domain\Sales\Actions\EditPostedPayment;
use App\Domain\Sales\Actions\ReceivePayment;
use App\Domain\Sales\Actions\ReversePayment;
use App\Domain\Sales\Models\Payment;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Module 2, payments received: cash, bank transfer, cheque, card or mobile money from a customer, allocated to one or
 * more of their invoices, with any tax the customer withheld and any fee the bank kept. A mistake on a posted payment
 * is edited in place with a reason (update; EditPostedPayment, 147); a bounced or returned payment is reversed with one.
 */
final class PaymentReceivedController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    /** The six kinds a payment method works like (173: PaymentMethods, where the company's own methods are taken). */
    public const METHODS = PaymentMethods::KINDS;

    /**
     * 172: what the country's rules say about tax a customer withholds from the company (the usual rate and the
     * threshold), for the suggestion on Receive payment and on a cash sale. The amount is the customer's certificate's.
     */
    public function withholding(\App\Domain\Purchases\WithholdingAdvice $advice): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        $company = app(CurrentCompany::class)->get();

        return response()->json($advice->received($company));
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('payments.view');
        $range = $this->dateRange($request);
        // The payment's reference or cheque number, the customer's name, or a number of the invoices it paid (ours or theirs).
        $q = $request->validate(['contact_id' => ['nullable', 'uuid'], 'search' => ['nullable', 'string', 'max:60']]);
        $search = ListSearch::text($q['search'] ?? null);

        return response()->json(Payment::query()->where(['direction' => 'in', 'kind' => 'payment'])
            ->when($q['contact_id'] ?? null, fn ($b, $id) => $b->where('contact_id', $id))
            ->when($search !== '', fn ($b) => ListSearch::apply($b, $search, ['reference', 'cheque_number'],
                ['contact' => ['name'], 'allocations.document' => ['number', 'reference']]))
            ->with('contact:id,name')->withCount('allocations')
            ->when(true, fn ($q) => $this->withinDates($q, 'payment_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('payment_date')->orderByDesc('created_at')
            ->cursorPaginate(50));
    }

    public function show(Payment $payment): JsonResponse
    {
        $this->authorizeCompany('payments.view');
        $this->assertReceived($payment);

        return $this->present($payment);
    }

    /** The payment as its page shows it: what it settles, what is left, and what this member may do with it. */
    private function present(Payment $payment): JsonResponse
    {
        $payment->load(['contact:id,name', 'allocations.document:id,number,issue_date,due_date,total,amount_due,status']);
        $membership = app(CurrentCompany::class)->membership();
        $edit = app(EditPostedPayment::class);
        // Why it cannot be edited in place (on a deposit, in a filed return and so on); null when it can, and for a reversed one.
        $blocked = $payment->status === 'posted' ? $edit->blockedReason($payment) : null;

        return response()->json([...$payment->toArray(), 'unallocated' => $payment->unallocated(),
            // In another currency: what it came to in the company's, what the bank moved, and the exchange difference booked.
            'in_base' => \App\Domain\Ledger\PaymentAccount::inBase($payment, app(CurrentCompany::class)->get()),
            // 141: what it is applied to (invoices, amounts owed by journal), each with what un-applies it.
            'applications' => app(\App\Domain\Receivables\Applications::class)->ofPayment($payment),
            'correct_blocked' => $blocked,
            // 150: what an edit or a reversal asks the person to confirm first (reconciled, matched to a bank statement
            // line, closed books). These are not refusals: can.correct stays true, and the screen asks.
            'edit_warnings' => $payment->status === 'posted' ? $this->editWarnings($payment->journal_entry_id) : [],
            // What it is as read here: sent back with an edit, so one made from a page no longer true is refused.
            'lock_version' => $edit->lockVersion($payment),
            'can' => ['allocate' => (bool) $membership?->can('payments.receive'),
                'reverse' => (bool) $membership?->can('payments.reverse'),
                'refund' => (bool) $membership?->can('payments.pay'),
                // Edited in place with a reason (EditPostedPayment): allowed for this member, and nothing in the way.
                'correct' => $payment->status === 'posted' && (bool) $membership?->can('transactions.edit') && $blocked === null]]);
    }

    /**
     * The receipt on paper (PaymentReceiptPdf): who paid, how, what it paid and the amount in words, with a place to
     * sign. A reversed payment prints marked VOID. Posts nothing.
     */
    public function pdf(Payment $payment, \App\Domain\Documents\PaymentReceiptPdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('payments.view');
        $this->assertReceived($payment);
        $payment->load('contact:id,name,tax_id');

        return response($pdf->render(app(CurrentCompany::class)->get(), $payment), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . \App\Domain\Documents\PaymentReceiptPdf::fileName($payment) . '"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** Who received the payment and when, and everything since (applied, reversed, bounced). */
    public function history(Payment $payment, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('payments.view');
        $this->assertReceived($payment);

        return response()->json($history->payment($payment));
    }

    public function store(Request $request, ReceivePayment $receive): JsonResponse
    {
        $this->authorizeCompany('payments.receive');

        $data = $this->validated($request);

        // Money left unallocated becomes the customer's credit: kept only once confirmed (UnallocatedMoney).
        return response()->json($receive->handle($data, $request->user()->getKey(), $this->acknowledged($request, [UnallocatedMoney::KIND])), 201);
    }

    /**
     * A posted payment edited in place, with a reason: transactions.edit, as for a posted invoice (in a closed period, an
     * admin). It is checked and worked out as a new payment is, its entry keeps its number, and the version before is
     * kept in its history (EditPostedPayment). The customer and the currency stay.
     */
    public function update(Request $request, Payment $payment, EditPostedPayment $edit): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $this->assertReceived($payment);
        if ($payment->kind !== 'payment') {
            throw new NotFoundHttpException();   // a supplier's refund is edited as a refund
        }
        $data = $this->validated($request, editing: true, keep: $payment->payment_method_id);

        return $this->present($edit->handle($payment, $data, $data['reason'], $request->user()->getKey(), app(CurrentCompany::class)->membership(),
            $this->acknowledged($request, [UnallocatedMoney::KIND])));
    }

    /**
     * A payment received as sent, checked: for a new one, and for the edit of a posted one (with its reason). The method
     * is the company's (PaymentMethods): an edit keeps one since switched off ($keep).
     *
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $editing = false, ?string $keep = null): array
    {
        return PaymentMethods::resolve($request->validate([
            // An edit keeps the payment's own customer and currency, whatever is sent.
            'contact_id' => [$editing ? 'nullable' : 'required', 'uuid'],
            'account_id' => ['required', 'uuid'],
            'payment_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            ...PaymentMethods::rules(),
            'reference' => ['nullable', 'string', 'max:100'],
            'provider_txn_id' => ['nullable', 'string', 'max:100'],
            'cheque_number' => ChequeNumbers::RULE,   // the payer's cheque, if it is one
            'currency' => [$editing ? 'nullable' : 'required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            // Through an account in the company's currency: what it moved, in that currency (107).
            'account_amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'fee' => ['nullable', 'decimal:0,2', 'min:0'],
            'withholding' => ['nullable', 'decimal:0,2', 'min:0'],
            'withholding_certificate' => ['nullable', 'string', 'max:60'],   // the customer's certificate: it backs the credit against profit tax
            'allocations' => ['nullable', 'array', 'max:200'],
            'allocations.*.invoice_id' => ['required', 'uuid', 'distinct'],
            'allocations.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            // 141: amounts the customer owes by journal, paid like an invoice.
            'items' => $editing ? ['prohibited'] : ['nullable', 'array', 'max:200'],
            'items.*.item_id' => ['required', 'uuid', 'distinct'],
            'items.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            ...($editing ? ['reason' => ['required', 'string', 'min:3', 'max:500'], 'lock_version' => ['nullable', 'string', 'max:64']] : []),
        ], ['allocations.*.invoice_id.distinct' => 'Each invoice appears once.', 'items.*.item_id.distinct' => 'Each journal item appears once.',
            'items.prohibited' => 'Amounts owed by journal are applied on the payment\'s page, not in an edit.']), keep: $keep);
    }

    /** Applies what the payment did not allocate (the customer's credit) to their open invoices. */
    public function allocate(Request $request, Payment $payment, AllocatePayment $allocate): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        $this->assertReceived($payment);
        $data = $request->validate([
            'allocations' => ['required', 'array', 'min:1', 'max:200'],
            'allocations.*.invoice_id' => ['required', 'uuid', 'distinct'],
            'allocations.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
        ], ['allocations.*.invoice_id.distinct' => 'Each invoice appears once.']);

        return response()->json($allocate->handle($payment,
            array_map(fn (array $a) => ['document_id' => $a['invoice_id'], 'amount' => $a['amount']], $data['allocations']), $request->user()->getKey()));
    }

    public function reverse(Request $request, Payment $payment, ReversePayment $reverse): JsonResponse
    {
        $this->authorizeCompany('payments.reverse');
        $this->assertReceived($payment);
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        return response()->json($reverse->handle($payment, $data['date'], $data['reason'], $request->user()->getKey(), false,
            app(CurrentCompany::class)->membership(), $this->acknowledged($request)));
    }

    /**
     * A cheque received that bounced: the payment is reversed on the day the bank returned it (Dr accounts receivable,
     * Cr bank), so its invoices owe again; the bank's charge for it, if any, is booked to bank charges. The deposit and
     * the bounce are both on the bank statement, so a statement match or reconciliation of the deposit stands.
     */
    public function bounce(Request $request, Payment $payment, ReversePayment $reverse, PostingService $posting): JsonResponse
    {
        $this->authorizeCompany('payments.reverse');
        $this->assertReceived($payment);
        $current = app(CurrentCompany::class);
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'after_or_equal:' . substr((string) $payment->payment_date, 0, 10), 'before_or_equal:' . $current->today()],
            'fee' => ['nullable', 'decimal:0,2', 'min:0'],
            'reason' => ['nullable', 'string', 'max:500'],
        ], ['date.after_or_equal' => 'A cheque bounces on or after the day it was received (' . substr((string) $payment->payment_date, 0, 10) . ').']);
        if ($payment->method !== 'cheque' || $payment->kind !== 'payment') {
            throw ValidationException::withMessages(['date' => ['Only a cheque received bounces: reverse other payments instead.']]);
        }
        if ($payment->status !== 'posted') {
            throw ValidationException::withMessages(['date' => ['This payment is already reversed.']]);
        }
        $company = $current->get();
        $account = Account::query()->findOrFail($payment->account_id);
        $fee = Money::of($data['fee'] ?? '0', $company->base_currency);
        if (! $fee->isZero() && $account->currency !== null && $account->currency !== $company->base_currency) {
            throw ValidationException::withMessages(['fee' => ["{$account->name} is kept in {$account->currency}: enter the bank's charge as a statement line instead."]]);
        }

        $userId = $request->user()->getKey();
        $acknowledge = $this->acknowledged($request);
        $reason = $data['reason'] ?? 'Cheque ' . ($payment->cheque_number ?? '') . ' bounced';
        $result = DB::transaction(function () use ($payment, $data, $reason, $userId, $reverse, $posting, $fee, $account, $company, $current, $acknowledge) {
            $result = $reverse->handle($payment, $data['date'], $reason, $userId, true, $current->membership(), $acknowledge);
            if (! $fee->isZero()) {
                $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($data['date']), $company->base_currency, $company->base_currency,
                    '1', 'Bank charge for bounced cheque ' . ($payment->cheque_number ?? ''), 'bounced_cheque', $payment->getKey());
                $draft->add(JournalLineDraft::debit(Account::system('bank_charges')->getKey(), $fee, null, 'Bounced cheque charge'));
                $draft->add(JournalLineDraft::credit($account->getKey(), $fee, null, 'Bounced cheque charge'));
                $posting->post($draft, $userId);
            }

            return $result;
        });

        return response()->json($result);
    }

    private function assertReceived(Payment $payment): void
    {
        if ($payment->direction !== 'in') {
            throw new NotFoundHttpException();
        }
    }
}
