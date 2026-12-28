<?php

declare(strict_types=1);

namespace App\Domain\Purchases\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Receivables\ApplicationDates;
use App\Domain\Receivables\UnapplySettlement;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Voids a posted supplier credit entered by mistake (124). A supplier credit is applied to its bill the moment it is
 * posted, so it is never "unpaid" the way a bill must be to be voided: its applications are reversed first, each by a
 * row appended to credit_application_reversals, the application itself unchanged (the bills
 * owe that much again, the credit holds its whole amount), then the credit is voided like a bill: its entry reversed
 * through PostingService, goods sent back brought in again, the number kept (InvoiceWorkflow::void). All in one
 * transaction; the database refuses a reversed application whose credit is not void by the end of it. An exchange
 * difference an application booked (169) is reversed with it.
 *
 * A refund the supplier paid out of the credit is money that moved: it is reversed on its own page first.
 */
final class VoidSupplierCredit
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly InvoiceWorkflow $workflow,
        private readonly AuditLogger $audit,
        private readonly UnapplySettlement $unapply,
    ) {
    }

    /** Why this posted supplier credit cannot be voided, in words for the screen; null when it can. */
    public function blockedReason(Document $credit): ?string
    {
        if ($credit->type !== 'vendor_credit' || ! $credit->isPosted()) {
            return null;
        }
        if (DB::table('payment_allocations')->where(['company_id' => $credit->company_id, 'document_id' => $credit->getKey()])->exists()) {
            return "The supplier refunded part of {$credit->number}: reverse that refund first, then void the supplier credit.";
        }
        // 141: applied to an amount owed by journal, it is un-applied there first.
        if (($applied = \App\Domain\Receivables\Applications::journalBlock($credit)) !== null) {
            return $applied;
        }

        return null;
    }

    /** @param  list<string>  $acknowledge  the kinds of warning the person confirmed (InvoiceWorkflow::void asks; unconfirmed, nothing here is kept) */
    public function handle(Document $credit, string $reason, string $userId, Membership $membership, array $acknowledge = []): Document
    {
        return DB::transaction(function () use ($credit, $reason, $userId, $membership, $acknowledge) {
            $credit = Document::query()->where('type', 'vendor_credit')->lockForUpdate()->findOrFail($credit->getKey());
            if (($blocked = $this->blockedReason($credit)) !== null) {
                throw new LedgerException($blocked);
            }

            if ($credit->isPosted()) {
                // The applications still standing (none reversed yet): each gets a reversal of its own (124).
                $applications = DB::table('credit_applications as ca')->join('documents as d', 'd.id', '=', 'ca.invoice_id')
                    ->leftJoin('credit_application_reversals as r', 'r.application_id', '=', 'ca.id')
                    ->where(['ca.company_id' => $credit->company_id, 'ca.credit_note_id' => $credit->getKey()])->whereNull('r.id')
                    ->orderBy('ca.created_at')->orderBy('ca.id')
                    ->get(['ca.id', 'ca.amount', 'ca.fx_entry_id', 'd.id as bill_id', 'd.number as bill_number']);
                // 139: logged as removed on the day the void is dated.
                $on = $this->workflow->voidDate($credit, $this->current->get())->format('Y-m-d');
                ApplicationDates::removedOn($on, function () use ($applications, $credit, $reason, $userId, $on) {
                    foreach ($applications as $a) {
                        $fx = $this->unapply->reverseDifference($a->fx_entry_id === null ? null : (string) $a->fx_entry_id, $on, $userId);
                        DB::table('credit_application_reversals')->insert([
                            'id' => (string) Str::uuid7(), 'company_id' => $credit->company_id, 'application_id' => $a->id, 'reversed_by' => $userId,
                            'fx_reversal_entry_id' => $fx?->getKey(),
                        ]);
                        $this->audit->record($this->current->id(), 'credit_unapplied', 'vendor_credit', $credit->getKey(), null,
                            ['bill' => $a->bill_number, 'amount' => (string) $a->amount, ...($fx === null ? [] : ['exchange_difference_entry' => $fx->number])],
                            $reason, $userId);   // named in after: the bill's history finds it
                    }
                });
            }

            return $this->workflow->void($credit, $reason, $userId, $membership, $acknowledge);
        });
    }
}
