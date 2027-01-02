<?php

declare(strict_types=1);

namespace App\Domain\Sales\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Compliance\Models\EInvoiceSubmission;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Sales\DocumentNumbers;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Gives a posted document another number, without losing the old one (117, and 177 for expenses and cash sales):
 *
 *   - invoices, credit notes, expenses and cash sales change our number; bills and supplier credits change the
 *     supplier's number, which is what a bill shows as its Bill no. Their own number (Our no.) changes too when it is
 *     asked for by name ($ours), as the edit form of a posted bill does;
 *   - the document as it stood is saved to document_versions first, in the same transaction (the database refuses a
 *     renumber without it), and an audit record keeps from, to, who and why;
 *   - the ledger is not touched: the journal entry is the same, and reports read the number from the document.
 *
 * Paid documents may be renumbered too (no amount moves). A void document keeps its number. A number registered with
 * the tax authority cannot change: that is corrected with a credit note and a new invoice. In a closed period only a
 * role that may reopen periods (admin) renumbers, as for any edit after close.
 */
final class RenumberDocument
{
    /** The field each type renumbers, and its name in words. */
    public const FIELDS = [
        'invoice' => ['number', 'invoice'], 'credit_note' => ['number', 'credit note'],
        'bill' => ['reference', 'bill'], 'vendor_credit' => ['reference', 'supplier credit'],
        'expense' => ['number', 'expense'], 'sales_receipt' => ['number', 'cash sale'],   // 177
    ];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly DocumentNumbers $numbers,
        private readonly AuditLogger $audit,
    ) {
    }

    /** Whether this document may take another number at all (the member's permission is checked apart). */
    public static function possible(Document $document): bool
    {
        return isset(self::FIELDS[$document->type]) && $document->isPosted()
            && ! ($document->opening && \App\Domain\Ledger\OpeningLock::until((string) $document->company_id) !== null)   // 168
            && ! EInvoiceSubmission::query()->where('document_id', $document->getKey())->whereIn('status', ['cleared', 'submitted'])->exists();
    }

    /** @param bool $ours our own number, whatever the type: a bill's or a supplier credit's Our no., not the supplier's number */
    public function handle(Document $document, string $to, string $reason, ?int $lockVersion, string $userId, Membership $membership, bool $ours = false): Document
    {
        if (! isset(self::FIELDS[$document->type])) {
            throw new LedgerException('Only invoices, credit notes, bills, supplier credits, expenses and cash sales take another number this way.');
        }
        [$field, $noun] = self::FIELDS[$document->type];
        $label = $field === 'reference' ? ucfirst($noun) . ' no.' : ucfirst($noun) . ' number';
        if ($ours && $field === 'reference') {
            [$field, $label] = ['number', "own number of the {$noun}"];
        }
        $to = trim($to);
        if (! $document->isPosted()) {
            throw new LedgerException(
                $document->status === 'void' ? "A void {$noun} keeps its number." : "A draft {$noun} takes its number where it is edited."
            );
        }
        if ($document->opening && \App\Domain\Ledger\OpeningLock::until((string) $document->company_id) !== null) {
            throw new LedgerException("{$document->number} came from the old books, and the opening balances are locked: it keeps the {$label} it was brought in with.");
        }
        if ($to === (string) $document->{$field}) {
            throw ValidationException::withMessages(['number' => ["The {$noun} is already {$to}."]]);
        }
        if (EInvoiceSubmission::query()->where('document_id', $document->getKey())->whereIn('status', ['cleared', 'submitted'])->exists()) {
            throw new LedgerException("{$document->number} is registered with the tax authority under this number; issue a credit note and a new invoice instead.");
        }

        if ($field === 'number') {
            $settings = $this->numbers->settings($document->company_id, $document->type);
            if ($settings['mode'] === 'automatic' && ! $settings['allow_custom']) {
                throw ValidationException::withMessages(['number' => [ucfirst($noun) . 's are numbered in sequence here: allow custom numbers in Settings, Numbering, to change one.']]);
            }
            if (! $this->numbers->isFree($document->company_id, $document->type, $to, $document->getKey())) {
                throw ValidationException::withMessages(['number' => ["{$to} is already used by another {$noun}: every {$noun} number is different."]]);
            }
        }

        if ($document->type === 'bill' && $field === 'reference') {
            // One of a kind per supplier, as when the bill was entered.
            app(\App\Domain\Purchases\DuplicateBills::class)->assertUsable((string) $document->contact_id, $to, $document->getKey(), field: 'number');
        }

        $company = $this->current->get();
        $closedUntil = $company->books_closed_until?->format('Y-m-d');
        if ($closedUntil !== null && $document->issue_date->format('Y-m-d') <= $closedUntil && ! $membership->can('periods.reopen')) {
            throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can change the {$label} of {$document->number}.");
        }

        return DB::transaction(function () use ($document, $field, $to, $reason, $lockVersion, $userId, $company) {
            $document = Document::query()->with(['lines', 'withholdings'])->lockForUpdate()->findOrFail($document->getKey());
            $document->assertVersion($lockVersion);
            $from = $document->{$field};

            // 1. The document as it stood, in its history (the database requires it, 117). Written with the database's
            // own time (created_at defaults to now(), the transaction's), which is how 117 knows it was saved for this change.
            DB::table('document_versions')->insert([
                'company_id' => $document->company_id,
                'document_id' => $document->getKey(),
                'version' => (int) DocumentVersion::query()->where('document_id', $document->getKey())->max('version') + 1,
                'journal_entry_id' => $document->journal_entry_id,
                'snapshot' => json_encode($document->toArray(), JSON_THROW_ON_ERROR),
                'reason' => $reason,
                'edited_by' => $userId,
            ]);

            // 2. The new number, and nothing else.
            $document->{$field} = $to;
            $document->save();

            // 3. Who, when, why, from and to.
            $this->audit->record($company->getKey(), 'document_renumbered', $document->type, $document->getKey(),
                [$field => $from], [$field => $to], $reason, $userId);

            return $document;
        })->fresh(['lines']);
    }
}
