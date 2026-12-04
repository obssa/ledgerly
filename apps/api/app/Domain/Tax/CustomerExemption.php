<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Support\Facades\DB;

/**
 * A customer marked "Exempt from VAT" (015, with its reason): their sales take the company's VAT exempt rate by
 * default. The forms start each new line on it, and the API gives it to a line sent with no tax choice at all (no
 * tax_rate_id). A rate chosen on a line, "No tax" (null) included, always stands: the default is overridable per line.
 *
 * Only while the company is registered for VAT on the document's date: a company that is not cannot call a sale
 * exempt (120, VatRegistration). Out of scope of tax, no line carries a rate.
 */
final class CustomerExemption
{
    /** The code a country pack gives the VAT exempt rate (ET, KE). */
    public const CODE = 'EXEMPT';

    /**
     * The exempt rate an exempt customer's line takes on that day, or null: the customer is not exempt, the company
     * is not registered for VAT then, or it has no exempt rate in force. The customer is read through the
     * company-scoped model (row-level security), so another company's customer is never found.
     */
    public static function rateId(Company $company, ?string $contactId, string $date): ?string
    {
        if ($contactId === null || $contactId === '' || ! VatRegistration::on($company, $date)) {
            return null;
        }
        if (! Contact::query()->whereKey($contactId)->where('tax_exempt', true)->exists()) {
            return null;
        }

        $id = DB::table('tax_rates')
            ->where(['company_id' => $company->getKey(), 'code' => self::CODE, 'kind' => 'vat'])
            ->where('effective_from', '<=', $date)
            ->where(fn ($q) => $q->whereNull('effective_to')->orWhere('effective_to', '>=', $date))
            ->orderByDesc('effective_from')
            ->value('id');

        return $id === null ? null : (string) $id;
    }

    /**
     * The document's lines with the exempt default given to those sent without a tax choice (no tax_rate_id key).
     *
     * @param  array<string, mixed>  $data  the document as validated: contact_id, issue_date, tax_mode, lines
     * @return array<string, mixed>
     */
    public static function withDefaults(Company $company, array $data, ?string $contactId = null): array
    {
        if (($data['tax_mode'] ?? null) === 'out_of_scope' || ! is_array($data['lines'] ?? null)) {
            return $data;
        }
        $missing = array_keys(array_filter($data['lines'], fn ($l) => is_array($l) && ! array_key_exists('tax_rate_id', $l)));
        if ($missing === []) {
            return $data;
        }
        $rate = self::rateId($company, $contactId ?? (isset($data['contact_id']) ? (string) $data['contact_id'] : null),
            (string) ($data['issue_date'] ?? app(\App\Domain\Tenancy\Support\CurrentCompany::class)->today()));
        if ($rate === null) {
            return $data;
        }
        foreach ($missing as $i) {
            $data['lines'][$i]['tax_rate_id'] = $rate;
        }

        return $data;
    }
}
