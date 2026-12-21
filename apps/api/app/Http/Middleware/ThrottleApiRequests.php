<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Illuminate\Cache\RateLimiter;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Cache;

/**
 * The general API limit (the `api` limiter, 300 requests a minute per signed-in person), counted in its own store.
 *
 * On a host without Redis the cache lives in the database, on a connection of its own (SECURITY.md finding 25). For
 * the general limit that meant a second database connection and a locked counter row on every call; the calls of one
 * page then waited for each other on that row. This limit is a guard against runaway clients, so it is counted in
 * files (config security.api_limiter_store). The sign-in limits (`auth`, 10 a minute) stay in the database, where
 * parallel attempts cannot slip past each other.
 */
final class ThrottleApiRequests extends ThrottleRequests
{
    public function __construct(RateLimiter $shared)
    {
        $store = config('security.api_limiter_store');
        if (! is_string($store) || $store === '') {
            parent::__construct($shared);

            return;
        }

        $own = new RateLimiter(Cache::store($store));
        if (($api = $shared->limiter('api')) !== null) {
            $own->for('api', $api);
        }
        parent::__construct($own);
    }
}
