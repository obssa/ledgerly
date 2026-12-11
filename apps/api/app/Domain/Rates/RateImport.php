<?php

declare(strict_types=1);

namespace App\Domain\Rates;

use App\Domain\Ledger\Currency;
use App\Domain\Tenancy\Support\CountryPack;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Sleep;
use Throwable;

/**
 * Fetches the day's official exchange rates and keeps them in published_rates (database/schema/146_published_rates.sql)
 * through publish_rate(), outside any company. Run every hour by the scheduler (`ledgerly:import-rates`); asking again
 * changes nothing once a day's rates are in.
 *
 * Sources (config/rates.php):
 *   nbe                 the National Bank of Ethiopia: buying, selling and weighted average, birr per unit
 *   frankfurter         Frankfurter's blended reference rates, per US dollar
 *   frankfurter_<bank>  one central bank as Frankfurter carries it, per US dollar, for each bank a country pack names;
 *                       frankfurter_nbe only for a day the National Bank's own site gave nothing usable
 *
 * Rules:
 *   - A request carries the day and a plain client name. Nothing of a company or a person leaves the server.
 *   - Numbers are read as the text the source wrote and handled as decimals, never as floats.
 *   - A response in a shape not recognised writes nothing. A rate that moved more than config('rates.max_move')
 *     against the nearest one kept is held back and logged; --force keeps it once an operator has checked it.
 *   - At most config('rates.tries') requests for a day, backing off on 429, 5xx and no connection; then the source
 *     waits for the next hour. Only the source, the day, the status and the counts are logged, never a body.
 */
final class RateImport
{
    /** How far back Frankfurter may answer a day with the newest rates before it (its own rule). */
    private const CARRIED_DAYS = 14;

    private const DECIMAL = '/^\d{1,12}(\.\d{1,12})?$/';

    /**
     * @return list<array{source: string, date: string, status: string, rows: int, held: int, http: ?int}> one line per day asked for
     */
    public function run(?string $date = null, ?string $source = null, bool $force = false): array
    {
        $done = [];
        foreach ($this->sources() as $key => $provider) {
            if ($source !== null && $source !== $key) {
                continue;
            }
            $today = $this->today($key);
            foreach ($date !== null ? [$date] : $this->due($key, $today) as $day) {
                [$result, $stop] = $this->importDay($key, $provider, $day, $today, $force);
                $done[] = $result;
                Log::info('rates.import', $result);
                if ($stop) {
                    break;   // no usable answer: this source waits for the next hour
                }
            }
        }

        return $done;
    }

    /** @return array<string, ?string> each source asked on its own, with the Frankfurter key of its central bank if it is one */
    public function sources(): array
    {
        $sources = ['nbe' => null, 'frankfurter' => null];
        foreach (CountryPack::available() as $country) {
            $provider = CountryPack::load($country)->exchangeRates['provider'] ?? null;
            if (is_string($provider)) {
                $sources['frankfurter_' . strtolower($provider)] = $provider;
            }
        }

        return $sources;
    }

    /** The day it is where the source publishes: Addis Ababa for the National Bank of Ethiopia, UTC for the rest. */
    private function today(string $source): string
    {
        return now($source === 'nbe' ? 'Africa/Addis_Ababa' : 'UTC')->format('Y-m-d');
    }

    /**
     * The days to ask this source for now: today until its rates are in, yesterday once more after it ended (a blend
     * taken during a day is not yet that day's last word), and a few days missed, newest first.
     *
     * @return list<string>
     */
    private function due(string $source, string $today): array
    {
        $first = (string) config('rates.backfill_from');
        $kept = DB::table('published_rates')->where('source', $source)->where('rate_date', '>=', $first)
            ->groupBy('rate_date')->selectRaw('rate_date, max(fetched_at) AS fetched_at')->get()
            ->mapWithKeys(fn (object $r) => [(string) $r->rate_date => (string) $r->fetched_at])->all();
        // A day the National Bank's own site missed and Frankfurter's copy of it covered is not asked for again.
        $covered = $source !== 'nbe' ? [] : DB::table('published_rates')->where('source', 'frankfurter_nbe')->where('rate_date', '>=', $first)
            ->distinct()->pluck('rate_date')->map(fn ($d) => (string) $d)->flip()->all();
        $nothing = array_flip($this->remembered("nothing.{$source}"));
        $settled = array_flip($this->remembered("settled.{$source}"));

        $days = [];
        if (! isset($kept[$today]) && $this->publishesOn($source, $today)) {
            $days[] = $today;
        }

        $past = [];
        $yesterday = (new DateTimeImmutable($today))->modify('-1 day')->format('Y-m-d');
        if (isset($kept[$yesterday]) && ! isset($settled[$yesterday])
            && new DateTimeImmutable($kept[$yesterday]) < new DateTimeImmutable("{$today} 00:00:00", new DateTimeZone($source === 'nbe' ? 'Africa/Addis_Ababa' : 'UTC'))) {
            $past[] = $yesterday;
        }
        $limit = (int) config('rates.backfill_per_run');
        for ($day = new DateTimeImmutable($yesterday); count($past) < $limit && $day->format('Y-m-d') >= $first; $day = $day->modify('-1 day')) {
            $d = $day->format('Y-m-d');
            if (! isset($kept[$d]) && ! isset($covered[$d]) && ! isset($nothing[$d]) && $this->publishesOn($source, $d)) {
                $past[] = $d;
            }
        }

        return [...$days, ...$past];
    }

    /** The National Bank of Ethiopia publishes on working days only: Saturday and Sunday are not asked for. */
    private function publishesOn(string $source, string $day): bool
    {
        return $source !== 'nbe' || (int) (new DateTimeImmutable($day))->format('N') < 6;
    }

    /**
     * @return array{0: array{source: string, date: string, status: string, rows: int, held: int, http: ?int}, 1: bool}
     *                                                                              the outcome, and whether the source gave no usable answer
     */
    private function importDay(string $source, ?string $provider, string $day, string $today, bool $force): array
    {
        $nbe = $source === 'nbe';
        $base = (string) config('rates.sources.frankfurter.url');
        [$status, $body] = $nbe
            ? $this->fetch((string) config('rates.sources.nbe.url'), ['date' => $day])
            : $this->fetch($provider === null ? "{$base}/rates" : "{$base}/providers/{$provider}/rates", ['date' => $day, 'base' => 'USD']);

        $parsed = $body === null ? null : ($nbe ? $this->readNbe($body, $day) : $this->readFrankfurter($body, $day));
        if ($parsed === null) {
            $result = ['source' => $source, 'date' => $day, 'status' => $body === null ? 'failed' : 'unrecognised', 'rows' => 0, 'held' => 0, 'http' => $status];
            if ($nbe) {
                // The same bank's weighted average, as Frankfurter carries it, for this day only.
                Log::info('rates.import', $result);
                [$status, $body] = $this->fetch("{$base}/providers/NBE/rates", ['date' => $day, 'base' => 'USD']);
                $copy = $body === null ? null : $this->readFrankfurter($body, $day);
                if ($copy !== null && $copy['date'] === $day && $copy['rows'] !== []) {
                    return [[...$this->keep('frankfurter_nbe', $day, 'USD', $copy['rows'], $force), 'http' => $status], true];
                }

                return [['source' => 'frankfurter_nbe', 'date' => $day, 'status' => 'failed', 'rows' => 0, 'held' => 0, 'http' => $status], true];
            }

            return [$result, true];
        }

        if ($day < $today) {
            $this->remember("settled.{$source}", $day);
        }
        if ($parsed['rows'] === [] || $parsed['date'] !== $day) {
            // Nothing published for the day itself (a weekend, a holiday): not asked for again when catching up.
            if ($day < $today) {
                $this->remember("nothing.{$source}", $day);
            }
            if ($parsed['rows'] === []) {
                return [['source' => $source, 'date' => $day, 'status' => 'nothing', 'rows' => 0, 'held' => 0, 'http' => $status], false];
            }
        }

        // Frankfurter answers a day without rates with the newest before it, dated as published: kept under that date.
        return [[...$this->keep($source, $parsed['date'], $nbe ? 'ETB' : 'USD', $parsed['rows'], $force), 'http' => $status], false];
    }

    /**
     * One GET, retried on 429, 5xx and no connection.
     *
     * @param array<string, string> $query
     * @return array{0: ?int, 1: ?string} the last status (null: no connection) and the body of a 200, else null
     */
    private function fetch(string $url, array $query): array
    {
        $tries = max(1, (int) config('rates.tries'));
        for ($try = 1; ; $try++) {
            $status = null;
            $wait = $try === 1 ? 2 : 5;
            try {
                $response = Http::withUserAgent((string) config('rates.user_agent'))->acceptJson()
                    ->timeout((int) config('rates.timeout'))->connectTimeout(10)->get($url, $query);
                $status = $response->status();
                if ($status === 200) {
                    return [$status, $response->body()];
                }
                if ($status !== 429 && $status < 500) {
                    return [$status, null];   // asking again would get the same answer
                }
                $after = $response->header('Retry-After');
                if (preg_match('/^\d{1,3}$/', (string) $after) === 1) {
                    $wait = min(30, max($wait, (int) $after));
                }
            } catch (ConnectionException) {
                // no connection or no answer in time: tried again below
            }
            if ($try >= $tries) {
                return [$status, null];
            }
            Sleep::for($wait)->seconds();
        }
    }

    /**
     * The National Bank of Ethiopia's answer for a day: {"success":true,"data":[{"buying":"161.4935","selling":"163.1084",
     * "weighted_average":"161.4935","date":"2026-12-09","currency":{"code":"USD",...}},...]}, birr per unit, as text.
     * A day without rates has an empty list.
     *
     * @return array{date: string, rows: list<array{0: string, 1: string, 2: string}>}|null null: not that shape
     */
    private function readNbe(string $body, string $day): ?array
    {
        $json = json_decode($body, true);
        if (! is_array($json) || ($json['success'] ?? null) !== true || ! is_array($json['data'] ?? null) || ! array_is_list($json['data'])) {
            return null;
        }

        $rows = [];
        foreach ($json['data'] as $item) {
            $code = is_array($item) && is_array($item['currency'] ?? null) ? ($item['currency']['code'] ?? null) : null;
            if (! is_string($code) || preg_match('/^[A-Z]{3}$/', $code) !== 1 || ($item['date'] ?? null) !== $day) {
                return null;
            }
            $figures = [];
            foreach (PublishedRates::FIGURES as $figure) {
                $value = $item[$figure] ?? null;
                if (! is_string($value) || preg_match(self::DECIMAL, $value) !== 1) {
                    return null;
                }
                $figures[$figure] = $this->sixPlaces($value);
            }
            // Only currencies Evenbooks knows (not the SDR), and never a figure of nothing.
            if ($code === 'ETB' || ! in_array($code, Currency::all(), true) || in_array(null, $figures, true)) {
                continue;
            }
            foreach ($figures as $figure => $rate) {
                $rows[] = [$code, $figure, $rate];
            }
        }

        return $json['data'] !== [] && $rows === [] ? null : ['date' => $day, 'rows' => $rows];
    }

    /**
     * Frankfurter's answer for a day: [{"date":"2026-12-09","base":"USD","quote":"ETB","rate":161.95},...]. One central
     * bank answers with one date throughout (the day asked for, or its newest before it). The blend answers per
     * currency: each with the newest rate it has up to the day asked, so a day's answer mixes that day with the days
     * just before it. The answer is the blend's word for its newest date and is kept under that date; a rate older
     * than two weeks is left out. The rate is a JSON number: it is put in quotes before the text is decoded, so it is
     * read as written and never becomes a float.
     *
     * @return array{date: string, rows: list<array{0: string, 1: string, 2: string}>}|null null: not that shape
     */
    private function readFrankfurter(string $body, string $day): ?array
    {
        $quoted = preg_replace('/"rate"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/', '"rate":"$1"', $body);
        $json = is_string($quoted) ? json_decode($quoted, true) : null;
        if (! is_array($json) || ! array_is_list($json)) {
            return null;
        }
        if ($json === []) {
            return ['date' => $day, 'rows' => []];
        }

        $earliest = (new DateTimeImmutable($day))->modify('-' . self::CARRIED_DAYS . ' days')->format('Y-m-d');
        $date = null;
        foreach ($json as $item) {
            $on = is_array($item) ? ($item['date'] ?? null) : null;
            if (! is_string($on) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $on) !== 1 || $on > $day) {
                return null;
            }
            $date = $date === null || $on > $date ? $on : $date;
        }
        if ($date === null || $date < $earliest) {
            return null;
        }

        $rows = [];
        foreach ($json as $item) {
            if (($item['base'] ?? null) !== 'USD' || ! is_string($item['quote'] ?? null) || ! is_string($item['rate'] ?? null)) {
                return null;
            }
            if ($item['date'] < $earliest) {
                continue;
            }
            try {
                $rate = BigDecimal::of($item['rate']);
            } catch (Throwable) {
                return null;
            }
            // Only currencies Evenbooks knows (no metals, no crypto), each above zero and sayable in 6 places.
            $rate = $rate->isPositive() ? $this->sixPlaces((string) $rate) : null;
            if ($item['quote'] === 'USD' || ! in_array($item['quote'], Currency::all(), true) || $rate === null) {
                continue;
            }
            $rows[] = [$item['quote'], 'reference', $rate];
        }

        return $rows === [] ? null : ['date' => $date, 'rows' => $rows];
    }

    /** The plain decimal as text without trailing zeros, or null when it is nothing or needs more than 6 places. */
    private function sixPlaces(string $decimal): ?string
    {
        if (str_contains($decimal, '.')) {
            $decimal = rtrim(rtrim($decimal, '0'), '.');
        }

        return preg_match('/^\d{1,12}(\.\d{1,6})?$/', $decimal) === 1 && preg_match('/[1-9]/', $decimal) === 1 ? $decimal : null;
    }

    /**
     * Keeps a day's rates, all or none, through publish_rate(). A rate that moved more than the guard allows against
     * the nearest one kept for the same pair and figure is left out and logged, unless forced.
     *
     * @param list<array{0: string, 1: string, 2: string}> $rows currency, figure, rate
     * @return array{source: string, date: string, status: string, rows: int, held: int}
     */
    private function keep(string $source, string $day, string $base, array $rows, bool $force): array
    {
        $held = [];
        if (! $force) {
            $near = $this->nearest($source, $day);
            $max = BigDecimal::of((string) config('rates.max_move'));
            $rows = array_values(array_filter($rows, function (array $row) use ($near, $max, &$held) {
                $was = $near["{$row[0]}|{$row[1]}"] ?? null;
                if ($was === null || ! BigDecimal::of($row[2])->minus($was)->abs()->isGreaterThan(BigDecimal::of($was)->multipliedBy($max))) {
                    return true;
                }
                $held[] = $row[0];

                return false;
            }));
        }

        DB::transaction(function () use ($source, $day, $base, $rows) {
            foreach ($rows as [$currency, $figure, $rate]) {
                DB::select('SELECT publish_rate(?, ?::date, ?, ?, ?, ?::numeric)', [$source, $day, $base, $currency, $figure, $rate]);
            }
        });

        if ($held !== []) {
            Log::warning('rates.import_held', ['source' => $source, 'date' => $day, 'currencies' => array_values(array_unique($held))]);
        }

        return ['source' => $source, 'date' => $day, 'status' => 'kept', 'rows' => count($rows), 'held' => count($held)];
    }

    /**
     * The nearest rate kept for each currency and figure of a source: the newest before the day, else the oldest after it.
     *
     * @return array<string, string> "currency|figure" => rate
     */
    private function nearest(string $source, string $day): array
    {
        $near = [];
        $around = fn (string $op, string $direction) => DB::table('published_rates')->where('source', $source)
            ->where('rate_date', $op, $day)->orderBy('rate_date', $direction)->limit(4000)->get(['currency', 'figure', 'rate']);
        foreach ([$around('<', 'desc'), $around('>', 'asc')] as $rows) {
            foreach ($rows as $row) {
                $near[trim((string) $row->currency) . '|' . $row->figure] ??= (string) $row->rate;
            }
        }

        return $near;
    }

    /** @return list<string> days remembered under a name (a hint only: forgotten, a day is simply asked for again) */
    private function remembered(string $name): array
    {
        return array_values(array_filter((array) Cache::get("rates.{$name}", []), 'is_string'));
    }

    private function remember(string $name, string $day): void
    {
        $days = array_slice(array_values(array_unique([...$this->remembered($name), $day])), -800);
        Cache::put("rates.{$name}", $days, now()->addDays(60));
    }
}
