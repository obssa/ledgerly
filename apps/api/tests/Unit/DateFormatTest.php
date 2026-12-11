<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\DateFormat;
use PHPUnit\Framework\TestCase;

/** The same answers as apps/web/src/lib/dates.test.ts: the PDF and emails write dates as the screens do. */
final class DateFormatTest extends TestCase
{
    public function test_each_format_in_the_gregorian_calendar(): void
    {
        $this->assertSame('27/11/2026', DateFormat::write('2026-11-27', 'DD/MM/YYYY'));
        $this->assertSame('03/04/2026', DateFormat::write('2026-03-04', 'MM/DD/YYYY'));
        $this->assertSame('2026-11-27', DateFormat::write('2026-11-27', 'YYYY-MM-DD'));
        $this->assertSame('27/11/2026', DateFormat::write('2026-11-27', 'anything else'));
    }

    public function test_the_ethiopian_calendar_writes_its_own_numbers(): void
    {
        $this->assertSame('17/03/2019', DateFormat::write('2026-11-26', 'DD/MM/YYYY', 'ethiopian'));   // Hidar 17, 2019
        $this->assertSame('05/13/2018', DateFormat::write('2026-09-10', 'DD/MM/YYYY', 'ethiopian'));   // Pagume 5, 2018
        $this->assertSame('03/17/2019', DateFormat::write('2026-11-26', 'MM/DD/YYYY', 'ethiopian'));
    }

    public function test_dates_in_a_message_are_written_the_companys_way(): void
    {
        $this->assertSame('Bank is reconciled through 08/11/2026: the next statement ends after that.',
            DateFormat::writeInText('Bank is reconciled through 2026-11-08: the next statement ends after that.', 'DD/MM/YYYY'));
        $this->assertSame('The VAT return for 11/01/2026 to 11/30/2026 is filed.', DateFormat::writeInText('The VAT return for 2026-11-01 to 2026-11-30 is filed.', 'MM/DD/YYYY'));
        $this->assertSame('Closed until 17/03/2019.', DateFormat::writeInText('Closed until 2026-11-26.', 'DD/MM/YYYY', 'ethiopian'));
        // Not a date on its own, or no day of the calendar: as it was.
        foreach (['Invoice INV-2026-11-08 is paid.', 'Account 12026-11-08', '2026-13-45 is not a date.', 'Reference 2026-11-08/2'] as $text) {
            $this->assertSame($text, DateFormat::writeInText($text, 'DD/MM/YYYY'));
        }
    }
}
