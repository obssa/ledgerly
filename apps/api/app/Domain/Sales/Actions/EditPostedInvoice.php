<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Compliance\Jobs\SubmitEInvoice;
use App\Domain\Compliance\Models\EInvoiceSubmission;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Edits a posted invoice, credit note, bill or expense in place, without losing anything (142):
 *
 *   1. the document as it stands is saved to document_versions (version 1, 2, 3 ...)
 *   2. its journal entry is kept, marked replaced, and cancelled on its own date by an entry kept with it; neither
 *      shows in any list, ledger, statement or report, and nothing shows as a reversal
 *   3. the corrected document's entry stands in its place, under the same entry number
 *   4. an audit record stores who, when, why, every changed field and the three entry ids
 *
 * All in one transaction. While the fiscal year is open, anyone with `transactions.edit` may edit.
 * In a closed period only a role with `periods.reopen` (admin) may, and the reopen and re-lock are
 * themselves audited. The database refuses an edit that skips step 1 (005_history.sql), an edit of a
 * document that has payments, and an edit of a document cleared by the tax authority.
 *
 * An expense (021) was paid on the spot: its entry is the money leaving the bank, cash or wallet account. Everything on
 * it may change (supplier, date, account paid from, how it was paid, receipt number, currency and rate, lines, notes);
 * only its number stays. Nothing is ever due on it, so there is no payment to keep whole; it carries no stock items.
 *
 * What the edit touches that the person confirms first (150, EditGuard): an entry ticked in a completed bank
 * reconciliation or dated in an account's reconciled days, a bank statement line matched to it, and closed books.
 * None of these refuses the edit any more. Without the confirmation the answer is NeedsConfirmation (409) with the
 * warnings and nothing is changed; with `acknowledge` naming each kind the edit goes ahead, the acknowledgement is on
 * record (edit_overrides, and `acknowledged` in the edit's audit record), and the reconciliation's tick and the
 * statement match follow the entry or are released (PostingService::replace). Closed books stay an owner's or
 * admin's to open, confirmed or not.
 */
final class EditPostedInvoice
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly SaveInvoiceDraft $calculator,
        private readonly ApproveInvoice $approver,
        private readonly PostingService $posting,
        private readonly AuditLogger $audit,
        private readonly EditGuard $guard,
    ) {
    }

    /**
     * Why this posted document cannot be corrected in place, in words for the screen; null when it can. The same
     * checks guard handle(), so what the screen offers and what the API allows never disagree. Only true refusals:
     * a reconciliation, a matched statement line and closed books are warnings the person confirms (EditGuard).
     */
    public function blockedReason(Document $invoice): ?string
    {
        $credit = $invoice->type === 'bill' ? 'a supplier credit' : 'a credit note';
        if (! in_array($invoice->type, ['invoice', 'credit_note', 'bill', 'expense', 'sales_receipt'], true) || ! $invoice->isPosted()) {
            return "Only posted invoices, credit notes, bills, expenses and cash sales are edited this way ({$invoice->number} is {$invoice->status}).";
        }
        if ($invoice->opening) {
            // 168: once the opening balances are locked it is never voided either; a credit corrects it.
            return \App\Domain\Ledger\OpeningLock::until((string) $invoice->company_id) !== null
                ? "{$invoice->number} came from the old books and the opening balances are locked: issue {$credit} for what was wrong."
                : "{$invoice->number} was brought in from the old books: void it and enter it again with the right amount.";
        }
        // Goods that moved on the document itself go back and move again with the edit (below). Goods that moved on a
        // delivery note or a goods received note are that note's: the document is matched to it line by line.
        if (DB::table('bill_receipt_matches')->where(['company_id' => $invoice->company_id, 'bill_id' => $invoice->getKey()])->exists()
            || DB::table('invoice_delivery_matches')->where(['company_id' => $invoice->company_id, 'invoice_id' => $invoice->getKey()])->exists()) {
            $note = $invoice->type === 'bill' ? 'goods received note' : 'delivery note';

            return "{$invoice->number} is matched to a {$note}: issue {$credit} for what was wrong, or void the {$note} and it first.";
        }
        // 141: a journal's open item applied to it is un-applied first; named here, before the general "has a payment".
        if (($applied = \App\Domain\Receivables\Applications::journalBlock($invoice)) !== null) {
            return $applied;
        }
        // A cash sale credited: what it sold was partly returned or corrected on the credit note, which names the sale as it
        // stood. Changed under it, the sale could end up below what was credited, or the goods returned more than sold.
        if ($invoice->type === 'sales_receipt') {
            $credits = Document::query()->where(['type' => 'credit_note', 'original_document_id' => $invoice->getKey()])
                ->whereIn('status', ['posted', 'part_paid', 'paid'])->orderBy('number')->pluck('number')->all();
            if ($credits !== []) {
                $named = implode(', ', $credits);

                return count($credits) === 1
                    ? "Credit note {$named} was issued against {$invoice->number}: void the credit note first, or correct the sale with another credit note."
                    : "Credit notes {$named} were issued against {$invoice->number}: void them first, or correct the sale with another credit note.";
            }
        }
        // An expense or a cash sale was paid on the spot: the database called one paid once it had been saved again (006,
        // before 149 and 155), and nothing was ever allocated to it, so its paid state is no payment in the way.
        if (! self::paidOnTheSpot($invoice) && $invoice->status !== 'posted') {
            // A credit note has no payment against it: its credit was used on an invoice, or paid back to the customer.
            return $invoice->type === 'credit_note'
                ? "{$invoice->number} has credit applied to an invoice or paid back: un-apply it (or reverse the refund) first, then edit it."
                : "{$invoice->number} has a payment against it: issue {$credit} for the difference, or remove the payment first and then edit it.";
        }
        // Tax-authority rule: a registered e-invoice is corrected with a credit note and a new invoice.
        if (EInvoiceSubmission::query()->where('document_id', $invoice->getKey())->where('status', 'cleared')->exists()) {
            return $invoice->type === 'sales_receipt'
                ? "{$invoice->number} is registered with the tax authority: correct it with a credit note (Issue a credit note), and record the sale again if it changed."
                : "{$invoice->number} is registered with the tax authority; issue a credit note and a new invoice instead.";
        }
        if (EInvoiceSubmission::query()->where('document_id', $invoice->getKey())->where('status', 'submitted')->exists()) {
            return "{$invoice->number} is being registered with the tax authority right now; try again when it has an answer.";
        }
        if (DB::table('invoice_retentions')->where('document_id', $invoice->getKey())->whereNull('released_on')->exists()) {
            return "{$invoice->number} holds retention: release it before editing the invoice.";
        }
        if (DB::table('invoice_write_offs')->where('document_id', $invoice->getKey())->whereNull('reversed_on')->exists()) {
            return "{$invoice->number} has a bad debt written off: reverse the write-off before editing the invoice.";
        }

        return null;
    }

    /**
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (the request's `acknowledge`)
     *
     * @throws \App\Domain\Ledger\Exceptions\NeedsConfirmation a warning applies that $acknowledge does not name: nothing is changed
     */
    public function handle(Document $invoice, array $data, string $reason, string $userId, Membership $membership, array $acknowledge = []): Document
    {
        if (($blocked = $this->blockedReason($invoice)) !== null) {
            throw new LedgerException($blocked);
        }
        if (mb_strlen(trim($reason)) < 3) {
            throw new LedgerException('A reason is required to edit a posted document.');
        }
        \App\Domain\Compliance\Jobs\SubmitEInvoice::holdFor($invoice);

        // Another number typed on the edit form (1 Jan 2027): the document takes it first, inside the edit's transaction
        // below, on the terms of a renumber (RenumberDocument: each number once, the version as it stood saved, its own
        // audit record), with this edit's reason. Left as it is, or not sent, the number stays.
        $typed = isset($data['number']) ? trim((string) $data['number']) : '';
        $number = $typed !== '' && $typed !== (string) $invoice->number ? $typed : null;

        // Tax withheld typed as a line below zero on withholding payable, as when it was first saved.
        $data = \App\Domain\Tax\DocumentWithholding::fromLines((string) $invoice->type, $data, $invoice);

        $company = $this->current->get();
        // A credit note stays the credit note of its invoice: the rules it was drafted under hold when it is edited.
        $original = null;
        if ($invoice->type === 'credit_note') {
            $original = Document::query()->findOrFail($invoice->original_document_id);
            $data = $this->creditNoteData($invoice, $original, $data);
        }
        // A posted credit note keeps its invoice's salesperson; an invoice's or a cash sale's may change to another active member.
        $data['salesperson_id'] = in_array($invoice->type, ['invoice', 'sales_receipt'], true) ? $this->calculator->salesperson($data, $invoice) : $invoice->salesperson_id;
        \App\Domain\Tax\ReverseCharge::assertLines((string) $invoice->type, $data['lines'] ?? []);   // 164
        \App\Domain\Tax\VatRegistration::assertSale($company, (string) $invoice->type, $data, $invoice->issue_date?->format('Y-m-d'));
        \App\Domain\Sales\LineSigns::assertStockQuantities((string) $invoice->type, $data['lines'] ?? []);
        $calc = $this->calculator->calculate($data);
        \App\Domain\Sales\LineSigns::assertTotal((string) $invoice->type, $calc['totals']['total']);
        if (in_array($invoice->type, ['bill', 'expense'], true)) {
            // As when the bill (or expense, step 10) was first saved: a line with a stock item is inventory, whatever account was chosen.
            // Without this an edited bill charged the goods to that account and brought them into stock at no value.
            $calc['lines'] = $this->calculator->stockLinesToInventory($calc['lines']);
        }
        if ($original !== null) {
            // The credits of one invoice never add up to more than it: said in words here, before the database refuses it (017).
            $this->calculator->assertCreditable($original, $calc['totals']['total'], $invoice);
        }
        $calc['lock_version'] = $data['lock_version'] ?? null;
        $calc['number'] = $number;
        // 172: an expense's or a cash sale's tax withheld goes with the edit (kept when not sent), checked against the new total.
        // 179: line by line; the lines not sent are kept as they are.
        // 180: a bill's and an invoice's too; a credit note's is worked out again from its invoice.
        $withheld = \App\Domain\Tax\DocumentWithholding::resolve((string) $invoice->type, $data, $invoice, (string) $calc['totals']['total'],
            (string) ($calc['header']['contact_id'] ?? $invoice->contact_id), $original);
        $calc['withholding'] = $withheld['fields'];
        $calc['withholding_lines'] = $withheld['lines'];

        // Closed period: admin only, and only once it is confirmed.
        $closedUntil = $company->books_closed_until?->format('Y-m-d');
        $earliest = min($invoice->issue_date->format('Y-m-d'), $calc['header']['issue_date']);
        $reopen = $closedUntil !== null && $earliest <= $closedUntil;

        // What the edit touches that the person confirms first (150): asked here, after every refusal above and before
        // anything is written, of the entry as it stands and the date it would be given. Closed books refuse anyone but
        // an owner or admin; a warning not yet confirmed answers NeedsConfirmation. Asked once more inside, when the
        // accounts of the corrected entry are known.
        $what = "edit {$invoice->number}";
        $standing = $invoice->journal_entry_id === null ? null : JournalEntry::query()->with('lines')->find($invoice->journal_entry_id);
        $warnings = $standing === null ? [] : $this->guard->warnings([$standing], ['date' => $calc['header']['issue_date']]);
        if ($reopen) {
            $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
        }
        $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, $what);
        if ($reopen && ! $membership->can('periods.reopen')) {
            throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can edit {$invoice->number}.");
        }

        $edited = DB::transaction(function () use ($invoice, $calc, $reason, $userId, $company, $reopen, $closedUntil, $membership, $acknowledge, $warnings, $what) {
            $invoice = Document::query()->with(['lines', 'withholdings'])->lockForUpdate()->findOrFail($invoice->getKey());
            $invoice->assertVersion(isset($calc['lock_version']) ? (int) $calc['lock_version'] : null);
            if ($calc['number'] !== null) {
                // The number first, as a change of its own (the database takes a renumber only when nothing else moves
                // with it, 117 and 177); the document is then read again, under its new number and version.
                app(RenumberDocument::class)->handle($invoice, $calc['number'], $reason, (int) $invoice->lock_version, $userId, $membership, ours: true);
                $invoice = Document::query()->with(['lines', 'withholdings'])->lockForUpdate()->findOrFail($invoice->getKey());
            }
            // Retention held is not part of what was paid: the invoice is edited once it is released (050).
            if (DB::table('invoice_retentions')->where('document_id', $invoice->getKey())->whereNull('released_on')->exists()) {
                throw new \App\Domain\Ledger\Exceptions\LedgerException("{$invoice->number} holds retention: release it before editing the invoice.");
            }
            // A bad debt written off is not what the invoice says any more: reverse the write-off first (078).
            if (DB::table('invoice_write_offs')->where('document_id', $invoice->getKey())->whereNull('reversed_on')->exists()) {
                throw new \App\Domain\Ledger\Exceptions\LedgerException("{$invoice->number} has a bad debt written off: reverse the write-off before editing the invoice.");
            }
            // An expense or a cash sale was paid on the spot (021, 070): nothing is due on it before or after, and no payment
            // is allocated to it.
            $onTheSpot = self::paidOnTheSpot($invoice);
            // 180: what was due to begin with is the total less the tax withheld on it.
            $paid = $onTheSpot ? Money::zero($invoice->currency)
                : Money::of(\App\Domain\Tax\DocumentWithholding::due((string) $invoice->type, (string) $invoice->total, (string) $invoice->withholding), $invoice->currency)
                    ->minus(Money::of($invoice->amount_due, $invoice->currency));
            if (! $paid->isZero() && $calc['header']['currency'] !== $invoice->currency) {
                throw new LedgerException("{$invoice->number} is partly paid; its currency cannot change.");
            }
            $paid = Money::of($paid->amount, $calc['header']['currency']);
            $newTotal = Money::of($calc['totals']['total'], $calc['header']['currency']);
            // 180: what is due of the new total: less the tax withheld as edited.
            $newDue = Money::of(\App\Domain\Tax\DocumentWithholding::due((string) $invoice->type, (string) $calc['totals']['total'],
                (string) ($calc['withholding']['withholding'] ?? $invoice->withholding)), $calc['header']['currency']);
            if ($newDue->minus($paid)->isNegative()) {
                throw new LedgerException("The new total is less than the {$paid} already paid; refund or reallocate the payment first.");
            }

            if ($reopen) {
                $this->audit->record($company->getKey(), 'period_reopened', 'company', $company->getKey(),
                    ['books_closed_until' => $closedUntil], ['books_closed_until' => null], "To edit {$invoice->number}: {$reason}", $userId);
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => null]);
            }

            // 1. Save the current version (the database requires this before any change).
            $version = (int) DocumentVersion::query()->where('document_id', $invoice->getKey())->max('version') + 1;
            $before = $this->summary($invoice->toArray());
            DocumentVersion::query()->create([
                'document_id' => $invoice->getKey(),
                'version' => $version,
                'journal_entry_id' => $invoice->journal_entry_id,
                'snapshot' => $invoice->toArray(), // header, lines and withholding lines exactly as they were
                'reason' => $reason,
                'edited_by' => $userId,
            ]);

            // 2. The original entry is replaced below, once the corrected one is built: cancelled on its own date.
            $oldEntryId = $invoice->journal_entry_id;
            // Its goods go back as they left (or leave as they came), then move again for the lines as edited (025).
            $stock = app(\App\Domain\Inventory\DocumentStock::class);
            $stock->onVoid($invoice, $company, DateTimeImmutable::createFromInterface($invoice->issue_date), $userId, editing: true);

            // 3. Apply the corrected lines and put the corrected entry in the place of the original.
            SaveInvoiceDraft::writeLines($invoice, $calc['lines']);
            \App\Domain\Tax\DocumentWithholding::write($invoice, $calc['withholding_lines']);   // 179: with the other lines, the version saved
            $invoice->fill($calc['header']);
            $invoice->forceFill($calc['withholding']);   // before the entry is built: it posts what was withheld
            if ($invoice->type === 'bill') {
                app(\App\Domain\Purchases\DuplicateBills::class)->assertUsable((string) $invoice->contact_id, $invoice->reference, $invoice->getKey(), $invoice->claimed_by === null);
            }
            $invoice->setRelation('lines', $invoice->lines()->get());
            $draft = $this->approver->journalDraftFor($invoice);
            $stock->onPosting($invoice, $draft, $company, $userId);
            // The corrected entry is known now: the same question with its accounts (an expense moved onto a reconciled
            // account inside its reconciled days is a warning too), decided together with what was asked before the
            // books were opened. Not confirmed: NeedsConfirmation, and the request's transaction undoes all of the above.
            $old = JournalEntry::query()->with('lines')->findOrFail($oldEntryId);
            $ack = $this->guard->decide(EditGuard::together($warnings, $this->guard->warnings([$old], [
                'date' => $draft->date->format('Y-m-d'),
                'account_ids' => array_values(array_unique(array_map(fn ($line) => $line->accountId, $draft->lines()))),
            ])), $membership, $acknowledge, $userId, $reason, $what);
            $replacement = $this->posting->replace((string) $oldEntryId, $draft, $userId, $ack);
            $corrected = $replacement->entry;

            $invoice->forceFill($calc['totals']);
            $invoice->amount_due = $onTheSpot ? '0.00' : $newDue->minus($paid)->toDecimalString();
            $invoice->journal_entry_id = $corrected->getKey();
            $invoice->save();

            // 4. Audit: every changed field, the reason and the three linked entries.
            $changes = AuditLogger::diff($before, $this->summary($invoice->fresh(['lines', 'withholdings'])->toArray()));
            $this->audit->record($company->getKey(), 'edited_after_posting', $invoice->type, $invoice->getKey(),
                array_map(fn (array $c) => $c['old'], $changes),
                [
                    'changes' => $changes,
                    'version_saved' => $version,
                    // The three entries of the edit (142); the first three names are the ones older records carry.
                    'original_entry_id' => $oldEntryId,
                    'reversal_entry_id' => $replacement->mirrorEntryId,
                    'corrected_entry_id' => $corrected->getKey(),
                    ...$replacement->ids(),
                    // 150: what the person was warned of and confirmed, when there was something.
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : []),
                ],
                $reason, $userId);

            // A submission not yet cleared (queued, failed or rejected) is re-sent with the corrected data.
            $pending = EInvoiceSubmission::query()->where('document_id', $invoice->getKey())->first();
            if ($pending && $pending->status !== 'cleared') {
                $pending->forceFill(['status' => 'queued', 'last_error' => null])->save(); // failed or rejected -> queued
                SubmitEInvoice::dispatch($company->getKey(), $pending->getKey())->afterCommit();
            }

            if ($reopen) {
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => $closedUntil]);
                $this->audit->record($company->getKey(), 'period_relocked', 'company', $company->getKey(),
                    ['books_closed_until' => null], ['books_closed_until' => $closedUntil], "After editing {$invoice->number}", $userId);
            }

            return $invoice;
        });

        return $edited->fresh(['lines', 'einvoiceSubmissions']);
    }

    /**
     * What an edit of a posted credit note may say, as when it was drafted (CreditNoteController, SaveInvoiceDraft): a
     * reason, printed on it; a date on or after its invoice's; lines with a quantity and a price above zero. Its
     * customer, currency, rate, warehouse and tax mode are the ones it was posted with (its invoice's), whatever was
     * sent, and it carries no discount or deposit. Whether the goods came back (restock) is not part of an edit: it
     * stays as posted. Its type and the invoice it corrects are never written by an edit.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function creditNoteData(Document $creditNote, Document $original, array $data): array
    {
        $problems = [];
        if (mb_strlen(trim((string) ($data['notes'] ?? ''))) < 3) {
            $problems['notes'] = ['Say why: the reason is printed on the credit note.'];
        }
        if ((string) ($data['issue_date'] ?? '') < $original->issue_date->format('Y-m-d')) {
            $problems['issue_date'] = ["A credit note is dated on or after {$original->label()}, the document it corrects."];
        }
        foreach (array_values($data['lines'] ?? []) as $i => $line) {
            if (bccomp((string) ($line['quantity'] ?? '0'), '0', 2) <= 0) {
                $problems["lines.{$i}.quantity"] = ['A credit note line has a quantity above zero.'];
            }
            if (bccomp((string) ($line['unit_price'] ?? '0'), '0', 2) <= 0) {
                $problems["lines.{$i}.unit_price"] = ['A credit note line has a price above zero.'];
            }
        }
        if ($problems !== []) {
            throw ValidationException::withMessages($problems);
        }
        unset($data['discount_type'], $data['discount_value'], $data['deposit_amount'], $data['deposit_account_id'], $data['payment_terms_id'], $data['due_date']);

        return [
            ...$data,
            'contact_id' => $creditNote->contact_id,
            'currency' => $creditNote->currency,
            'fx_rate' => (string) $creditNote->fx_rate,
            'warehouse_id' => $creditNote->warehouse_id,
            'tax_mode' => $creditNote->tax_mode,
            'prices_include_tax' => (bool) $creditNote->prices_include_tax,
        ];
    }

    /** Paid when it was made (an expense, a cash sale): nothing is ever due on it, and no payment is allocated to it. */
    private static function paidOnTheSpot(Document $document): bool
    {
        return in_array($document->type, ['expense', 'sales_receipt'], true);
    }

    /** The fields compared before and after an edit, lines included. */
    private function summary(array $doc): array
    {
        $fields = ['contact_id', 'number', 'reference', 'issue_date', 'due_date', 'currency', 'fx_rate', 'notes', 'salesperson_id', 'subtotal', 'tax_total', 'total', 'amount_due',
            'withholding', 'withholding_certificate'];
        $out = array_intersect_key($doc, array_flip($fields));
        $out['lines'] = array_map(
            fn (array $l) => array_intersect_key($l, array_flip(['line_no', 'description', 'quantity', 'unit_price', 'discount_rate', 'tax_rate_id', 'account_id', 'line_subtotal', 'line_tax'])),
            $doc['lines'] ?? [],
        );
        // 179: what was withheld, line by line, when it has any.
        if (($doc['withholdings'] ?? []) !== []) {
            $out['withholdings'] = array_map(
                fn (array $l) => array_intersect_key($l, array_flip(['line_no', 'tax_rate_id', 'name', 'rate', 'base', 'amount'])),
                $doc['withholdings'],
            );
        }
        // An expense or a cash sale: the account it was paid from or received into, by its code and name, and how.
        if (in_array($doc['type'] ?? null, ['expense', 'sales_receipt'], true)) {
            $account = \App\Domain\Ledger\Models\Account::query()->find($doc['paid_from_account_id'] ?? null, ['id', 'code', 'name']);
            $out['paid_from'] = $account === null ? null : trim("{$account->code} {$account->name}");
            $out['payment_method'] = $doc['payment_method'] ?? null;
            // 173: which of the company's methods, by its name.
            $out['payment_method_name'] = isset($doc['payment_method'])
                ? \App\Domain\Banking\PaymentMethods::name($doc['payment_method_id'] ?? null, $doc['payment_method']) : null;
        }

        return $out;
    }
}
