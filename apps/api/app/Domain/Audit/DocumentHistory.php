<?php

declare(strict_types=1);

namespace App\Domain\Audit;

use App\Domain\Sales\Models\Document;

/**
 * A document's history for the screen: who created it and when, who changed it last and when, every saved version
 * (before each correction) and every audit record about it, with the payments and credits applied to it, newest first,
 * each with the name of who did it (RecordHistory).
 */
final class DocumentHistory
{
    public function __construct(private readonly RecordHistory $history)
    {
    }

    /** @return array<string, mixed> */
    public function for(Document $document): array
    {
        return $this->history->document($document);
    }
}
