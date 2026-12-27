<?php

declare(strict_types=1);

namespace App\Http\Controllers\Concerns;

use App\Domain\Tenancy\Support\CountryPack;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Support\Countries;
use App\Support\Website;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** What customers and suppliers share: an address shape, a website, and a tax ID checked against their own country. */
trait ContactRules
{
    /** @return array<string, list<string>> rules for one address field */
    protected static function addressRules(string $field): array
    {
        return [
            $field => ['sometimes', 'array:line1,line2,city,region,postal_code,country'],
            "{$field}.line1" => ['nullable', 'string', 'max:200'],
            "{$field}.line2" => ['nullable', 'string', 'max:200'],
            "{$field}.city" => ['nullable', 'string', 'max:100'],
            "{$field}.region" => ['nullable', 'string', 'max:100'],
            "{$field}.postal_code" => ['nullable', 'string', 'max:20'],
            // One of the ISO countries (Countries), by its two-letter code in any case: kept upper-case (tidyContact).
            "{$field}.country" => ['nullable', 'string', 'size:2', function (string $attribute, mixed $value, \Closure $fail): void {
                if ($value !== null && ! Countries::isCountry((string) $value)) {
                    $fail('Choose a country from the list.');
                }
            }],
        ];
    }

    /**
     * A phone value that is only some country's calling code ("+251", "+1 268", "+"): no number has at most four digits
     * after its "+". The web form sends none for it; any other caller's is read the same way (27 Dec 2026).
     */
    public static function isOnlyCallingCode(mixed $value): bool
    {
        if (! is_string($value)) {
            return false;
        }
        $v = trim($value);

        return preg_match('/^\+[0-9 ]*$/', $v) === 1 && strlen((string) preg_replace('/\D/', '', $v)) <= 4;
    }

    /**
     * Before the rules run: each named phone field ("phone", "payout.mobile_money_number") that holds only a calling
     * code is taken as none, so it is cleared rather than refused as too short.
     *
     * @param list<string> $fields
     */
    protected static function withoutBareCallingCodes(Request $request, array $fields): void
    {
        foreach ($fields as $field) {
            [$top, $part] = array_pad(explode('.', $field, 2), 2, null);
            $value = $request->input($top);
            if ($part === null) {
                if (self::isOnlyCallingCode($value)) {
                    $request->merge([$top => null]);
                }
            } elseif (is_array($value) && self::isOnlyCallingCode($value[$part] ?? null)) {
                $value[$part] = null;
                $request->merge([$top => $value]);
            }
        }
    }

    /**
     * Drops empty parts of the given object fields, writes the website in full ("example.com" -> "https://example.com")
     * and checks the tax ID's format for the contact's own country: a Kenyan supplier has a KRA PIN, not an Ethiopian
     * TIN. Without an address country, the company's country is meant.
     */
    protected static function tidyContact(array $data, CurrentCompany $current, array $objectFields): array
    {
        foreach (['address', 'delivery_address'] as $f) {
            if (isset($data[$f]['country']) && is_string($data[$f]['country'])) {
                $data[$f]['country'] = strtoupper(trim($data[$f]['country']));
            }
        }
        if (array_key_exists('website', $data)) {
            $data['website'] = Website::normalise($data['website']);
        }
        if (! empty($data['tax_id'])) {
            $country = $data['address']['country'] ?? null;
            $pack = CountryPack::load(is_string($country) && $country !== '' ? $country : $current->get()->country_code);
            if (! $pack->isValidTaxId($data['tax_id'])) {
                throw ValidationException::withMessages(['tax_id' => ["The {$pack->taxIdLabel} format is not valid for this country."]]);
            }
        }
        foreach ($objectFields as $f) {
            if (array_key_exists($f, $data)) {
                $data[$f] = array_filter($data[$f] ?? [], fn ($v) => $v !== null && $v !== '');
            }
        }

        return $data;
    }

    /** @return array<string, list<mixed>> the usual term (109): one of the company's terms in use (row-level security scopes the lookup) */
    protected static function termsRules(): array
    {
        return ['payment_terms_id' => ['sometimes', 'nullable', 'uuid', \Illuminate\Validation\Rule::exists('payment_terms', 'id')->where('is_active', true)]];
    }

    /**
     * The term and the days kept in step: a term gives its days (30 for a day of the month); days alone (an import, an
     * older client) take the company's term of those days when there is one.
     *
     * @param array<string, mixed> $data @return array<string, mixed>
     */
    protected static function withTerms(array $data, bool $creating): array
    {
        if (! empty($data['payment_terms_id'])) {
            $term = \App\Domain\Sales\Models\PaymentTerm::query()->find($data['payment_terms_id']);
            $data['payment_terms_days'] = $term?->kind === 'days' ? (int) $term->days : 30;
        } elseif (! array_key_exists('payment_terms_id', $data) && ($creating || array_key_exists('payment_terms_days', $data))) {
            $days = (int) ($data['payment_terms_days'] ?? 30);
            $data['payment_terms_id'] = \App\Domain\Sales\Models\PaymentTerm::query()->where(['kind' => 'days', 'days' => $days, 'is_active' => true])
                ->orderByRaw('length(name)')->value('id');
        }

        return $data;
    }
}
