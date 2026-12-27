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
 * and books the gap to foreign exchange gain or loss. Nothing is posted in the company's currency, or when both sides
 * move the same amount in it.
 *
 * A side may move what it keeps instead of the amount at its rate (175): the part that leaves a document with nothing
 * due moves what the ledger still holds for it (SettledBase), and taking a part back moves what that part moved. Then
 * there can be a cent to book at one rate too.
 *
 * The one writer of these entries, through the PostingService: a payment applied later (AllocatePayment), an open item
 * applied (ApplyOpenItems), a credit applied (ApplyCredit), and the opposite entry when a payment's allocation is
 * un-applied (UnapplySettlement).
 */
final class ExchangeDifference
{
    public function __construct(private readonly CurrentCompany $current, private readonly PostingService $posting)
    {
    }

    /**
     * @param 'receivable'|'payable' $side
     * @param list<array{amount: Money, credit_rate: string, owed_rate: string, credit_label: string, owed_label: string, credit_base?: ?Money, owed_base?: ?Money}> $rows
     *        credit_base, owed_base: what that side moves in the company's currency, when not the amount at its rate
     * @param bool $undo the settlement is taken back: each amount moves the other way
     */
    public function post(string $side, string $contactId, string $currency, array $rows, string $date, string $entryRate, string $memo,
        string $sourceType, string $sourceId, ?string $userId, bool $undo = false): ?JournalEntry
    {
        $company = $this->current->get();
        $base = $company->base_currency;
        if ($currency === $base || self::moving($rows, $base) === []) {
            return null;
        }

        $draft = self::draft((string) $company->getKey(), $base, $side, $contactId, $currency, $rows, $date, $entryRate, $memo, $sourceType, $sourceId,
            (string) Account::system($side === 'receivable' ? 'accounts_receivable' : 'accounts_payable')->getKey(), (string) Account::system('fx_gain_loss')->getKey(), $undo);

        return $draft === null ? null : $this->posting->post($draft, $userId);
    }

    /**
     * The entry (no database access; unit-tested): for each row a pair on the control account, the credit's side and
     * the document's, and the gap to foreign exchange gain or loss. Null when nothing moves in the company's currency.
     *
     * @param list<array<string, mixed>> $rows as post() takes them
     */
    public static function draft(string $companyId, string $base, string $side, string $contactId, string $currency, array $rows, string $date,
        string $entryRate, string $memo, string $sourceType, string $sourceId, string $controlAccountId, string $fxAccountId, bool $undo = false): ?JournalDraft
    {
        $rows = self::moving($rows, $base);
        if ($currency === $base || $rows === []) {
            return null;
        }

        $draft = new JournalDraft($companyId, new DateTimeImmutable($date), $base, $currency, $entryRate, $memo, $sourceType, $sourceId);
        foreach ($rows as $r) {
            [$atCredit, $atOwed] = self::sides($r, $base);
            // Receivable: the credit (a credit on the account at its rate) settles what is owed (a debit at its rate).
            // Payable: the credit (a debit at its rate) settles what is owed (a credit at its rate). Undone: the other way.
            if (($side === 'receivable') !== $undo) {
                $draft->add(JournalLineDraft::debit($controlAccountId, $atCredit, $r['amount'], $r['credit_label'], $contactId));
                $draft->add(JournalLineDraft::credit($controlAccountId, $atOwed, $r['amount'], $r['owed_label'], $contactId));
            } else {
                $draft->add(JournalLineDraft::credit($controlAccountId, $atCredit, $r['amount'], $r['credit_label'], $contactId));
                $draft->add(JournalLineDraft::debit($controlAccountId, $atOwed, $r['amount'], $r['owed_label'], $contactId));
            }
        }
        $gap = $draft->totalDebit()->minus($draft->totalCredit());
        if ($gap->isZero()) {
            return null;
        }
        $zero = Money::zero($currency);
        $draft->add($gap->isNegative()
            ? JournalLineDraft::debit($fxAccountId, $gap->negated(), $zero, 'Exchange loss')
            : JournalLineDraft::credit($fxAccountId, $gap, $zero, 'Exchange gain'));
        $draft->assertBalanced();

        return $draft;
    }

    /**
     * What a row moves on each side in the company's currency: what the side keeps, or the amount at its rate.
     *
     * @param array<string, mixed> $r
     * @return array{0: Money, 1: Money} the credit's side, the document's
     */
    private static function sides(array $r, string $base): array
    {
        $at = fn (string $rate): Money => $r['amount']->convertTo($base, $rate)->roundToCurrency();

        return [$r['credit_base'] ?? $at($r['credit_rate']), $r['owed_base'] ?? $at($r['owed_rate'])];
    }

    /**
     * The rows that can move something: at two rates, or a side moving what it keeps rather than the amount at its rate.
     *
     * @param list<array<string, mixed>> $rows
     * @return list<array<string, mixed>>
     */
    private static function moving(array $rows, string $base): array
    {
        return array_values(array_filter($rows, function (array $r) use ($base): bool {
            if ($r['credit_rate'] !== $r['owed_rate']) {
                return true;
            }
            [$atCredit, $atOwed] = self::sides($r, $base);

            return ! $atCredit->equals($atOwed);
        }));
    }
}
