<?php

declare(strict_types=1);

namespace App\Domain\Banking;

/**
 * Whether an account's name says it is money in a bank, a wallet or a cash box: a bank or wallet of the country (the
 * country pack's bank_names), the words people use for one ("bank", "savings", "current account", "wallet", "petty
 * cash"), or a long account number. The chart uses it to say, while a top-level General asset is being added or
 * imported, that the account belongs under Banking and cash; nothing is refused because of it. The web holds the same
 * check (lib/chart.ts looksLikeBankAccount).
 */
final class BankLikeName
{
    /** The words, whole, in any case. */
    public const WORDS = ['bank', 'banks', 'savings', 'current account', 'wallet', 'petty cash', 'cash box', 'cash on hand', 'cash in hand'];

    /** @param list<string> $names the country's banks and wallets */
    public static function looks(string $name, array $names): bool
    {
        $name = trim($name);
        if ($name === '') {
            return false;
        }
        // An account number: eight digits or more, perhaps in groups ("1000 1234 5678").
        if (preg_match('/(?<!\d)\d(?:[ -]?\d){7,}(?!\d)/', $name) === 1) {
            return true;
        }
        foreach ([...self::WORDS, ...$names] as $word) {
            $word = trim((string) $word);
            if ($word !== '' && preg_match('/(?<![\p{L}\p{N}])' . preg_quote($word, '/') . '(?![\p{L}\p{N}])/iu', $name) === 1) {
                return true;
            }
        }

        return false;
    }

    /** What the chart says about such an account, in a line. */
    public static function advice(string $name): string
    {
        return "\"{$name}\" looks like a bank, wallet or cash account. Open it under Banking and cash instead, so it is offered where money is paid from "
            . 'and into and can be reconciled. One already in the chart is made one from its page: "This is a bank, wallet or cash account".';
    }
}
