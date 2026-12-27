<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domain\Ledger\LineTax;
use PHPUnit\Framework\TestCase;

/**
 * 171: the amount of a line with a tax code, split into what it is before tax and its tax, as a document's line is
 * (TaxCalculator::line) and as the database checks a deposit line (171_deposit_tax_codes.sql).
 */
final class LineTaxTest extends TestCase
{
    /** @return list<string> [before tax, tax] */
    private function split(string $amount, string $rate, bool $inclusive): array
    {
        return array_map('strval', LineTax::split($amount, $rate, $inclusive, 'ETB'));
    }

    public function test_before_tax_the_tax_is_the_amount_at_the_rate_rounded_half_up(): void
    {
        $this->assertSame(['1000.00', '150.00'], $this->split('1000', '0.15', false));
        $this->assertSame(['0.83', '0.12'], $this->split('0.83', '0.15', false));    // 0.1245
        $this->assertSame(['0.10', '0.02'], $this->split('0.10', '0.15', false));    // 0.015, half up
        $this->assertSame(['100.00', '2.00'], $this->split('100', '0.02', false));   // turnover tax 2%
        $this->assertSame(['500.00', '0.00'], $this->split('500', '0', false));      // a zero rate: no tax
    }

    public function test_including_tax_the_amount_is_split_once_and_the_tax_is_the_rest(): void
    {
        $this->assertSame(['1000.00', '150.00'], $this->split('1150', '0.15', true));
        $this->assertSame(['0.83', '0.13'], $this->split('0.96', '0.15', true));     // 0.96 / 1.15 = 0.8348
        $this->assertSame(['86.96', '13.04'], $this->split('100', '0.15', true));
    }

    public function test_money_taken_out_keeps_its_sign_in_both_parts(): void
    {
        $this->assertSame(['-200.00', '-30.00'], $this->split('-200', '0.15', false));
        $this->assertSame(['-0.83', '-0.13'], $this->split('-0.96', '0.15', true));
        $this->assertSame(['-0.10', '-0.02'], $this->split('-0.10', '0.15', false));  // half away from zero, as the database rounds
    }
}
