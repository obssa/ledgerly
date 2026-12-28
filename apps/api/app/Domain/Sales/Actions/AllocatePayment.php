<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\ExchangeDifference;
use App\Domain\Receivables\SettledBase;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Uses what a recorded payment did not allocate: a customer's credit against a later invoice, an advance to a supplier
 * against a later bill. The ledger already holds the money on the contact's receivable or payable; allocating only
 * records which document it settles (the database lowers the amount due, 006, and checks contact, currency and totals,
 * 016, 020).
 *
 * In a foreign currency the advance sits at the payment's rate and the document at its own, so one entry moves the
 * difference to foreign exchange gain or loss (source 'payment_allocation', reversed with the payment). The allocation
 * that leaves a document with nothing due takes off what the ledger still holds for it (175, SettledBase), so it clears
 * to the cent; each allocation keeps what it took off.
 */
final class AllocatePayment
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly ExchangeDifference $difference,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * @param list<array{document_id: string, amount: string}> $requested
     * @param ?string $date the day it is applied (today when not given); never before the payment's date or a document's
     */
    public function handle(Payment $payment, array $requested, string $userId, ?string $date = null): Payment
    {
        $date ??= $this->current->today();
        $company = $this->current->get();
        $settles = $payment->direction === 'in' ? 'invoice' : 'bill';
        $key = "{$settles}_id";

        return DB::transaction(function () use ($payment, $requested, $userId, $company, $settles, $key, $date) {
            $payment = Payment::query()->lockForUpdate()->findOrFail($payment->getKey());
            if ($payment->status !== 'posted') {
                throw ValidationException::withMessages(['allocations' => ['This payment is reversed: it settles nothing.']]);
            }
            $currency = $payment->currency;
            $left = Money::of($payment->unallocated(), $currency);   // less its allocations and standing refunds

            // Every id from the request is loaded through the company-scoped model, locked in a fixed order.
            $docs = Document::query()->whereIn('id', array_column($requested, 'document_id'))->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $total = Money::zero($currency);
            $errors = [];
            $rows = [];
            // One allocation per payment and document (006): more of the same payment on a document it already settles
            // part of is applied by un-applying that part first.
            $already = DB::table('payment_allocations')->where(['company_id' => $company->getKey(), 'payment_id' => $payment->getKey()])
                ->whereIn('document_id', array_column($requested, 'document_id'))->pluck('amount', 'document_id');
            foreach (array_values($requested) as $i => $r) {
                $doc = $docs[$r['document_id']] ?? null;
                $amount = Money::of($r['amount'], $currency);
                if ($doc === null || $doc->type !== $settles || $doc->contact_id !== $payment->contact_id) {
                    $errors["allocations.{$i}.{$key}"] = ["Not an open {$settles} of this " . ($settles === 'bill' ? 'supplier.' : 'customer.')];
                } elseif (! in_array($doc->status, ['posted', 'part_paid'], true) || $doc->currency !== $currency) {
                    $errors["allocations.{$i}.{$key}"] = ["{$doc->label()} is not open in {$currency}."];
                } elseif (isset($already[$doc->getKey()])) {
                    $errors["allocations.{$i}.{$key}"] = ["This payment already settles {$already[$doc->getKey()]} of {$doc->number}: un-apply that first, then apply the whole amount."];
                } elseif (Money::of((string) $doc->amount_due, $currency)->minus($amount)->isNegative()) {
                    $errors["allocations.{$i}.amount"] = ["Only {$doc->amount_due} is still due on {$doc->number}."];
                } else {
                    $rows[] = ['doc' => $doc, 'amount' => $amount, 'base' => SettledBase::part($doc, $amount, (string) $company->base_currency)];
                    $total = $total->plus($amount);
                }
            }
            if ($errors !== []) {
                throw ValidationException::withMessages($errors);
            }
            if ($left->minus($total)->isNegative()) {
                throw ValidationException::withMessages(['allocations' => ["Only {$left->toDecimalString()} of this payment is not allocated yet."]]);
            }

            foreach ($rows as $row) {
                DB::table('payment_allocations')->insert([
                    'id' => (string) Str::uuid7(), 'company_id' => $company->getKey(), 'payment_id' => $payment->getKey(),
                    'document_id' => $row['doc']->getKey(), 'amount' => $row['amount']->toDecimalString(), 'base_amount' => $row['base']->toDecimalString(),   // 175
                    // 139: applied on the day given (today), never before the payment's date or the document's.
                    'applied_on' => ApplicationDates::latest($date, $payment->payment_date?->format('Y-m-d'), $row['doc']->issue_date?->format('Y-m-d')),
                ]);
            }
            $this->postExchangeDifference($payment, $rows, $userId, $date);

            $this->audit->record($company->getKey(), 'payment_allocated', 'payment', $payment->getKey(), null, [
                'allocations' => array_map(fn (array $r) => [$settles => $r['doc']->number, 'amount' => $r['amount']->toDecimalString()], $rows),
            ], userId: $userId);

            return Payment::query()->with(['allocations.document:id,number,reference,issue_date,total,amount_due,status', 'contact:id,name'])->findOrFail($payment->getKey());
        });
    }

    /**
     * The advance was booked at the payment's rate; the documents it now settles carry their own. One entry moves each
     * allocation from the one rate to the other on the contact's account and books the gap (ExchangeDifference: nothing
     * in the base currency).
     *
     * @param list<array{doc: Document, amount: Money, base: Money}> $rows
     */
    private function postExchangeDifference(Payment $payment, array $rows, string $userId, string $date): void
    {
        $in = $payment->direction === 'in';
        $this->difference->post($in ? 'receivable' : 'payable', (string) $payment->contact_id, $payment->currency,
            array_map(fn (array $r) => ['amount' => $r['amount'], 'credit_rate' => (string) $payment->fx_rate, 'owed_rate' => (string) $r['doc']->fx_rate, 'owed_base' => $r['base'],
                'credit_label' => $in ? 'Customer credit used' : 'Advance used',
                'owed_label' => $in ? "Invoice {$r['doc']->number} settled" : "Bill {$r['doc']->number} paid"], $rows),
            ApplicationDates::latest($date, $payment->payment_date?->format('Y-m-d')), (string) $payment->fx_rate, 'Exchange difference on applying a payment', 'payment_allocation', $payment->getKey(), $userId);
    }
}
