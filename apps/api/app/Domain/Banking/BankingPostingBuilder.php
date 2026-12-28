<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Money;
use DateTimeImmutable;
use InvalidArgumentException;

/**
 * Journal drafts for money moving between the company's own accounts.
 *
 *   Transfer: Dr destination account            Cr source account          (+ Dr fees, Cr source); the entry names its transfer (148)
 *   Deposit:  Dr bank (lines - cash back) + Dr cash back account   Cr undeposited funds (each payment) + Cr other accounts
 *
 * Receipts (cash, cheques, mobile-money settlements) first land in "Undeposited funds"; a deposit moves
 * one or many of them into the bank in a single line, so the ledger matches the bank's deposit slip.
 */
final class BankingPostingBuilder
{
    public function transfer(
        string $companyId,
        DateTimeImmutable $date,
        string $fromAccountId,
        string $toAccountId,
        Money $amount,
        ?Money $fee = null,
        ?string $feeAccountId = null,
        ?string $memo = null,
        ?string $transferId = null,
    ): JournalDraft {
        if ($fromAccountId === $toAccountId) {
            throw new InvalidArgumentException('A transfer needs two different accounts.');
        }
        $this->assertPositive($amount);

        $draft = new JournalDraft($companyId, $date, $amount->currency, $amount->currency, '1', $memo ?? 'Transfer', 'transfer', $transferId);
        $draft->add(JournalLineDraft::debit($toAccountId, $amount, description: 'Transfer in'));
        $draft->add(JournalLineDraft::credit($fromAccountId, $amount, description: 'Transfer out'));

        if ($fee !== null && ! $fee->isZero()) {
            $draft->add(JournalLineDraft::debit($feeAccountId ?? throw new InvalidArgumentException('Fee needs a fee account'), $fee, description: 'Transfer fee'));
            $draft->add(JournalLineDraft::credit($fromAccountId, $fee, description: 'Transfer fee'));
        }

        $draft->assertBalanced();

        return $draft;
    }

    /**
     * A transfer where at least one side is held in a foreign currency: birr to dollars, dollars to birr, or dollars to
     * dollars. Each side is valued in the base currency at the day's rate of the foreign currency (IAS 21: spot rate at
     * the date of the transaction); birr is what was actually sent or received. What the bank kept in its rate is the
     * difference, booked to exchange gain or loss. The fee is charged in the source account's currency.
     *
     *   Dr destination (received x rate)   Cr source (sent x rate)   Dr/Cr exchange gain or loss (the difference)
     *
     * The entry is in the foreign currency at the day's rate; every line's transaction amount is in that currency.
     */
    public function currencyTransfer(
        string $companyId,
        DateTimeImmutable $date,
        string $baseCurrency,
        string $fromAccountId,
        string $toAccountId,
        Money $sent,
        Money $received,
        string $rate,
        string $fxAccountId,
        ?Money $fee = null,
        ?string $feeAccountId = null,
        ?string $memo = null,
        ?string $transferId = null,
    ): JournalDraft {
        if ($fromAccountId === $toAccountId) {
            throw new InvalidArgumentException('A transfer needs two different accounts.');
        }
        $this->assertPositive($sent);
        $this->assertPositive($received);
        $foreign = array_values(array_unique(array_filter([$sent->currency, $received->currency], fn ($c) => $c !== $baseCurrency)));
        if (count($foreign) !== 1) {
            throw new InvalidArgumentException('A currency transfer is between the base currency and one foreign currency, or within one foreign currency.');
        }
        $currency = $foreign[0];
        if ($sent->currency === $received->currency && ! $sent->equals($received)) {
            throw new InvalidArgumentException('Within one currency the amount received is the amount sent.');
        }

        $toBase = fn (Money $m): Money => $m->currency === $baseCurrency ? $m : $m->convertTo($baseCurrency, $rate);
        $toTxn = fn (Money $m): Money => $m->currency === $currency ? $m
            : $m->convertTo($currency, \Brick\Math\BigDecimal::one()->dividedBy($rate, 12, \App\Domain\Ledger\Rounding::halfUp()));
        $sentBase = $toBase($sent);
        $receivedBase = $toBase($received);

        $draft = new JournalDraft($companyId, $date, $baseCurrency, $currency, $rate, $memo ?? 'Transfer', 'transfer', $transferId);
        $draft->add(JournalLineDraft::debit($toAccountId, $receivedBase, $toTxn($received), 'Transfer in'));
        $draft->add(JournalLineDraft::credit($fromAccountId, $sentBase, $toTxn($sent), 'Transfer out'));
        $difference = $sentBase->minus($receivedBase);
        if (! $difference->isZero()) {
            $draft->add($difference->isNegative()
                ? JournalLineDraft::credit($fxAccountId, $difference->negated(), Money::zero($currency), 'Exchange gain on transfer')
                : JournalLineDraft::debit($fxAccountId, $difference, Money::zero($currency), 'Exchange loss on transfer'));
        }
        if ($fee !== null && ! $fee->isZero()) {
            $draft->add(JournalLineDraft::debit($feeAccountId ?? throw new InvalidArgumentException('Fee needs a fee account'), $toBase($fee), $toTxn($fee), 'Transfer fee'));
            $draft->add(JournalLineDraft::credit($fromAccountId, $toBase($fee), $toTxn($fee), 'Transfer fee'));
        }

        $draft->assertBalanced();

        return $draft;
    }

    /**
     * A bank deposit (131): one debit to the bank for what reached it, a debit for cash kept back, and a credit (or, for
     * money taken out on another line, a debit) per line: each payment back out of undeposited funds, other money to the
     * account it came from. One line per payment, named, so undeposited funds shows what left it and for whom.
     *
     * In the deposit's currency, its account's (170). Each line's amount is in that currency; its value in the company's
     * currency is `base` when given (a waiting payment, at the value it was booked at), else the amount at $rate.
     *   - A deposit in another currency: the bank takes what the lines are worth, less the cash back; taking money to
     *     the bank is no exchange, so there is no gain or loss.
     *   - A deposit in the company's currency: the bank takes what it was given. A payment in another currency comes off
     *     undeposited funds at its booked value; what the bank gave differs by an exchange gain or loss ($fxAccountId).
     *
     * Other money with a tax code (171) comes as two lines, both naming the rate: the amount before tax, and right after
     * it its tax (tax_line) on the tax account, so the VAT return counts them as it counts a journal's (159).
     *
     * @param list<array{account_id: string, amount: Money, base?: ?Money, description?: ?string, contact_id?: ?string, dimensions?: array<string, string>, tax_rate_id?: ?string, tax_line?: bool}> $lines
     */
    public function deposit(
        string $companyId,
        DateTimeImmutable $date,
        string $depositId,
        string $bankAccountId,
        array $lines,
        ?string $cashBackAccountId = null,
        ?Money $cashBack = null,
        ?string $memo = null,
        ?string $cashBackMemo = null,
        ?string $baseCurrency = null,
        string $rate = '1',
        ?string $fxAccountId = null,
    ): JournalDraft {
        if ($lines === []) {
            throw new InvalidArgumentException('A deposit needs at least one line.');
        }
        $currency = $lines[0]['amount']->currency;
        $baseCurrency ??= $currency;
        $foreign = $currency !== $baseCurrency;
        if (! $foreign && $rate !== '1') {
            throw new InvalidArgumentException('A deposit in the company\'s currency is at the rate 1.');
        }
        $total = array_reduce($lines, fn (Money $sum, array $l) => $sum->plus($l['amount']), Money::zero($currency));
        $cashBack ??= Money::zero($currency);
        $banked = $total->minus($cashBack);
        $this->assertPositive($banked);
        if ($cashBack->isNegative()) {
            throw new InvalidArgumentException('Cash back cannot be negative.');
        }

        // Each amount's value in the company's currency: as booked when given, else at the deposit's rate, rounded once
        // to the cent (as a journal in another currency is, and as the form previews it).
        $value = fn (Money $m, ?Money $booked = null): Money => $booked
            ?? ($foreign ? Money::of($m->amount->multipliedBy($rate)->toScale(2, \App\Domain\Ledger\Rounding::halfUp()), $baseCurrency) : $m);
        $lineValues = array_map(fn (array $l) => $value($l['amount'], $l['base'] ?? null), $lines);
        $cashBackValue = $value($cashBack);
        $credited = array_reduce($lineValues, fn (Money $sum, Money $v) => $sum->plus($v), Money::zero($baseCurrency));
        // In another currency the bank takes the lines' value; in the company's, what it was given.
        $bankValue = $foreign ? $credited->minus($cashBackValue) : $banked;
        $this->assertPositive($bankValue);

        $draft = new JournalDraft($companyId, $date, $baseCurrency, $currency, $rate, $memo ?? 'Bank deposit', 'deposit', $depositId);
        $draft->add(JournalLineDraft::debit($bankAccountId, $bankValue, $banked, 'Deposit'));
        if (! $cashBack->isZero()) {
            $draft->add(JournalLineDraft::debit($cashBackAccountId ?? throw new InvalidArgumentException('Cash back needs an account'), $cashBackValue, $cashBack,
                $cashBackMemo ?? 'Cash back'));
        }
        foreach ($lines as $i => $l) {
            // A payment in another currency than this birr deposit leaves undeposited funds at its booked value: in birr.
            $txn = ! $foreign && isset($l['base']) ? $lineValues[$i] : $l['amount'];
            $line = $l['amount']->isNegative()
                ? JournalLineDraft::debit($l['account_id'], $lineValues[$i]->negated(), $txn->negated(), $l['description'] ?? null, $l['contact_id'] ?? null, $l['dimensions'] ?? [])
                : JournalLineDraft::credit($l['account_id'], $lineValues[$i], $txn, $l['description'] ?? null, $l['contact_id'] ?? null, $l['dimensions'] ?? []);
            $draft->add(empty($l['tax_rate_id']) ? $line : $line->withTaxRate((string) $l['tax_rate_id'], (bool) ($l['tax_line'] ?? false)));
        }
        // A birr deposit of a payment in another currency: what the bank gave, against what the payment was booked at. Only
        // a deposit in the company's currency has one, so the line's amount in the entry's currency is its value.
        $gap = $draft->totalDebit()->minus($draft->totalCredit());
        if (! $gap->isZero()) {
            $fx = $fxAccountId ?? throw new InvalidArgumentException('An exchange difference needs the exchange gain or loss account.');
            $txn = $foreign ? Money::zero($currency) : null;
            $draft->add($gap->isNegative()
                ? JournalLineDraft::debit($fx, $gap->negated(), $txn, 'Exchange loss on deposit')
                : JournalLineDraft::credit($fx, $gap, $txn, 'Exchange gain on deposit'));
        }

        $draft->assertBalanced();

        return $draft;
    }

    private function assertPositive(Money $amount): void
    {
        if ($amount->isZero() || $amount->isNegative()) {
            throw new InvalidArgumentException('Amount must be greater than zero.');
        }
    }
}
