<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\AmountInWords;
use PHPUnit\Framework\TestCase;

/** The same cases as the web's lib/words.test.ts: the two must write an amount the same way. */
final class AmountInWordsTest extends TestCase
{
    public function test_whole_numbers_are_written_as_a_cheque_writes_them(): void
    {
        foreach (['0' => 'zero', '7' => 'seven', '15' => 'fifteen', '42' => 'forty-two', '100' => 'one hundred', '1005' => 'one thousand and five',
            '1250' => 'one thousand two hundred and fifty', '118640' => 'one hundred and eighteen thousand six hundred and forty',
            '2000000' => 'two million', '1000001' => 'one million and one', '007' => 'seven'] as $digits => $words) {
            $this->assertSame($words, AmountInWords::number((string) $digits));
        }
    }

    public function test_an_amount_names_its_currency_and_cents_and_ends_with_only(): void
    {
        $this->assertSame('One thousand two hundred and fifty birr and 50 cents only', AmountInWords::amount('1250.50', 'ETB'));
        $this->assertSame('One hundred and fifty-five thousand birr only', AmountInWords::amount('155,000.00', 'ETB'));
        $this->assertSame('One thousand US dollars only', AmountInWords::amount('1000', 'USD'));
        $this->assertSame('Three XOF and 05 cents only', AmountInWords::amount('3.05', 'XOF'));
        $this->expectException(\InvalidArgumentException::class);
        AmountInWords::amount('-1', 'ETB');
    }
}
