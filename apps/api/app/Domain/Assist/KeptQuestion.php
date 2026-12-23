<?php

declare(strict_types=1);

namespace App\Domain\Assist;

/**
 * A question the assistant could not answer, as it is kept (166): the words of the question, without the people or
 * figures in it. An email address becomes [email]; a phone number, and any number of four digits or more (an amount,
 * an account or document number, a tax number), becomes [number]. Spaces are made single. Plain string work only.
 */
final class KeptQuestion
{
    public static function masked(string $question): string
    {
        $q = (string) preg_replace('/[^\s@]+@[^\s@]+\.[^\s@]+/u', '[email]', $question);
        $q = (string) preg_replace('/\+?\d[\d\s().-]{6,}\d/u', '[number]', $q);
        $q = (string) preg_replace('/\d[\d,.]{3,}/u', '[number]', $q);
        $q = (string) preg_replace('/\d{4,}/u', '[number]', $q);

        return trim((string) preg_replace('/\s+/u', ' ', $q));
    }
}
