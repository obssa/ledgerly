<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Support\ClientAddress;
use Closure;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Answers to Evenbooks' own web server say how long PHP took and how much of that was the database (the standard
 * Server-Timing header): `app;dur=84.2, db;dur=12.5;desc="9 queries"`. Times and a count only: never a query, a value
 * or a body. The web app logs calls that took long (src/lib/api.ts), so a slow page can be traced to the call, and the
 * call to PHP or the database, without guessing.
 *
 * Only for the web server (its key, ClientAddress::fromWebServer), which never passes the header on to a browser: a
 * stranger could otherwise compare query counts, for example to learn whether an email has an account.
 */
final class ServerTiming
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! ClientAddress::fromWebServer($request)) {
            return $next($request);
        }

        $queries = 0;
        $database = 0.0;
        DB::listen(static function (QueryExecuted $query) use (&$queries, &$database): void {
            $queries++;
            $database += $query->time;
        });

        $response = $next($request);

        $start = defined('LARAVEL_START') ? (float) LARAVEL_START : (float) $request->server('REQUEST_TIME_FLOAT', microtime(true));
        $response->headers->set('Server-Timing', sprintf(
            'app;dur=%.1f, db;dur=%.1f;desc="%d queries"',
            max(0.0, (microtime(true) - $start) * 1000),
            $database,
            $queries,
        ));

        return $response;
    }
}
