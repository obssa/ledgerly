<?php

namespace App\Domain\Tax;

use App\Domain\Tenancy\Models\Company;
use App\Support\DateFormat;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * What a company's VAT registration (Settings, Accounting) turns on, and from which day (120): VAT on its sales, the
 * VAT on its purchases reclaimed rather than kept in the cost, VAT returns and their reminders, and "Tax invoice" on
 * its invoices. Without a registration date the company is registered from the start of its books.
 */
final class VatRegistration
{
    /** The documents that charge a customer tax. A credit note follows the invoice it corrects, so it is not here. */
    public const SALES = ['invoice', 'sales_receipt', 'quote', 'sales_order'];

    /** Registered for VAT on that day. */
    public static function on(Company $company, string $date): bool
    {
        $since = self::since($company);

        return $since !== null && $since <= $date;
    }

    /** The first day the registration counts ('0001-01-01' for the start of the books), or null when not registered. */
    public static function since(Company $company): ?string
    {
        if (! $company->vat_registered) {
            return null;
        }

        return $company->vat_registered_on?->format('Y-m-d') ?? '0001-01-01';
    }

    /**
     * A sale carries VAT only while the company is registered for it: a company that is not cannot charge VAT, and
     * cannot call a sale zero-rated or exempt either (those are VAT treatments too). Out of scope of tax, nothing is checked.
     *
     * @param  array<string, mixed>  $data  the document as saved: its issue_date, tax_mode and lines
     */
    public static function assertSale(Company $company, string $type, array $data, ?string $date = null): void
    {
        if (! in_array($type, self::SALES, true) || ($data['tax_mode'] ?? null) === 'out_of_scope') {
            return;
        }
        $date = (string) ($data['issue_date'] ?? $date ?? now()->format('Y-m-d'));
        $ids = array_values(array_filter(array_column($data['lines'] ?? [], 'tax_rate_id'), 'is_string'));
        if ($ids === [] || self::on($company, $date)) {
            return;
        }
        if (! DB::table('tax_rates')->whereIn('id', $ids)->where('kind', 'vat')->exists()) {
            return;
        }
        $why = $company->vat_registered
            ? 'is registered for VAT from ' . DateFormat::format($company->vat_registered_on, $company) . ', after this date'
            : 'is not registered for VAT';
        throw ValidationException::withMessages(['lines' => ["The company {$why}, so this sale cannot carry a VAT rate. Choose no tax, or set the VAT registration in Settings, Accounting."]]);
    }
}
