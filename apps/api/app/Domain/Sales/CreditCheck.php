<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Ledger\Money;
use App\Domain\Receivables\OpenItems;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;

/**
 * The credit-limit check. A warning, never a block (product rule: controls stay light): the invoice saves and posts,
 * and whoever saves or approves it sees that the customer goes over their limit.
 *
 * What the customer owes is their one balance, the net of their open items as the ageing reads them (OpenItems): open
 * invoices and owed journal items, less credit notes, payments and journal credits not applied yet, in the base currency
 * at each item's own rate; never below zero. This invoice is added when it is not posted yet (posted, it is in the
 * balance already).
 */
final class CreditCheck
{
    public function __construct(private readonly OpenItems $openItems)
    {
    }

    /** @return list<array{type: string, message: string, credit_limit: string, balance_after: string}> */
    public function warnings(Company $company, Document $invoice): array
    {
        $customer = Contact::query()->find($invoice->contact_id);
        if ($customer === null || $customer->credit_limit === null) {
            return [];
        }

        $base = $company->base_currency;
        $today = now($company->timezone ?: 'UTC')->format('Y-m-d');
        $balance = $this->openItems->balances($company->getKey(), 'receivable', $base, max($today, substr((string) $invoice->issue_date, 0, 10)), [$customer->getKey()])[$customer->getKey()] ?? null;
        $after = Money::of($balance['net'] ?? '0.00', $base);
        if (! in_array($invoice->status, ['posted', 'part_paid', 'paid'], true)) {
            $after = $after->plus(Money::of($invoice->amount_due, $invoice->currency)->convertTo($base, (string) $invoice->fx_rate));
        }
        if ($after->isNegative()) {
            $after = Money::zero($base);
        }
        $limit = Money::of((string) $customer->credit_limit, $base);

        if (! $limit->minus($after)->isNegative()) {
            return [];
        }

        return [[
            'type' => 'CreditLimit',
            'message' => "{$customer->name} would owe {$after->toDecimalString()} {$base}, over their credit limit of {$limit->toDecimalString()} {$base}.",
            'credit_limit' => $limit->toDecimalString(),
            'balance_after' => $after->toDecimalString(),
        ]];
    }
}
