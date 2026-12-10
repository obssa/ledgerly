<?php

declare(strict_types=1);

namespace App\Domain\Rates;

use App\Domain\Ledger\Rounding;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\CountryPack;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/**
 * The official exchange rate a company is offered (database/schema/146_published_rates.sql): what the National Bank
 * of Ethiopia or the international reference source published, read from the shared table the scheduled import
 * fills. Public reference data, the same for every company; which source and figure a company gets comes from its
 * country pack and its own setting (companies.settings.rates). Only read here: nothing is copied into a company's own
 * rates, and a rate the company typed for the day always comes first (App\Domain\Ledger\ExchangeRates).
 *
 * Rates are decimal strings as stored, never floats. A pair the source gives per US dollar is crossed once, at the
 * moment it is read, and rounded half-up to 6 places.
 */
final class PublishedRates
{
    /** What the National Bank of Ethiopia publishes for each currency, as the company may choose. */
    public const FIGURES = ['weighted_average', 'buying', 'selling'];

    private const FIGURE_WORDS = ['weighted_average' => 'weighted average', 'buying' => 'buying rate', 'selling' => 'selling rate'];

    private const NBE = 'National Bank of Ethiopia';

    /** @var array<string, array{source: string, figure?: string, provider?: string, name?: string}> */
    private static array $packs = [];

    /**
     * The official rate for one unit of $currency in the company's base currency, the newest published from $from to
     * $to (both Y-m-d), or null: the company types its own, or nothing is published for the pair in those days.
     *
     * 'reference' says the rate is the international blend, which no central bank publishes as its own: the screen
     * calls it a reference rate, not an official one.
     *
     * @return array{rate: string, rate_date: string, source: string, source_label: string, reference: bool}|null
     */
    public function official(Company $company, string $currency, string $from, string $to): ?array
    {
        $base = (string) $company->base_currency;
        if ($currency === $base || self::settingsOf($company)['source'] === 'off') {
            return null;
        }

        // The country's own source first; the international reference rate only for what that one does not publish.
        foreach ($this->plan($company) as $tier) {
            $best = null;
            foreach ($tier as $candidate) {
                $found = $candidate['source'] === 'nbe'
                    ? $this->direct($candidate['figure'], $base, $currency, $from, $to)
                    : $this->crossed($candidate['source'], $base, $currency, $from, $to);
                if ($found !== null && ($best === null || $found['rate_date'] > $best['rate_date'])) {
                    $best = [...$found, 'source' => $candidate['source'], 'source_label' => $candidate['label'], 'reference' => $candidate['source'] === 'frankfurter'];
                }
            }
            if ($best !== null) {
                return $best;
            }
        }

        return null;
    }

    /**
     * The company's choice: official rates offered or not, and which figure where the source publishes several.
     *
     * @return array{source: 'official'|'off', figure: ?string}
     */
    public static function settingsOf(Company $company): array
    {
        $kept = (array) ($company->settings['rates'] ?? []);
        $figures = self::figuresFor($company);

        return [
            'source' => ($kept['source'] ?? 'official') === 'off' ? 'off' : 'official',
            'figure' => $figures === [] ? null
                : (in_array($kept['figure'] ?? null, $figures, true) ? (string) $kept['figure'] : (string) (self::pack($company)['figure'] ?? self::FIGURES[0])),
        ];
    }

    /** @return list<string> the figures this company may choose between; none where the source publishes one rate */
    public static function figuresFor(Company $company): array
    {
        return self::isNbe($company) ? self::FIGURES : [];
    }

    /**
     * For the Currencies screen: where this company's official rates come from, in words.
     *
     * @return array{source: string, name: ?string, credit: string, figures: list<string>, setting: array{source: string, figure: ?string}}
     */
    public static function describe(Company $company): array
    {
        $pack = self::pack($company);
        $nbe = self::isNbe($company);
        $name = $nbe ? self::NBE : (isset($pack['provider']) ? (string) $pack['name'] : null);

        return [
            'source' => $nbe ? 'nbe' : 'frankfurter',
            'name' => $name,
            'credit' => match (true) {
                $nbe => 'Source: ' . self::NBE,
                $name !== null => "Source: {$name}. Rates via Frankfurter",
                default => 'Rates via Frankfurter',
            },
            'figures' => self::figuresFor($company),
            'setting' => self::settingsOf($company),
        ];
    }

    /** The National Bank of Ethiopia's rates are birr per unit: they serve a company in Ethiopia whose books are in birr. */
    private static function isNbe(Company $company): bool
    {
        return self::pack($company)['source'] === 'nbe' && (string) $company->base_currency === 'ETB';
    }

    /** @return array{source: string, figure?: string, provider?: string, name?: string} */
    private static function pack(Company $company): array
    {
        $country = strtoupper((string) $company->country_code);

        return self::$packs[$country] ??= CountryPack::load($country)->exchangeRates;
    }

    /**
     * Where to look, in order. Within one step the newest day wins (the first named on a tie); the next step is only
     * for a pair the step before has nothing for.
     *
     * @return list<list<array{source: string, figure: string, label: string}>>
     */
    private function plan(Company $company): array
    {
        $pack = self::pack($company);
        $blend = ['source' => 'frankfurter', 'figure' => 'reference', 'label' => 'Frankfurter, blended from central bank rates'];

        if (self::isNbe($company)) {
            $figure = (string) self::settingsOf($company)['figure'];

            return [
                [
                    ['source' => 'nbe', 'figure' => $figure, 'label' => self::NBE . ', ' . self::FIGURE_WORDS[$figure]],
                    // The same bank's weighted average as Frankfurter carries it, for a day the bank's own site gave nothing.
                    ['source' => 'frankfurter_nbe', 'figure' => 'reference', 'label' => self::NBE . ' weighted average, via Frankfurter'],
                ],
                [$blend],
            ];
        }
        if (isset($pack['provider'])) {
            return [
                [['source' => 'frankfurter_' . strtolower((string) $pack['provider']), 'figure' => 'reference', 'label' => "{$pack['name']}, via Frankfurter"]],
                [$blend],
            ];
        }

        return [[$blend]];
    }

    /** @return array{rate: string, rate_date: string}|null the bank's own figure, base-currency units for one unit of $currency */
    private function direct(string $figure, string $base, string $currency, string $from, string $to): ?array
    {
        $row = DB::table('published_rates')
            ->where(['source' => 'nbe', 'base_currency' => $base, 'currency' => $currency, 'figure' => $figure])
            ->whereBetween('rate_date', [$from, $to])
            ->orderByDesc('rate_date')
            ->first(['rate', 'rate_date']);

        return $row === null ? null : ['rate' => (string) $row->rate, 'rate_date' => (string) $row->rate_date];
    }

    /**
     * From rates per US dollar: one unit of $currency in $base is (base per dollar) / (currency per dollar), both of
     * the same source and day, divided once and rounded half-up to 6 places.
     *
     * @return array{rate: string, rate_date: string}|null
     */
    private function crossed(string $source, string $base, string $currency, string $from, string $to): ?array
    {
        $needed = array_values(array_diff([$base, $currency], ['USD']));
        $days = DB::table('published_rates')
            ->where(['source' => $source, 'base_currency' => 'USD', 'figure' => 'reference'])
            ->whereIn('currency', $needed)
            ->whereBetween('rate_date', [$from, $to])
            ->orderByDesc('rate_date')
            ->get(['currency', 'rate', 'rate_date'])
            ->groupBy(fn (object $r) => (string) $r->rate_date);

        foreach ($days as $day => $rows) {
            $perDollar = ['USD' => '1', ...$rows->mapWithKeys(fn (object $r) => [trim((string) $r->currency) => (string) $r->rate])->all()];
            if (! isset($perDollar[$base], $perDollar[$currency])) {
                continue;   // the source did not publish both on this day
            }
            $rate = BigDecimal::of($perDollar[$base])->dividedBy($perDollar[$currency], 6, Rounding::halfUp());
            if ($rate->isZero()) {
                continue;   // too small to say in 6 places: the person types it
            }

            return ['rate' => (string) $rate, 'rate_date' => (string) $day];
        }

        return null;
    }
}
