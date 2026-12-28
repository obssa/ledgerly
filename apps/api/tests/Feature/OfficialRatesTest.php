<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 146, official exchange rates as a company reads them: the rate its source published is offered when the company has
 * typed none for the day, named with its source and day; the company's own rate of the day always comes first; a
 * typed rate stays; nothing published is copied into the company's rates and no posted document changes. Which
 * source and figure comes from the country pack and the company's own setting, and one company's choice or rates
 * never reach another. The company fixture works in USD with its own rate of 134.523333 for 2 Nov 2026.
 */
final class OfficialRatesTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private User $ownerA;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->ownerA = $this->lastUser;
    }

    public function test_the_companys_own_rate_of_the_day_wins_and_otherwise_the_official_rate_is_offered_with_its_source_and_day(): void
    {
        $this->nbe('2026-11-02', 'USD', '160.9988', '162.6088', '160.9988');

        // 2 Nov: the company typed a rate for that very day.
        $this->rateFor('USD', '2026-11-02')->assertExactJson(['currency' => 'USD', 'rate' => '134.523333', 'rate_date' => '2026-11-02',
            'origin' => 'company', 'source_label' => null, 'reference' => false]);
        // 3 Nov: none typed for the day. The newest of the week are the company's own of the 2nd and the official rate of
        // that same day: the rate the company typed for a day wins over the official rate of that day (10 Dec 2026).
        $this->rateFor('USD', '2026-11-03')->assertExactJson(['currency' => 'USD', 'rate' => '134.523333', 'rate_date' => '2026-11-02',
            'origin' => 'company', 'source_label' => null, 'reference' => false]);
        // An official rate published since comes first: the newest on or before the day.
        $this->nbe('2026-11-03', 'USD', '160.9988', '162.6088', '160.9988');
        $this->rateFor('USD', '2026-11-04')->assertExactJson(['currency' => 'USD', 'rate' => '160.998800', 'rate_date' => '2026-11-03',
            'origin' => 'official', 'source_label' => 'National Bank of Ethiopia, weighted average', 'reference' => false]);
        // A week later it still stands; a day more and there is none to offer.
        $this->rateFor('USD', '2026-11-10')->assertJsonPath('rate', '160.998800')->assertJsonPath('origin', 'official');
        $this->rateFor('USD', '2026-11-11')->assertExactJson(['currency' => 'USD', 'rate' => null, 'rate_date' => null,
            'origin' => null, 'source_label' => null, 'reference' => false]);

        // A rate the company entered since is not pushed aside by an older official one; a newer official one is offered.
        $this->postJson('/api/v1/exchange-rates', ['currency' => 'USD', 'rate_date' => '2026-11-05', 'rate' => '135'], $this->h)->assertCreated();
        $this->rateFor('USD', '2026-11-05')->assertJsonPath('rate', '135.000000')->assertJsonPath('origin', 'company');
        $this->rateFor('USD', '2026-11-06')->assertJsonPath('rate', '135.000000')->assertJsonPath('rate_date', '2026-11-05')->assertJsonPath('origin', 'company');
        $this->nbe('2026-11-06', 'USD', '161.2000', '162.8120', '161.2000');
        $this->rateFor('USD', '2026-11-06')->assertJsonPath('rate', '161.200000')->assertJsonPath('rate_date', '2026-11-06')->assertJsonPath('origin', 'official');
    }

    public function test_a_document_takes_the_official_rate_unless_one_is_typed_and_keeps_it_and_nothing_is_copied(): void
    {
        // Published for the 3rd: newer than the company's own rate of the 2nd.
        $this->nbe('2026-11-03', 'USD', '160.9988', '162.6088', '160.9988');
        $own = fn () => $this->owner()->table('exchange_rates')->where('company_id', $this->c['company'])->count();
        $before = $own();

        $taken = $this->invoice(['issue_date' => '2026-11-03', 'currency' => 'USD'])->assertCreated()->assertJsonPath('fx_rate', '160.998800')->json('id');
        $this->invoice(['issue_date' => '2026-11-03', 'currency' => 'USD', 'fx_rate' => '150.25'])->assertCreated()->assertJsonPath('fx_rate', '150.250000');
        $this->invoice(['issue_date' => '2026-11-02', 'currency' => 'USD'])->assertCreated()->assertJsonPath('fx_rate', '134.523333');   // its own rate of the day
        $this->postJson("/api/v1/invoices/{$taken}/approve", [], $this->h)->assertOk();

        // The official rate is only read: the company's own rates are as they were.
        $this->assertSame($before, $own());
        $this->assertSame(0, $this->owner()->table('exchange_rates')->where('company_id', $this->c['company'])->where('source', '<>', 'manual')->count());

        // The source corrects its figure later: the posted invoice keeps the rate it was booked at.
        $this->owner()->table('published_rates')->where(['source' => 'nbe', 'rate_date' => '2026-11-03'])->update(['rate' => '170']);
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '170.000000');
        $this->assertSame('160.998800', (string) $this->owner()->table('documents')->where('id', $taken)->value('fx_rate'));
        $this->assertSame('160.998800', (string) $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_id' => $taken])->value('fx_rate'));
    }

    public function test_the_company_chooses_the_figure_or_types_its_own_and_the_change_is_audited(): void
    {
        $this->nbe('2026-11-03', 'USD', '160.9988', '162.6088', '160.9988');
        $today = now('Africa/Addis_Ababa')->format('Y-m-d');
        $this->nbe($today, 'USD', '161.4935', '163.1084', '161.4935');

        // The Currencies screen: the source by name, the figures to choose from, the choice, and today's official rate.
        $this->getJson('/api/v1/currencies', $this->h)->assertOk()
            ->assertJsonPath('official.source', 'nbe')
            ->assertJsonPath('official.name', 'National Bank of Ethiopia')
            ->assertJsonPath('official.credit', 'Source: National Bank of Ethiopia')
            ->assertJsonPath('official.figures', ['weighted_average', 'buying', 'selling'])
            ->assertJsonPath('official.setting', ['source' => 'official', 'figure' => 'weighted_average'])
            ->assertJsonPath('official.rates.USD', ['rate' => '161.493500', 'rate_date' => $today,
                'source_label' => 'National Bank of Ethiopia, weighted average', 'reference' => false]);
        $this->settings()->assertJsonPath('rates', ['source' => 'official', 'figure' => 'weighted_average']);

        // Only an owner or admin changes it (company.manage): an accountant, who enters rates, does not.
        $accountant = $this->createUser('Accountant', 'accountant@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $accountant->getKey(), 'role' => 'accountant']);
        $version = $this->settings()->json('version');
        $this->actingAs($accountant, 'sanctum');
        $this->save(['version' => $version, 'rates' => ['figure' => 'selling']])->assertForbidden();
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '160.998800');
        $this->actingAs($this->ownerA, 'sanctum');

        // Selling instead of the weighted average.
        $this->save(['version' => $version, 'rates' => ['figure' => 'middle']])->assertUnprocessable()->assertJsonValidationErrors('rates.figure');
        $this->save(['version' => $version, 'rates' => ['source' => 'sometimes']])->assertUnprocessable()->assertJsonValidationErrors('rates.source');
        $this->save(['version' => $version, 'rates' => ['figure' => 'selling']])->assertOk()->assertJsonPath('rates', ['source' => 'official', 'figure' => 'selling']);
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '162.608800')->assertJsonPath('source_label', 'National Bank of Ethiopia, selling rate');
        $this->getJson('/api/v1/currencies', $this->h)->assertJsonPath('official.rates.USD.rate', '163.108400');

        // "We type our own": only the company's rates are used, as before official rates existed.
        $this->save(['version' => $this->settings()->json('version'), 'rates' => ['source' => 'off']])->assertOk()
            ->assertJsonPath('rates', ['source' => 'off', 'figure' => 'selling']);
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '134.523333')->assertJsonPath('rate_date', '2026-11-02')->assertJsonPath('origin', 'company');
        $this->getJson('/api/v1/currencies', $this->h)->assertJsonPath('official.setting.source', 'off')->assertJsonPath('official.rates', []);
        $this->invoice(['issue_date' => '2026-11-20', 'currency' => 'USD'])->assertUnprocessable()->assertJsonValidationErrors('fx_rate');

        // Back on.
        $this->save(['version' => $this->settings()->json('version'), 'rates' => ['source' => 'official']])->assertOk();
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '162.608800');

        $trail = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_type' => 'company', 'action' => 'updated'])
            ->where('user_id', $this->ownerA->getKey())->orderBy('id')->get(['before', 'after'])
            ->map(fn ($r) => [json_decode($r->before, true)['rates'] ?? null, json_decode($r->after, true)['rates'] ?? null])
            ->filter(fn (array $change) => $change[1] !== null)->values()->all();
        $this->assertEquals([   // equal whatever the order of the keys: the audit log keeps them as jsonb
            [['source' => 'official', 'figure' => 'weighted_average'], ['source' => 'official', 'figure' => 'selling']],
            [['source' => 'official', 'figure' => 'selling'], ['source' => 'off', 'figure' => 'selling']],
            [['source' => 'off', 'figure' => 'selling'], ['source' => 'official', 'figure' => 'selling']],
        ], $trail);
    }

    public function test_a_currency_the_national_bank_does_not_publish_gets_the_international_rate_named_as_such(): void
    {
        $this->putJson('/api/v1/currencies', ['currency' => 'NGN', 'enabled' => true], $this->h)->assertOk();
        $this->putJson('/api/v1/currencies', ['currency' => 'EUR', 'enabled' => true], $this->h)->assertOk();
        // No dollar rate of the company's own here: what is offered is the official one.
        $this->owner()->table('exchange_rates')->where(['company_id' => $this->c['company'], 'currency' => 'USD'])->delete();
        $this->nbe('2026-11-02', 'USD', '160.9988', '162.6088', '160.9988');
        $this->perDollar('frankfurter', '2026-11-02', ['ETB' => '161.77', 'NGN' => '1345.59', 'EUR' => '0.89373']);

        // The naira: 161.77 birr and 1,345.59 naira to the dollar, so one naira is 161.77 / 1345.59 birr, to 6 places.
        $this->rateFor('NGN', '2026-11-03')->assertExactJson(['currency' => 'NGN', 'rate' => '0.120222', 'rate_date' => '2026-11-02',
            'origin' => 'official', 'source_label' => 'Frankfurter, blended from central bank rates', 'reference' => true]);
        // The dollar stays the National Bank's.
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '160.998800')->assertJsonPath('reference', false);

        // A day the bank's own site gave nothing: its weighted average as Frankfurter carries it, said so, and newer.
        $this->perDollar('frankfurter_nbe', '2026-11-03', ['ETB' => '161.4935', 'EUR' => '0.91606']);
        $this->rateFor('USD', '2026-11-03')->assertExactJson(['currency' => 'USD', 'rate' => '161.493500', 'rate_date' => '2026-11-03',
            'origin' => 'official', 'source_label' => 'National Bank of Ethiopia weighted average, via Frankfurter', 'reference' => false]);
        $this->rateFor('EUR', '2026-11-03')->assertJsonPath('rate', '176.291400')->assertJsonPath('source_label', 'National Bank of Ethiopia weighted average, via Frankfurter');
        // On the same day the bank's own figure comes first.
        $this->nbe('2026-11-03', 'USD', '161.0000', '162.6100', '161.0000');
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '161.000000')->assertJsonPath('source_label', 'National Bank of Ethiopia, weighted average');
    }

    public function test_one_companys_choice_and_rates_never_reach_another(): void
    {
        // Published for the 3rd and the 4th: newer than each company's own rate of the 2nd.
        $this->nbe('2026-11-03', 'USD', '160.9988', '162.6088', '160.9988');
        $this->nbe('2026-11-04', 'USD', '161.1000', '162.7110', '161.1000');

        // Company A chooses the selling rate and types its own rate for 3 Nov.
        $this->save(['version' => $this->settings()->json('version'), 'rates' => ['figure' => 'selling']])->assertOk();
        $this->postJson('/api/v1/exchange-rates', ['currency' => 'USD', 'rate_date' => '2026-11-03', 'rate' => '135'], $this->h)->assertCreated();

        // Company B, set up after it, still gets the weighted average, and neither A's rate nor A's choice.
        $b = $this->companyWithRecords('other@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $forB = fn (string $date) => $this->getJson("/api/v1/exchange-rates/for-date?currency=USD&date={$date}", $hb)->assertOk();
        $forB('2026-11-03')->assertJsonPath('rate', '160.998800')->assertJsonPath('source_label', 'National Bank of Ethiopia, weighted average');
        $forB('2026-11-04')->assertJsonPath('rate', '161.100000');

        // B turns official rates off: B is back on its own rate; A is not.
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $hb)->json('version'), 'rates' => ['source' => 'off']], $hb)->assertOk();
        $forB('2026-11-04')->assertJsonPath('rate', '134.523333')->assertJsonPath('origin', 'company');
        // A member of B cannot read or change A's setting.
        $this->getJson('/api/v1/company', $this->h)->assertForbidden();
        $this->putJson('/api/v1/company', ['version' => 'x', 'rates' => ['source' => 'off']], $this->h)->assertForbidden();

        $this->actingAs($this->ownerA, 'sanctum');
        $this->settings()->assertJsonPath('rates', ['source' => 'official', 'figure' => 'selling']);
        $this->rateFor('USD', '2026-11-03')->assertJsonPath('rate', '135.000000')->assertJsonPath('origin', 'company');
        // 4 Nov: the official selling rate of the day, newer than A's own rate of the 3rd.
        $this->rateFor('USD', '2026-11-04')->assertJsonPath('rate', '162.711000')->assertJsonPath('source_label', 'National Bank of Ethiopia, selling rate');
    }

    public function test_a_company_elsewhere_gets_its_central_bank_through_frankfurter_or_else_the_reference_rate(): void
    {
        $kenya = $this->postJson('/api/v1/companies', ['tin' => 'P051234567X', 'phone' => '+254 20 000 0000', 'legal_name' => 'Nairobi Roasters', 'country_code' => 'KE',
            'fiscal_year_start_month' => 1])->assertCreated()->assertJsonPath('base_currency', 'KES')->json('id');
        $hk = ['X-Company-Id' => $kenya];
        foreach (['USD', 'EUR'] as $currency) {
            $this->putJson('/api/v1/currencies', ['currency' => $currency, 'enabled' => true], $hk)->assertOk();
        }
        $this->perDollar('frankfurter_cbk', '2026-11-02', ['KES' => '129.2']);
        $this->perDollar('frankfurter', '2026-11-02', ['KES' => '129.76', 'EUR' => '0.89373']);
        // The National Bank of Ethiopia's figures are not this company's.
        $this->nbe('2026-11-02', 'USD', '160.9988', '162.6088', '160.9988');
        $for = fn (string $currency) => $this->getJson("/api/v1/exchange-rates/for-date?currency={$currency}&date=2026-11-03", $hk)->assertOk();

        // The dollar as the Central Bank of Kenya published it; the euro, which that feed lacks here, from the blend.
        $for('USD')->assertExactJson(['currency' => 'USD', 'rate' => '129.200000', 'rate_date' => '2026-11-02',
            'origin' => 'official', 'source_label' => 'Central Bank of Kenya, via Frankfurter', 'reference' => false]);
        $for('EUR')->assertExactJson(['currency' => 'EUR', 'rate' => '145.189263', 'rate_date' => '2026-11-02',
            'origin' => 'official', 'source_label' => 'Frankfurter, blended from central bank rates', 'reference' => true]);

        $this->getJson('/api/v1/currencies', $hk)->assertOk()
            ->assertJsonPath('official.source', 'frankfurter')
            ->assertJsonPath('official.name', 'Central Bank of Kenya')
            ->assertJsonPath('official.credit', 'Source: Central Bank of Kenya. Rates via Frankfurter')
            ->assertJsonPath('official.figures', [])
            ->assertJsonPath('official.setting', ['source' => 'official', 'figure' => null]);
        // One rate only: there is no figure to choose.
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $hk)->json('version'), 'rates' => ['figure' => 'buying']], $hk)
            ->assertUnprocessable()->assertJsonValidationErrors('rates.figure');
    }

    /** The National Bank of Ethiopia's three figures for a currency on a day, birr per unit, as the import keeps them. */
    private function nbe(string $date, string $currency, string $buying, string $selling, string $average): void
    {
        foreach (['buying' => $buying, 'selling' => $selling, 'weighted_average' => $average] as $figure => $rate) {
            $this->owner()->table('published_rates')->upsert(
                [['source' => 'nbe', 'rate_date' => $date, 'base_currency' => 'ETB', 'currency' => $currency, 'figure' => $figure, 'rate' => $rate]],
                ['source', 'rate_date', 'base_currency', 'currency', 'figure'], ['rate']);
        }
    }

    /** @param array<string, string> $rates units of each currency for one US dollar, as Frankfurter's sources are kept */
    private function perDollar(string $source, string $date, array $rates): void
    {
        foreach ($rates as $currency => $rate) {
            $this->owner()->table('published_rates')->insert(['source' => $source, 'rate_date' => $date, 'base_currency' => 'USD', 'currency' => $currency, 'figure' => 'reference', 'rate' => $rate]);
        }
    }

    private function rateFor(string $currency, string $date): TestResponse
    {
        return $this->getJson("/api/v1/exchange-rates/for-date?currency={$currency}&date={$date}", $this->h)->assertOk();
    }

    private function settings(): TestResponse
    {
        return $this->getJson('/api/v1/company', $this->h)->assertOk();
    }

    /** @param array<string, mixed> $body */
    private function save(array $body): TestResponse
    {
        return $this->putJson('/api/v1/company', $body, $this->h);
    }

    /** @param array<string, mixed> $over */
    private function invoice(array $over): TestResponse
    {
        return $this->postJson('/api/v1/invoices', [
            'contact_id' => $this->c['contact'], 'issue_date' => '2026-11-04', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $this->c['tax_rate']]],
            ...$over,
        ], $this->h);
    }
}
