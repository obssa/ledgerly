<?php

declare(strict_types=1);

namespace App\Domain\Tenancy\Support;

use App\Domain\Ledger\Currency;
use InvalidArgumentException;
use JsonException;

/**
 * A country pack is data, not code: tax rates, tax rules, calendars and the e-invoicing connector for one
 * country, on top of the shared IFRS for SMEs chart. Adding a country = a new JSON file + one connector class.
 *
 * Evenbooks works in every country: a country without its own pack gets the default pack (_default.json),
 * where the company picks its currency and enters its own tax rates. An industry template
 * (_industries.json) then adds the accounts that type of business needs.
 */
final readonly class CountryPack
{
    /** System accounts the posting code relies on; every pack must provide them. */
    public const REQUIRED_SYSTEM_KEYS = [
        'accounts_receivable', 'accounts_payable', 'vat_payable', 'vat_receivable', 'inventory', 'cogs',
        'sales', 'retained_earnings', 'opening_balance_equity', 'fx_gain_loss', 'bank_charges', 'undeposited_funds',
        'grni', 'inventory_adjustment', 'bad_debt', 'rounding', 'withholding_payable', 'withholding_receivable', 'cash_over_short',
    ];

    /** Accounting frameworks and the chart template each one uses by default. */
    public const FRAMEWORKS = ['ifrs_sme'];

    private const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];

    /**
     * @param list<array{code: string, name: string, type: string, subtype?: string, system_key?: string}> $accounts
     * @param list<array{code: string, name: string, kind: string, rate: string, effective_from: string}> $taxRates
     * @param list<string|array{name: string, works_like: string}> $paymentMethods how money is paid in the country: a built-in
     *        kind by its name ("bank_transfer"), or one of the country's own, by the name people know it by and the kind it
     *        works like (a mobile-money wallet: "Telebirr")
     */
    public function __construct(
        public string $countryCode,
        public string $name,
        public string $baseCurrency,
        public string $framework,
        public string $chartTemplate,
        public array $calendars,
        public int $defaultFiscalYearStartMonth,
        public array $languages,
        public string $taxIdPattern,
        public array $accounts,
        public array $taxRates,
        public array $einvoicing,
        public array $paymentMethods,
        public string $timezone = 'UTC',
        public array $rules = [],
        public bool $localised = true,   // false = the default pack, for a country with no pack of its own
        public string $taxIdLabel = 'Tax ID',
        public array $fiscalYear = [],
        /** Banks and mobile-money wallets of the country, by the names people write: a chart account so named is probably money in one. */
        public array $bankNames = [],
        /**
         * Where the country's official exchange rates come from (146): source 'nbe' (the National Bank of Ethiopia, with
         * the figure offered unless the company chooses another) or 'frankfurter' (the international reference rates;
         * with a provider, the country's own central bank as Frankfurter carries it, and its name for the screen).
         *
         * @var array{source: string, figure?: string, provider?: string, name?: string}
         */
        public array $exchangeRates = ['source' => 'frankfurter'],
    ) {
    }

    public static function load(string $countryCode, ?string $directory = null): self
    {
        $directory ??= dirname(__DIR__, 4) . '/database/country-packs';
        $code = strtoupper($countryCode);

        if (preg_match('/^[A-Z]{2}$/', $code) !== 1) {
            throw new InvalidArgumentException("Not an ISO 3166-1 alpha-2 country code: {$countryCode}");
        }

        $localised = is_file("{$directory}/{$code}.json");
        $pack = self::readJson($localised ? "{$directory}/{$code}.json" : "{$directory}/_default.json");
        if (! $localised) {
            $pack['country_code'] = $code;
            $pack['name'] = $code;
        }
        $template = $pack['chart_template'] ?? 'ifrs_sme';
        $base = self::readJson("{$directory}/_chart_{$template}.json");

        $instance = new self(
            countryCode: $pack['country_code'],
            name: $pack['name'],
            baseCurrency: Currency::normalise($pack['base_currency']),
            framework: $pack['framework'] ?? 'ifrs_sme',
            chartTemplate: $template,
            calendars: $pack['calendars'],
            defaultFiscalYearStartMonth: (int) $pack['default_fiscal_year_start_month'],
            languages: $pack['languages'],
            taxIdPattern: $pack['tax_id_pattern'],
            accounts: array_merge($base['accounts'], $pack['extra_accounts'] ?? []),
            taxRates: $pack['tax_rates'],
            einvoicing: $pack['einvoicing'] ?? [],
            paymentMethods: $pack['payment_methods'] ?? [],
            timezone: $pack['timezone'] ?? 'UTC',
            rules: $pack['rules'] ?? [],
            localised: $localised,
            taxIdLabel: $pack['tax_id_label'] ?? 'Tax ID',
            fiscalYear: $pack['fiscal_year'] ?? [],
            bankNames: array_values(array_filter($pack['bank_names'] ?? [], 'is_string')),
            exchangeRates: array_intersect_key($pack['exchange_rates'] ?? ['source' => 'frankfurter'], array_flip(['source', 'figure', 'provider', 'name'])),
        );
        $instance->validate();

        return $instance;
    }

    /**
     * The chart for a company: base chart + country accounts + the accounts of its industry template. A company that
     * brings its own chart ($own) gets only the system accounts, the ones the posting code needs (receivables,
     * payables, tax, stock, retained earnings...); it renames and re-codes them and adds the rest itself.
     *
     * @return list<array{code: string, name: string, type: string, subtype?: string, system_key?: string}>
     */
    public function accountsFor(?string $industry, ?string $directory = null, bool $own = false): array
    {
        if ($own) {
            return array_values(array_filter($this->accounts, fn (array $a) => isset($a['system_key'])));
        }
        if ($industry === null || $industry === '') {
            return $this->accounts;
        }

        $accounts = array_merge($this->accounts, self::industries($directory)[$industry]['accounts']
            ?? throw new InvalidArgumentException("Unknown industry: {$industry}"));
        usort($accounts, fn (array $a, array $b) => strcmp($a['code'], $b['code']));

        return $accounts;
    }

    /** @return array<string, array{name: string, tracks_inventory: bool, accounts: list<array<string, string>>}> */
    public static function industries(?string $directory = null): array
    {
        $directory ??= dirname(__DIR__, 4) . '/database/country-packs';

        return self::readJson("{$directory}/_industries.json")['industries'];
    }

    /** Countries with their own pack (tax rates, rules, e-invoicing). Every other country uses the default pack. */
    public static function available(?string $directory = null): array
    {
        $directory ??= dirname(__DIR__, 4) . '/database/country-packs';

        return array_values(array_map(
            fn (string $file) => basename($file, '.json'),
            array_filter(glob("{$directory}/*.json") ?: [], fn (string $f) => ! str_starts_with(basename($f), '_')),
        ));
    }

    public function isValidTaxId(string $taxId): bool
    {
        return preg_match('~' . str_replace('~', '\~', $this->taxIdPattern) . '~', $taxId) === 1;
    }

    private function validate(): void
    {
        if (! in_array($this->framework, self::FRAMEWORKS, true)) {
            throw new InvalidArgumentException("{$this->countryCode}: unknown accounting framework {$this->framework}");
        }

        $codes = [];
        $keys = [];

        foreach ($this->accounts as $account) {
            if (! in_array($account['type'], self::ACCOUNT_TYPES, true)) {
                throw new InvalidArgumentException("{$this->countryCode}: account {$account['code']} has invalid type {$account['type']}");
            }
            if (isset($codes[$account['code']])) {
                throw new InvalidArgumentException("{$this->countryCode}: duplicate account code {$account['code']}");
            }
            $codes[$account['code']] = true;

            if (isset($account['system_key'])) {
                if (isset($keys[$account['system_key']])) {
                    throw new InvalidArgumentException("{$this->countryCode}: duplicate system key {$account['system_key']}");
                }
                $keys[$account['system_key']] = true;
            }
        }

        $missing = array_diff(self::REQUIRED_SYSTEM_KEYS, array_keys($keys));
        if ($missing !== []) {
            throw new InvalidArgumentException("{$this->countryCode}: missing system accounts " . implode(', ', $missing));
        }

        foreach ($this->taxRates as $rate) {
            if (! is_numeric($rate['rate']) || $rate['rate'] < 0 || $rate['rate'] >= 1) {
                throw new InvalidArgumentException("{$this->countryCode}: tax rate {$rate['code']} must be between 0 and 1");
            }
        }

        // 173: a built-in kind, or one of the country's own that works like one.
        foreach ($this->paymentMethods as $m) {
            $fits = is_string($m) ? in_array($m, \App\Domain\Banking\PaymentMethods::KINDS, true)
                : (is_array($m) && is_string($m['name'] ?? null) && trim($m['name']) !== '' && mb_strlen($m['name']) <= 40
                    && in_array($m['works_like'] ?? null, \App\Domain\Banking\PaymentMethods::KINDS, true));
            if (! $fits) {
                throw new InvalidArgumentException("{$this->countryCode}: a payment method is a built-in kind or a name with the kind it works like");
            }
        }

        $rates = $this->exchangeRates;
        $known = match ($rates['source'] ?? null) {
            'nbe' => in_array($rates['figure'] ?? null, ['weighted_average', 'buying', 'selling'], true) && ! isset($rates['provider']) && is_string($rates['name'] ?? null),
            // A provider is a central bank by its Frankfurter key, and always comes with the name the screen shows.
            'frankfurter' => ! isset($rates['figure']) && (! isset($rates['provider'])
                || (is_string($rates['provider']) && preg_match('/^[A-Z]{2,12}$/', $rates['provider']) === 1 && is_string($rates['name'] ?? null) && $rates['name'] !== '')),
            default => false,
        };
        if (! $known) {
            throw new InvalidArgumentException("{$this->countryCode}: exchange_rates names no known source of official rates");
        }
    }

    /**
     * The country's own payment methods, each working like a built-in kind (Ethiopia: Telebirr and CBE Birr, like mobile
     * money), which a new company gets beside the six built in (173).
     *
     * @return list<array{name: string, works_like: string}>
     */
    public function ownPaymentMethods(): array
    {
        return array_values(array_map(fn (array $m) => ['name' => trim($m['name']), 'works_like' => $m['works_like']],
            array_filter($this->paymentMethods, 'is_array')));
    }

    /** @return array<string, mixed> */
    private static function readJson(string $path): array
    {
        if (! is_file($path)) {
            throw new InvalidArgumentException("Country pack not found: {$path}");
        }

        try {
            return json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException $e) {
            throw new InvalidArgumentException("Invalid JSON in {$path}: {$e->getMessage()}", 0, $e);
        }
    }
}
