<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Sleep;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 146, the import of official exchange rates (App\Domain\Rates\RateImport, `ledgerly:import-rates`): the National Bank
 * of Ethiopia's day and Frankfurter's, kept through publish_rate() as the application outside any company. No test
 * reaches the network: every answer is a faked body in the shape the sources gave on 10 Dec 2026.
 */
final class RateImportTest extends TestCase
{
    use RefreshLedgerDatabase;

    /** @var array<string, int> requests so far, by source */
    private array $calls = [];

    /** @var list<string> every URL asked for, in order */
    private array $asked = [];

    /** @var array<string, callable>|null what each source answers now (serve()) */
    private ?array $answers = null;

    protected function setUp(): void
    {
        parent::setUp();
        Sleep::fake();
        config(['rates.import' => true, 'rates.backfill_per_run' => 0]);
        $this->travelTo(Carbon::parse('2026-11-04 12:00:00', 'UTC'));   // a Wednesday, in Addis Ababa too
    }

    public function test_the_national_banks_day_is_kept_once_as_published_and_asked_for_with_a_date_only(): void
    {
        Log::spy();
        $this->serve(['nbe' => fn (string $date) => Http::response($this->nbe($date, [
            'USD' => ['160.9988', '162.6088', '160.9988'], 'EUR' => ['179.7713', '181.569', '180.6702'],
            'KES' => ['1.2385', '1.2756', '1.2571'], 'XDR' => ['217.7509', '219.9284', '218.8397'],
        ]))]);

        $this->artisan('ledgerly:import-rates')->expectsOutputToContain('nbe 2026-11-04: kept, 9 rates')->assertSuccessful();

        // Birr per unit, the three figures of each currency Evenbooks knows (not the SDR), as the text the bank wrote.
        $kept = DB::table('published_rates')->where('source', 'nbe')->orderBy('currency')->orderBy('figure')->get();
        $this->assertSame(['EUR|buying|179.771300', 'EUR|selling|181.569000', 'EUR|weighted_average|180.670200',
            'KES|buying|1.238500', 'KES|selling|1.275600', 'KES|weighted_average|1.257100',
            'USD|buying|160.998800', 'USD|selling|162.608800', 'USD|weighted_average|160.998800'],
            $kept->map(fn ($r) => "{$r->currency}|{$r->figure}|{$r->rate}")->all());
        $this->assertSame(['ETB'], $kept->pluck('base_currency')->unique()->values()->all());
        $this->assertSame(['2026-11-04'], $kept->pluck('rate_date')->unique()->values()->all());

        // The request: the day and a plain client name, nothing else.
        Http::assertSent(fn (Request $r) => $r->url() === 'https://api.nbe.gov.et/api/filter-exchange-rates?date=2026-11-04'
            && $r->method() === 'GET' && $r->header('User-Agent') === ['rates-import/1.0'] && $r->body() === ''
            && ! $r->hasHeader('Authorization') && ! $r->hasHeader('Cookie'));
        foreach ($this->asked as $url) {
            $this->assertMatchesRegularExpression('~^https://api\.(nbe\.gov\.et/api/filter-exchange-rates\?date=|frankfurter\.dev/v2/(providers/[A-Z]+/)?rates\?date=)2026-11-04(&base=USD)?$~', $url);
        }
        // The log: the source, the day, the status and the counts, never a body.
        Log::shouldHaveReceived('info')->withArgs(fn (string $message, array $context = []) => $message === 'rates.import'
            && array_keys($context) === ['source', 'date', 'status', 'rows', 'held', 'http'])->atLeast()->once();

        // Asked again the same day: the bank is left alone and nothing changes.
        $this->artisan('ledgerly:import-rates')->assertSuccessful();
        $this->assertSame(1, $this->calls['nbe']);
        $this->assertSame(9, DB::table('published_rates')->where('source', 'nbe')->count());
    }

    public function test_a_day_without_rates_keeps_nothing_and_a_weekend_is_not_asked_for(): void
    {
        $this->serve([]);   // the bank answers every day with an empty list

        // A working day the bank published nothing for (a holiday): nothing kept, and no other source stands in.
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('nbe 2026-11-04: nothing, 0 rates')->assertSuccessful();
        $this->assertSame(1, $this->calls['nbe']);
        $this->assertArrayNotHasKey('frankfurter_nbe', $this->calls);

        // Sunday: the scheduled run does not ask the bank at all; by hand, the empty answer is taken as it is.
        $this->travelTo(Carbon::parse('2026-11-08 12:00:00', 'UTC'));
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->assertSuccessful();
        $this->assertSame(1, $this->calls['nbe']);
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe', '--date' => '2026-11-08'])->expectsOutputToContain('nbe 2026-11-08: nothing, 0 rates')->assertSuccessful();
        $this->assertSame(2, $this->calls['nbe']);
        $this->assertSame(0, DB::table('published_rates')->count());
    }

    public function test_too_many_requests_is_tried_again_and_then_kept(): void
    {
        $this->serve(['nbe' => fn (string $date, int $call) => $call === 1
            ? Http::response('<html>Too Many Requests</html>', 429, ['Retry-After' => '3'])
            : Http::response($this->nbe($date, ['USD' => ['160.9988', '162.6088', '160.9988']]))]);

        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('nbe 2026-11-04: kept, 3 rates')->assertSuccessful();
        $this->assertSame(2, $this->calls['nbe']);
        Sleep::assertSleptTimes(1);
        $this->assertSame(3, DB::table('published_rates')->where('source', 'nbe')->count());
    }

    public function test_a_source_that_keeps_failing_is_left_until_the_next_hour_without_an_error(): void
    {
        $this->serve([
            'nbe' => fn () => Http::response('', 503),
            'frankfurter_nbe' => fn () => throw new ConnectionException('No connection'),
            'frankfurter' => fn () => Http::response('', 500),
        ]);

        $this->artisan('ledgerly:import-rates')->assertSuccessful();
        // Three tries each, no more: the bank, Frankfurter's copy of it, and Frankfurter's own rates.
        $this->assertSame(3, $this->calls['nbe']);
        $this->assertSame(3, $this->calls['frankfurter_nbe']);
        $this->assertSame(3, $this->calls['frankfurter']);
        $this->assertSame(0, DB::table('published_rates')->count());
    }

    public function test_an_answer_in_a_shape_not_recognised_writes_nothing(): void
    {
        $bodies = [
            '<html><body>Maintenance</body></html>',
            '{"success":false,"message":"Error","data":[]}',
            '{"success":true,"data":{"USD":"160.9988"}}',
            // Numbers where the bank writes text: not read as floats, so not read at all.
            '{"success":true,"data":[{"buying":160.9988,"selling":162.6088,"weighted_average":160.9988,"date":"2026-11-04","currency":{"code":"USD"}}]}',
            // Another day than the one asked for.
            $this->nbe('2026-11-03', ['USD' => ['160.9988', '162.6088', '160.9988']]),
            // One good currency and one without its code: the whole day is refused.
            '{"success":true,"data":[{"buying":"160.9988","selling":"162.6088","weighted_average":"160.9988","date":"2026-11-04","currency":{"code":"USD"}},'
                . '{"buying":"1.2385","selling":"1.2756","weighted_average":"1.2571","date":"2026-11-04"}]}',
        ];
        $this->serve([
            'nbe' => fn (string $date, int $call) => Http::response($bodies[$call - 1]),
            'frankfurter' => fn (string $date, int $call) => Http::response($call === 1
                ? '{"rates":{"ETB":161.77}}'
                : '[{"date":"2026-11-04","base":"EUR","quote":"ETB","rate":181.0}]'),
        ]);

        foreach ($bodies as $ignored) {
            $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('2026-11-04: failed, 0 rates')->assertSuccessful();
        }
        $this->artisan('ledgerly:import-rates', ['--source' => 'frankfurter'])->expectsOutputToContain('frankfurter 2026-11-04: unrecognised, 0 rates')->assertSuccessful();
        $this->artisan('ledgerly:import-rates', ['--source' => 'frankfurter'])->expectsOutputToContain('frankfurter 2026-11-04: unrecognised, 0 rates')->assertSuccessful();
        $this->assertSame(count($bodies), $this->calls['nbe']);
        $this->assertSame(0, DB::table('published_rates')->count());
    }

    public function test_a_rate_that_moved_more_than_a_quarter_is_held_back_until_an_operator_forces_the_day(): void
    {
        $this->serve(['nbe' => fn (string $date) => Http::response($this->nbe($date, $date === '2026-11-03'
            ? ['USD' => ['160.9988', '162.6088', '160.9988'], 'EUR' => ['179.7713', '181.569', '180.6702']]
            : ['USD' => ['240.0000', '242.4000', '240.0000'], 'EUR' => ['180.1000', '181.9000', '181.0000']]))]);

        $this->travelTo(Carbon::parse('2026-11-03 12:00:00', 'UTC'));
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('nbe 2026-11-03: kept, 6 rates')->assertSuccessful();

        // The next day the dollar reads half as much again: held back; the euro, which moved a little, is kept.
        $this->travelTo(Carbon::parse('2026-11-04 12:00:00', 'UTC'));
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('nbe 2026-11-04: kept, 3 rates, 3 held back')->assertSuccessful();
        $day = fn () => DB::table('published_rates')->where(['source' => 'nbe', 'rate_date' => '2026-11-04'])->orderBy('currency')->pluck('currency')->unique()->values()->all();
        $this->assertSame(['EUR'], $day());

        // Checked by an operator and imported by hand.
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe', '--date' => '2026-11-04', '--force' => true])
            ->expectsOutputToContain('nbe 2026-11-04: kept, 6 rates')->assertSuccessful();
        $this->assertSame(['EUR', 'USD'], $day());
        $this->assertSame('240.000000', (string) DB::table('published_rates')->where(['source' => 'nbe', 'rate_date' => '2026-11-04', 'currency' => 'USD', 'figure' => 'buying'])->value('rate'));
    }

    public function test_frankfurters_rates_are_kept_per_dollar_as_written_under_the_day_they_were_published(): void
    {
        $this->serve([
            // Currencies, a metal, a token, the dollar itself and a number written with an exponent.
            // The blend answers per currency with its newest rate: the shilling's is yesterday's, and is kept with the rest.
            'frankfurter' => fn () => Http::response('[{"date":"2026-11-04","base":"USD","quote":"AAVE","rate":0.0079032},'
                . '{"date":"2026-11-04","base":"USD","quote":"ETB","rate":161.77},{"date":"2026-11-04","base":"USD","quote":"EUR","rate":0.89373},'
                . '{"date":"2026-11-03","base":"USD","quote":"KES","rate":129.76},{"date":"2026-11-04","base":"USD","quote":"USD","rate":1.0},'
                . '{"date":"2026-11-04","base":"USD","quote":"VND","rate":2.6315e4},{"date":"2026-11-04","base":"USD","quote":"XAU","rate":2.5e-04}]'),
            // The Central Bank of Kenya has nothing for today yet: Frankfurter answers with yesterday's, dated yesterday.
            'frankfurter_cbk' => fn () => Http::response('[{"date":"2026-11-03","base":"USD","quote":"EUR","rate":0.8921},{"date":"2026-11-03","base":"USD","quote":"KES","rate":129.2}]'),
        ]);

        $this->artisan('ledgerly:import-rates')
            ->expectsOutputToContain('frankfurter 2026-11-04: kept, 4 rates')
            ->expectsOutputToContain('frankfurter_cbk 2026-11-03: kept, 2 rates')->assertSuccessful();

        $kept = fn (string $source) => DB::table('published_rates')->where('source', $source)->orderBy('currency')->get()
            ->map(fn ($r) => "{$r->rate_date}|{$r->base_currency}|{$r->currency}|{$r->figure}|{$r->rate}")->all();
        $this->assertSame(['2026-11-04|USD|ETB|reference|161.770000', '2026-11-04|USD|EUR|reference|0.893730',
            '2026-11-04|USD|KES|reference|129.760000', '2026-11-04|USD|VND|reference|26315.000000'], $kept('frankfurter'));
        $this->assertSame(['2026-11-03|USD|EUR|reference|0.892100', '2026-11-03|USD|KES|reference|129.200000'], $kept('frankfurter_cbk'));
        $this->assertContains('https://api.frankfurter.dev/v2/rates?date=2026-11-04&base=USD', $this->asked);
        $this->assertContains('https://api.frankfurter.dev/v2/providers/CBK/rates?date=2026-11-04&base=USD', $this->asked);

        // The blend's day is in: not asked for again. The Kenyan bank's is not yet: asked for until it is.
        $this->artisan('ledgerly:import-rates')->assertSuccessful();
        $this->assertSame(1, $this->calls['frankfurter']);
        $this->assertSame(2, $this->calls['frankfurter_cbk']);
    }

    public function test_when_the_national_bank_fails_its_figures_come_through_frankfurter_under_their_own_name(): void
    {
        $this->serve([
            'nbe' => fn () => Http::response('', 500),
            'frankfurter_nbe' => fn (string $date) => Http::response('[{"date":"' . $date . '","base":"USD","quote":"ETB","rate":161.4935},{"date":"' . $date . '","base":"USD","quote":"EUR","rate":0.91606}]'),
        ]);

        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('frankfurter_nbe 2026-11-04: kept, 2 rates')->assertSuccessful();
        $this->assertSame(3, $this->calls['nbe']);
        Sleep::assertSleptTimes(2);
        $this->assertSame(0, DB::table('published_rates')->where('source', 'nbe')->count());
        $this->assertSame(['ETB|161.493500', 'EUR|0.916060'], DB::table('published_rates')->where(['source' => 'frankfurter_nbe', 'rate_date' => '2026-11-04'])
            ->orderBy('currency')->get()->map(fn ($r) => "{$r->currency}|{$r->rate}")->all());
        $this->assertContains('https://api.frankfurter.dev/v2/providers/NBE/rates?date=2026-11-04&base=USD', $this->asked);

        // The next hour the bank itself is asked again; its own figures then stand beside the copy.
        $this->serve(['nbe' => fn (string $date) => Http::response($this->nbe($date, ['USD' => ['160.9988', '162.6088', '160.9988']]))]);
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('nbe 2026-11-04: kept, 3 rates')->assertSuccessful();
    }

    public function test_frankfurters_copy_of_another_day_does_not_stand_in(): void
    {
        $this->serve([
            'nbe' => fn () => Http::response('', 500),
            'frankfurter_nbe' => fn () => Http::response('[{"date":"2026-11-03","base":"USD","quote":"ETB","rate":161.4935}]'),
        ]);

        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->expectsOutputToContain('frankfurter_nbe 2026-11-04: failed, 0 rates')->assertSuccessful();
        $this->assertSame(0, DB::table('published_rates')->count());
    }

    public function test_days_missed_are_caught_up_a_few_at_a_time_and_empty_days_are_not_asked_for_twice(): void
    {
        config(['rates.backfill_per_run' => 2]);
        $this->serve(['nbe' => fn (string $date) => Http::response($this->nbe($date, $date === '2026-11-03' ? [] : ['USD' => ['160.9988', '162.6088', '160.9988']]))]);
        $days = fn () => array_values(array_map(fn (string $url) => substr($url, -10), array_filter($this->asked, fn (string $url) => str_contains($url, 'nbe.gov.et'))));

        // Today, then the two working days before it; Tuesday the 3rd turns out to be a day without rates.
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->assertSuccessful();
        $this->assertSame(['2026-11-04', '2026-11-03', '2026-11-02'], $days());

        // The next run goes further back, past the weekend, and leaves the empty Tuesday alone.
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->assertSuccessful();
        $this->assertSame(['2026-11-04', '2026-11-03', '2026-11-02', '2026-10-30', '2026-10-29'], $days());
        $this->assertSame(['2026-10-29', '2026-10-30', '2026-11-02', '2026-11-04'],
            DB::table('published_rates')->where('source', 'nbe')->distinct()->orderBy('rate_date')->pluck('rate_date')->map(fn ($d) => (string) $d)->all());

        // Never before the first day set for catching up.
        config(['rates.backfill_from' => '2026-10-29']);
        $this->artisan('ledgerly:import-rates', ['--source' => 'nbe'])->assertSuccessful();
        $this->assertCount(5, $days());
    }

    public function test_switched_off_nothing_is_fetched_and_a_wrong_option_is_refused(): void
    {
        $this->serve([]);
        config(['rates.import' => false]);
        $this->artisan('ledgerly:import-rates')->expectsOutputToContain('off')->assertSuccessful();
        $this->assertSame([], $this->asked);

        config(['rates.import' => true]);
        $this->artisan('ledgerly:import-rates', ['--date' => '04/11/2026'])->assertFailed();
        $this->artisan('ledgerly:import-rates', ['--date' => '2023-12-31'])->assertFailed();
        $this->artisan('ledgerly:import-rates', ['--source' => 'somewhere'])->assertFailed();
        $this->assertSame([], $this->asked);
    }

    /**
     * Answers every request the import makes, by source: 'nbe', 'frankfurter' (the blend), 'frankfurter_nbe' and
     * 'frankfurter_cbk' (one bank through Frankfurter). A source not named answers "nothing published". Any other
     * address fails the test.
     *
     * @param array<string, callable(string, int): mixed> $answers given the day asked for and the number of the request
     */
    private function serve(array $answers): void
    {
        $faked = $this->answers !== null;
        $this->answers = $answers;
        if ($faked) {
            return;   // the one fake below answers from what is set now
        }
        Http::preventStrayRequests();
        Http::fake(function (Request $request) {
            $answers = (array) $this->answers;
            $url = $request->url();
            $this->asked[] = $url;
            $source = match (true) {
                str_starts_with($url, 'https://api.nbe.gov.et/api/filter-exchange-rates?') => 'nbe',
                str_starts_with($url, 'https://api.frankfurter.dev/v2/rates?') => 'frankfurter',
                str_starts_with($url, 'https://api.frankfurter.dev/v2/providers/NBE/rates?') => 'frankfurter_nbe',
                str_starts_with($url, 'https://api.frankfurter.dev/v2/providers/CBK/rates?') => 'frankfurter_cbk',
                default => $this->fail("The import asked for something else: {$url}"),
            };
            parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
            $call = $this->calls[$source] = ($this->calls[$source] ?? 0) + 1;
            if (! isset($answers[$source])) {
                return Http::response($source === 'nbe' ? '{"success":true,"message":"OK","status":200,"data":[]}' : '[]');
            }

            return $answers[$source]((string) $query['date'], $call);
        });
    }

    /**
     * The National Bank of Ethiopia's answer for a day, in its own shape (fetched 10 Dec 2026).
     *
     * @param array<string, array{0: string, 1: string, 2: string}> $rates buying, selling and weighted average by currency
     */
    private function nbe(string $date, array $rates): string
    {
        $data = [];
        foreach ($rates as $code => [$buying, $selling, $average]) {
            $data[] = ['id' => '01m9ccr8fgavez4pb5tn305g5n', 'currency_id' => '01hccadrapzdjbbxb2pgdgfkbp', 'buying' => $buying, 'selling' => $selling,
                'date' => $date, 'weighted_average' => $average, 'currency' => ['id' => '01hccadrapzdjbbxb2pgdgfkbp', 'name' => "CURRENCY {$code}", 'code' => $code]];
        }

        return (string) json_encode(['success' => true, 'message' => 'OK', 'status' => 200, 'data' => $data]);
    }
}
