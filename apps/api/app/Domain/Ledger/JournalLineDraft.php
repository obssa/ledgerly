<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use InvalidArgumentException;

/**
 * One line of a journal entry before posting.
 * $debit / $credit are in the company's BASE currency; $amountTxn is the signed amount in the entry's
 * transaction currency (+ debit, - credit), kept for foreign-currency reporting.
 * $dueDate: only for a manual journal's line on accounts receivable or payable, the day its open item falls due (140).
 * $taxRateId: the tax rate a manual journal's line names (159); $taxLine marks the line that is that rate's tax.
 */
final readonly class JournalLineDraft
{
    /**
     * @param array{location_id?: string, class_id?: string, project_id?: string} $dimensions
     */
    private function __construct(
        public string $accountId,
        public Money $debit,
        public Money $credit,
        public Money $amountTxn,
        public ?string $description = null,
        public ?string $contactId = null,
        public array $dimensions = [],
        public ?string $dueDate = null,
        public ?string $taxRateId = null,
        public bool $taxLine = false,
    ) {
        if ($debit->isNegative() || $credit->isNegative()) {
            throw new InvalidArgumentException('Debit and credit must not be negative');
        }
        if (! $debit->isZero() && ! $credit->isZero()) {
            throw new InvalidArgumentException('A line is either a debit or a credit, not both');
        }
        if ($debit->isZero() && $credit->isZero()) {
            throw new InvalidArgumentException('A line must have a non-zero amount');
        }
    }

    public static function debit(string $accountId, Money $base, ?Money $txn = null, ?string $description = null, ?string $contactId = null, array $dimensions = []): self
    {
        return new self($accountId, $base, Money::zero($base->currency), $txn ?? $base, $description, $contactId, $dimensions);
    }

    public static function credit(string $accountId, Money $base, ?Money $txn = null, ?string $description = null, ?string $contactId = null, array $dimensions = []): self
    {
        return new self($accountId, Money::zero($base->currency), $base, ($txn ?? $base)->negated(), $description, $contactId, $dimensions);
    }

    /** The same line with no amount in the entry's currency: a change in value only (137). */
    public function withoutForeignAmount(): self
    {
        return new self($this->accountId, $this->debit, $this->credit, Money::zero($this->amountTxn->currency), $this->description, $this->contactId, $this->dimensions, $this->dueDate, $this->taxRateId, $this->taxLine);
    }

    /** The same line with the day its open item falls due (Y-m-d), or none. */
    public function withDueDate(?string $dueDate): self
    {
        return new self($this->accountId, $this->debit, $this->credit, $this->amountTxn, $this->description, $this->contactId, $this->dimensions, $dueDate, $this->taxRateId, $this->taxLine);
    }

    /** The same line naming a tax rate (159): the amount before tax, or, with $taxLine, the tax itself. */
    public function withTaxRate(?string $taxRateId, bool $taxLine = false): self
    {
        return new self($this->accountId, $this->debit, $this->credit, $this->amountTxn, $this->description, $this->contactId, $this->dimensions, $this->dueDate,
            $taxRateId, $taxRateId !== null && $taxLine);
    }

    public function isDebit(): bool
    {
        return ! $this->debit->isZero();
    }
}
