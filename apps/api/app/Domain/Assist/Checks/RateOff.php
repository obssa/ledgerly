<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Ledger\ExchangeRates;

/** An exchange rate typed more than PERCENT away from the rate the company has for that day (its own, or the official one). */
final class RateOff implements Check
{
    public const PERCENT = 5;

    public function __construct(private readonly ExchangeRates $rates)
    {
    }

    public function key(): string
    {
        return 'rate_off';
    }

    public function run(CheckInput $in): array
    {
        if ($in->fxRate === null || $in->currency === $in->company->base_currency || bccomp($in->fxRate, '0', 6) <= 0) {
            return [];
        }
        $day = $this->rates->on((string) $in->company->getKey(), $in->currency, $in->date, $in->company);
        if ($day === null || bccomp((string) $day['rate'], '0', 6) <= 0) {
            return [];
        }
        $rate = (string) $day['rate'];
        // Written as a person would: 150, not 150.000000.
        $shown = str_contains($rate, '.') ? rtrim(rtrim($rate, '0'), '.') : $rate;
        $off = bcdiv(bcmul(bcsub($in->fxRate, $rate, 6), '100', 6), $rate, 1);
        if (bccomp(ltrim($off, '-'), (string) self::PERCENT, 1) <= 0) {
            return [];
        }
        $way = str_starts_with($off, '-') ? 'below' : 'above';
        $whose = ($day['origin'] ?? '') === 'official' ? 'the official rate' : "the company's rate";

        return [[
            'message' => "The rate {$in->fxRate} is " . ltrim($off, '-') . "% {$way} {$whose} of {$shown} for {$day['rate_date']}. Check the rate.",
            'reason' => "A rate more than " . self::PERCENT . "% from the day's rate changes what is booked in {$in->company->base_currency}.",
        ]];
    }
}
