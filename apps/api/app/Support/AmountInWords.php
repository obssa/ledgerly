<?php

declare(strict_types=1);

namespace App\Support;

/**
 * An amount written out in English, as a cheque or a printed document says it: "One thousand two hundred and fifty
 * birr and 50 cents only". The same words as the web's lib/words.ts (and the same test cases), worked on the decimal
 * string, never on a float.
 */
final class AmountInWords
{
    private const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
        'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    private const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    private const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];

    /** What a currency's units and hundredths are called. */
    private const UNITS = ['ETB' => ['birr', 'cents'], 'USD' => ['US dollars', 'cents'], 'EUR' => ['euros', 'cents'],
        'KES' => ['Kenyan shillings', 'cents'], 'GBP' => ['pounds sterling', 'pence'], 'TZS' => ['Tanzanian shillings', 'cents']];

    /** A whole number written out, from its digits: "1005" is "one thousand and five". */
    public static function number(string $digits): string
    {
        $clean = preg_replace('/^0+(?=\d)/', '', $digits) ?? '';
        if (preg_match('/^\d+$/', $clean) !== 1) {
            throw new \InvalidArgumentException("Not a whole number: {$digits}");
        }
        if ($clean === '0') {
            return 'zero';
        }
        $groups = [];
        for ($end = strlen($clean); $end > 0; $end -= 3) {
            array_unshift($groups, (int) substr($clean, max(0, $end - 3), $end - max(0, $end - 3)));
        }
        if (count($groups) > count(self::SCALES)) {
            throw new \InvalidArgumentException('Too large to write out');
        }
        $words = [];
        foreach ($groups as $i => $g) {
            if ($g === 0) {
                continue;
            }
            $scale = self::SCALES[count($groups) - 1 - $i];
            // "one thousand and five": a last group below 100 after larger groups takes "and".
            $text = $i === count($groups) - 1 && count($groups) > 1 && $g < 100 ? 'and ' . self::underThousand($g) : self::underThousand($g);
            $words[] = $scale !== '' ? "{$text} {$scale}" : $text;
        }

        return implode(' ', $words);
    }

    /** "1250.50", "ETB": "One thousand two hundred and fifty birr and 50 cents only". */
    public static function amount(string $amount, string $currency): string
    {
        $parts = explode('.', (string) preg_replace('/[,\s]/', '', trim($amount)));
        $whole = $parts[0];
        if (str_starts_with($whole, '-')) {
            throw new \InvalidArgumentException('Written out for a positive amount only');
        }
        [$unit, $sub] = self::UNITS[$currency] ?? [$currency, 'cents'];
        $cents = substr(($parts[1] ?? '00') . '00', 0, 2);
        $text = self::number($whole) . ' ' . $unit . ($cents !== '00' ? " and {$cents} {$sub}" : '') . ' only';

        return ucfirst($text);
    }

    private static function underThousand(int $n): string
    {
        $parts = [];
        $hundreds = intdiv($n, 100);
        $rest = $n % 100;
        if ($hundreds > 0) {
            $parts[] = self::ONES[$hundreds] . ' hundred';
        }
        if ($rest > 0) {
            $words = $rest < 20 ? self::ONES[$rest] : self::TENS[intdiv($rest, 10)] . ($rest % 10 ? '-' . self::ONES[$rest % 10] : '');
            $parts[] = $hundreds > 0 ? "and {$words}" : $words;
        }

        return implode(' ', $parts);
    }
}
