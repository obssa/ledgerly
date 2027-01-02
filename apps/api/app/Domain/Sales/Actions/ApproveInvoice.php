<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Compliance\ConnectorRegistry;
use App\Domain\Compliance\Jobs\SubmitEInvoice;
use App\Domain\Compliance\Models\EInvoiceSubmission;
use App\Domain\Inventory\DocumentStock;
use App\Domain\Ledger\Exceptions\AboveApprovalLimit;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Sales\DocumentNumbers;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\InvoicePostingBuilder;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Support\StateMachine;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Approve = post to the ledger + queue tax-authority clearance (invoices and credit notes), in one transaction.
 * Bills post the same way, to accounts payable, with no clearance: the supplier registers its own invoice.
 * State machine: draft or awaiting_approval -> posted.
 *
 * The one optional approval step: when the company sets settings.approval.invoice_above (bill_above for what is
 * bought: bills, supplier credits and expenses), a document above that amount cannot be approved by the person who
 * created it. The refusal has its own type (AboveApprovalLimit), so a form can send the draft for approval instead.
 * A cash sale records money already received and is never held.
 *
 * The clearance job leaves only after the request's transaction commits, retries on its own, and stores
 * the registration number and QR. The response therefore shows the submission as queued; the client
 * reads the invoice again (or listens for the event) to see it cleared.
 */
final class ApproveInvoice
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly InvoicePostingBuilder $builder,
        private readonly PostingService $posting,
        private readonly ConnectorRegistry $connectors,
        private readonly StateMachine $states,
        private readonly DocumentNumbers $numbers,
    ) {
    }

    public function handle(Document $invoice, ?string $userId = null, ?int $lockVersion = null): Document
    {
        if (! in_array($invoice->type, ['invoice', 'credit_note', 'bill', 'expense', 'vendor_credit', 'sales_receipt'], true)) {
            throw new LedgerException("Document {$invoice->label()} is not an invoice, cash sale, bill, expense or credit.");
        }

        $company = $this->current->get();

        return DB::transaction(function () use ($invoice, $company, $userId, $lockVersion) {
            // Lock the row: two people approving at once must not post twice.
            $invoice = Document::query()->lockForUpdate()->findOrFail($invoice->getKey());
            $invoice->assertVersion($lockVersion);
            $this->states->assert('invoice', $invoice->status, 'posted', $invoice->label());
            // 083: the database refuses it too; said here in words.
            if ($invoice->claimed_by !== null && $invoice->claimed_by === $userId) {
                throw new LedgerException("{$invoice->label()} is your own expense claim: someone else approves it.");
            }

            // What is bought is held by the purchases limit: a bill, a supplier credit and an expense (which was checked
            // against the sales limit until the two were told apart). A cash sale (070) records money already received.
            $bought = in_array($invoice->type, ['bill', 'vendor_credit', 'expense'], true);
            $limit = $company->settings['approval'][$bought ? 'bill_above' : 'invoice_above'] ?? null;
            if ($limit !== null && $userId !== null && $invoice->created_by === $userId && $invoice->type !== 'sales_receipt') {
                $totalBase = Money::of($invoice->total, $invoice->currency)->convertTo($company->base_currency, (string) $invoice->fx_rate);
                if (Money::of((string) $limit, $company->base_currency)->minus($totalBase)->isNegative()) {
                    // An expense has no approval step of its own: another person who records expenses posts the draft.
                    $step = $invoice->type === 'expense' ? 'post' : 'approve';
                    throw new AboveApprovalLimit("{$invoice->label()} is above the approval limit; someone other than its creator must {$step} it.");
                }
            }

            $original = in_array($invoice->type, ['credit_note', 'vendor_credit'], true) ? Document::query()->lockForUpdate()->findOrFail($invoice->original_document_id) : null;
            if ($original !== null) {
                if (! in_array($original->status, ['posted', 'part_paid', 'paid'], true)) {
                    throw new LedgerException("{$original->label()} is not posted, so it cannot be credited.");
                }
                app(SaveInvoiceDraft::class)->assertCreditable($original, (string) $invoice->total, $invoice);
                // 180: it gives back no more of the tax withheld than its original has left (another credit may have been
                // posted since this one was saved).
                if (bccomp((string) $invoice->withholding, '0', 2) > 0) {
                    $given = \App\Domain\Tax\DocumentWithholding::creditedSoFar($original, $invoice)['withholding'];
                    if (bccomp(bcadd($given, (string) $invoice->withholding, 2), (string) $original->withholding, 2) > 0) {
                        throw new LedgerException("{$invoice->label()} gives back more tax withheld than {$original->label()} has left: save it again, and the amount is worked out afresh.");
                    }
                }
            }

            // A supplier bill posts with the supplier's bill number, one of a kind per supplier: a bill made from a
            // purchase order, or saved before 118, may not have one yet.
            if ($invoice->type === 'bill') {
                app(\App\Domain\Purchases\DuplicateBills::class)->assertUsable((string) $invoice->contact_id, $invoice->reference, $invoice->getKey(), $invoice->claimed_by === null);
            }

            // Saved before 108 without a number (numbers were given at posting then): it takes the next one now.
            if ($invoice->number === null) {
                if (! $this->numbers->isAutomatic($company->getKey(), $invoice->type)) {
                    throw new LedgerException("This company numbers {$invoice->type}s by hand: type the number first.");
                }
                $invoice->number = $this->numbers->take($company, $invoice->type, DateTimeImmutable::createFromInterface($invoice->issue_date));
            }
            $draft = $this->journalDraftFor($invoice->load('lines'));
            // Stock lines: goods in on a bill, goods out (and their cost) on an invoice, in this transaction (025).
            app(DocumentStock::class)->onPosting($invoice, $draft, $company, $userId);
            $entry = $this->posting->post($draft, $userId);

            $invoice->status = 'posted';
            $invoice->journal_entry_id = $entry->getKey();
            if (in_array($invoice->type, ['expense', 'sales_receipt'], true)) {
                $invoice->amount_due = '0.00'; // paid on the spot (021, 070)
            }
            $invoice->save();
            // Its own history shows who posted it and when (the journal entry keeps its own record too).
            app(\App\Domain\Audit\AuditLogger::class)->record($company->getKey(), 'posted', $invoice->type, $invoice->getKey(), null,
                ['number' => $invoice->number, 'total' => (string) $invoice->total, 'journal_entry_id' => $entry->getKey()], null, $userId);

            // A credit settles what its invoice (or bill) still owes; the rest stays as credit to apply later.
            if ($original !== null && in_array($original->status, ['posted', 'part_paid'], true)) {
                // 180: what the credit has to give is its total less the tax withheld it gives back.
                $apply = Money::of(\App\Domain\Tax\DocumentWithholding::due((string) $invoice->type, (string) $invoice->total, (string) $invoice->withholding), $invoice->currency);
                $due = Money::of((string) $original->amount_due, $invoice->currency);
                $apply = $due->minus($apply)->isNegative() ? $due : $apply;
                if (! $apply->isZero()) {
                    $applicationId = (string) Str::uuid7();
                    // 139: applied as it is posted, from its own date (never before what it credits).
                    $on = \App\Domain\Receivables\ApplicationDates::latest($invoice->issue_date?->format('Y-m-d'), $original->issue_date?->format('Y-m-d'));
                    // 169: in another currency at another rate than its invoice's, with the exchange difference; 175: each side
                    // with what it moved, the side left with nothing due clearing what the ledger still holds for it.
                    $bases = \App\Domain\Receivables\ApplyCredit::bases($invoice, $original, $apply, (string) $company->base_currency);
                    $fx = app(\App\Domain\Receivables\ApplyCredit::class)->difference($invoice, $original, $apply, $applicationId, $on, $userId,
                        $bases['credit'], $bases['owed']);
                    DB::table('credit_applications')->insert([
                        'id' => $applicationId, 'company_id' => $company->getKey(), 'credit_note_id' => $invoice->getKey(),
                        'invoice_id' => $original->getKey(), 'amount' => $apply->toDecimalString(), 'created_by' => $userId,
                        'applied_on' => $on, 'fx_entry_id' => $fx?->getKey(),
                        'owed_base' => $bases['owed']->toDecimalString(), 'credit_base' => $bases['credit']->toDecimalString(),
                    ]);
                }
            }

            // 113: the deposit taken with it, received now and applied to it; the balance due is the rest.
            if ($invoice->type === 'invoice' && bccomp((string) $invoice->deposit_amount, '0', 2) > 0) {
                $account = Account::query()->findOrFail($invoice->deposit_account_id);
                app(ReceivePayment::class)->handle([
                    'contact_id' => $invoice->contact_id, 'account_id' => $account->getKey(), 'payment_date' => $invoice->issue_date->format('Y-m-d'),
                    'method' => match ($account->subtype) { 'cash' => 'cash', 'mobile_money' => 'mobile_money', default => 'bank_transfer' },
                    'reference' => 'Deposit on ' . $invoice->number, 'currency' => $invoice->currency, 'fx_rate' => (string) $invoice->fx_rate,
                    'amount' => (string) $invoice->deposit_amount, 'deposit_document_id' => $invoice->getKey(),
                    'allocations' => [['invoice_id' => $invoice->getKey(), 'amount' => (string) $invoice->deposit_amount]],
                ], (string) $userId);
            }

            // 161: an invoice made from a sales order uses what the order's deposits have not yet used.
            if ($invoice->type === 'invoice' && $invoice->source_document_id !== null) {
                app(\App\Domain\Sales\OrderDeposits::class)->applyTo($invoice, (string) $userId);
            }

            // A cash sale is registered like an invoice (082).
            if (in_array($invoice->type, ['invoice', 'credit_note', 'sales_receipt'], true) && ($connector = $this->connectors->forCountry($company->country_code))) {
                $submission = EInvoiceSubmission::query()->create([
                    'document_id' => $invoice->getKey(),
                    'authority' => $connector->authority(),
                    'status' => 'queued',
                ]);
                SubmitEInvoice::dispatch($company->getKey(), $submission->getKey())->afterCommit();
            }

            return $invoice->fresh(['lines', 'einvoiceSubmissions']);
        });
    }

    /** The balanced journal draft for an invoice, credit note or bill as its lines stand now (lines must be loaded). */
    public function journalDraftFor(Document $invoice): JournalDraft
    {
        $company = $this->current->get();
        if (in_array($invoice->type, ['bill', 'expense', 'vendor_credit'], true)) {
            return $this->billDraft($invoice);
        }

        // Each tax kind posts to its own liability account. VAT, GST and sales tax share one; a country
        // pack that has a turnover tax adds its own account.
        $kinds = DB::table('tax_rates')->whereIn('id', $invoice->lines->pluck('tax_rate_id')->filter())->pluck('kind', 'id');
        $taxAccount = fn (?string $rateId) => $rateId === null ? null : Account::system(match ($kinds[$rateId] ?? 'vat') {
            'tot' => 'tot_payable',
            default => 'vat_payable',
        })->getKey();

        // 113: income before the discount; the discount itself to the company's Discounts given account.
        $lines = $invoice->lines->map(fn ($line) => [
            'income_account_id' => $line->account_id,
            'subtotal' => Money::of($line->line_subtotal, $invoice->currency)->plus(Money::of((string) ($line->discount_share ?? '0'), $invoice->currency)),
            'tax' => Money::of($line->line_tax, $invoice->currency),
            'tax_account_id' => $taxAccount($line->tax_rate_id),
            'project_id' => $line->project_id,
            'class_id' => $line->class_id ?? $invoice->class_id,   // 111
            'location_id' => $line->location_id ?? $invoice->location_id,
        ])->all();
        if (bccomp((string) $invoice->discount_total, '0', 2) > 0) {
            $lines[] = ['income_account_id' => \App\Domain\Sales\DiscountsGiven::account($company)->getKey(),
                'subtotal' => Money::of((string) $invoice->discount_total, $invoice->currency)->negated(), 'tax' => Money::zero($invoice->currency),
                'tax_account_id' => null, 'class_id' => $invoice->class_id, 'location_id' => $invoice->location_id];
        }

        return $this->builder->build(
            companyId: $company->getKey(),
            documentId: $invoice->getKey(),
            documentNumber: $invoice->number,
            issueDate: DateTimeImmutable::createFromInterface($invoice->issue_date),
            baseCurrency: $company->base_currency,
            currency: $invoice->currency,
            fxRate: (string) $invoice->fx_rate,
            customerId: $invoice->contact_id,
            // A cash sale (070): the money account it went into, never accounts receivable.
            receivableAccountId: $invoice->type === 'sales_receipt'
                ? Account::query()->findOrFail($invoice->paid_from_account_id)->getKey()   // company-scoped: one of its own accounts
                : Account::system('accounts_receivable')->getKey(),
            lines: $lines,
            isCreditNote: $invoice->type === 'credit_note',
            sourceType: $invoice->type === 'sales_receipt' ? 'sales_receipt' : null,
            withheld: \App\Domain\Tax\DocumentWithholding::posting($invoice),   // 172: what the customer withheld from a cash sale; 180: or will from an invoice, and what a credit note gives back
        );
    }

    /**
     * A bill: each line's cost to its expense or asset account, input VAT to VAT receivable, the total to accounts
     * payable (an expense: to the account it was paid from). Input VAT is reclaimable only for a VAT-registered company; otherwise, and for any other kind of tax,
     * the tax is part of the cost.
     */
    private function billDraft(Document $bill): JournalDraft
    {
        $company = $this->current->get();
        $kinds = DB::table('tax_rates')->whereIn('id', $bill->lines->pluck('tax_rate_id')->filter())->pluck('kind', 'id');
        $vatReceivable = null;
        // 120: reclaimed only while registered for VAT on the bill's date; before, the VAT stays in the cost.
        $registered = \App\Domain\Tax\VatRegistration::on($company, $bill->issue_date->format('Y-m-d'));

        $lines = [];
        // 164: the VAT on imported services the company accounts for itself: owed to the authority, and reclaimed when
        // registered on the bill's date (otherwise part of the cost of the line).
        $reverse = \App\Domain\Tax\ReverseCharge::rates($bill->lines->pluck('tax_rate_id')->all());
        $selfAssessed = [];
        foreach ($bill->lines as $line) {
            if (isset($reverse[$line->tax_rate_id ?? ''])) {
                $vat = \App\Domain\Tax\ReverseCharge::vat((string) $line->line_subtotal, $reverse[$line->tax_rate_id], $bill->currency);
                $selfAssessed[] = ['amount' => $vat, 'credit_account_id' => Account::system('vat_payable')->getKey(),
                    'debit_account_id' => $registered ? Account::system('vat_receivable')->getKey() : $line->account_id,
                    'dimensions' => $registered ? [] : array_filter(['project_id' => $line->project_id, 'class_id' => $line->class_id ?? $bill->class_id,
                        'location_id' => $line->location_id ?? $bill->location_id], fn ($v) => $v !== null && $v !== '')];
            }
            $subtotal = Money::of($line->line_subtotal, $bill->currency);
            $tax = Money::of($line->line_tax, $bill->currency);
            $reclaimable = ! $tax->isZero() && $registered && ($kinds[$line->tax_rate_id] ?? null) === 'vat';
            if ($reclaimable) {
                $vatReceivable ??= Account::system('vat_receivable')->getKey();
            }
            $lines[] = [
                'income_account_id' => $line->account_id,
                'subtotal' => $reclaimable ? $subtotal : $subtotal->plus($tax),
                'tax' => $reclaimable ? $tax : Money::zero($bill->currency),
                'tax_account_id' => $reclaimable ? $vatReceivable : null,
                'project_id' => $line->project_id,
                'class_id' => $line->class_id ?? $bill->class_id,   // 111
                'location_id' => $line->location_id ?? $bill->location_id,
            ];
        }

        return $this->builder->build(
            companyId: $company->getKey(),
            documentId: $bill->getKey(),
            documentNumber: $bill->number,
            issueDate: DateTimeImmutable::createFromInterface($bill->issue_date),
            baseCurrency: $company->base_currency,
            currency: $bill->currency,
            fxRate: (string) $bill->fx_rate,
            customerId: $bill->contact_id,
            receivableAccountId: $bill->type === 'expense'
                ? Account::query()->findOrFail($bill->paid_from_account_id)->getKey()   // company-scoped: one of its own accounts
                : Account::system('accounts_payable')->getKey(),
            lines: $lines,
            sourceType: $bill->type,
            selfAssessed: $selfAssessed,
            withheld: \App\Domain\Tax\DocumentWithholding::posting($bill),   // 172: what was withheld from an expense's supplier; 180: or a bill's, and what a supplier credit gives back
        );
    }
}
