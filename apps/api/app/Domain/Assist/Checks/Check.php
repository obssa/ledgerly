<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/**
 * One check made before a form is saved (Domain/Assist/Checks/Checks). It reads only, from the company's own books,
 * and says what it found in plain words with the reason it says so. It never stops a save: the person decides.
 */
interface Check
{
    /** The name a company switches it off by (Settings › Company › Assistant). */
    public function key(): string;

    /**
     * @return list<array{message: string, reason: string}> nothing when all is as usual
     */
    public function run(CheckInput $in): array;
}
