<?php

/*
| Official exchange rates (database/schema/146_published_rates.sql), fetched by `php artisan ledgerly:import-rates`,
| which the scheduler runs every hour. Two public sources, neither needing a key:
|
|   nbe          the National Bank of Ethiopia: buying, selling and weighted average, in birr per unit, by day
|   frankfurter  Frankfurter v2: reference rates per US dollar blended from central banks, and each central bank's own
|                figures (a country pack names its bank, database/country-packs)
|
| A request carries the day asked for and a plain client name, never anything of a company or a person. Nothing of a
| response is logged but the source, the day, the status and the number of rates kept.
|
| import            false stops the scheduled import (rates already fetched stay; companies type their own)
| timeout           seconds one request may take
| tries             requests for one day before giving up until the next hour (429, 5xx and no connection are retried)
| backfill_from     the earliest day fetched when catching up on days missed
| backfill_per_run  past days fetched in one run, per source
| max_move          a rate that moved more than this share against the nearest one kept is held back and logged; an
|                   operator imports that day with --force once it is checked
*/

return [
    'import' => filter_var(env('RATES_IMPORT', true), FILTER_VALIDATE_BOOL),
    'user_agent' => 'rates-import/1.0',
    'timeout' => 20,
    'tries' => 3,
    'backfill_from' => '2026-01-01',
    'backfill_per_run' => 5,
    'max_move' => '0.25',
    'sources' => [
        'nbe' => ['url' => env('RATES_NBE_URL', 'https://api.nbe.gov.et/api/filter-exchange-rates')],
        'frankfurter' => ['url' => env('RATES_FRANKFURTER_URL', 'https://api.frankfurter.dev/v2')],
    ],
];
