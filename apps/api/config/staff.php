<?php

/*
| The staff console (SECURITY.md S8, schema 066). Staff accounts are made by an operator with `php artisan
| ledgerly:staff` as the owner role (.github/workflows/staff.yml); the API never makes one.
|
| allowed_ips  the addresses staff may work from (comma-separated, exact addresses), or * for any address (the owner's
|              choice for the testing phase, S8c). Empty: the console is closed to everyone, which is how it ships.
| require_code  whether staff set up and sign in with an authenticator code (on unless STAFF_REQUIRE_CODE=false). Off,
|              a new account takes a password only; an account that has an authenticator still needs its code.
| session_minutes  how long a support session lasts unless asked for less (at most 120, set by the database)
| token_hours  how long a staff sign-in lasts (at most 8, set by the database)
| tries, lock_minutes  wrong sign-ins for one email before it must wait, and how long
*/

return [
    'allowed_ips' => array_values(array_filter(array_map('trim', explode(',', (string) env('STAFF_ALLOWED_IPS', ''))))),
    'require_code' => (bool) env('STAFF_REQUIRE_CODE', true),
    'session_minutes' => 60,
    'token_hours' => 8,
    'setup_hours' => 48,
    'tries' => 5,
    'lock_minutes' => 15,
];
