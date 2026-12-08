<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\PostingService;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\UnapplySettlement;
use App\Domain\Sales\Models\Payment;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Reverses a payment (a bounced cheque, a transfer that came back): its journal entry (and any exchange difference booked
 * when it was applied later) is reversed on the given date,
 * its allocations are removed so the invoices owe again (006 gives the amounts back), what it paid of journals' owed
 * items is un-applied (141), and it is marked reversed. The
 * allocations it had are kept in the audit record.
 */
final class ReversePayment
{
    public function __construct(private readonly PostingService $posting, private readonly AuditLogger $audit, private readonly UnapplySettlement $unapply)
    {
    }

    /** $bounced: a cheque received that bounced on $date; the bank had the deposit, so its statement match stands (029). */
    public function handle(Payment $payment, string $date, string $reason, string $userId, bool $bounced = false): Payment
    {
        return DB::transaction(function () use ($payment, $date, $reason, $userId, $bounced) {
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

            $reversal = $this->posting->reverse($payment->journal_entry_id, new DateTimeImmutable($date), $userId, laterEvent: $bounced);
            // Exchange differences booked when the payment was applied later go with it.
            foreach (DB::table('journal_entries')->where(['source_type' => 'payment_allocation', 'source_id' => $payment->getKey(), 'status' => 'posted'])->pluck('id') as $fxEntry) {
                $this->posting->reverse($fxEntry, new DateTimeImmutable($date), $userId, laterEvent: $bounced);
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
                ['status' => 'reversed', 'reversal_entry' => $reversal->number, 'date' => $date],
                $reason, $userId);

            return Payment::query()->with(['allocations', 'contact:id,name'])->findOrFail($payment->getKey());
        });
    }
}
