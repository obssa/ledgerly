<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\PostingService;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\UnapplySettlement;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Membership;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Reverses a payment (a bounced cheque, a transfer that came back): its journal entry (and any exchange difference booked
 * when it was applied later) is reversed on the given date,
 * its allocations are removed so the invoices owe again (006 gives the amounts back), what it paid of journals' owed
 * items is un-applied (141), and it is marked reversed. The
 * allocations it had are kept in the audit record.
 *
 * What the reversal touches that the person confirms first (150, EditGuard): the entry ticked in a completed bank
 * reconciliation, a statement line matched to it, a reversal dated inside an account's reconciled days. Without
 * `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed; with it the reversal posts,
 * the tick and the match are released on record (PostingService::reverse), and the audit record says what was confirmed.
 * Closed books are not asked about: the reversal is a new entry on the day chosen, and a day in closed books is refused as
 * for any new entry. A cheque that bounced after the day it was received leaves its tick and its match standing (the bank
 * showed the deposit, then the bounce): only the reconciled days of the bounce's own date are asked.
 */
final class ReversePayment
{
    public function __construct(private readonly PostingService $posting, private readonly AuditLogger $audit, private readonly UnapplySettlement $unapply,
        private readonly EditGuard $guard)
    {
    }

    /**
     * $bounced: a cheque received that bounced on $date; the bank had the deposit, so its statement match stands (029).
     *
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (the request's `acknowledge`)
     *
     * @throws \App\Domain\Ledger\Exceptions\NeedsConfirmation a warning applies that $acknowledge does not name: nothing is changed
     */
    public function handle(Payment $payment, string $date, string $reason, string $userId, bool $bounced = false, ?Membership $membership = null, array $acknowledge = []): Payment
    {
        return DB::transaction(function () use ($payment, $date, $reason, $userId, $bounced, $membership, $acknowledge) {
            $payment = Payment::query()->with('allocations.document:id,number')->lockForUpdate()->findOrFail($payment->getKey());
            if ($payment->status !== 'posted') {
                throw new LedgerException('This payment is already reversed.');
            }
            if (Payment::query()->where(['refunds_payment_id' => $payment->getKey(), 'status' => 'posted'])->exists()) {
                throw new LedgerException('Part of this payment was refunded: reverse the refund first.');
            }
            // A payment banked on a deposit left undeposited funds with it (131): the deposit lets it go first.
            $deposit = DB::table('bank_deposit_lines as l')->join('bank_deposits as d', 'd.id', '=', 'l.deposit_id')
                ->where(['l.payment_id' => $payment->getKey(), 'd.status' => 'posted'])->value('d.number');
            if ($deposit !== null) {
                throw new LedgerException("This payment is on bank deposit {$deposit}: take it off the deposit (edit or void the deposit) first.");
            }

            // Every refusal is behind us: now what the reversal touches, confirmed or asked (150), of the payment's entry and
            // the exchange differences booked when it was applied later, which go with it. Each is reversed on $date.
            $fxEntries = DB::table('journal_entries')->where(['company_id' => $payment->company_id, 'source_type' => 'payment_allocation', 'source_id' => $payment->getKey(), 'status' => 'posted'])
                ->orderBy('id')->pluck('id')->map(fn ($id) => (string) $id)->all();
            $entries = JournalEntry::query()->with('lines')->whereIn('id', [(string) $payment->journal_entry_id, ...$fxEntries])->get();
            $what = ($payment->kind === 'refund' ? 'reverse this refund' : ($bounced ? 'record this cheque as bounced' : 'reverse this payment'));
            $ack = $this->guard->confirm($entries, $membership, $acknowledge, $userId, $reason,
                ['reversed_on' => $date, 'later_event' => $bounced], $what, [Acknowledged::CLOSED_PERIOD]);

            $reversal = $this->posting->reverse($payment->journal_entry_id, new DateTimeImmutable($date), $userId, laterEvent: $bounced, ack: $ack);
            foreach ($fxEntries as $fxEntry) {
                $this->posting->reverse($fxEntry, new DateTimeImmutable($date), $userId, laterEvent: $bounced, ack: $ack);
            }
            // What it paid of journals' owed items (141) is un-applied with it, on the reversal's date (never before the
            // day it was applied); the database refuses a reversed payment that still pays one.
            $items = DB::table('open_item_applications')->where(['company_id' => $payment->company_id, 'payment_id' => $payment->getKey()])->whereNull('reversed_at')
                ->orderBy('id')->get(['id', 'applied_on']);
            foreach ($items as $item) {
                $this->unapply->handle('item_application', (string) $item->id, ApplicationDates::latest($date, (string) $item->applied_on), $userId, withPayment: true);
            }
            $released = $payment->allocations->map(fn ($a) => ['invoice' => $a->document?->number, 'amount' => (string) $a->amount])->all();
            // 139: logged as removed on the reversal's date.
            ApplicationDates::removedOn($date, fn () => DB::table('payment_allocations')->where('payment_id', $payment->getKey())->delete());
            DB::table('payments')->where('id', $payment->getKey())->update(['status' => 'reversed', ...($bounced ? ['bounced_on' => $date] : [])]);

            $this->audit->record($payment->company_id, $bounced ? 'cheque_bounced' : 'payment_reversed', 'payment', $payment->getKey(),
                ['status' => 'posted', 'allocations' => $released],
                ['status' => 'reversed', 'reversal_entry' => $reversal->number, 'date' => $date,
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                $reason, $userId);

            return Payment::query()->with(['allocations', 'contact:id,name'])->findOrFail($payment->getKey());
        });
    }
}
