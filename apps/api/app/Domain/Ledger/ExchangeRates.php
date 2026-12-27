<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Rates\PublishedRates;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Exchange rates of a company (database/schema/012_currencies.sql), as base-currency units for one unit of a foreign
 * currency. A document takes the rate of its own date (IAS 21: the spot rate at the date of the transaction) and
 * keeps it, so a later correction of the rate never changes a posted document.
 *
 * Where the rate comes from when none is typed on the document, in this order:
 *   1. the rate the company entered for that very day: its own word always comes first;
 *   2. the official rate its source published, the newest on the day or up to a week before (146, PublishedRates),
 *      unless the company turned official rates off, or entered a rate of its own for that same day or a later one
 *      (the owner's rule of 10 Dec 2026: a rate the company typed for a day wins over the official rate of that day);
 *   3. the company's own newest rate of the week before.
 * Nothing published is ever copied into the company's rates.
 */
final class ExchangeRates
{
    /** A rate older than this is not used without asking: a week covers weekends and public holidays. */
    public const MAX_AGE_DAYS = 7;

    public function __construct(private readonly PublishedRates $published)
    {
    }

    /**
     * The rate a document in $currency dated $date uses. The base currency is always 1. A foreign currency must be
     * one the company works in; the rate is the one given, or else the company's rate for that date.
     *
     * @throws ValidationException when the currency is not turned on, or no recent rate exists and none was given
     */
    public function forDocument(Company $company, string $currency, string $date, ?string $given): string
    {
        if ($currency === $company->base_currency) {
            return '1';
        }
        if (! $this->isEnabled($company->getKey(), $currency)) {
            throw ValidationException::withMessages(['currency' => [
                "{$currency} is not one of this company's currencies. An owner or admin can add it under Settings, Accounting.",
            ]]);
        }
        if ($given !== null && $given !== '') {
            return $given;
        }

        $rate = $this->on($company->getKey(), $currency, $date, $company);
        if ($rate === null) {
            throw ValidationException::withMessages(['fx_rate' => [
                "There is no {$currency} rate for {$date} or the week before. Enter the rate, or add it under Currencies.",
            ]]);
        }

        return $rate['rate'];
    }

    /**
     * The rate for $date when none is typed: the company's own for that day, else the official one, else the company's
     * newest of the week before. 'origin' says whose it is ('company' or 'official'); an official rate comes with its
     * source in words, and 'reference' when it is the international blend and no central bank's own figure.
     *
     * $company is the company of $companyId when the caller has it; otherwise the one the request works in is used.
     * Without either (a job outside any company) only the company's own rates are looked at.
     *
     * @return array{rate: string, rate_date: string, origin: 'company'|'official', source_label: ?string, reference: bool}|null
     */
    public function on(string $companyId, string $currency, string $date, ?Company $company = null): ?array
    {
        $day = new DateTimeImmutable($date);
        $from = $day->modify('-' . self::MAX_AGE_DAYS . ' days')->format('Y-m-d');
        $to = $day->format('Y-m-d');
        $row = DB::table('exchange_rates')
            ->where(['company_id' => $companyId, 'currency' => $currency])
            ->whereBetween('rate_date', [$from, $to])
            ->orderByDesc('rate_date')
            ->first(['rate', 'rate_date']);
        $own = $row === null ? null
            : ['rate' => (string) $row->rate, 'rate_date' => (string) $row->rate_date, 'origin' => 'company', 'source_label' => null, 'reference' => false];
        if ($own !== null && $own['rate_date'] === $to) {
            return $own;
        }

        if ($company === null || $company->getKey() !== $companyId) {
            $current = app(CurrentCompany::class);
            $company = $current->has() && $current->id() === $companyId ? $current->get() : null;
        }
        $official = $company === null ? null : $this->published->official($company, $currency, $from, $to);
        // An official rate does not come back over one the company entered for the same day or since.
        if ($official !== null && ($own === null || $own['rate_date'] < $official['rate_date'])) {
            return ['rate' => $official['rate'], 'rate_date' => $official['rate_date'], 'origin' => 'official',
                'source_label' => $official['source_label'], 'reference' => $official['reference']];
        }

        return $own;
    }

    public function isEnabled(string $companyId, string $currency): bool
    {
        return DB::table('company_currencies')->where(['company_id' => $companyId, 'currency' => $currency, 'is_enabled' => true])->exists();
    }
}
