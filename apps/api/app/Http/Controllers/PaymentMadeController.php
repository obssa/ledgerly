<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\CashForecast;
use App\Domain\Banking\ChequeNumbers;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\Models\Account;
use App\Domain\Purchases\PaymentFile;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Money;
use App\Domain\Purchases\Actions\PayBills;
use App\Domain\Purchases\WithholdingAdvice;
use App\Domain\Receivables\UnallocatedMoney;
use App\Domain\Sales\Actions\AllocatePayment;
use App\Domain\Sales\Actions\EditPostedPayment;
use App\Domain\Sales\Actions\ReversePayment;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Payment;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Module 3, payments made: paying one or more of a supplier's bills from a bank, cash or mobile-money account, with any
 * tax withheld (on a certificate given to the supplier) and any fee the bank took. Money leaves the company, so only
 * accountants, owners and admins pay (payments.pay). A mistake on a posted payment is edited in place with a reason
 * (update; EditPostedPayment, 147); a payment that did not go through is reversed.
 */
final class PaymentMadeController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly CurrentCompany $current, private readonly WithholdingAdvice $advice)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('payments.view');
        $range = $this->dateRange($request);
        // The payment's reference or cheque number, the supplier's name, or a number of the bills it paid (ours or theirs).
        $q = $request->validate(['contact_id' => ['nullable', 'uuid'], 'search' => ['nullable', 'string', 'max:60']]);
        $search = ListSearch::text($q['search'] ?? null);

        return response()->json(Payment::query()->where(['direction' => 'out', 'kind' => 'payment'])
            ->when($q['contact_id'] ?? null, fn ($b, $id) => $b->where('contact_id', $id))
            ->when($search !== '', fn ($b) => ListSearch::apply($b, $search, ['reference', 'cheque_number'],
                ['contact' => ['name'], 'allocations.document' => ['number', 'reference']]))
            ->with('contact:id,name')->withCount('allocations')
            ->when(true, fn ($q) => $this->withinDates($q, 'payment_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('payment_date')->orderByDesc('created_at')
            ->cursorPaginate(50));
    }

    public function show(Payment $paymentMade): JsonResponse
    {
        $this->authorizeCompany('payments.view');

        return $this->present($paymentMade);
    }

    /** The payment as its page shows it: what it settles, what is left, and what this member may do with it. */
    private function present(Payment $paymentMade): JsonResponse
    {
        $membership = $this->current->membership();
        $edit = app(EditPostedPayment::class);
        // Why it cannot be edited in place (on a deposit, in a filed return and so on); null when it can, and for a reversed one.
        $blocked = $paymentMade->status === 'posted' ? $edit->blockedReason($paymentMade) : null;

        return response()->json([
            ...$paymentMade->load(['contact:id,name,tax_id,payout', 'allocations.document:id,number,reference,issue_date,due_date,total,amount_due,status'])->toArray(),
            'unallocated' => $paymentMade->unallocated(),
            // In another currency: what it came to in the company's, what the bank moved, and the exchange difference booked.
            'in_base' => \App\Domain\Ledger\PaymentAccount::inBase($paymentMade, $this->current->get()),
            // 141: what it is applied to (bills, amounts owed by journal), each with what un-applies it.
            'applications' => app(\App\Domain\Receivables\Applications::class)->ofPayment($paymentMade),
            // What the tax withheld is on: the price before VAT of what was paid, as goods and services (the certificate's base).
            'withholding_base' => app(\App\Domain\Purchases\WithholdingBase::class)->ofPayments($this->current->id(), [$paymentMade->getKey()])[$paymentMade->getKey()] ?? null,
            'correct_blocked' => $blocked,
            // 150: what an edit or a reversal asks the person to confirm first (reconciled, matched to a bank statement
            // line, closed books). These are not refusals: can.correct stays true, and the screen asks.
            'edit_warnings' => $paymentMade->status === 'posted' ? $this->editWarnings($paymentMade->journal_entry_id) : [],
            // What it is as read here: sent back with an edit, so one made from a page no longer true is refused.
            'lock_version' => $edit->lockVersion($paymentMade),
            'can' => ['reverse' => (bool) $membership?->can('payments.reverse'), 'allocate' => (bool) $membership?->can('payments.pay'),
                'refund' => (bool) $membership?->can('payments.receive'),
                // Edited in place with a reason (EditPostedPayment): allowed for this member, and nothing in the way.
                'correct' => $paymentMade->status === 'posted' && (bool) $membership?->can('transactions.edit') && $blocked === null],
        ]);
    }

    /** Who made the payment and when, and everything since (applied, reversed). */
    public function history(Payment $paymentMade, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('payments.view');

        return response()->json($history->payment($paymentMade));
    }

    /** What the country's rules say about withholding on a payment to this supplier. */
    public function withholding(Contact $supplier): JsonResponse
    {
        $this->authorizeCompany('payments.pay');
        if (! $supplier->is_vendor) {
            throw new NotFoundHttpException();
        }

        return response()->json([...$this->advice->for($this->current->get(), $supplier), 'cash_limit' => $this->advice->cashLimit($this->current->get())]);
    }

    /**
     * Module 3: the bank payment file. The supplier payments of a day by bank transfer (or mobile money), from one
     * money account or all of them, as a CSV for the bank's bulk transfer. It moves nothing; a download is audited.
     */
    public function bankFile(Request $request, PaymentFile $file): JsonResponse
    {
        $this->authorizeCompany('payments.pay');
        $q = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'account_id' => ['nullable', 'uuid'],
            'method' => ['nullable', Rule::in(PaymentFile::METHODS)],
            'download' => ['nullable', 'boolean'],
        ]);
        $account = null;
        if (($q['account_id'] ?? null) !== null) {
            $account = Account::query()->whereIn('subtype', CashForecast::MONEY)->find($q['account_id'])   // the company's own (rule 4)
                ?? throw ValidationException::withMessages(['account_id' => ['Choose a bank or mobile money account of this company.']]);
        }
        $result = $file->build($this->current->id(), $q['date'] ?? $this->current->today(), $account?->getKey(), $q['method'] ?? 'bank_transfer');
        if ($request->boolean('download')) {
            app(AuditLogger::class)->record($this->current->id(), 'bank_file_downloaded', 'company', $this->current->id(), null, ['date' => $result['date'],
                'account_id' => $result['account_id'], 'method' => $result['method'], 'payments' => array_column($result['rows'], 'payment_id'), 'totals' => $result['totals']],
                userId: $request->user()->getKey());
        }

        return response()->json($result);
    }

    /** Module 3: batch payments. Several suppliers' bills paid in one run, one payment each, all or none (not by cheque). */
    public function batch(Request $request, \App\Domain\Purchases\BatchPayments $batches): JsonResponse
    {
        $this->authorizeCompany('payments.pay');
        // A cheque carries its own number from the cheque book: those are written one by one, so no method that works like one.
        $kinds = array_values(array_diff(PaymentMethods::KINDS, ['cheque']));
        $data = $request->validate([
            'account_id' => ['required', 'uuid'],
            'payment_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            ...PaymentMethods::rules('method', $kinds),
            'reference' => ['nullable', 'string', 'max:100'],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            // Through an account in the company's currency: what it moved, in that currency (107).
            'account_amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'bills' => ['required', 'array', 'min:1', 'max:' . \App\Domain\Purchases\BatchPayments::MAX_BILLS],
            'bills.*.bill_id' => ['required', 'uuid', 'distinct'],
            'bills.*.amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'withholding' => ['nullable', 'array', 'max:200'],
            'withholding.*.contact_id' => ['required', 'uuid', 'distinct'],
            'withholding.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            'withholding.*.certificate' => ['required', 'string', 'max:60'],
        ], [
            'bills.*.bill_id.distinct' => 'Each bill appears once.',
            'withholding.*.certificate.required' => 'Give the number of the withholding receipt handed to the supplier.',
        ]);
        $data = PaymentMethods::resolve($data, kinds: $kinds, refusedKind: 'A cheque carries its own number from the cheque book: pay these bills one by one under Pay bills.');

        return response()->json($batches->pay($data, $request->user()->getKey()), 201);
    }

    public function store(Request $request, PayBills $pay): JsonResponse
    {
        $this->authorizeCompany('payments.pay');

        $data = $this->validated($request);

        ChequeNumbers::assertWritable($data);
        // Money left unallocated becomes an advance to the supplier: kept only once confirmed (UnallocatedMoney).
        $payment = $pay->handle($data, $request->user()->getKey(), $this->acknowledged($request, [UnallocatedMoney::KIND]));

        return response()->json([...$payment->toArray(), 'warnings' => $this->warnings($payment)], 201);
    }

    /**
     * A posted payment edited in place, with a reason: transactions.edit, as for a posted bill (in a closed period, an
     * admin). It is checked and worked out as a new payment is, its entry keeps its number, and the version before is
     * kept in its history (EditPostedPayment). The supplier and the currency stay.
     */
    public function update(Request $request, Payment $paymentMade, EditPostedPayment $edit): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        // A payment made only: a payment received or a refund has its own route and its own form.
        if ($paymentMade->direction !== 'out' || $paymentMade->kind !== 'payment') {
            throw new NotFoundHttpException();
        }
        $data = $this->validated($request, editing: true, keep: $paymentMade->payment_method_id);

        return $this->present($edit->handle($paymentMade, $data, $data['reason'], $request->user()->getKey(), $this->current->membership(),
            $this->acknowledged($request, [UnallocatedMoney::KIND])));
    }

    /**
     * A payment made as sent, checked: for a new one, and for the edit of a posted one (with its reason). The method is
     * the company's (PaymentMethods): one that works like a cheque needs its number as a cheque does; an edit keeps one
     * since switched off ($keep).
     *
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $editing = false, ?string $keep = null): array
    {
        return PaymentMethods::resolve($request->validate([
            // An edit keeps the payment's own supplier and currency, whatever is sent.
            'contact_id' => [$editing ? 'nullable' : 'required', 'uuid'],
            'account_id' => ['required', 'uuid'],
            'payment_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            ...PaymentMethods::rules(),
            'reference' => ['nullable', 'string', 'max:100'],
            'currency' => [$editing ? 'nullable' : 'required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            // Through an account in the company's currency: what it moved, in that currency (107).
            'account_amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'fee' => ['nullable', 'decimal:0,2', 'min:0'],
            'withholding' => ['nullable', 'decimal:0,2', 'min:0'],
            'withholding_certificate' => ['nullable', 'string', 'max:60', 'required_unless:withholding,null,0,0.0,0.00'],
            'cheque_number' => ChequeNumbers::RULE,
            'allocations' => ['nullable', 'array', 'max:200'],
            'allocations.*.bill_id' => ['required', 'uuid', 'distinct'],
            'allocations.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            // 141: amounts owed to the supplier by journal, paid like a bill.
            'items' => $editing ? ['prohibited'] : ['nullable', 'array', 'max:200'],
            'items.*.item_id' => ['required', 'uuid', 'distinct'],
            'items.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            ...($editing ? ['reason' => ['required', 'string', 'min:3', 'max:500'], 'lock_version' => ['nullable', 'string', 'max:64']] : []),
        ], [
            'allocations.*.bill_id.distinct' => 'Each bill appears once.',
            'items.*.item_id.distinct' => 'Each journal item appears once.',
            'items.prohibited' => 'Amounts owed by journal are applied on the payment\'s page, not in an edit.',
            'withholding_certificate.required_unless' => 'Give the number of the withholding receipt handed to the supplier.',
        ]), keep: $keep);
    }

    /** Applies what the payment did not allocate (an advance) to the supplier's open bills. */
    public function allocate(Request $request, Payment $paymentMade, AllocatePayment $allocate): JsonResponse
    {
        $this->authorizeCompany('payments.pay');
        $data = $request->validate([
            'allocations' => ['required', 'array', 'min:1', 'max:200'],
            'allocations.*.bill_id' => ['required', 'uuid', 'distinct'],
            'allocations.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
        ], ['allocations.*.bill_id.distinct' => 'Each bill appears once.']);

        return response()->json($allocate->handle($paymentMade,
            array_map(fn (array $a) => ['document_id' => $a['bill_id'], 'amount' => $a['amount']], $data['allocations']), $request->user()->getKey()));
    }

    public function reverse(Request $request, Payment $paymentMade, ReversePayment $reverse): JsonResponse
    {
        $this->authorizeCompany('payments.reverse');
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        return response()->json($reverse->handle($paymentMade, $data['date'], $data['reason'], $request->user()->getKey(), false,
            $this->current->membership(), $this->acknowledged($request)));
    }

    /** Warnings that do not block: a cash payment above the country's limit. @return list<array{type: string, message: string}> */
    private function warnings(Payment $payment): array
    {
        $company = $this->current->get();
        $limit = $this->advice->cashLimit($company);
        if ($payment->method !== 'cash' || $limit === null) {
            return [];
        }
        $base = Money::of((string) $payment->amount, $payment->currency)->convertTo($company->base_currency, (string) $payment->fx_rate);
        if (Money::of($limit, $company->base_currency)->minus($base)->isNegative()) {
            return [['type' => 'cash_limit', 'message' => "Cash payments above {$company->base_currency} {$limit} must go through a bank or an authorised electronic channel."]];
        }

        return [];
    }
}
