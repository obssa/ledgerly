<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\JournalEntry;

/**
 * What an edit left in the books (PostingService::replace, schema 142): the entry that now stands under the old
 * entry's number, the entry it replaced, and the entry that cancels that one on its own date. The last two are kept
 * and are shown only in the history.
 */
final class Replacement
{
    /** @param list<array<string, mixed>> $openItems the open items the standing entry's lines made (140) */
    public function __construct(
        public readonly JournalEntry $entry,
        public readonly string $replacedEntryId,
        public readonly string $mirrorEntryId,
        public readonly array $openItems = [],
    ) {
    }

    /** The three entry ids, for the caller's audit record of the edit. @return array{replaced_entry_id: string, mirror_entry_id: string, entry_id: string} */
    public function ids(): array
    {
        return ['replaced_entry_id' => $this->replacedEntryId, 'mirror_entry_id' => $this->mirrorEntryId, 'entry_id' => (string) $this->entry->getKey()];
    }
}
