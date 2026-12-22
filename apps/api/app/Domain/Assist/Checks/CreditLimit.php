<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Sales\CreditCheck;
use App\Domain\Sales\Models\Document;

/** A new invoice that takes the customer over their credit limit: the same check the saved invoice's page shows. */
final class CreditLimit implements Check
{
    public function __construct(private readonly CreditCheck $credit)
    {
    }

    public function key(): string
    {
        return 'credit_limit';
    }

    public function run(CheckInput $in): array
    {
        if ($in->form !== 'invoice' || $in->contact === null || $in->total === null || $in->documentId !== null) {
            return [];
        }
        // Not saved: it only carries what the check reads.
        $invoice = new Document();
        $invoice->forceFill(['contact_id' => $in->contact->getKey(), 'status' => 'draft', 'amount_due' => $in->total, 'currency' => $in->currency,
            'fx_rate' => $in->fxRate ?? '1', 'issue_date' => $in->date]);

        return array_map(fn (array $w): array => ['message' => $w['message'], 'reason' => 'Their credit limit is on the customer; what they owe is from the books today.'],
            $this->credit->warnings($in->company, $invoice));
    }
}
