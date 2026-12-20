<?php

declare(strict_types=1);

namespace App\Support;

use App\Domain\Tenancy\Models\Company;
use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;

/**
 * How a company writes dates (Settings, Date format): day first by default (27/11/2026), month
 * first (11/27/2026) or ISO (2026-11-27). A company on the Ethiopian calendar sees its own calendar's numbers in the
 * same order (17/03/2019 for Hidar 17, 2019). Used where the API writes a date for people: invoice PDFs, emails, shared
 * messages. Stored dates stay Gregorian "Y-m-d"; the web app has the same rules (apps/web/src/lib/dates.ts).
 */
final class DateFormat
{
    public const FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];

    public const DEFAULT = 'DD/MM/YYYY';

    /** The company's format, or the default when it has none (or an unknown one). */
    public static function of(Company $company): string
    {
        $format = $company->settings['date_format'] ?? null;

        return in_array($format, self::FORMATS, true) ? $format : self::DEFAULT;
    }

    /** A date as the company writes it; null stays null. */
    public static function format(DateTimeInterface|string|null $date, Company $company): ?string
    {
        if ($date === null || $date === '') {
            return null;
        }
        $day = $date instanceof DateTimeInterface ? $date->format('Y-m-d') : substr($date, 0, 10);

        return self::write($day, self::of($company), (string) ($company->calendar ?? 'gregorian'));
    }

    /**
     * A message with its stored dates written as the company writes them: "reconciled through 2026-11-08" reads
     * "reconciled through 08/11/2026". Only a whole date counts: one inside a number or a code ("INV-2026-11-08") and one
     * that is no day of the calendar stay as they are.
     */
    public static function inText(string $text, Company $company): string
    {
        return self::writeInText($text, self::of($company), (string) ($company->calendar ?? 'gregorian'));
    }

    public static function writeInText(string $text, string $format, string $calendar = 'gregorian'): string
    {
        return (string) preg_replace_callback('~(?<![\w/-])(\d{4})-(\d{2})-(\d{2})(?![\w/-])~',
            fn (array $m) => checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? self::write($m[0], $format, $calendar) : $m[0], $text);
    }

    /**
     * Step 11: a date typed in a file, as a stored Gregorian "Y-m-d"; null when it is no date. ISO (2026-11-27) is read
     * first and is always Gregorian (a machine's date, as in a backup); then the given format, with /, . or - between
     * the numbers, in the company's calendar (17/03/2019 is Hidar 17, 2019 for a company on the Ethiopian calendar).
     */
    public static function parse(string $value, string $format = self::DEFAULT, string $calendar = 'gregorian'): ?string
    {
        $value = trim($value);
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})$/', $value, $m) === 1) {
            return checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]) : null;
        }
        if (preg_match('#^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})$#', $value, $m) !== 1) {
            return null;
        }
        [$a, $b, $c] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        [$y, $mo, $d] = match ($format) {
            'MM/DD/YYYY' => [$c, $a, $b],
            'YYYY-MM-DD' => [$a, $b, $c],
            default => [$c, $b, $a],
        };
        if ($y < 1000) {
            return null;   // "05/11/26": the year is written in full
        }
        if ($calendar === 'ethiopian') {
            try {
                return EthiopianCalendar::toGregorian($y, $mo, $d)->format('Y-m-d');
            } catch (\InvalidArgumentException) {
                return null;
            }
        }

        return checkdate($mo, $d, $y) ? sprintf('%04d-%02d-%02d', $y, $mo, $d) : null;
    }

    /** "2026-11-27" in a format and calendar: "27/11/2026". */
    public static function write(string $day, string $format, string $calendar = 'gregorian'): string
    {
        [$y, $m, $d] = array_map('intval', explode('-', $day));
        if ($calendar === 'ethiopian') {
            $e = EthiopianCalendar::fromGregorian(new DateTimeImmutable($day, new DateTimeZone('UTC')));
            [$y, $m, $d] = [$e['year'], $e['month'], $e['day']];
        }

        return match ($format) {
            'MM/DD/YYYY' => sprintf('%02d/%02d/%04d', $m, $d, $y),
            'YYYY-MM-DD' => sprintf('%04d-%02d-%02d', $y, $m, $d),
            default => sprintf('%02d/%02d/%04d', $d, $m, $y),
        };
    }
}
