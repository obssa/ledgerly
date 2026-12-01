<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The health check (/up) names the release that answered it, from the RELEASE file the deploy writes into each
 * release (scripts/deploy/cpanel/release.sh). The deploy's smoke test waits for the new one: PHP can keep running
 * an earlier release after the switch (1 Dec 2026: quotes stayed broken for hours after their fix went out), and
 * only a request served by PHP itself shows which code is live.
 */
final class ReleaseHeader
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        if ($request->is('up') && ($release = self::release()) !== null) {
            $response->headers->set('X-Release', $release);
        }

        return $response;
    }

    /** The commit this code was built from, or null outside a deployed release. */
    public static function release(): ?string
    {
        $file = base_path('RELEASE');
        if (! is_file($file)) {
            return null;
        }
        $release = trim((string) file_get_contents($file));

        return preg_match('/^[0-9a-f]{7,40}$/', $release) === 1 ? $release : null;
    }
}
