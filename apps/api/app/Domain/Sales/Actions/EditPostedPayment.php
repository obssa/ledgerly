<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\ChequeNumbers;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\StaleDocument;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Purchases\Actions\PayBills;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\UnallocatedMoney;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Edits a posted payment received, payment made or refund in place, without losing anything (142, 147):
 *
 *   1. the payment as it stands is saved to payment_versions (version 1, 2, 3 ...), with what it settled
 *   2. what it settled is taken off (each invoice or bill owes again, logged on the day it was applied, so no past date
 *      reads differently for it)
 *   3. the payment as sent is checked and worked out by the very code that records a new one (ReceivePayment, PayBills,
 *      RecordRefund: compute, draft, row, writeAllocations), so nothing is calculated a second way
 *   4. its journal entry is replaced in place (PostingService::replace): kept, cancelled on its own date, and the
 *      corrected entry stands under the same entry number; nothing shows as a reversal
 *   5. the payment's row takes the new values (the database lets exactly this change through, 147) and what it settles
 *      is written again: each amount due and status ends as if the payment had been entered this way
 *   6. one audit record: who, when, why, every changed field and the three entry ids
 *
 * All in one transaction. What may change: the date, the account, the method, the reference, the cheque number, the
 * amount, the fee, the tax withheld and its certificate, the rate (or what the account moved), and the invoices or
 * bills it settles with how much of each. What never changes: the customer or supplier, the direction, the currency,
 * and what a refund gives back (its credit, or its payment).
 *
 * Not edited (blockedReason says why, before the form opens): a reversed or bounced payment; one on a bank deposit; the deposit taken with an invoice; one inside a filed withholding return; one
 * that pays an amount owed by journal (un-apply it first); a foreign-currency payment applied or un-applied after it was
 * recorded, or partly refunded (those carry exchange entries of their own, which an edit would count twice); one whose
 * account was made inactive since (no entry is written on an inactive account).
 *
 * While the books are open anyone with `transactions.edit` may edit; in a closed period only a role with
 * `periods.reopen`, and the reopening and closing again are audited. Every id is loaded within the company (rule 4).
 *
 * What the edit touches that the person confirms first (150, EditGuard): the entry ticked in a completed bank
 * reconciliation, a statement line matched to it, an old or a new line dated inside its account's reconciled days, closed
 * books. Without `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed; with it the
 * edit goes ahead, the acknowledgement is on record (edit_overrides, and `acknowledged` in the edit's audit record), and
 * each tick and match is carried to the corrected entry when the bank's side is what it was, or released on record.
 */
final class EditPostedPayment
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly ReceivePayment $receive,
        private readonly PayBills $pay,
        private readonly RecordRefund $refund,
        private readonly AuditLogger $audit,
        private readonly EditGuard $guard,
    ) {
    }

    /**
     * Why this payment or refund cannot be edited in place, in words for the screen; null when it can. The same checks
     * guard handle(), so what the screen offers and what the API allows never disagree.
     */
    public function blockedReason(Payment $payment): ?string
    {
        $companyId = (string) $payment->company_id;
        $id = (string) $payment->getKey();
        $refund = $payment->kind === 'refund';
        $what = $refund ? 'refund' : 'payment';

        if ($payment->status !== 'posted') {
            return $payment->bounced_on !== null
                ? 'This cheque bounced: a bounced payment is not edited.'
                : "This {$what} is reversed: it is not edited.";
        }
        if ($payment->journal_entry_id === null) {
            return "This {$what} has no journal entry: it is not edited.";
        }
        // Banked on a deposit (131): the deposit's line says what it put in undeposited funds.
        $deposit = DB::table('bank_deposit_lines as l')->join('bank_deposits as d', 'd.id', '=', 'l.deposit_id')
            ->where(['l.company_id' => $companyId, 'l.payment_id' => $id, 'd.status' => 'posted'])->value('d.number');
        if ($deposit !== null) {
            return "This payment is on bank deposit {$deposit}: take it off the deposit (edit or void the deposit) first.";
        }
        // The deposit taken with an invoice (113): the invoice says its amount.
        if ($payment->deposit_document_id !== null) {
            $on = Document::query()->where('id', $payment->deposit_document_id)->first(['number', 'type']);
            if ($on?->type === 'sales_order') {   // 161
                return "This payment is the deposit taken on sales order {$on->number}: reverse the payment and take the deposit again to change it.";
            }

            return "This payment is the deposit taken with invoice {$on?->number}, which says its amount: reverse the payment to change it.";
        }
        if (! $refund) {
            // 141: an amount owed by journal that it pays is un-applied on a day of its own, never rewritten.
            if (DB::table('open_item_applications')->where(['company_id' => $companyId, 'payment_id' => $id])->whereNull('reversed_at')->exists()) {
                return 'This payment pays an amount owed by journal: un-apply that first, edit the payment, then apply it again.';
            }
            if ($payment->currency !== $this->current->get()->base_currency) {
                // Applied or un-applied later at another rate: the difference is in entries of its own.
                if (DB::table('journal_entries')->where(['company_id' => $companyId, 'source_type' => 'payment_allocation', 'source_id' => $id, 'status' => 'posted'])->exists()) {
                    return "Part of this {$payment->currency} payment was applied or un-applied after it was recorded, at another exchange rate: reverse the payment and record it again.";
                }
                // A refund of it left the books at the payment's rate.
                if (Payment::query()->where(['refunds_payment_id' => $id, 'status' => 'posted'])->exists()) {
                    return "Part of this {$payment->currency} payment was refunded: reverse the refund first.";
                }
            }
            // Tax withheld on it is in a filed return (039): the return is corrected, not the payment.
            if (bccomp((string) $payment->withholding, '0', 2) > 0 && ($filed = $this->filedWithholding($companyId, $payment->payment_date->format('Y-m-d'))) !== null) {
                return $filed . ' This payment has tax withheld in it: correct it in a later return.';
            }
        }

        // Its account was made inactive since: an edit cancels the entry and writes it again on that account, and no
        // entry is written on an inactive account (002, for every entry). Said here, before the form opens.
        $account = DB::table('accounts')->where(['company_id' => $companyId, 'id' => $payment->account_id])->first(['code', 'name', 'is_active']);
        if ($account !== null && ! $account->is_active) {
            return "This {$what} is in {$account->code} {$account->name}, which is now inactive: make the account active again (Chart of accounts), edit the {$what}, then make it inactive again.";
        }

        // One the bank's statement agrees with (a matched line, a completed reconciliation) is edited after a warning
        // the person confirms (150): not a refusal, so not said here.
        return null;
    }

    /**
     * What the payment is as someone read it: its version, its entry and what it settles. Sent back with an edit, so one
     * made from a page that is no longer true (edited, applied or un-applied by someone else meanwhile) is refused.
     */
    public function lockVersion(Payment $payment): string
    {
        $where = ['company_id' => $payment->company_id, 'payment_id' => $payment->getKey()];
        $versions = DB::table('payment_versions')->where($where)->count();
        $settles = DB::table('payment_allocations')->where($where)->orderBy('document_id')->get(['document_id', 'amount'])
            ->map(fn (object $a) => "{$a->document_id}:{$a->amount}")->implode(',');

        return substr(hash('sha256', implode('|', [(string) $payment->getKey(), $versions, (string) $payment->journal_entry_id, (string) $payment->status, $settles])), 0, 16);
    }

    /**
     * @param array<string, mixed> $data as the form that records one sends it (payment_date, account_id, method, reference,
     *                                    cheque_number, amount, fee, withholding, withholding_certificate, fx_rate,
     *                                    account_amount, allocations), with lock_version as it was read
     * @param list<string> $acknowledge the kinds of warning the person confirmed (the request's `acknowledge`)
     *
     * @throws \App\Domain\Ledger\Exceptions\NeedsConfirmation a warning applies that $acknowledge does not name: nothing is changed
     */
    public function handle(Payment $payment, array $data, string $reason, string $userId, ?Membership $membership, array $acknowledge = []): Payment
    {
        $refund = $payment->kind === 'refund';
        $what = $refund ? 'refund' : 'payment';
        if (($blocked = $this->blockedReason($payment)) !== null) {
            throw new LedgerException($blocked);
        }
        if (mb_strlen(trim($reason)) < 3) {
            throw new LedgerException("A reason is required to edit a posted {$what}.");
        }

        $company = $this->current->get();
        $companyId = (string) $company->getKey();
        $id = (string) $payment->getKey();

        // Closed period: admin only, once confirmed. The old entry is cancelled on the old date, the new one stands on the new date.
        $closedUntil = $company->books_closed_until?->format('Y-m-d');
        $earliest = min($payment->payment_date->format('Y-m-d'), (string) $data['payment_date']);
        $reopen = $closedUntil !== null && $earliest <= $closedUntil;

        // What the edit touches that the person confirms first (150): asked here, after every refusal above and before
        // anything is written, of the entry as it stands and the date it would be given. Closed books refuse anyone but
        // an owner or admin; a warning not yet confirmed answers NeedsConfirmation. Asked once more inside, when the
        // accounts of the corrected entry are known.
        $label = "edit this {$what}";
        $standing = JournalEntry::query()->with('lines')->find($payment->journal_entry_id);
        $warnings = $standing === null ? [] : $this->guard->warnings([$standing], ['date' => (string) $data['payment_date']]);
        if ($reopen) {
            $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
        }
        $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, $label);

        DB::transaction(function () use ($id, $data, $reason, $userId, $companyId, $refund, $what, $reopen, $closedUntil, $warnings, $membership, $acknowledge, $label) {
            $payment = Payment::query()->lockForUpdate()->findOrFail($id);
            if (($blocked = $this->blockedReason($payment)) !== null) {
                throw new LedgerException($blocked);
            }
            if (($data['lock_version'] ?? null) !== null && ! hash_equals($this->lockVersion($payment), (string) $data['lock_version'])) {
                throw StaleDocument::for("This {$what}");
            }
            $currency = (string) $payment->currency;
            $in = $payment->direction === 'in';
            // What it leaves unallocated as it stands: an edit that leaves more asks for it to be kept (UnallocatedMoney).
            $leftBefore = $refund ? null : Money::of($payment->unallocated(), $currency);

            $settled = DB::table('payment_allocations')->where(['company_id' => $companyId, 'payment_id' => $id])->orderBy('id')
                ->get(['id', 'document_id', 'amount', 'applied_on']);
            // The customer or supplier, the currency and what a refund gives back are the payment's own, whatever was sent.
            // Amounts owed by journal are not part of an edit (blockedReason: un-applied first).
            $data = [...$data, 'contact_id' => (string) $payment->contact_id, 'currency' => $currency, 'items' => []];
            unset($data['provider_txn_id'], $data['deposit_document_id']);
            if ($refund) {
                $data['credit_id'] = $settled->first()?->document_id;
                $data['payment_id'] = $data['credit_id'] === null ? $payment->refunds_payment_id : null;
                $data['allocations'] = [];
                // The refund form shows neither a fee nor a rate: one the request leaves out stays as recorded, never
                // cleared. (A rate is kept only where one is entered: another currency, through an account in it.)
                if (! array_key_exists('fee', $data)) {
                    $data['fee'] = (string) $payment->fee;
                }
                if (! array_key_exists('fx_rate', $data) && ! isset($data['account_amount']) && $payment->account_amount === null
                    && $currency !== $this->current->get()->base_currency) {
                    $data['fx_rate'] = (string) $payment->fx_rate;
                }
            }
            // The provider's id is kept once per method (003): a method that already has this id is refused in words.
            if ($payment->provider_txn_id !== null && ($data['method'] ?? $payment->method) !== $payment->method
                && Payment::query()->where(['method' => $data['method'], 'provider_txn_id' => $payment->provider_txn_id])->where('id', '<>', $id)->exists()) {
                throw ValidationException::withMessages(['method' => ["Another payment by this method already has the provider's number {$payment->provider_txn_id}: keep the method, or reverse the payment and record it again."]]);
            }

            if ($reopen) {
                $this->audit->record($companyId, 'period_reopened', 'company', $companyId,
                    ['books_closed_until' => $closedUntil], ['books_closed_until' => null], "To edit a {$what}: {$reason}", $userId);
                DB::table('companies')->where('id', $companyId)->update(['books_closed_until' => null]);
            }

            // 1. The version before (the database refuses the change without it, 147).
            $before = $this->snapshot($payment);
            $version = (int) DB::table('payment_versions')->where(['company_id' => $companyId, 'payment_id' => $id])->max('version') + 1;
            DB::table('payment_versions')->insert([
                'id' => (string) Str::uuid7(), 'company_id' => $companyId, 'payment_id' => $id, 'version' => $version,
                'journal_entry_id' => $payment->journal_entry_id, 'snapshot' => json_encode($before, JSON_THROW_ON_ERROR),
                'reason' => $reason, 'edited_by' => $userId,
            ]);

            // 2. What it settled is taken off. Every document it settles or is to settle is locked first, in one fixed
            // order (company-scoped: an id of another company finds nothing). Each removal is logged on the day the
            // allocation was applied (139), so it never reads as settled and then not for any day in between.
            $wanted = array_column($data['allocations'] ?? [], $in ? 'invoice_id' : 'bill_id');
            Document::query()->whereIn('id', array_values(array_unique([...$settled->pluck('document_id')->all(), ...$wanted])))
                ->orderBy('id')->lockForUpdate()->get(['id']);
            foreach ($settled as $a) {
                ApplicationDates::removedOn(substr((string) $a->applied_on, 0, 10),
                    fn () => DB::table('payment_allocations')->where(['company_id' => $companyId, 'id' => $a->id])->delete());
            }

            // 3. Checked and worked out as a new one is.
            $recorder = $refund ? $this->refund : ($in ? $this->receive : $this->pay);
            $c = $refund ? $this->refund->compute($in ? 'supplier' : 'customer', $data, $payment) : $recorder->compute($data);
            $this->assertKeepsWhatOthersSay($payment, $c);
            if (! $refund) {
                $this->assertCoversRefunds($payment, $c);
            }
            if (! $in) {
                // Money leaving the company by cheque: a number from the cheque book, used once (its own is its own).
                ChequeNumbers::assertWritable($data, $id);
            }

            // 4. The corrected entry in the place of the old one, under its number. Its accounts are known now: the same
            // question with them (a payment moved onto a reconciled account inside its reconciled days is a warning
            // too), decided together with what was asked before. Not confirmed: NeedsConfirmation, and the transaction
            // undoes all of the above.
            $draft = $recorder->draft($c, $id);
            $old = JournalEntry::query()->with('lines')->findOrFail($payment->journal_entry_id);
            $ack = $this->guard->decide(EditGuard::together($warnings, $this->guard->warnings([$old], [
                'date' => $draft->date->format('Y-m-d'),
                'account_ids' => array_values(array_unique(array_map(fn ($line) => $line->accountId, $draft->lines()))),
            ])), $membership, $acknowledge, $userId, $reason, $label);
            $replacement = $this->posting->replace((string) $payment->journal_entry_id, $draft, $userId, $ack);

            // 5. The payment itself, then what it settles. A document it settled before keeps the day it was applied on.
            DB::table('payments')->where(['company_id' => $companyId, 'id' => $id])
                ->update([...$recorder->row($c), 'journal_entry_id' => $replacement->entry->getKey()]);
            if ($refund) {
                $this->refund->writeAllocations($id, $c);
            } else {
                $recorder->writeAllocations($id, $c, $settled->mapWithKeys(fn (object $a) => [(string) $a->document_id => substr((string) $a->applied_on, 0, 10)])->all());
            }

            // Asked after every refusal above: an edit that leaves more unallocated than the payment did is kept only once
            // confirmed (UnallocatedMoney); unconfirmed, the transaction undoes all of the above.
            if (! $refund) {
                $refunded = Money::of((string) Payment::query()->where(['refunds_payment_id' => $id, 'status' => 'posted'])->sum('amount'), $currency);
                UnallocatedMoney::confirm(UnallocatedMoney::left($c, $refunded), $in ? 'in' : 'out', (string) $c['contact']->name, $acknowledge, $leftBefore);
            }

            // 6. Audit: every changed field, the reason and the three linked entries.
            $changes = AuditLogger::diff($before, $this->snapshot(Payment::query()->findOrFail($id)));
            $this->audit->record($companyId, 'edited_after_posting', 'payment', $id,
                array_map(fn (array $change) => $change['old'], $changes),
                ['changes' => $changes, 'version_saved' => $version, ...$replacement->ids(),
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                $reason, $userId);

            if ($reopen) {
                DB::table('companies')->where('id', $companyId)->update(['books_closed_until' => $closedUntil]);
                $this->audit->record($companyId, 'period_relocked', 'company', $companyId,
                    ['books_closed_until' => null], ['books_closed_until' => $closedUntil], "After editing a {$what}", $userId);
            }
        });

        return Payment::query()->findOrFail($id);
    }

    /**
     * The payment as it stands, for its saved version and for the record of what changed: its fields, the account by
     * code and name, and what it settles by document number.
     *
     * @return array<string, mixed>
     */
    public function snapshot(Payment $payment): array
    {
        $companyId = (string) $payment->company_id;
        $account = DB::table('accounts')->where(['company_id' => $companyId, 'id' => $payment->account_id])->first(['code', 'name']);
        $settles = DB::table('payment_allocations as a')->join('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $companyId, 'a.payment_id' => $payment->getKey(), 'd.company_id' => $companyId])
            ->orderBy('d.issue_date')->orderBy('d.number')->orderBy('d.id')
            ->get(['d.id', 'd.type', 'd.number', 'd.reference', 'a.amount', 'a.applied_on']);

        return [
            'payment_date' => $payment->payment_date->format('Y-m-d'),
            'account_id' => (string) $payment->account_id,
            'account' => $account === null ? null : trim("{$account->code} {$account->name}"),
            'method' => $payment->method,
            // 173: which of the company's methods, by its name (two of one kind tell apart here).
            'method_name' => \App\Domain\Banking\PaymentMethods::name($payment->payment_method_id, $payment->method),
            'reference' => $payment->reference,
            'cheque_number' => $payment->cheque_number,
            'currency' => (string) $payment->currency,
            'fx_rate' => (string) $payment->fx_rate,
            'amount' => (string) $payment->amount,
            'account_amount' => $payment->account_amount === null ? null : (string) $payment->account_amount,
            'fee' => (string) $payment->fee,
            'withholding' => (string) $payment->withholding,
            'withholding_certificate' => $payment->withholding_certificate,
            'allocations' => $settles->map(fn (object $a) => [
                'document_id' => (string) $a->id, 'type' => (string) $a->type, 'document' => (string) ($a->number ?? $a->reference ?? ''),
                'amount' => (string) $a->amount, 'applied_on' => substr((string) $a->applied_on, 0, 10),
            ])->all(),
        ];
    }

    /**
     * A presented post-dated cheque (062) and a confirmed scheduled payment (103) each say what the payment they became
     * was: those fields stay as they say. The database refuses the change too (147); this says it in words.
     *
     * @param array<string, mixed> $c as compute() returned it
     */
    private function assertKeepsWhatOthersSay(Payment $payment, array $c): void
    {
        $where = ['company_id' => $payment->company_id, 'payment_id' => $payment->getKey()];
        $accountId = (string) $c['account']->getKey();

        $cheque = DB::table('post_dated_cheques')->where($where)->first(['cheque_number', 'account_id', 'amount', 'closed_on']);
        if ($cheque !== null && ((string) $cheque->account_id !== $accountId || $c['method'] !== 'cheque' || (string) $cheque->cheque_number !== (string) $c['cheque_number']
            || ! Money::of((string) $cheque->amount, $c['currency'])->equals($c['amount']) || substr((string) $cheque->closed_on, 0, 10) !== $c['date'])) {
            $day = substr((string) $cheque->closed_on, 0, 10);
            throw ValidationException::withMessages(['payment_date' => ["This payment is post-dated cheque {$cheque->cheque_number}, presented on {$day}: its account, cheque number, amount and date stay as the cheque says. Reverse the payment to change them."]]);
        }
        $plan = DB::table('scheduled_payments')->where($where)->first(['account_id', 'closed_on']);
        if ($plan !== null && ((string) $plan->account_id !== $accountId || substr((string) $plan->closed_on, 0, 10) !== $c['date'])) {
            $day = substr((string) $plan->closed_on, 0, 10);
            throw ValidationException::withMessages(['payment_date' => ["This payment confirmed a scheduled payment on {$day}: its account and date stay as confirmed. Reverse the payment to change them."]]);
        }
    }

    /**
     * What the payment leaves unused still covers what was refunded out of it. (In the company's currency only: a
     * foreign payment with a refund is not edited at all.)
     *
     * @param array<string, mixed> $c as compute() returned it
     */
    private function assertCoversRefunds(Payment $payment, array $c): void
    {
        $currency = $c['currency'];
        $refunded = Money::of((string) Payment::query()->where(['refunds_payment_id' => $payment->getKey(), 'status' => 'posted'])->sum('amount'), $currency);
        if ($refunded->isZero()) {
            return;
        }
        $settles = array_reduce($c['allocations'], fn (Money $s, array $a) => $s->plus($a['amount']), Money::zero($currency));
        if ($c['amount']->plus($c['withholding'])->minus($settles)->minus($refunded)->isNegative()) {
            throw ValidationException::withMessages(['amount' => ["{$refunded->toDecimalString()} of this payment was refunded: the amount less what it settles cannot be less than that. Reverse the refund first."]]);
        }
    }

    /** The filed withholding return that covers $date, in the words a posting is refused with; null when none does. */
    private function filedWithholding(string $companyId, string $date): ?string
    {
        $filed = DB::table('tax_returns')->where(['company_id' => $companyId, 'kind' => 'withholding'])
            ->where('period_start', '<=', $date)->where('period_end', '>=', $date)->first(['period_start', 'period_end', 'filed_on']);

        return $filed === null ? null : "The withholding tax return for {$filed->period_start} to {$filed->period_end} was filed on {$filed->filed_on}.";
    }
}
