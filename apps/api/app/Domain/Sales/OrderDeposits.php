<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Sales\Actions\AllocatePayment;
use App\Domain\Sales\Actions\ReceivePayment;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * A deposit taken against a sales order (161). The money is an ordinary payment received from the order's customer
 * (ReceivePayment, posted by the PostingService), naming the order in deposit_document_id and settling nothing yet: the
 * ledger holds it as the customer's credit. When an invoice made from the order is approved, what the deposits have
 * not yet used is applied to it (AllocatePayment), oldest deposit first, up to what the invoice still owes; with the
 * order invoiced in parts, each invoice takes what is left. Undo is the payment's own reversal; a void order leaves
 * the money as the customer's credit, to apply elsewhere or refund.
 */
final class OrderDeposits
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly ReceivePayment $receive,
        private readonly AllocatePayment $allocate,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * Takes a deposit on an accepted order, no more than the order still has to be paid, and applies it at once to any
     * invoice made from the order that is already posted and still owes.
     *
     * @param array{account_id: string, payment_date: string, method: string, amount: string, reference?: ?string,
     *              fx_rate?: ?string, account_amount?: ?string} $data
     */
    public function take(Document $order, array $data, string $userId): Payment
    {
        return DB::transaction(function () use ($order, $data, $userId) {
            // Locked: two deposits taken at once must not together pass the order's total.
            $order = Document::query()->lockForUpdate()->findOrFail($order->getKey());
            if ($order->type !== 'sales_order' || $order->status !== 'accepted') {
                throw new LedgerException("A deposit is taken on a confirmed sales order; {$order->label()} is {$order->status}.");
            }
            $currency = (string) $order->currency;
            $amount = Money::of($data['amount'], $currency);
            $left = $this->stillToPay($order);
            if ($left->minus($amount)->isNegative()) {
                throw ValidationException::withMessages(['amount' => [$left->isZero()
                    ? "Sales order {$order->number} is paid in full by its deposits."
                    : "Only {$left->toDecimalString()} {$currency} of sales order {$order->number} is still to be paid."]]);
            }

            $payment = $this->receive->handle([
                'contact_id' => (string) $order->contact_id, 'currency' => $currency,
                'account_id' => $data['account_id'], 'payment_date' => $data['payment_date'], 'method' => $data['method'],
                'payment_method_id' => $data['payment_method_id'] ?? null,
                'reference' => ($data['reference'] ?? null) ?: 'Deposit on ' . $order->number,
                'fx_rate' => $data['fx_rate'] ?? null, 'account_amount' => $data['account_amount'] ?? null,
                'amount' => $amount->toDecimalString(), 'deposit_document_id' => (string) $order->getKey(),
            ], $userId);

            $this->audit->record($this->current->id(), 'sales_order_deposit_taken', 'sales_order', $order->getKey(), null, [
                'number' => $order->number, 'amount' => $amount->toDecimalString(), 'currency' => $currency,
                'payment_id' => $payment->getKey(), 'payment_date' => $data['payment_date'],
            ], userId: $userId);

            // Taken after an invoice was already approved: that invoice uses it now.
            $open = Document::query()->where(['type' => 'invoice', 'source_document_id' => $order->getKey()])
                ->whereIn('status', ['posted', 'part_paid'])->orderBy('issue_date')->orderBy('id')->get();
            foreach ($open as $invoice) {
                $this->applyTo($invoice, $userId);
            }

            return $payment->fresh(['allocations.document:id,number,total,amount_due,status', 'contact:id,name']);
        });
    }

    /**
     * Applies the unused deposits of the order an invoice was made from to that invoice. Called as the invoice is
     * approved (ApproveInvoice), inside its transaction; does nothing for an invoice not made from a sales order.
     */
    public function applyTo(Document $invoice, string $userId): void
    {
        if ($invoice->type !== 'invoice' || $invoice->source_document_id === null) {
            return;
        }
        $order = Document::query()->where('type', 'sales_order')->find($invoice->source_document_id);
        if ($order === null) {
            return;
        }
        $deposits = Payment::query()->where(['deposit_document_id' => $order->getKey(), 'status' => 'posted', 'direction' => 'in'])
            ->orderBy('payment_date')->orderBy('id')->get();
        $issued = $invoice->issue_date?->format('Y-m-d');
        foreach ($deposits as $deposit) {
            $due = Money::of((string) Document::query()->whereKey($invoice->getKey())->value('amount_due'), (string) $invoice->currency);
            if ($due->isZero() || $due->isNegative()) {
                return;
            }
            if ($deposit->currency !== $invoice->currency) {
                continue;   // the database takes a deposit only in the order's currency; an invoice keeps it (056)
            }
            $unused = Money::of($deposit->unallocated(), (string) $deposit->currency);
            if ($unused->isZero() || $unused->isNegative()) {
                continue;
            }
            $use = $due->minus($unused)->isNegative() ? $due : $unused;
            $this->allocate->handle($deposit, [['document_id' => (string) $invoice->getKey(), 'amount' => $use->toDecimalString()]], $userId,
                ApplicationDates::latest($issued, $deposit->payment_date?->format('Y-m-d')));
        }
    }

    /**
     * The order's deposits, newest last, and what they come to: received (not reversed), used on its invoices, and what
     * the order still has to be paid.
     *
     * @return array{deposits: list<array<string, mixed>>, received: string, used: string, still_to_pay: string}
     */
    public function of(Document $order): array
    {
        $currency = (string) $order->currency;
        $rows = DB::table('payments as p')->join('accounts as a', 'a.id', '=', 'p.account_id')
            ->where(['p.company_id' => $order->company_id, 'p.deposit_document_id' => $order->getKey()])
            ->orderBy('p.payment_date')->orderBy('p.id')
            ->get(['p.id', 'p.payment_date', 'p.method', 'p.payment_method_id', 'p.reference', 'p.amount', 'p.status', 'a.name as account']);
        $used = [];
        foreach (DB::table('payment_allocations')->where('company_id', $order->company_id)->whereIn('payment_id', $rows->pluck('id'))->get(['payment_id', 'amount']) as $a) {
            $used[$a->payment_id] = bcadd($used[$a->payment_id] ?? '0', (string) $a->amount, 2);
        }
        $received = Money::zero($currency);
        $usedTotal = Money::zero($currency);
        $out = [];
        foreach ($rows as $r) {
            $posted = $r->status === 'posted';
            $applied = Money::of((string) ($used[$r->id] ?? '0'), $currency);
            if ($posted) {
                $received = $received->plus(Money::of((string) $r->amount, $currency));
                $usedTotal = $usedTotal->plus($applied);
            }
            $out[] = ['id' => $r->id, 'payment_date' => $r->payment_date, 'method' => $r->method, 'payment_method_id' => $r->payment_method_id, 'reference' => $r->reference,
                'account' => $r->account, 'amount' => Money::of((string) $r->amount, $currency)->toDecimalString(), 'status' => $r->status,
                'used' => $posted ? $applied->toDecimalString() : '0.00'];
        }

        return ['deposits' => $out, 'received' => $received->toDecimalString(), 'used' => $usedTotal->toDecimalString(),
            'still_to_pay' => $this->stillToPay($order)->toDecimalString()];
    }

    /**
     * What a draft invoice made from a sales order will take from the order's deposits when approved: the deposits not
     * yet used, up to the invoice's total. Null when it is not a draft from an order, or nothing is waiting.
     *
     * @return ?array{order_id: string, order: ?string, amount: string}
     */
    public function waitingFor(Document $invoice): ?array
    {
        if ($invoice->type !== 'invoice' || $invoice->source_document_id === null || ! $invoice->isEditable()) {
            return null;
        }
        $order = Document::query()->where('type', 'sales_order')->find($invoice->source_document_id, ['id', 'number', 'currency']);
        if ($order === null || $order->currency !== $invoice->currency) {
            return null;
        }
        $currency = (string) $order->currency;
        $unused = Money::zero($currency);
        foreach (Payment::query()->where(['deposit_document_id' => $order->getKey(), 'status' => 'posted', 'direction' => 'in'])->get() as $deposit) {
            $unused = $unused->plus(Money::of($deposit->unallocated(), $currency));
        }
        $total = Money::of((string) $invoice->total, $currency);
        $take = $total->minus($unused)->isNegative() ? $total : $unused;
        if ($take->isZero() || $take->isNegative()) {
            return null;
        }

        return ['order_id' => (string) $order->getKey(), 'order' => $order->number, 'amount' => $take->toDecimalString()];
    }

    /** The order's total less the deposits received on it (not reversed); never below zero. */
    public function stillToPay(Document $order): Money
    {
        $currency = (string) $order->currency;
        $received = (string) DB::table('payments')->where(['company_id' => $order->company_id, 'deposit_document_id' => $order->getKey(), 'status' => 'posted'])->sum('amount');
        $left = Money::of((string) $order->total, $currency)->minus(Money::of($received, $currency));

        return $left->isNegative() ? Money::zero($currency) : $left;
    }
}
