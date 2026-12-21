<?php

declare(strict_types=1);

namespace App\Domain\Identity;

use Laravel\Sanctum\PersonalAccessToken;

/**
 * A sign-in token whose "last used" time is written at most once a minute.
 *
 * Sanctum writes last_used_at on every API request. A page makes up to 15 calls at once, and each one wrote the same
 * row, so they waited for each other. The time is only read to end a session left unused for an hour
 * (config/security.php idle_minutes) and to show "last active" on the sessions page; one minute of rounding changes
 * neither.
 */
final class AccessToken extends PersonalAccessToken
{
    /** A use within this many seconds of the stored time is not written again. */
    public const WRITE_EVERY_SECONDS = 60;

    protected $table = 'personal_access_tokens';

    public function save(array $options = []): bool
    {
        if ($this->exists && array_keys($this->getDirty()) === ['last_used_at']) {
            $stored = $this->getOriginal('last_used_at');
            $now = $this->last_used_at;
            if ($stored !== null && $now !== null && $stored->diffInSeconds($now, true) < self::WRITE_EVERY_SECONDS) {
                return true;
            }
        }

        return parent::save($options);
    }
}
