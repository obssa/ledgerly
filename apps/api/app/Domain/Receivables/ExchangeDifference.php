<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;

/**
 * The exchange difference of a settlement in another currency: the credit (a payment's unused part, a journal's credit
 * item, a credit note) sits on the customer's or supplier's account at its own rate, what it settles (an invoice, a bill,
 * a journal's owed item) at its own. One entry moves each amount from the one rate to the other on the control account
 * and books the gap to foreign exchange gain or loss. Nothing is posted in the company's currency, or when the rates are
 * the same.
 *
 * The one writer of these entries, through the PostingService: a payment applied later (AllocatePayment), an open item
 * applied (ApplyOpenItems), and the opposite entry when a payment's allocation is un-applied (UnapplySettlement).
 */
final class ExchangeDifference
{
    public function __construct(private readonly CurrentCompany $current, private readonly PostingService $posting)
    {
    }

    /**
     * @param 'receivable'|'payable' $side
     * @param list<array{amount: Money, credit_rate: string, owed_rate: string, credit_label: string, owed_label: string}> $rows
     * @param bool $undo the settlement is taken back: each amount moves the other way
     */
    public function post(string $side, string $contactId, string $currency, array $rows, string $date, string $entryRate, string $memo,
        string $sourceType, string $sourceId, ?string $userId, bool $undo = false): ?JournalEntry
    {
        $company = $this->current->get();
        $base = $company->base_currency;
        $rows = array_values(array_filter($rows, fn (array $r) => $r['credit_rate'] !== $r['owed_rate']));
        if ($currency === $base || $rows === []) {
            return null;
        }

        $control = Account::system($side === 'receivable' ? 'accounts_receivable' : 'accounts_payable')->getKey();
        $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $currency, $entryRate, $memo, $sourceType, $sourceId);
        $atRate = fn (Money $m, string $rate): Money => $m->convertTo($base, $rate)->roundToCurrency();
        foreach ($rows as $r) {
            $atCredit = $atRate($r['amount'], $r['credit_rate']);
            $atOwed = $atRate($r['amount'], $r['owed_rate']);
            // Receivable: the credit (a credit on the account at its rate) settles what is owed (a debit at its rate).
            // Payable: the credit (a debit at its rate) settles what is owed (a credit at its rate). Undone: the other way.
            if (($side === 'receivable') !== $undo) {
                $draft->add(JournalLineDraft::debit($control, $atCredit, $r['amount'], $r['credit_label'], $contactId));
                $draft->add(JournalLineDraft::credit($control, $atOwed, $r['amount'], $r['owed_label'], $contactId));
            } else {
                $draft->add(JournalLineDraft::credit($control, $atCredit, $r['amount'], $r['credit_label'], $contactId));
                $draft->add(JournalLineDraft::debit($control, $atOwed, $r['amount'], $r['owed_label'], $contactId));
            }
        }
        $gap = $draft->totalDebit()->minus($draft->totalCredit());
        if ($gap->isZero()) {
            return null;
        }
        $fx = Account::system('fx_gain_loss')->getKey();
        $zero = Money::zero($currency);
        $draft->add($gap->isNegative()
            ? JournalLineDraft::debit($fx, $gap->negated(), $zero, 'Exchange loss')
            : JournalLineDraft::credit($fx, $gap, $zero, 'Exchange gain'));

        return $this->posting->post($draft, $userId);
    }
}
