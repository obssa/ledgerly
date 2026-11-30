<?php

declare(strict_types=1);

namespace App\Support;

use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;

/**
 * When a link sent to a customer stops working (quote links 065, invoice links 099): the document's last day, but at
 * least a day and at most 90 days from now.
 *
 * "Now" is the database's: quote_link_issue() and invoice_link_issue() check the end against their own now(), which
 * is when the request's transaction began, a little before PHP's clock reads it. Measured from PHP's clock, a link
 * capped at 90 days ended a few milliseconds past the database's limit and was refused (a 500 on sending a quote
 * valid for more than 90 days). The cap is a minute short of 90 days for the same reason.
 */
final class LinkExpiry
{
    public static function clamp(DateTimeInterface $until): CarbonImmutable
    {
        $now = CarbonImmutable::parse((string) DB::selectOne('SELECT now() AS t')->t);
        $end = CarbonImmutable::instance($until);

        return $end->max($now->addDay())->min($now->addDays(90)->subMinute());
    }
}
