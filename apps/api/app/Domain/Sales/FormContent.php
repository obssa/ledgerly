<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Tenancy\Models\Company;
use Illuminate\Validation\Rule;

/**
 * What the invoice and bill forms show (Customize: Sales form content, Purchase form content), kept in the
 * company's settings. Each field group is on or off for sales documents and for purchase documents; classes and
 * locations are tracked off, one per transaction, or one per line; up to three custom fields, each for sales, purchases
 * or both, printed or not. The API reads the same settings when it saves, so a field turned off is not stored.
 *
 * The bank deposit and journal entry forms have no document behind them, so they are not a side of the table: each has
 * its own three columns to show or hide, class, location and project, all on until one is turned off (2 Jan 2027).
 */
final class FormContent
{
    /** The field groups, and whether each starts on. */
    public const FIELDS = [
        'service_date' => false,          // a line's service date
        'sku' => false,                   // the item's SKU on each line
        'shipping' => false,              // ship to, ship via, shipping date, tracking no.
        'email_cc_bcc' => true,           // Cc and Bcc beside the customer's email
        'message_on_statement' => false,  // a note the customer's statement shows for the document
        'discount' => false,              // a discount on the whole document
        'deposit' => false,               // a deposit received with the invoice
        'tags' => true,
        'attachments' => true,
        // The sales forms have no account column (the product says where its income goes); on, each line shows it.
        'line_account' => false,
    ];

    public const TRACKING = ['off', 'transaction', 'line'];

    /** The forms with no document behind them whose tracking columns are chosen: a bank deposit, a journal entry. */
    public const FORMS = ['bank_deposit', 'journal'];

    /** Those columns, each a dimension of a line ({kind}_id). Each starts on. */
    public const TRACKED = ['class', 'location', 'project'];

    public const MAX_CUSTOM_FIELDS = 3;

    /**
     * @return array{sales: array<string, bool>, purchases: array<string, bool>, track_classes: string, track_locations: string,
     *               custom_fields: list<array{name: string, sales: bool, purchases: bool, print: bool}>,
     *               bank_deposit: array<string, bool>, journal: array<string, bool>}
     */
    public static function of(Company $company): array
    {
        $s = $company->settings['form_content'] ?? [];
        $side = fn (string $key) => array_map(fn ($d) => (bool) $d, [...self::FIELDS, ...array_intersect_key((array) ($s[$key] ?? []), self::FIELDS)]);
        $columns = fn (string $form) => array_combine(self::TRACKED, array_map(fn (string $kind) => (bool) (((array) ($s[$form] ?? []))[$kind] ?? true), self::TRACKED));

        return [
            'sales' => $side('sales'),
            'purchases' => $side('purchases'),
            'track_classes' => in_array($s['track_classes'] ?? null, self::TRACKING, true) ? $s['track_classes'] : 'off',
            'track_locations' => in_array($s['track_locations'] ?? null, self::TRACKING, true) ? $s['track_locations'] : 'off',
            'custom_fields' => array_values(array_map(fn (array $f) => [
                'name' => (string) $f['name'], 'sales' => (bool) ($f['sales'] ?? true), 'purchases' => (bool) ($f['purchases'] ?? false), 'print' => (bool) ($f['print'] ?? true),
            ], array_filter((array) ($s['custom_fields'] ?? []), fn ($f) => is_array($f) && isset($f['name'])))),
            'bank_deposit' => $columns('bank_deposit'),
            'journal' => $columns('journal'),
        ];
    }

    /** @return array<string, list<mixed>> the request rules for the form_content setting */
    public static function rules(): array
    {
        $rules = [
            'form_content' => ['sometimes', 'array:sales,purchases,track_classes,track_locations,custom_fields,' . implode(',', self::FORMS)],
            'form_content.sales' => ['sometimes', 'array:' . implode(',', array_keys(self::FIELDS))],
            'form_content.purchases' => ['sometimes', 'array:' . implode(',', array_keys(self::FIELDS))],
            'form_content.track_classes' => ['sometimes', Rule::in(self::TRACKING)],
            'form_content.track_locations' => ['sometimes', Rule::in(self::TRACKING)],
            'form_content.custom_fields' => ['sometimes', 'array', 'max:' . self::MAX_CUSTOM_FIELDS],
            'form_content.custom_fields.*.name' => ['required', 'string', 'max:30', 'distinct:ignore_case'],
            'form_content.custom_fields.*.sales' => ['sometimes', 'boolean'],
            'form_content.custom_fields.*.purchases' => ['sometimes', 'boolean'],
            'form_content.custom_fields.*.print' => ['sometimes', 'boolean'],
        ];
        foreach (array_keys(self::FIELDS) as $f) {
            $rules["form_content.sales.{$f}"] = ['sometimes', 'boolean'];
            $rules["form_content.purchases.{$f}"] = ['sometimes', 'boolean'];
        }
        foreach (self::FORMS as $form) {
            $rules["form_content.{$form}"] = ['sometimes', 'array:' . implode(',', self::TRACKED)];
            foreach (self::TRACKED as $kind) {
                $rules["form_content.{$form}.{$kind}"] = ['sometimes', 'boolean'];
            }
        }

        return $rules;
    }

    /** The setting with what was sent laid over what was kept. @param array<string, mixed> $given */
    public static function merge(Company $company, array $given): array
    {
        $now = self::of($company);
        foreach (['sales', 'purchases'] as $side) {
            if (isset($given[$side])) {
                $now[$side] = [...$now[$side], ...array_map(fn ($v) => (bool) $v, $given[$side])];
            }
        }
        foreach (['track_classes', 'track_locations'] as $k) {
            if (isset($given[$k])) {
                $now[$k] = (string) $given[$k];
            }
        }
        foreach (self::FORMS as $form) {
            if (isset($given[$form])) {
                $now[$form] = [...$now[$form], ...array_map(fn ($v) => (bool) $v, array_intersect_key((array) $given[$form], array_flip(self::TRACKED)))];
            }
        }
        if (array_key_exists('custom_fields', $given)) {
            $now['custom_fields'] = array_values(array_map(fn (array $f) => ['name' => trim((string) $f['name']), 'sales' => (bool) ($f['sales'] ?? true),
                'purchases' => (bool) ($f['purchases'] ?? false), 'print' => (bool) ($f['print'] ?? true)], (array) $given['custom_fields']));
        }

        return $now;
    }

    /**
     * The lines of a bank deposit or a journal entry as its form keeps them: a class, location or project the company
     * turned off for that form is not stored, whatever was sent (as a document's field turned off is not).
     *
     * @param array<int|string, mixed> $lines
     * @return array<int|string, mixed>
     */
    public static function tracked(Company $company, string $form, array $lines): array
    {
        $off = array_keys(array_filter(self::of($company)[$form], fn (bool $on) => ! $on));
        if ($off === []) {
            return $lines;
        }

        return array_map(function ($line) use ($off) {
            if (is_array($line)) {
                foreach ($off as $kind) {
                    unset($line["{$kind}_id"]);
                }
            }

            return $line;
        }, $lines);
    }

    /** Whether a kind of document is a purchase (bills, expenses, orders to suppliers, supplier credits). */
    public static function isPurchase(string $type): bool
    {
        return in_array($type, ['bill', 'expense', 'purchase_order', 'vendor_credit'], true);
    }
}
