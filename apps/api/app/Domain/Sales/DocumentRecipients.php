<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Sales\Models\Document;
use App\Http\Requests\Concerns\DocumentFieldRules;

/**
 * Who a document is emailed to, the same for every kind of document: the address typed when sending, else the
 * document's own Customer email (112), else the address saved on the customer. Its Cc and Bcc are the document's.
 * An address typed on a document or when sending is used for that document only; the customer's record keeps its own.
 */
final class DocumentRecipients
{
    /**
     * @param list<string> $to
     * @param list<string> $cc
     * @param list<string> $bcc
     */
    private function __construct(
        public readonly array $to,
        public readonly array $cc,
        public readonly array $bcc,
        /** The address saved on the customer, when there is one. */
        public readonly ?string $saved,
    ) {
    }

    public static function for(Document $document, ?string $contactEmail, ?string $typed = null): self
    {
        $saved = trim((string) $contactEmail);

        return new self(
            DocumentFieldRules::split($typed) ?: DocumentFieldRules::split($document->email_to) ?: DocumentFieldRules::split($saved),
            DocumentFieldRules::split($document->email_cc),
            DocumentFieldRules::split($document->email_bcc),
            $saved === '' ? null : $saved,
        );
    }

    public function sentTo(): string
    {
        return implode(', ', $this->to);
    }

    /** It goes somewhere other than the one address saved on the customer. */
    public function differs(): bool
    {
        return $this->saved !== null && array_map('strtolower', $this->to) !== [strtolower($this->saved)];
    }

    /** @return array<string, string> what the audit record says beside the document's number */
    public function forAudit(): array
    {
        return array_filter([
            'sent_to' => $this->sentTo(),
            'cc' => implode(', ', $this->cc),
            'bcc' => implode(', ', $this->bcc),
            // Kept when the email went elsewhere, so the record shows both addresses.
            'saved_email' => $this->differs() ? (string) $this->saved : '',
        ], fn (string $v) => $v !== '');
    }
}
