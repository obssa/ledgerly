<?php

/*
| Sign-in security (SECURITY.md S2, S16).
|
| mfa.required_roles  the roles that must have an authenticator app under a company's default choice,
|                     "owners_admins". A company may instead require it of everyone, or of nobody
|                     (Settings; App\Domain\Identity\AuthenticatorPolicy). Whoever is not required may set
|                     one up, and is then asked for a code too.
| mfa.issuer          the name the authenticator app shows next to the account.
| web_server_key      shared with the web app (its LEDGERLY_WEB_KEY). A request carrying it may say which
|                     visitor it acts for, so sign-in limits count people, not the web server
|                     (App\Support\ClientAddress). Empty: the header is ignored.
*/

return [
    'web_server_key' => env('WEB_SERVER_KEY', ''),

    // Where the links in emails lead: the web app (SECURITY.md S3).
    'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),
    // A signed-in session ends after this many minutes without a request (60 by default: an hour of
    // inactivity); the web app warns five minutes before. The token's absolute life is sanctum.expiration (12 hours).
    // 0 turns it off.
    'idle_minutes' => (int) env('SESSION_IDLE_MINUTES', 60),
    // Where the general API limit (300 a minute) is counted: App\Http\Middleware\ThrottleApiRequests. Where the cache
    // is the database (no Redis), in files, so a call does not open a second connection and wait on a counter row.
    // Empty: the cache's own store, like the sign-in limits.
    'api_limiter_store' => env('API_LIMITER_STORE', env('CACHE_STORE') === 'database' ? 'file' : ''),
    'email' => ['verify_minutes' => 24 * 60],
    'password' => ['reset_minutes' => 60],

    'mfa' => [
        'required_roles' => ['owner', 'admin'],
        'issuer' => env('APP_NAME', 'Evenbooks'),
        'challenge_minutes' => 5,
        'max_attempts' => 5,
        'lock_seconds' => 900,
    ],
];
