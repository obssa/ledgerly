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
use App\Domain\Receivables\ApplyOpenItems;
use App\Domain\Receivables\SettledBase;
use App\Domain\Ledger\PaymentAccount;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Sales\PaymentPostingBuilder;
use App\Domain\Receivables\UnallocatedMoney;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Records a payment received from a customer: the payment, its journal entry (through the PostingService) and its
 * allocations, in one transaction. The database lowers each invoice's amount due as the allocation is inserted and
 * checks customer, currency and totals again (006, 016).
 */
final class ReceivePayment
{
    /** Accounts money can be received into. */
    private const RECEIVING_SUBTYPES = ['bank', 'cash', 'mobile_money'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly PaymentPostingBuilder $builder,
        private readonly ExchangeRates $rates,
        private readonly AuditLogger $audit,
        private readonly ApplyOpenItems $items,
    ) {
    }

    /**
     * @param array{contact_id: string, account_id: string, payment_date: string, method: string, reference?: ?string,
     *              currency: string, fx_rate?: ?string, amount: string, fee?: ?string, withholding?: ?string,
     *              provider_txn_id?: ?string, allocations?: list<array{invoice_id: string, amount: string}>,
     *              items?: list<array{item_id: string, amount: string}>} $data  items: amounts the customer owes by journal (141), paid like invoices
     *
     * @param list<string>|null $acknowledge asked by the payment form's route: money left unallocated is kept as the
     *                                       customer's credit only once confirmed (`unallocated`, UnallocatedMoney). Null, as an
     *                                       order's deposit or a post-dated cheque records it on purpose: not asked.
     */
    public function handle(array $data, string $userId, ?array $acknowledge = null): Payment
    {
        $company = $this->current->get();

        return DB::transaction(function () use ($data, $userId, $company, $acknowledge) {
            $c = $this->compute($data);
            $customer = $c['contact'];
            $currency = $c['currency'];
            $paymentId = (string) Str::uuid7();
            DB::table('payments')->insert([
                'id' => $paymentId, 'company_id' => $company->getKey(), 'direction' => 'in', 'contact_id' => $customer->getKey(),
                'currency' => $currency, ...$this->row($c),
                'provider_txn_id' => $data['provider_txn_id'] ?? null,
                'deposit_document_id' => $data['deposit_document_id'] ?? null,   // 113: the deposit taken with this invoice
            ]);

            $entry = $this->posting->post($this->draft($c, $paymentId), $userId);
            DB::table('payments')->where('id', $paymentId)->update(['journal_entry_id' => $entry->getKey()]);

            $this->writeAllocations($paymentId, $c);

            $this->items->payItems($paymentId, $c['date'], $c['items'], $userId);

            $this->audit->record($company->getKey(), 'payment_received', 'payment', $paymentId, null, [
                'customer' => $customer->name, 'amount' => $c['amount']->toDecimalString(), 'currency' => $currency,
                ...($c['moved'] !== null ? ['account_amount' => $c['moved']->toDecimalString(), 'rate' => $c['rate']] : []),
                'withholding' => $c['withholding']->toDecimalString(), 'fee' => $c['fee']->toDecimalString(), 'journal_entry' => $entry->number,
                // What it left unallocated: the customer's credit, kept on purpose when the payment form asked (UnallocatedMoney).
                ...(($left = UnallocatedMoney::left($c))->isZero() ? [] : ['unallocated' => $left->toDecimalString()]),
                'allocations' => array_map(fn (array $a) => ['invoice' => $a['invoice']->number, 'amount' => $a['amount']->toDecimalString()], $c['allocations']),
                ...($c['items'] === [] ? [] : ['journal_items' => array_map(fn (array $a) => ['journal' => $a['item']['number'], 'amount' => $a['amount']->toDecimalString()], $c['items'])]),
            ], userId: $userId);

            // Asked last, after every refusal above: unconfirmed, the transaction undoes it all (UnallocatedMoney).
            if ($acknowledge !== null) {
                UnallocatedMoney::confirm($left, 'in', (string) $customer->name, $acknowledge);
            }

            return Payment::query()->with(['allocations.document:id,number,total,amount_due,status', 'contact:id,name'])->findOrFail($paymentId);
        });
    }

    /**
     * Everything a payment received is checked for and comes to, before anything is written: the customer, the account,
     * what the account moved and the rate, the invoices and journal items it settles (locked), the fee and the tax
     * withheld. Recording a payment and editing a posted one (EditPostedPayment) both pass through here, so an edited
     * payment is checked and worked out exactly as a new one. Call it inside a transaction: it takes row locks.
     *
     * @param array<string, mixed> $data as handle() takes it
     * @return array{contact: Contact, account: Account, currency: string, date: string, method: string, reference: ?string, moved: ?Money,
     *               amount: Money, rate: string, fee: Money, withholding: Money, cheque_number: ?string, withholding_certificate: ?string,
     *               allocations: list<array{invoice: Document, amount: Money, rate: string, base: Money}>,
     *               items: list<array{item: array<string, mixed>, amount: Money, rate: string}>}
     */
    public function compute(array $data): array
    {
        $company = $this->current->get();
        $currency = $data['currency'];
        // Every id from the request is loaded through a company-scoped model (CLAUDE.md rule 4).
        $customer = Contact::query()->where('is_customer', true)->find($data['contact_id'])
            ?? throw ValidationException::withMessages(['contact_id' => ['Not a customer of this company.']]);
        $account = Account::query()->where('is_active', true)->find($data['account_id']);
        if ($account === null || ! ($account->system_key === 'undeposited_funds' || in_array($account->subtype, self::RECEIVING_SUBTYPES, true))) {
            throw ValidationException::withMessages(['account_id' => ['Choose a bank, cash or mobile-money account of this company.']]);
        }
        $amount = Money::of($data['amount'], $currency);
        // An account in the payment's currency, or in the company's (107): through the company's, what the bank moved wins
        // and its rate is the payment's; given only the rate, what it moved is the amount at that rate.
        ['moved' => $moved, 'rate' => $rate] = PaymentAccount::through($this->rates, $account, $company, $currency, $amount, $data['payment_date'],
            $data['account_amount'] ?? null, $data['fx_rate'] ?? null);

        $allocations = $this->allocations($data['allocations'] ?? [], $customer, $currency);
        // 141: what the customer owes by journal, paid like an invoice (locked after the invoices, as the database locks them).
        $items = $this->items->itemsToPay($data['items'] ?? [], 'receivable', (string) $customer->getKey(), $currency);
        $fee = Money::of($data['fee'] ?? '0', $currency);
        $withholding = Money::of($data['withholding'] ?? '0', $currency);
        $allocated = array_reduce([...$allocations, ...$items], fn (Money $s, array $a) => $s->plus($a['amount']), Money::zero($currency));
        if ($amount->plus($withholding)->minus($allocated)->isNegative()) {
            throw ValidationException::withMessages(['allocations' => ['More is allocated than the amount received plus the tax withheld.']]);
        }
        if ($amount->minus($fee)->isNegative()) {
            throw ValidationException::withMessages(['fee' => ['The bank fee cannot be more than the amount received.']]);
        }

        return [
            'contact' => $customer, 'account' => $account, 'currency' => $currency, 'date' => $data['payment_date'], 'method' => $data['method'],
            'reference' => $data['reference'] ?? null, 'moved' => $moved, 'amount' => $amount, 'rate' => $rate, 'fee' => $fee, 'withholding' => $withholding,
            'payment_method_id' => PaymentMethods::idFor($data['payment_method_id'] ?? null, $data['method']),
            'cheque_number' => ($data['method'] ?? null) === 'cheque' ? ($data['cheque_number'] ?? null) : null,
            'withholding_certificate' => $withholding->isZero() ? null : ($data['withholding_certificate'] ?? null),
            'allocations' => $allocations, 'items' => $items,
        ];
    }

    /**
     * The payment's own columns that an edit may change (schema 147), as compute() worked them out.
     *
     * @param array<string, mixed> $c
     * @return array<string, mixed>
     */
    public function row(array $c): array
    {
        return [
            'account_id' => $c['account']->getKey(), 'payment_date' => $c['date'], 'method' => $c['method'], 'payment_method_id' => $c['payment_method_id'],
            'reference' => $c['reference'], 'fx_rate' => $c['rate'],
            'amount' => $c['amount']->toDecimalString(), 'fee' => $c['fee']->toDecimalString(), 'withholding' => $c['withholding']->toDecimalString(),
            'account_amount' => $c['moved']?->toDecimalString(),
            'cheque_number' => $c['cheque_number'],
            'withholding_certificate' => $c['withholding_certificate'],
        ];
    }

    /** The payment's journal entry, from what compute() worked out. @param array<string, mixed> $c */
    public function draft(array $c, string $paymentId): JournalDraft
    {
        $company = $this->current->get();

        return $this->builder->received(
            companyId: $company->getKey(), paymentId: $paymentId, date: new DateTimeImmutable($c['date']),
            baseCurrency: $company->base_currency, paymentRate: $c['rate'], customerId: $c['contact']->getKey(),
            bankAccountId: $c['account']->getKey(),
            receivableAccountId: Account::system('accounts_receivable')->getKey(),
            feeAccountId: Account::system('bank_charges')->getKey(),
            withholdingAccountId: Account::system('withholding_receivable')->getKey(),
            fxAccountId: Account::system('fx_gain_loss')->getKey(),
            amount: $c['amount'], fee: $c['fee'], withholding: $c['withholding'], accountAmount: $c['moved'],
            allocations: array_map(fn (array $a) => ['amount' => $a['amount'], 'invoice_rate' => $a['rate'], 'base' => $a['base'] ?? null], [...$c['allocations'], ...$c['items']]),
            memo: 'Payment from ' . $c['contact']->name . (empty($c['reference']) ? '' : " ({$c['reference']})"),
        );
    }

    /**
     * The allocations, each dated the later of the payment's date and its invoice's (139). $appliedOn: for an edit, the
     * day an invoice the payment already settled was applied on, by document id; it is kept, never earlier than the
     * payment's date.
     *
     * @param array<string, mixed> $c
     * @param array<string, string> $appliedOn
     */
    public function writeAllocations(string $paymentId, array $c, array $appliedOn = []): void
    {
        foreach ($c['allocations'] as $a) {
            DB::table('payment_allocations')->insert([
                'id' => (string) Str::uuid7(), 'company_id' => $this->current->id(), 'payment_id' => $paymentId,
                'document_id' => $a['invoice']->getKey(), 'amount' => $a['amount']->toDecimalString(), 'base_amount' => $a['base']->toDecimalString(),   // 175
                'applied_on' => ApplicationDates::latest($c['date'], $a['invoice']->issue_date?->format('Y-m-d'), $appliedOn[(string) $a['invoice']->getKey()] ?? null),   // 139
            ]);
        }
    }

    /**
     * The invoices to settle, locked in a fixed order so two payments never deadlock, each checked to be this
     * customer's open invoice in this currency, with no more allocated than it still owes. Each with what it takes off the
     * receivable in the company's currency (175): the part that leaves the invoice with nothing due takes what the ledger
     * still holds for it, any other the part at the invoice's rate (SettledBase).
     *
     * @param list<array{invoice_id: string, amount: string}> $requested
     * @return list<array{invoice: Document, amount: Money, rate: string, base: Money}>
     */
    private function allocations(array $requested, Contact $customer, string $currency): array
    {
        $invoices = Document::query()->whereIn('id', array_column($requested, 'invoice_id'))
            ->orderBy('id')->lockForUpdate()->get()->keyBy('id');

        $out = [];
        $errors = [];
        foreach (array_values($requested) as $i => $r) {
            $invoice = $invoices[$r['invoice_id']] ?? null;
            $amount = Money::of($r['amount'], $currency);
            if ($invoice === null || $invoice->type !== 'invoice' || $invoice->contact_id !== $customer->getKey()) {
                $errors["allocations.{$i}.invoice_id"] = ["Not an invoice of {$customer->name}."];
            } elseif (! in_array($invoice->status, ['posted', 'part_paid'], true)) {
                $errors["allocations.{$i}.invoice_id"] = ["{$invoice->label()} is not open for payment."];
            } elseif ($invoice->currency !== $currency) {
                $errors["allocations.{$i}.invoice_id"] = ["{$invoice->number} is in {$invoice->currency}, not {$currency}."];
            } elseif (Money::of($invoice->amount_due, $currency)->minus($amount)->isNegative()) {
                $errors["allocations.{$i}.amount"] = ["{$invoice->number} still owes only {$invoice->amount_due}."];
            } else {
                $out[] = ['invoice' => $invoice, 'amount' => $amount, 'rate' => (string) $invoice->fx_rate,
                    'base' => SettledBase::part($invoice, $amount, (string) $this->current->get()->base_currency)];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }
}
