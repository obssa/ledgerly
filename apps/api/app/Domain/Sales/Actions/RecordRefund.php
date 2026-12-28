<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\SettledBase;
use App\Domain\Ledger\PaymentAccount;
use App\Domain\Ledger\PostingService;
use App\Domain\Purchases\BillPaymentPostingBuilder;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Sales\PaymentPostingBuilder;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Gives back credit (database/schema/023_refunds.sql):
 *   to a customer:   Dr receivable (the credit), Cr bank. From a credit note's credit left, or the unused part of a payment.
 *   from a supplier: Dr bank, Cr payable (the credit). From a supplier credit's credit left, or the unused part of an advance.
 * The credit leaves the books at the rate it was booked at (the credit's or the payment's); the gap is exchange gain or loss.
 * A refund that leaves a credit with nothing left takes off what the ledger still holds for it (175, SettledBase).
 */
final class RecordRefund
{
    private const MONEY_SUBTYPES = ['bank', 'cash', 'mobile_money'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly PaymentPostingBuilder $in,
        private readonly BillPaymentPostingBuilder $out,
        private readonly ExchangeRates $rates,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * @param 'customer'|'supplier' $side
     * @param array{contact_id: string, account_id: string, payment_date: string, method: string, reference?: ?string, currency: string,
     *              fx_rate?: ?string, amount: string, fee?: ?string, credit_id?: ?string, payment_id?: ?string} $data
     */
    public function handle(string $side, array $data, string $userId): Payment
    {
        $company = $this->current->get();

        return DB::transaction(function () use ($side, $data, $userId, $company) {
            $c = $this->compute($side, $data);
            $customer = $c['customer'];
            $contact = $c['contact'];

            $refundId = (string) Str::uuid7();
            DB::table('payments')->insert([
                'id' => $refundId, 'company_id' => $company->getKey(), 'direction' => $customer ? 'out' : 'in', 'kind' => 'refund',
                'contact_id' => $contact->getKey(), 'currency' => $c['currency'], ...$this->row($c),
                'refunds_payment_id' => $c['original']?->getKey(),
            ]);

            $entry = $this->posting->post($this->draft($c, $refundId), $userId);
            DB::table('payments')->where('id', $refundId)->update(['journal_entry_id' => $entry->getKey()]);

            $this->writeAllocations($refundId, $c);

            $this->audit->record($company->getKey(), $customer ? 'refund_paid' : 'refund_received', 'payment', $refundId, null, [
                'contact' => $contact->name, 'amount' => $c['amount']->toDecimalString(), 'currency' => $c['currency'], 'journal_entry' => $entry->number,
                'credit' => $c['credit']?->number, 'payment' => $c['original']?->getKey(),
            ], userId: $userId);

            return Payment::query()->with(['allocations.document:id,number,total,amount_due,status', 'contact:id,name'])->findOrFail($refundId);
        });
    }

    /**
     * Everything a refund is checked for and comes to, before anything is written: the contact, the account, what the
     * account moved and the rate, the fee, and what is given back (a credit with that much left, or a payment with that
     * much unused; locked) with the rate it sits at. Recording a refund and editing a posted one (EditPostedPayment)
     * both pass through here. $editing: the refund being edited; what it gave back of its payment counts as unused again.
     * Call it inside a transaction: it takes row locks.
     *
     * @param 'customer'|'supplier' $side
     * @param array<string, mixed> $data as handle() takes it
     * @return array{customer: bool, contact: Contact, account: Account, currency: string, date: string, method: string, reference: ?string,
     *               moved: ?Money, amount: Money, rate: string, fee: Money, cheque_number: ?string, credit: ?Document, original: ?Payment, booked_rate: string,
     *               credit_base: ?Money}  credit_base: what a refund of a credit takes off it in the company's currency (175)
     */
    public function compute(string $side, array $data, ?Payment $editing = null): array
    {
        $company = $this->current->get();
        $currency = $data['currency'];
        $customer = $side === 'customer';
        // Every id from the request is loaded through a company-scoped model (CLAUDE.md rule 4).
        $contact = Contact::query()->where($customer ? 'is_customer' : 'is_vendor', true)->find($data['contact_id'])
            ?? throw ValidationException::withMessages(['contact_id' => [$customer ? 'Not a customer of this company.' : 'Not a supplier of this company.']]);
        $account = Account::query()->where('is_active', true)->find($data['account_id']);
        if ($account === null || ! in_array($account->subtype, self::MONEY_SUBTYPES, true)) {
            throw ValidationException::withMessages(['account_id' => ['Choose a bank, cash or mobile-money account of this company.']]);
        }
        $amount = Money::of($data['amount'], $currency);
        $fee = Money::of($data['fee'] ?? '0', $currency);
        // An account in the payment's currency, or in the company's (107): through the company's, what the bank moved wins
        // and its rate is the payment's; given only the rate, what it moved is the amount at that rate.
        ['moved' => $moved, 'rate' => $rate] = PaymentAccount::through($this->rates, $account, $company, $currency, $amount, $data['payment_date'],
            $data['account_amount'] ?? null, $data['fx_rate'] ?? null);

        // What is given back, and the rate it sits at in the books.
        [$credit, $original, $bookedRate] = $this->source($data, $contact, $currency, $amount, $customer, $editing);

        return [
            'customer' => $customer, 'contact' => $contact, 'account' => $account, 'currency' => $currency, 'date' => $data['payment_date'],
            'method' => $data['method'], 'reference' => $data['reference'] ?? null, 'moved' => $moved, 'amount' => $amount, 'rate' => $rate, 'fee' => $fee,
            'payment_method_id' => PaymentMethods::idFor($data['payment_method_id'] ?? null, $data['method']),
            'cheque_number' => ($data['method'] ?? null) === 'cheque' ? ($data['cheque_number'] ?? null) : null,
            'credit' => $credit, 'original' => $original, 'booked_rate' => $bookedRate,
            'credit_base' => $credit === null ? null : SettledBase::part($credit, $amount, (string) $company->base_currency),
        ];
    }

    /**
     * The refund's own columns that an edit may change (schema 147), as compute() worked them out.
     *
     * @param array<string, mixed> $c
     * @return array<string, mixed>
     */
    public function row(array $c): array
    {
        return [
            'account_id' => $c['account']->getKey(), 'payment_date' => $c['date'],
            'method' => $c['method'], 'payment_method_id' => $c['payment_method_id'], 'reference' => $c['reference'], 'fx_rate' => $c['rate'],
            'amount' => $c['amount']->toDecimalString(), 'fee' => $c['fee']->toDecimalString(), 'withholding' => '0', 'account_amount' => $c['moved']?->toDecimalString(),
            'cheque_number' => $c['cheque_number'],
        ];
    }

    /** The refund's journal entry, from what compute() worked out. @param array<string, mixed> $c */
    public function draft(array $c, string $refundId): JournalDraft
    {
        $company = $this->current->get();
        $customer = $c['customer'];
        $contact = $c['contact'];
        $common = [
            'companyId' => $company->getKey(), 'paymentId' => $refundId, 'date' => new DateTimeImmutable($c['date']),
            'baseCurrency' => $company->base_currency, 'paymentRate' => $c['rate'], 'bankAccountId' => $c['account']->getKey(),
            'feeAccountId' => Account::system('bank_charges')->getKey(), 'withholdingAccountId' => Account::system($customer ? 'withholding_payable' : 'withholding_receivable')->getKey(),
            'fxAccountId' => Account::system('fx_gain_loss')->getKey(), 'amount' => $c['amount'], 'fee' => $c['fee'], 'withholding' => Money::zero($c['currency']), 'accountAmount' => $c['moved'],
        ];

        return $customer
            ? $this->out->paid(...$common, supplierId: $contact->getKey(), payableAccountId: Account::system('accounts_receivable')->getKey(),
                allocations: [['amount' => $c['amount'], 'bill_rate' => $c['booked_rate'], 'base' => $c['credit_base'] ?? null]], memo: "Refund to {$contact->name}", settledLabel: 'Credit refunded')
            : $this->in->received(...$common, customerId: $contact->getKey(), receivableAccountId: Account::system('accounts_payable')->getKey(),
                allocations: [['amount' => $c['amount'], 'invoice_rate' => $c['booked_rate'], 'base' => $c['credit_base'] ?? null]], memo: "Refund from {$contact->name}", settledLabel: 'Credit refunded');
    }

    /** A refund of a credit takes the amount off the credit left (006), dated the later of the two dates (139). @param array<string, mixed> $c */
    public function writeAllocations(string $refundId, array $c): void
    {
        if ($c['credit'] === null) {
            return;
        }
        DB::table('payment_allocations')->insert([
            'id' => (string) Str::uuid7(), 'company_id' => $this->current->id(), 'payment_id' => $refundId,
            'document_id' => $c['credit']->getKey(), 'amount' => $c['amount']->toDecimalString(), 'base_amount' => $c['credit_base']?->toDecimalString(),   // 175
            'applied_on' => ApplicationDates::latest($c['date'], $c['credit']->issue_date?->format('Y-m-d')),   // 139
        ]);
    }

    /** @return array{0: ?Document, 1: ?Payment, 2: string} the credit document or the payment given back, and its rate */
    private function source(array $data, Contact $contact, string $currency, Money $amount, bool $customer, ?Payment $editing = null): array
    {
        if (! empty($data['credit_id'])) {
            $credit = Document::query()->where('type', $customer ? 'credit_note' : 'vendor_credit')->lockForUpdate()->find($data['credit_id']);
            if ($credit === null || $credit->contact_id !== $contact->getKey() || $credit->currency !== $currency || ! in_array($credit->status, ['posted', 'part_paid'], true)) {
                throw ValidationException::withMessages(['credit_id' => ['Choose a posted credit of this ' . ($customer ? 'customer' : 'supplier') . " in {$currency} with credit left."]]);
            }
            if (Money::of((string) $credit->amount_due, $currency)->minus($amount)->isNegative()) {
                throw ValidationException::withMessages(['amount' => ["Only {$credit->amount_due} of credit is left on {$credit->number}."]]);
            }

            return [$credit, null, (string) $credit->fx_rate];
        }

        $original = Payment::query()->where(['kind' => 'payment', 'direction' => $customer ? 'in' : 'out'])->lockForUpdate()->find($data['payment_id'] ?? null);
        if ($original === null || $original->contact_id !== $contact->getKey() || $original->currency !== $currency || $original->status !== 'posted') {
            throw ValidationException::withMessages(['payment_id' => ['Choose a standing ' . ($customer ? 'payment from this customer' : 'payment to this supplier') . " in {$currency}."]]);
        }
        // An edited refund of this payment: what it gave back before counts as unused again.
        $unused = Money::of($original->unallocated(), $currency);
        if ($editing !== null && (string) $editing->refunds_payment_id === (string) $original->getKey()) {
            $unused = $unused->plus(Money::of((string) $editing->amount, $currency));
        }
        if ($unused->minus($amount)->isNegative()) {
            throw ValidationException::withMessages(['amount' => ["Only {$unused->toDecimalString()} of that payment is unused."]]);
        }

        return [null, $original, (string) $original->fx_rate];
    }
}
