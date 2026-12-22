<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** A manual journal line that changes what a customer or supplier owes. */
final class JournalParty implements Check
{
    public function key(): string
    {
        return 'journal_party';
    }

    public function run(CheckInput $in): array
    {
        if ($in->form !== 'journal') {
            return [];
        }

        return $in->lines()->filter(fn (array $l): bool => $l['account'] !== null && in_array($l['account']->system_key, ['accounts_receivable', 'accounts_payable'], true))
            ->map(fn (array $l): array => [
                'message' => $l['account']->system_key === 'accounts_receivable'
                    ? 'This changes what ' . ($l['contact']?->name ?? 'a customer') . ' owes. That is usually an invoice, a credit note or a payment.'
                    : 'This changes what is owed to ' . ($l['contact']?->name ?? 'a supplier') . '. That is usually a bill, a supplier credit or a payment.',
                'reason' => 'Those show on their statement with their own number; a journal shows only as a journal.',
            ])->unique('message')->values()->all();
    }
}
