<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Tenancy\Models\Company;

/**
 * Module 2 (153): whether the company delivers sales orders in parts on stock-moving delivery notes (071). Off unless
 * switched on in Settings, Sales (companies.settings.delivery_notes): an invoice or a cash sale takes its goods out of
 * stock itself, and any posted one prints a delivery note that moves nothing (DeliveryNotePdf). Schema 153 switched it
 * on for every company that had already recorded a delivery note. Off, no new note is recorded; the notes there are
 * stay readable, printable and voidable.
 */
final class DeliveryNoteSetting
{
    public const OFF = 'Delivery notes that take goods out of stock before the invoice are switched off for this company. '
        . 'Invoice the order and the invoice takes the goods out, or switch them on in Settings, Sales.';

    public static function on(Company $company): bool
    {
        return (bool) ($company->settings['delivery_notes'] ?? false);
    }
}
