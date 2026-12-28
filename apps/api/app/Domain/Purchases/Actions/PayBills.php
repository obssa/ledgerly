<?php

declare(strict_types=1);

namespace App\Domain\Purchases\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\ApplyOpenItems;
use App\Domain\Receivables\SettledBase;
use App\Domain\Ledger\PayingAccounts;
use App\Domain\Ledger\PaymentAccount;
use App\Domain\Ledger\PostingService;
use App\Domain\Purchases\BillPaymentPostingBuilder;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Receivables\UnallocatedMoney;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Records a payment made to a supplier: the payment, its journal entry (through the PostingService) and its
 * allocations to the supplier's bills, in one transaction. The database lowers each bill's amount due as the allocation
 * is inserted and checks supplier, currency, totals and withholding exemption again (006, 016, 020).
 */
final class PayBills
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly BillPaymentPostingBuilder $builder,
        private readonly ExchangeRates $rates,
        private readonly AuditLogger $audit,
        private readonly ApplyOpenItems $items,
    ) {
    }

    /**
     * @param array{contact_id: string, account_id: string, payment_date: string, method: string, reference?: ?string,
     *              currency: string, fx_rate?: ?string, amount: string, fee?: ?string, withholding?: ?string,
     *              withholding_certificate?: ?string, allocations?: list<array{bill_id: string, amount: string}>,
     *              items?: list<array{item_id: string, amount: string}>} $data  items: amounts owed to the supplier by journal (141), paid like bills
     *
     * @param list<string>|null $acknowledge asked by the payment form's route: money left unallocated is kept as the
     *                                       advance to the supplier only once confirmed (`unallocated`, UnallocatedMoney). Null, as an
     *                                       order's deposit or a post-dated cheque records it on purpose: not asked.
     */
    public function handle(array $data, string $userId, ?array $acknowledge = null): Payment
    {
        $company = $this->current->get();

        return DB::transaction(function () use ($data, $userId, $company, $acknowledge) {
            $c = $this->compute($data);
            $supplier = $c['contact'];
            $currency = $c['currency'];
            $paymentId = (string) Str::uuid7();
            DB::table('payments')->insert([
                'id' => $paymentId, 'company_id' => $company->getKey(), 'direction' => 'out', 'contact_id' => $supplier->getKey(),
                'currency' => $currency, ...$this->row($c),
            ]);

            $entry = $this->posting->post($this->draft($c, $paymentId), $userId);
            DB::table('payments')->where('id', $paymentId)->update(['journal_entry_id' => $entry->getKey()]);

            $this->writeAllocations($paymentId, $c);

            $this->items->payItems($paymentId, $c['date'], $c['items'], $userId);

            $this->audit->record($company->getKey(), 'payment_made', 'payment', $paymentId, null, [
                'supplier' => $supplier->name, 'amount' => $c['amount']->toDecimalString(), 'currency' => $currency,
                ...($c['moved'] !== null ? ['account_amount' => $c['moved']->toDecimalString(), 'rate' => $c['rate']] : []),
                'withholding' => $c['withholding']->toDecimalString(), 'withholding_certificate' => $data['withholding_certificate'] ?? null,
                'fee' => $c['fee']->toDecimalString(), 'journal_entry' => $entry->number,
                // What it left unallocated: the advance to the supplier, kept on purpose when the payment form asked (UnallocatedMoney).
                ...(($left = UnallocatedMoney::left($c))->isZero() ? [] : ['unallocated' => $left->toDecimalString()]),
                'allocations' => array_map(fn (array $a) => ['bill' => $a['bill']->number, 'amount' => $a['amount']->toDecimalString()], $c['allocations']),
                ...($c['items'] === [] ? [] : ['journal_items' => array_map(fn (array $a) => ['journal' => $a['item']['number'], 'amount' => $a['amount']->toDecimalString()], $c['items'])]),
            ], userId: $userId);

            // Asked last, after every refusal above: unconfirmed, the transaction undoes it all (UnallocatedMoney).
            if ($acknowledge !== null) {
                UnallocatedMoney::confirm($left, 'out', (string) $supplier->name, $acknowledge);
            }

            return Payment::query()->with(['allocations.document:id,number,reference,total,amount_due,status', 'contact:id,name'])->findOrFail($paymentId);
        });
    }

    /**
     * Everything a payment made is checked for and comes to, before anything is written: the supplier, the account,
     * what the account moved and the rate, the bills and journal items it settles (locked), the fee and the tax
     * withheld. Recording a payment and editing a posted one (EditPostedPayment) both pass through here, so an edited
     * payment is checked and worked out exactly as a new one. Call it inside a transaction: it takes row locks.
     *
     * @param array<string, mixed> $data as handle() takes it
     * @return array{contact: Contact, account: Account, currency: string, date: string, method: string, reference: ?string, moved: ?Money,
     *               amount: Money, rate: string, fee: Money, withholding: Money, cheque_number: ?string, withholding_certificate: ?string,
     *               allocations: list<array{bill: Document, amount: Money, rate: string, base: Money}>,
     *               items: list<array{item: array<string, mixed>, amount: Money, rate: string}>}
     */
    public function compute(array $data): array
    {
        $company = $this->current->get();
        $currency = $data['currency'];
        // Every id from the request is loaded through a company-scoped model (CLAUDE.md rule 4).
        $supplier = Contact::query()->where('is_vendor', true)->find($data['contact_id'])
            ?? throw ValidationException::withMessages(['contact_id' => ['Not a supplier of this company.']]);
        $account = Account::query()->where('is_active', true)->find($data['account_id']);
        if ($account === null || ! PayingAccounts::pays($account)) {
            throw ValidationException::withMessages(['account_id' => ['Choose a bank, cash or mobile-money account of this company, or one marked as an account that can pay bills.']]);
        }
        if (! PayingAccounts::isMoney($account)) {
            $this->assertWithoutBank($account, $data);
        }
        $amount = Money::of($data['amount'], $currency);
        // An account in the payment's currency, or in the company's (107): through the company's, what the bank moved wins
        // and its rate is the payment's; given only the rate, what it moved is the amount at that rate.
        ['moved' => $moved, 'rate' => $rate] = PaymentAccount::through($this->rates, $account, $company, $currency, $amount, $data['payment_date'],
            $data['account_amount'] ?? null, $data['fx_rate'] ?? null);

        $allocations = $this->allocations($data['allocations'] ?? [], $supplier, $currency);
        // 141: what the supplier is owed by journal, paid like a bill (locked after the bills, as the database locks them).
        $items = $this->items->itemsToPay($data['items'] ?? [], 'payable', (string) $supplier->getKey(), $currency);
        $fee = Money::of($data['fee'] ?? '0', $currency);
        $withholding = Money::of($data['withholding'] ?? '0', $currency);
        if (! $withholding->isZero() && $supplier->withholding_exempt) {
            throw ValidationException::withMessages(['withholding' => ["{$supplier->name} holds a withholding exemption certificate ({$supplier->withholding_exempt_reason})."]]);
        }
        $allocated = array_reduce([...$allocations, ...$items], fn (Money $s, array $a) => $s->plus($a['amount']), Money::zero($currency));
        if ($amount->plus($withholding)->minus($allocated)->isNegative()) {
            throw ValidationException::withMessages(['allocations' => ['More is allocated than the amount paid plus the tax withheld.']]);
        }

        return [
            'contact' => $supplier, 'account' => $account, 'currency' => $currency, 'date' => $data['payment_date'], 'method' => $data['method'],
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
            'withholding_certificate' => $c['withholding_certificate'],
            'cheque_number' => $c['cheque_number'],
        ];
    }

    /** The payment's journal entry, from what compute() worked out. @param array<string, mixed> $c */
    public function draft(array $c, string $paymentId): JournalDraft
    {
        $company = $this->current->get();

        return $this->builder->paid(
            companyId: $company->getKey(), paymentId: $paymentId, date: new DateTimeImmutable($c['date']),
            baseCurrency: $company->base_currency, paymentRate: $c['rate'], supplierId: $c['contact']->getKey(),
            bankAccountId: $c['account']->getKey(),
            payableAccountId: Account::system('accounts_payable')->getKey(),
            feeAccountId: Account::system('bank_charges')->getKey(),
            withholdingAccountId: Account::system('withholding_payable')->getKey(),
            fxAccountId: Account::system('fx_gain_loss')->getKey(),
            amount: $c['amount'], fee: $c['fee'], withholding: $c['withholding'], accountAmount: $c['moved'],
            allocations: array_map(fn (array $a) => ['amount' => $a['amount'], 'bill_rate' => $a['rate'], 'base' => $a['base'] ?? null], [...$c['allocations'], ...$c['items']]),
            memo: 'Payment to ' . $c['contact']->name . (empty($c['reference']) ? '' : " ({$c['reference']})"),
        );
    }

    /**
     * The allocations, each dated the later of the payment's date and its bill's (139). $appliedOn: for an edit, the day
     * a bill the payment already settled was applied on, by document id; it is kept, never earlier than the payment's date.
     *
     * @param array<string, mixed> $c
     * @param array<string, string> $appliedOn
     */
    public function writeAllocations(string $paymentId, array $c, array $appliedOn = []): void
    {
        foreach ($c['allocations'] as $a) {
            DB::table('payment_allocations')->insert([
                'id' => (string) Str::uuid7(), 'company_id' => $this->current->id(), 'payment_id' => $paymentId,
                'document_id' => $a['bill']->getKey(), 'amount' => $a['amount']->toDecimalString(), 'base_amount' => $a['base']->toDecimalString(),   // 175
                'applied_on' => ApplicationDates::latest($c['date'], $a['bill']->issue_date?->format('Y-m-d'), $appliedOn[(string) $a['bill']->getKey()] ?? null),   // 139
            ]);
        }
    }

    /**
     * 152: paid from an account that is not a bank, wallet or cash account, no bank takes part: there is no cheque and no
     * bank fee.
     *
     * @param array<string, mixed> $data
     */
    private function assertWithoutBank(Account $account, array $data): void
    {
        if (($data['method'] ?? null) === 'cheque') {
            throw ValidationException::withMessages(['method' => ["{$account->name} is not a bank account: choose another method than cheque."]]);
        }
        if (! Money::of($data['fee'] ?? '0', $data['currency'])->isZero()) {
            throw ValidationException::withMessages(['fee' => ["{$account->name} is not a bank account, so there is no bank fee. Record what the fee cost as an expense or a journal entry."]]);
        }
    }

    /**
     * The bills to settle, locked in a fixed order so two payments never deadlock, each checked to be this supplier's
     * open bill in this currency, with no more allocated than is still to pay. Each with what it takes off the payable in
     * the company's currency (175): the part that leaves the bill with nothing to pay takes what the ledger still holds
     * for it, any other the part at the bill's rate (SettledBase).
     *
     * @param list<array{bill_id: string, amount: string}> $requested
     * @return list<array{bill: Document, amount: Money, rate: string, base: Money}>
     */
    private function allocations(array $requested, Contact $supplier, string $currency): array
    {
        $bills = Document::query()->whereIn('id', array_column($requested, 'bill_id'))
            ->orderBy('id')->lockForUpdate()->get()->keyBy('id');

        $out = [];
        $errors = [];
        foreach (array_values($requested) as $i => $r) {
            $bill = $bills[$r['bill_id']] ?? null;
            $amount = Money::of($r['amount'], $currency);
            if ($bill === null || $bill->type !== 'bill' || $bill->contact_id !== $supplier->getKey()) {
                $errors["allocations.{$i}.bill_id"] = ["Not a bill of {$supplier->name}."];
            } elseif (! in_array($bill->status, ['posted', 'part_paid'], true)) {
                $errors["allocations.{$i}.bill_id"] = ["{$bill->label()} is not open for payment."];
            } elseif ($bill->currency !== $currency) {
                $errors["allocations.{$i}.bill_id"] = ["{$bill->number} is in {$bill->currency}, not {$currency}."];
            } elseif (Money::of($bill->amount_due, $currency)->minus($amount)->isNegative()) {
                $errors["allocations.{$i}.amount"] = ["Only {$bill->amount_due} is still to pay on {$bill->number}."];
            } else {
                $out[] = ['bill' => $bill, 'amount' => $amount, 'rate' => (string) $bill->fx_rate,
                    'base' => SettledBase::part($bill, $amount, (string) $this->current->get()->base_currency)];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }
}
