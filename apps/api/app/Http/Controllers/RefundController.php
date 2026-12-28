<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\ChequeNumbers;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Actions\EditPostedPayment;
use App\Domain\Sales\Actions\RecordRefund;
use App\Domain\Sales\Actions\ReversePayment;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Refunds (database/schema/023_refunds.sql): money paid back to a customer for credit they hold, and money a supplier
 * pays back for credit the company holds. Paying a customer back is money leaving the company (payments.pay); a refund
 * from a supplier is money arriving (payments.receive). Recorded once; reversed with a reason.
 */
final class RefundController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('payments.view');
        $range = $this->dateRange($request);

        return response()->json(Payment::query()->where('kind', 'refund')
            ->with(['contact:id,name', 'allocations.document:id,number'])
            ->when(true, fn ($q) => $this->withinDates($q, 'payment_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('payment_date')->orderByDesc('created_at')
            ->cursorPaginate(50));
    }

    public function show(Payment $refund): JsonResponse
    {
        $this->authorizeCompany('payments.view');

        return $this->present($refund);
    }

    /** The refund as its page shows it, and what this member may do with it. */
    private function present(Payment $refund): JsonResponse
    {
        $membership = $this->current->membership();
        $edit = app(EditPostedPayment::class);
        // Why it cannot be edited in place (its account was made inactive since); null when it can, and for a reversed one.
        $blocked = $refund->status === 'posted' ? $edit->blockedReason($refund) : null;

        return response()->json([
            ...$refund->load(['contact:id,name', 'allocations.document:id,number,type,total,amount_due,status'])->toArray(),
            'correct_blocked' => $blocked,
            // In another currency: what it came to in the company's, what the bank moved, and the exchange difference booked.
            'in_base' => \App\Domain\Ledger\PaymentAccount::inBase($refund, $this->current->get()),
            // 150: what an edit or a reversal asks the person to confirm first (reconciled, matched to a bank statement
            // line, closed books). These are not refusals: can.correct stays true, and the screen asks.
            'edit_warnings' => $refund->status === 'posted' ? $this->editWarnings($refund->journal_entry_id) : [],
            // The most an edit may make it: what is left of the credit or the payment it gives back, with its own amount.
            'refundable' => $this->refundable($refund),
            // What it is as read here: sent back with an edit, so one made from a page no longer true is refused.
            'lock_version' => $edit->lockVersion($refund),
            'can' => ['reverse' => (bool) $membership?->can('payments.reverse'),
                // Edited in place with a reason (EditPostedPayment): allowed for this member, and nothing in the way.
                'correct' => $refund->status === 'posted' && (bool) $membership?->can('transactions.edit') && $blocked === null],
        ]);
    }

    private function refundable(Payment $refund): string
    {
        $left = $refund->refunds_payment_id !== null
            ? (string) Payment::query()->find($refund->refunds_payment_id)?->unallocated()
            : (string) $refund->allocations->first()?->document?->amount_due;

        return Money::of($left === '' ? '0' : $left, $refund->currency)->plus(Money::of((string) $refund->amount, $refund->currency))->toDecimalString();
    }

    /**
     * A posted refund edited in place, with a reason: transactions.edit (in a closed period, an admin). The date, the
     * account, how it was paid, the reference, the amount and the fee may change; who it is for, its currency and what
     * it gives back (the credit, or the payment) stay. Its entry keeps its number, and the version before is kept in its
     * history (EditPostedPayment).
     */
    public function update(Request $request, Payment $refund, EditPostedPayment $edit): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        // A refund only: a payment has its own route and its own form.
        if ($refund->kind !== 'refund') {
            throw new \Symfony\Component\HttpKernel\Exception\NotFoundHttpException();
        }
        $data = $this->validated($request, editing: true, keep: $refund->payment_method_id);

        return $this->present($edit->handle($refund, $data, $data['reason'], $request->user()->getKey(), $this->current->membership(),
            $this->acknowledged($request)));
    }

    /** Who recorded the refund and when, and everything since. */
    public function history(Payment $refund, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('payments.view');

        return response()->json($history->payment($refund));
    }

    /** Pays a customer back: from a credit note's credit left (credit_id) or the unused part of their payment (payment_id). */
    public function storeCustomer(Request $request, RecordRefund $refund): JsonResponse
    {
        $this->authorizeCompany('payments.pay');

        $data = $this->validated($request);
        ChequeNumbers::assertWritable($data);   // money leaves the company: a cheque written

        return response()->json($refund->handle('customer', $data, $request->user()->getKey()), 201);
    }

    /** A supplier pays back: a supplier credit's credit left (credit_id) or the unused part of an advance (payment_id). */
    public function storeSupplier(Request $request, RecordRefund $refund): JsonResponse
    {
        $this->authorizeCompany('payments.receive');

        return response()->json($refund->handle('supplier', $this->validated($request), $request->user()->getKey()), 201);
    }

    public function reverse(Request $request, Payment $refund, ReversePayment $reverse): JsonResponse
    {
        $this->authorizeCompany('payments.reverse');
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        return response()->json($reverse->handle($refund, $data['date'], $data['reason'], $request->user()->getKey(), false,
            $this->current->membership(), $this->acknowledged($request)));
    }

    /**
     * A refund as sent, checked; its method is the company's (PaymentMethods), and an edit keeps one since switched off.
     *
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $editing = false, ?string $keep = null): array
    {
        return PaymentMethods::resolve($request->validate([
            // An edit keeps the refund's own contact, currency and what it gives back, whatever is sent.
            'contact_id' => [$editing ? 'nullable' : 'required', 'uuid'],
            'account_id' => ['required', 'uuid'],
            'payment_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            ...PaymentMethods::rules(),
            'reference' => ['nullable', 'string', 'max:100'],
            'cheque_number' => ChequeNumbers::RULE,
            'currency' => [$editing ? 'nullable' : 'required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            // Through an account in the company's currency: what it moved, in that currency (107).
            'account_amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'fee' => ['nullable', 'decimal:0,2', 'min:0'],
            'credit_id' => $editing ? ['nullable', 'uuid'] : ['nullable', 'uuid', 'required_without:payment_id', 'prohibits:payment_id'],
            'payment_id' => $editing ? ['nullable', 'uuid'] : ['nullable', 'uuid', 'required_without:credit_id'],
            ...($editing ? ['reason' => ['required', 'string', 'min:3', 'max:500'], 'lock_version' => ['nullable', 'string', 'max:64']] : []),
        ], [
            'credit_id.required_without' => 'Say what is refunded: a credit, or the unused part of a payment.',
            'credit_id.prohibits' => 'Refund a credit or a payment, not both at once.',
        ]), keep: $keep);
    }
}
