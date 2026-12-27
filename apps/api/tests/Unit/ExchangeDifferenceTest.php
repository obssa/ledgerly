<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\Money;
use App\Domain\Receivables\ExchangeDifference;
use PHPUnit\Framework\TestCase;

/**
 * The entry that moves a settlement from the credit's rate to the document's (ExchangeDifference::draft), with what a
 * side keeps in place of the amount at its rate (175): the last part of a document clears what the ledger still holds.
 * USD 99.00 at 130.005 is 12,870.50 (12,870.495); USD 101.00 at it is 13,130.51 (13,130.505).
 */
final class ExchangeDifferenceTest extends TestCase
{
    public function test_at_two_rates_each_side_moves_at_its_own_and_the_gap_is_booked(): void
    {
        // A credit at 135 settling USD 10.00 of an invoice at 130: 1,350.00 off the credit, 1,300.00 off the invoice, 50.00 gained.
        $draft = $this->draft('receivable', [$this->row('10', '135', '130')]);
        $this->assertSame([['ar', '1350.00', '0.00'], ['ar', '0.00', '1300.00'], ['fx', '0.00', '50.00']], $this->lines($draft));
    }

    public function test_at_one_rate_nothing_is_posted_unless_a_side_moves_what_it_keeps(): void
    {
        $this->assertNull($this->draft('receivable', [$this->row('99', '130.005', '130.005')]));

        // A customer's credit at 130.005 used for the last USD 99.00 of an invoice at 130.005, which the ledger holds at
        // 12,870.49: the credit gives 12,870.50, the invoice takes exactly 12,870.49, and the cent is a gain.
        $last = $this->draft('receivable', [$this->row('99', '130.005', '130.005', owedBase: '12870.49')]);
        $this->assertSame([['ar', '12870.50', '0.00'], ['ar', '0.00', '12870.49'], ['fx', '0.00', '0.01']], $this->lines($last));
        $this->assertSame(['payment_allocation', 'pay', '130.005'], [$last->sourceType, $last->sourceId, $last->fxRate]);

        // Kept, but the same as at the rate: nothing to post.
        $this->assertNull($this->draft('receivable', [$this->row('99', '130.005', '130.005', owedBase: '12870.50')]));
    }

    public function test_taken_back_the_document_gets_exactly_what_it_gave(): void
    {
        // Un-applying that last part: the invoice owes its 12,870.49 again and the customer's credit is 12,870.50 again.
        $undo = $this->draft('receivable', [$this->row('99', '130.005', '130.005', owedBase: '12870.49')], undo: true);
        $this->assertSame([['ar', '0.00', '12870.50'], ['ar', '12870.49', '0.00'], ['fx', '0.01', '0.00']], $this->lines($undo));
    }

    public function test_the_credit_side_and_the_payable_side_move_what_they_keep(): void
    {
        // A credit note's last USD 101.00, which the ledger holds at 13,130.50, used on an invoice at the same rate
        // (13,130.51 at it): a cent lost.
        $credit = $this->draft('receivable', [$this->row('101', '130.005', '130.005', creditBase: '13130.50')]);
        $this->assertSame([['ar', '13130.50', '0.00'], ['ar', '0.00', '13130.51'], ['fx', '0.01', '0.00']], $this->lines($credit));

        // A supplier's advance at 130.005 (12,870.50 on the payable) used for the last USD 99.00 of a bill the ledger holds at
        // 12,870.49: the bill is cleared by exactly that, and the cent is a loss.
        $bill = $this->draft('payable', [$this->row('99', '130.005', '130.005', owedBase: '12870.49')]);
        $this->assertSame([['ap', '0.00', '12870.50'], ['ap', '12870.49', '0.00'], ['fx', '0.01', '0.00']], $this->lines($bill));
    }

    public function test_nothing_is_posted_in_the_companys_currency(): void
    {
        $this->assertNull(ExchangeDifference::draft('co', 'ETB', 'receivable', 'cust', 'ETB', [$this->row('99', '1', '1', owedBase: '98.00', currency: 'ETB')],
            '2026-12-01', '1', 'memo', 'payment_allocation', 'pay', 'ar', 'fx'));
    }

    /** @return array<string, mixed> */
    private function row(string $amount, string $creditRate, string $owedRate, ?string $creditBase = null, ?string $owedBase = null, string $currency = 'USD'): array
    {
        return ['amount' => Money::of($amount, $currency), 'credit_rate' => $creditRate, 'owed_rate' => $owedRate,
            'credit_base' => $creditBase === null ? null : Money::of($creditBase, 'ETB'), 'owed_base' => $owedBase === null ? null : Money::of($owedBase, 'ETB'),
            'credit_label' => 'Credit used', 'owed_label' => 'Settled'];
    }

    /** @param list<array<string, mixed>> $rows */
    private function draft(string $side, array $rows, bool $undo = false): ?JournalDraft
    {
        return ExchangeDifference::draft('co', 'ETB', $side, 'cust', 'USD', $rows, '2026-12-01', $rows[0]['credit_rate'], 'Exchange difference',
            'payment_allocation', 'pay', $side === 'payable' ? 'ap' : 'ar', 'fx', $undo);
    }

    /** @return list<array{0: string, 1: string, 2: string}> account, debit, credit */
    private function lines(?JournalDraft $draft): array
    {
        $this->assertNotNull($draft);

        return array_map(fn ($l) => [$l->accountId, $l->debit->toDecimalString(), $l->credit->toDecimalString()], $draft->lines());
    }
}
