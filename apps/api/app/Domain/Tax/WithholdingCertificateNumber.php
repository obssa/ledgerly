<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The certificate number of the tax withheld on a document, entered or corrected after it is in the books (181).
 *
 * A customer's withholding certificate arrives with their payment or after it, and the receipt given to a supplier is
 * often written when the bill is paid: by then the invoice or bill cannot be edited. So, as another number is taken
 * (RenumberDocument, 117):
 *
 *   - an invoice, a bill, an expense or a cash sale that is posted (paid ones too) and has tax withheld on it;
 *   - the document as it stood is saved to document_versions first, in the same transaction (the database refuses the
 *     change without it), and an audit record keeps from, to, who and why;
 *   - the ledger is not touched: the number is a reference, and the register reads it from the document.
 *
 * A draft takes its number where it is edited; a void document keeps what it had; a credit keeps none. In a closed
 * period only a role that may reopen periods (admin) changes it, as for any edit after close.
 */
final class WithholdingCertificateNumber
{
    /** The kinds that keep a certificate with their own withholding: what each is called, and what its certificate is. */
    public const KINDS = [
        'invoice' => ['invoice', 'certificate number'], 'sales_receipt' => ['cash sale', 'certificate number'],
        'bill' => ['bill', 'withholding receipt number'], 'expense' => ['expense', 'withholding receipt number'],
    ];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly AuditLogger $audit,
    ) {
    }

    /** Whether this document may take a certificate number this way at all (the member's permission is checked apart). */
    public static function possible(Document $document): bool
    {
        return isset(self::KINDS[$document->type]) && $document->isPosted() && bccomp((string) ($document->withholding ?? '0'), '0', 2) > 0;
    }

    /** @param ?string $to the number, or nothing to take it away */
    public function handle(Document $document, ?string $to, ?string $reason, ?int $lockVersion, string $userId, Membership $membership): Document
    {
        if (! isset(self::KINDS[$document->type])) {
            throw new LedgerException('Only an invoice, a bill, an expense or a cash sale keeps a withholding certificate number.');
        }
        [$noun, $label] = self::KINDS[$document->type];
        if (! $document->isPosted()) {
            throw new LedgerException(
                $document->status === 'void' ? "A void {$noun} keeps what it had." : "A draft {$noun} takes its {$label} where it is edited."
            );
        }
        if (bccomp((string) ($document->withholding ?? '0'), '0', 2) <= 0) {
            throw new LedgerException("{$document->number} has no tax withheld on it, so there is no certificate to number.");
        }
        $to = $to === null || trim($to) === '' ? null : trim($to);
        if ($to === $document->withholding_certificate) {
            throw ValidationException::withMessages(['certificate' => [$to === null ? "Enter the {$label}." : "The {$label} is already {$to}."]]);
        }

        $company = $this->current->get();
        $closedUntil = $company->books_closed_until?->format('Y-m-d');
        if ($closedUntil !== null && $document->issue_date->format('Y-m-d') <= $closedUntil && ! $membership->can('periods.reopen')) {
            throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can change the {$label} of {$document->number}.");
        }

        return DB::transaction(function () use ($document, $to, $reason, $lockVersion, $userId, $company) {
            $document = Document::query()->with(['lines', 'withholdings'])->lockForUpdate()->findOrFail($document->getKey());
            $document->assertVersion($lockVersion);
            $from = $document->withholding_certificate;
            $reason = $reason !== null && trim($reason) !== '' ? trim($reason)
                : ($from === null ? 'Certificate number entered' : ($to === null ? 'Certificate number taken away' : 'Certificate number corrected'));

            // 1. The document as it stood, in its history (the database requires it, 181). Written with the database's
            // own time (created_at defaults to now(), the transaction's), which is how 181 knows it was saved for this change.
            DB::table('document_versions')->insert([
                'company_id' => $document->company_id,
                'document_id' => $document->getKey(),
                'version' => (int) DocumentVersion::query()->where('document_id', $document->getKey())->max('version') + 1,
                'journal_entry_id' => $document->journal_entry_id,
                'snapshot' => json_encode($document->toArray(), JSON_THROW_ON_ERROR),
                'reason' => $reason,
                'edited_by' => $userId,
            ]);

            // 2. The certificate number, and nothing else.
            $document->withholding_certificate = $to;
            $document->save();

            // 3. Who, when, why, from and to.
            $this->audit->record($company->getKey(), 'withholding_certificate_changed', $document->type, $document->getKey(),
                ['withholding_certificate' => $from], ['withholding_certificate' => $to], $reason, $userId);

            return $document;
        })->fresh();
    }
}
