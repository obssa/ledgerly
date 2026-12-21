<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Money;
use DateTimeImmutable;

/**
 * Turns an approved invoice, credit note or bill into a balanced journal draft:
 *
 *   Invoice:      Dr Accounts receivable (total)   Cr Income per account   Cr Tax payable per tax account
 *   Credit note:  the same lines with sides swapped
 *   Bill:         Cr Accounts payable (total)      Dr Expense or asset per account   Dr VAT receivable
 *   Expense:      Cr the bank, cash or wallet it was paid from, with the same debits as a bill
 *   Supplier credit: a bill's lines with sides swapped (Dr Accounts payable, Cr cost and VAT receivable)
 *   Reverse charge (164): on a bill, Dr VAT receivable (or the cost) and Cr VAT payable for the VAT the buyer accounts
 *                 for, a pair of its own that leaves the control account untouched; swapped on a supplier credit
 *
 * Foreign-currency documents: each credit group is converted to the base currency first and the receivable
 * is the sum of the converted credits, so rounding can never unbalance the entry.
 */
final class InvoicePostingBuilder
{
    /**
     * @param list<array{income_account_id: string, subtotal: Money, tax: Money, tax_account_id: ?string, location_id?: ?string, class_id?: ?string, project_id?: ?string}> $lines
     * @param list<array{debit_account_id: string, credit_account_id: string, amount: Money, dimensions?: array<string, string>}> $selfAssessed
     *        164: tax the buyer accounts for itself, each converted on its own so the return can add it up line by line
     */
    public function build(
        string $companyId,
        string $documentId,
        string $documentNumber,
        DateTimeImmutable $issueDate,
        string $baseCurrency,
        string $currency,
        string $fxRate,
        string $customerId,
        string $receivableAccountId,
        array $lines,
        bool $isCreditNote = false,
        ?string $sourceType = null,
        array $selfAssessed = [],
    ): JournalDraft {
        $sourceType ??= $isCreditNote ? 'credit_note' : 'invoice';
        // The control account (receivable or payable) is debited for an invoice, credited for a credit note or a bill.
        $controlOnCredit = in_array($sourceType, ['credit_note', 'bill', 'expense'], true);
        $draft = new JournalDraft(
            companyId: $companyId,
            date: $issueDate,
            baseCurrency: $baseCurrency,
            currency: $currency,
            fxRate: $fxRate,
            memo: ['invoice' => 'Invoice ', 'credit_note' => 'Credit note ', 'bill' => 'Bill ', 'expense' => 'Expense ', 'vendor_credit' => 'Supplier credit ',
                'sales_receipt' => 'Cash sale '][$sourceType] . $documentNumber,
            sourceType: $sourceType,
            sourceId: $documentId,
        );

        // Group by account so the ledger stays compact: one line per income or cost account, project, class and location
        // (job costing and profit by class or location read them from the ledger line), one per tax account (tax is never
        // a project's, class's or location's).
        $groups = [];
        foreach ($lines as $line) {
            $this->addToGroup($groups, $line['income_account_id'] . '|' . ($line['project_id'] ?? '') . '|' . ($line['class_id'] ?? '') . '|' . ($line['location_id'] ?? ''), $line['subtotal']);
            if (! $line['tax']->isZero()) {
                $this->addToGroup($groups, ($line['tax_account_id'] ?? throw new \InvalidArgumentException('Taxed line without a tax account')) . '|||', $line['tax']);
            }
        }

        $receivableBase = Money::zero($baseCurrency);
        $receivableTxn = Money::zero($currency);
        $creditLines = [];

        foreach ($groups as $key => $txnAmount) {
            if ($txnAmount->isZero()) {
                continue;
            }
            [$accountId, $projectId, $classId, $locationId] = explode('|', $key, 4);
            $baseAmount = $currency === $baseCurrency
                ? $txnAmount
                : $txnAmount->convertTo($baseCurrency, $fxRate)->roundToCurrency();

            $receivableBase = $receivableBase->plus($baseAmount);
            $receivableTxn = $receivableTxn->plus($txnAmount);
            $creditLines[] = [$accountId, $baseAmount, $txnAmount, array_filter(['project_id' => $projectId, 'class_id' => $classId, 'location_id' => $locationId], fn (string $v) => $v !== '')];
        }

        $draft->add($controlOnCredit
            ? JournalLineDraft::credit($receivableAccountId, $receivableBase, $receivableTxn, $documentNumber, $customerId)
            : JournalLineDraft::debit($receivableAccountId, $receivableBase, $receivableTxn, $documentNumber, $customerId));

        foreach ($creditLines as [$accountId, $base, $txn, $dimensions]) {
            // A negative amount (a discount given, 113) is on the control account's own side.
            $onCredit = $controlOnCredit !== $txn->isNegative();
            [$base, $txn] = $txn->isNegative() ? [$base->negated(), $txn->negated()] : [$base, $txn];
            $draft->add($onCredit
                ? JournalLineDraft::debit($accountId, $base, $txn, $documentNumber, $customerId, $dimensions)
                : JournalLineDraft::credit($accountId, $base, $txn, $documentNumber, $customerId, $dimensions));
        }

        foreach ($selfAssessed as $pair) {
            if ($pair['amount']->isZero()) {
                continue;
            }
            $txn = $pair['amount'];
            $base = $currency === $baseCurrency ? $txn : $txn->convertTo($baseCurrency, $fxRate)->roundToCurrency();
            // On a bill or an expense the cost side is debited; a supplier credit takes it back, sides swapped.
            [$debit, $credit] = $controlOnCredit ? [$pair['debit_account_id'], $pair['credit_account_id']] : [$pair['credit_account_id'], $pair['debit_account_id']];
            $dimensions = $pair['dimensions'] ?? [];
            $draft->add(JournalLineDraft::debit($debit, $base, $txn, $documentNumber, $customerId, $debit === $pair['debit_account_id'] ? $dimensions : []));
            $draft->add(JournalLineDraft::credit($credit, $base, $txn, $documentNumber, $customerId, $credit === $pair['debit_account_id'] ? $dimensions : []));
        }

        $draft->assertBalanced();

        return $draft;
    }

    /** @param array<string, Money> $groups */
    private function addToGroup(array &$groups, string $accountId, Money $amount): void
    {
        $groups[$accountId] = isset($groups[$accountId]) ? $groups[$accountId]->plus($amount) : $amount;
    }
}
