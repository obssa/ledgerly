<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Inventory\DocumentStock;
use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Support\StateMachine;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * The invoice status changes that are not a posting of their own: submit for approval, reject, void.
 * Each one locks the document, asks the state machine, makes the change and writes an audit record
 * (from, to, who, why) in the request's transaction. Posting is ApproveInvoice; edits are EditPostedInvoice.
 */
final class InvoiceWorkflow
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly StateMachine $states,
        private readonly PostingService $posting,
        private readonly AuditLogger $audit,
        private readonly EditGuard $guard,
    ) {
    }

    public function submitForApproval(Document $invoice, string $userId): Document
    {
        return $this->move($invoice, 'awaiting_approval', 'submitted_for_approval', null, $userId);
    }

    public function reject(Document $invoice, string $reason, string $userId): Document
    {
        return $this->move($invoice, 'draft', 'approval_rejected', $reason, $userId);
    }

    /**
     * Void: draft -> void (nothing was posted), or posted -> void with a reversing entry on the invoice date.
     * A part-paid or paid invoice cannot be voided (remove the payment first), nor one cleared by the tax
     * authority (issue a credit note). In a closed period only an admin can void.
     *
     * What the void touches that the person confirms first (150, EditGuard): the entry ticked in a completed bank
     * reconciliation, a statement line matched to it, a reversal that lands in an account's reconciled days, closed
     * books. Without `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed; with
     * it the reversal posts, the tick and the match are released on record (PostingService::reverse), and the void's
     * audit record says what was confirmed. A void in a closed period is still dated the first open day.
     *
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (the request's `acknowledge`)
     */
    public function void(Document $invoice, string $reason, string $userId, Membership $membership, array $acknowledge = []): Document
    {
        $company = $this->current->get();
        \App\Domain\Compliance\Jobs\SubmitEInvoice::holdFor($invoice);

        return DB::transaction(function () use ($invoice, $reason, $userId, $membership, $company, $acknowledge) {
            $invoice = Document::query()->lockForUpdate()->findOrFail($invoice->getKey());
            // A journal's open item applied to it (141) keeps it part paid, which the state machine refuses in general
            // terms: said here in words, with the journal to un-apply.
            if (($applied = \App\Domain\Receivables\Applications::journalBlock($invoice)) !== null) {
                throw new LedgerException($applied);
            }
            $this->states->assert('invoice', $invoice->status, 'void', $invoice->label());
            // 168: one brought in from the old books stands once the opening balances are locked (the database refuses it too).
            if ($invoice->opening && ($until = \App\Domain\Ledger\OpeningLock::until((string) $invoice->company_id)) !== null) {
                $credit = $invoice->type === 'bill' ? 'a supplier credit' : 'a credit note';
                throw new LedgerException("{$invoice->number} came from the old books, and the opening balances are locked as at "
                    . (new DateTimeImmutable($until))->format('d/m/Y') . ": it is never voided. Issue {$credit} for what was wrong.");
            }
            // The database refuses it too (050); said here in words.
            if (DB::table('invoice_retentions')->where('document_id', $invoice->getKey())->whereNull('released_on')->exists()) {
                throw new LedgerException("{$invoice->number} holds retention: release it before voiding the invoice.");
            }
            if (DB::table('invoice_write_offs')->where('document_id', $invoice->getKey())->whereNull('reversed_on')->exists()) {   // 078
                throw new LedgerException("{$invoice->number} has a bad debt written off: reverse the write-off before voiding the invoice.");
            }

            $reversalId = null;
            $ack = null;
            if ($invoice->status === 'posted') {
                $closedUntil = $company->books_closed_until?->format('Y-m-d');
                $inClosedPeriod = $closedUntil !== null && $invoice->issue_date->format('Y-m-d') <= $closedUntil;
                if ($inClosedPeriod && ! $membership->can('periods.reopen')) {
                    throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can void {$invoice->number}.");
                }
                if ($invoice->einvoiceSubmissions()->where('status', 'cleared')->exists()) {
                    throw new LedgerException("{$invoice->number} is registered with the tax authority; issue a credit note instead.");
                }

                $date = $this->voidDate($invoice, $company);
                // Every refusal is behind us: now what the void touches, confirmed or asked (150). The reversal is the one
                // entry written, on $date, so the reconciled days are asked of that day.
                $entry = JournalEntry::query()->with('lines')->find($invoice->journal_entry_id);
                $warnings = $entry === null ? [] : $this->guard->warnings([$entry], ['reversed_on' => $date->format('Y-m-d')]);
                if ($inClosedPeriod) {
                    $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
                }
                $ack = $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, "void {$invoice->number}");
                $reversalId = $this->posting->reverse($invoice->journal_entry_id, $date, $userId, false, $ack)->getKey();
                app(DocumentStock::class)->onVoid($invoice, $company, $date, $userId);   // goods back, or out again (025)
            }

            $from = $invoice->status;
            $invoice->status = 'void';
            $invoice->save();

            $this->audit->record($company->getKey(), 'voided', $invoice->type, $invoice->getKey(),
                ['status' => $from], ['status' => 'void', 'reversal_entry_id' => $reversalId,
                    ...($ack !== null && $ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], $reason, $userId);

            return $invoice->refresh();
        });
    }

    /**
     * The date a posted document's void is dated: its own date, or in a closed period the first open day, so the closed
     * period's figures stay as reported.
     */
    public function voidDate(Document $invoice, \App\Domain\Tenancy\Models\Company $company): DateTimeImmutable
    {
        $closedUntil = $company->books_closed_until?->format('Y-m-d');

        return $closedUntil !== null && $invoice->issue_date->format('Y-m-d') <= $closedUntil
            ? (new DateTimeImmutable($closedUntil))->modify('+1 day')
            : DateTimeImmutable::createFromInterface($invoice->issue_date);
    }

    private function move(Document $invoice, string $to, string $action, ?string $reason, string $userId): Document
    {
        return DB::transaction(function () use ($invoice, $to, $action, $reason, $userId) {
            $invoice = Document::query()->lockForUpdate()->findOrFail($invoice->getKey());
            $this->states->assert('invoice', $invoice->status, $to, $invoice->label());

            $from = $invoice->status;
            $invoice->status = $to;
            $invoice->save();

            $this->audit->record($this->current->id(), $action, $invoice->type, $invoice->getKey(),
                ['status' => $from], ['status' => $to], $reason, $userId);

            return $invoice->refresh();
        });
    }
}
