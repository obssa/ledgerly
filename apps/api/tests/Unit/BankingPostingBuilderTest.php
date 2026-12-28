<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domain\Banking\BankingPostingBuilder;
use App\Domain\Ledger\Money;
use DateTimeImmutable;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

final class BankingPostingBuilderTest extends TestCase
{
    public function test_transfer_from_telebirr_to_bank_with_fee(): void
    {
        $draft = (new BankingPostingBuilder())->transfer(
            'co', new DateTimeImmutable('2026-10-31'), 'telebirr', 'cbe',
            Money::of('118640', 'ETB'), Money::of('25', 'ETB'), 'bank_charges',
        );

        [$in, $out, $fee, $feeOut] = $draft->lines();
        $this->assertSame('cbe', $in->accountId);
        $this->assertSame('118640.00', $in->debit->toDecimalString());
        $this->assertSame('telebirr', $out->accountId);
        $this->assertSame('25.00', $fee->debit->toDecimalString());
        $this->assertSame('118665.00', $draft->totalCredit()->toDecimalString());
    }

    public function test_birr_to_dollars_values_both_sides_at_the_days_rate_and_books_the_margin(): void
    {
        $draft = (new BankingPostingBuilder())->currencyTransfer(
            'co', new DateTimeImmutable('2026-11-10'), 'ETB', 'cbe', 'cbe-usd',
            Money::of('155000', 'ETB'), Money::of('1000', 'USD'), '154.50', 'fx', Money::of('50', 'ETB'), 'bank_charges',
        );

        [$in, $out, $fx, $fee] = $draft->lines();
        $this->assertSame(['cbe-usd', '154500.00', '1000.00'], [$in->accountId, $in->debit->toDecimalString(), $in->amountTxn->toDecimalString()]);
        $this->assertSame(['cbe', '155000.00', '-1003.24'], [$out->accountId, $out->credit->toDecimalString(), $out->amountTxn->toDecimalString()]);
        $this->assertSame(['fx', '500.00'], [$fx->accountId, $fx->debit->toDecimalString()]);
        $this->assertSame(['bank_charges', '50.00'], [$fee->accountId, $fee->debit->toDecimalString()]);
        $this->assertSame('USD', $draft->currency);
        $this->assertSame('155050.00', $draft->totalCredit()->toDecimalString());
    }

    public function test_dollars_within_dollars_have_no_exchange_difference_and_the_fee_is_in_dollars(): void
    {
        $draft = (new BankingPostingBuilder())->currencyTransfer(
            'co', new DateTimeImmutable('2026-11-10'), 'ETB', 'usd-1', 'usd-2',
            Money::of('100', 'USD'), Money::of('100', 'USD'), '154.50', 'fx', Money::of('2', 'USD'), 'bank_charges',
        );
        $this->assertCount(4, $draft->lines());
        $this->assertSame(['15450.00', '15450.00', '309.00'], [$draft->lines()[0]->debit->toDecimalString(), $draft->lines()[1]->credit->toDecimalString(), $draft->lines()[2]->debit->toDecimalString()]);
    }

    public function test_two_foreign_currencies_or_unequal_amounts_in_one_currency_are_refused(): void
    {
        $builder = new BankingPostingBuilder();
        foreach ([[Money::of('100', 'USD'), Money::of('90', 'EUR')], [Money::of('100', 'USD'), Money::of('99', 'USD')]] as [$sent, $received]) {
            try {
                $builder->currencyTransfer('co', new DateTimeImmutable(), 'ETB', 'a', 'b', $sent, $received, '154.50', 'fx');
                $this->fail('accepted');
            } catch (InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function test_transfer_to_the_same_account_is_refused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        (new BankingPostingBuilder())->transfer('co', new DateTimeImmutable(), 'cbe', 'cbe', Money::of('1', 'ETB'));
    }

    public function test_a_deposit_puts_its_lines_in_one_bank_line_and_names_each_payment(): void
    {
        $draft = (new BankingPostingBuilder())->deposit(
            'co', new DateTimeImmutable('2026-10-29'), 'dep', 'cbe', [
                ['account_id' => 'undeposited', 'amount' => Money::of('8000', 'ETB'), 'description' => 'Payment from Abebe', 'contact_id' => 'abebe'],
                ['account_id' => 'undeposited', 'amount' => Money::of('3500', 'ETB')],
                ['account_id' => 'loan', 'amount' => Money::of('500', 'ETB'), 'description' => 'Loan from the owner'],
            ],
            memo: 'Deposit 4',
        );

        [$bank, $first, $second, $loan] = $draft->lines();
        $this->assertCount(4, $draft->lines());
        $this->assertSame('12000.00', $bank->debit->toDecimalString());
        $this->assertSame(['8000.00', 'abebe'], [$first->credit->toDecimalString(), $first->contactId]);
        $this->assertSame('500.00', $loan->credit->toDecimalString());
        $this->assertSame(['deposit', 'dep'], [$draft->sourceType, $draft->sourceId]);
    }

    public function test_cash_back_and_money_taken_out_reduce_the_bank_line(): void
    {
        $draft = (new BankingPostingBuilder())->deposit(
            'co', new DateTimeImmutable('2026-10-29'), 'dep', 'cbe', [
                ['account_id' => 'undeposited', 'amount' => Money::of('1000', 'KES')],
                ['account_id' => 'charges', 'amount' => Money::of('-20', 'KES'), 'description' => 'Counting fee'],
            ],
            'petty', Money::of('30', 'KES'),
        );

        [$bank, $cash, $undeposited, $charge] = $draft->lines();
        $this->assertSame('950.00', $bank->debit->toDecimalString());
        $this->assertSame('30.00', $cash->debit->toDecimalString());
        $this->assertSame('1000.00', $undeposited->credit->toDecimalString());
        $this->assertSame('20.00', $charge->debit->toDecimalString());
    }

    public function test_a_dollar_deposit_moves_payments_at_their_booked_value_and_the_rest_at_its_rate(): void
    {
        // USD 98.00 booked at ETB 15,190.00; USD 50.00 of other money and USD 20.00 cash back at 156.
        $draft = (new BankingPostingBuilder())->deposit(
            'co', new DateTimeImmutable('2026-11-10'), 'dep', 'usd', [
                ['account_id' => 'undeposited', 'amount' => Money::of('98', 'USD'), 'base' => Money::of('15190', 'ETB')],
                ['account_id' => 'capital', 'amount' => Money::of('50', 'USD')],
            ],
            'till', Money::of('20', 'USD'), baseCurrency: 'ETB', rate: '156', fxAccountId: 'fx',
        );

        $this->assertSame(['ETB', 'USD', '156'], [$draft->baseCurrency, $draft->currency, $draft->fxRate]);
        $this->assertCount(4, $draft->lines(), 'no exchange line: taking money to the bank is no exchange');
        [$bank, $till, $undeposited, $capital] = $draft->lines();
        $this->assertSame(['19870.00', '128.00'], [$bank->debit->toDecimalString(), $bank->amountTxn->toDecimalString()]);
        $this->assertSame(['3120.00', '20.00'], [$till->debit->toDecimalString(), $till->amountTxn->toDecimalString()]);
        $this->assertSame(['15190.00', '-98.00'], [$undeposited->credit->toDecimalString(), $undeposited->amountTxn->toDecimalString()]);
        $this->assertSame(['7800.00', '-50.00'], [$capital->credit->toDecimalString(), $capital->amountTxn->toDecimalString()]);
    }

    public function test_a_birr_deposit_of_a_dollar_payment_books_what_the_bank_gave_against_its_booked_value(): void
    {
        $deposit = fn (string $banked) => (new BankingPostingBuilder())->deposit(
            'co', new DateTimeImmutable('2026-11-10'), 'dep', 'cbe', [
                ['account_id' => 'undeposited', 'amount' => Money::of($banked, 'ETB'), 'base' => Money::of('15190', 'ETB')],
                ['account_id' => 'undeposited', 'amount' => Money::of('300', 'ETB'), 'base' => Money::of('300', 'ETB')],
            ],
            baseCurrency: 'ETB', fxAccountId: 'fx',
        );

        [$bank, $usd, $birr, $gain] = $deposit('15800')->lines();
        $this->assertSame('16100.00', $bank->debit->toDecimalString());
        $this->assertSame(['15190.00', '-15190.00'], [$usd->credit->toDecimalString(), $usd->amountTxn->toDecimalString()]);
        $this->assertSame('300.00', $birr->credit->toDecimalString());
        $this->assertSame(['fx', '610.00', '-610.00', 'Exchange gain on deposit'], [$gain->accountId, $gain->credit->toDecimalString(), $gain->amountTxn->toDecimalString(), $gain->description]);

        $loss = $deposit('15000')->lines()[3];
        $this->assertSame(['fx', '190.00', 'Exchange loss on deposit'], [$loss->accountId, $loss->debit->toDecimalString(), $loss->description]);
        $this->assertCount(3, $deposit('15190')->lines(), 'banked at its booked value: no difference');
    }

    public function test_a_deposit_line_with_tax_and_its_tax_line_both_name_the_rate_valued_at_the_deposit_rate(): void
    {
        // 171: USD 100.00 to sales at VAT 15% and its USD 15.00 of tax, at 156.
        $draft = (new BankingPostingBuilder())->deposit(
            'co', new DateTimeImmutable('2026-11-10'), 'dep', 'usd-bank', [
                ['account_id' => 'sales', 'amount' => Money::of('100', 'USD'), 'tax_rate_id' => 'vat15'],
                ['account_id' => 'vat-payable', 'amount' => Money::of('15', 'USD'), 'tax_rate_id' => 'vat15', 'tax_line' => true],
            ],
            baseCurrency: 'ETB', rate: '156',
        );

        [$bank, $sale, $tax] = $draft->lines();
        $this->assertSame(['17940.00', '115.00', null, false], [$bank->debit->toDecimalString(), $bank->amountTxn->toDecimalString(), $bank->taxRateId, $bank->taxLine]);
        $this->assertSame(['15600.00', '-100.00', 'vat15', false], [$sale->credit->toDecimalString(), $sale->amountTxn->toDecimalString(), $sale->taxRateId, $sale->taxLine]);
        $this->assertSame(['vat-payable', '2340.00', '-15.00', 'vat15', true], [$tax->accountId, $tax->credit->toDecimalString(), $tax->amountTxn->toDecimalString(), $tax->taxRateId, $tax->taxLine]);
    }

    public function test_a_deposit_must_put_something_in_the_bank(): void
    {
        $this->expectException(InvalidArgumentException::class);

        (new BankingPostingBuilder())->deposit('co', new DateTimeImmutable(), 'dep', 'cbe',
            [['account_id' => 'undeposited', 'amount' => Money::of('100', 'ETB')]], 'petty', Money::of('100', 'ETB'));
    }
}
