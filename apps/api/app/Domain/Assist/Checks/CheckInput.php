<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Support\Collection;

/**
 * What a form holds before it is saved, as the checks read it. Every record in it was loaded through the company's
 * own models (or row-level security), never taken from the request as it came.
 */
final class CheckInput
{
    public const SALES = ['invoice', 'sales_receipt', 'quote', 'sales_order'];

    public const PURCHASES = ['bill', 'expense', 'purchase_order'];

    public const PAYMENTS = ['payment_received', 'payment_made'];

    /**
     * @param list<array{account: ?Account, tax: ?object, item_id: ?string, debit: ?string, credit: ?string, contact: ?Contact}> $lines
     * @param list<string> $seen the kinds of past document the role may view (learned from for a usual amount, account or tax)
     */
    public function __construct(
        public readonly Company $company,
        public readonly string $form,
        public readonly ?Contact $contact,
        public readonly string $date,
        public readonly ?string $total,
        public readonly string $currency,
        public readonly ?string $fxRate,
        public readonly ?string $reference,
        public readonly ?string $documentId,
        public readonly array $lines,
        public readonly array $seen,
    ) {
    }

    /** The company's today, in its own time zone. */
    public function today(): string
    {
        return now($this->company->timezone ?: 'UTC')->format('Y-m-d');
    }

    public function isSale(): bool
    {
        return in_array($this->form, self::SALES, true);
    }

    public function isPurchase(): bool
    {
        return in_array($this->form, self::PURCHASES, true);
    }

    /** A document form (not a journal or a payment). */
    public function isDocument(): bool
    {
        return $this->isSale() || $this->isPurchase();
    }

    /** @return Collection<int, array<string, mixed>> */
    public function lines(): Collection
    {
        return collect($this->lines);
    }

    /** What the form's party is called in a sentence: "customer" or "supplier". */
    public function party(): string
    {
        return $this->isSale() || $this->form === 'payment_received' ? 'customer' : 'supplier';
    }

    /** The plural of the form's documents, for a sentence: "bills". */
    public function documents(): string
    {
        return match ($this->form) {
            'invoice', 'quote', 'sales_order' => 'invoices',
            'sales_receipt' => 'cash sales',
            'bill', 'purchase_order' => 'bills',
            'expense' => 'expenses',
            default => 'documents',
        };
    }
}
