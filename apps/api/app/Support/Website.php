<?php

declare(strict_types=1);

namespace App\Support;

use Closure;

/**
 * A website as people write it: "example.com" is fine, and is kept as "https://example.com". Optional everywhere it
 * is asked for (companies, customers, suppliers, imports).
 */
final class Website
{
    /** "example.com" -> "https://example.com"; an address with its scheme is kept; empty -> null. */
    public static function normalise(mixed $value): ?string
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }
        $v = trim($value);

        return preg_match('~^[a-z][a-z0-9+.-]*://~i', $v) === 1 ? $v : 'https://' . ltrim($v, '/');
    }

    /** @return list<mixed> the rules for an optional website field */
    public static function rules(bool $sometimes = true): array
    {
        return [...($sometimes ? ['sometimes'] : []), 'nullable', 'string', 'max:200', self::check(...)];
    }

    private static function check(string $attribute, mixed $value, Closure $fail): void
    {
        $url = self::normalise($value);
        if ($url === null) {
            return;
        }
        $host = parse_url($url, PHP_URL_HOST);
        $ok = filter_var($url, FILTER_VALIDATE_URL) !== false
            && preg_match('~^https?://~i', $url) === 1
            && is_string($host)
            && ($host === 'localhost' || preg_match('/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i', $host) === 1);
        if (! $ok) {
            $fail('Enter a website like example.com.');
        }
    }
}
