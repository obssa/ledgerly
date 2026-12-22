<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use Illuminate\Support\Facades\DB;

/**
 * A purchase line on an account never used on this supplier's posted bills or expenses of the last two years, when
 * there are at least three of them to go by. A line with a product is left out: the product chose its account.
 */
final class NewAccount implements Check
{
    public const AT_LEAST = 3;

    public function key(): string
    {
        return 'new_account';
    }

    public function run(CheckInput $in): array
    {
        if (! $in->isPurchase() || $in->contact === null || $in->seen === []) {
            return [];
        }
        $accounts = $in->lines()->filter(fn (array $l): bool => $l['account'] !== null && $l['item_id'] === null)->pluck('account')->unique(fn ($a) => $a->getKey());
        if ($accounts->isEmpty()) {
            return [];
        }
        $past = DB::table('documents as d')
            ->where('d.contact_id', $in->contact->getKey())->whereIn('d.type', $in->seen)->whereIn('d.status', ['posted', 'part_paid', 'paid'])
            ->where('d.issue_date', '>=', now()->subMonths(24)->format('Y-m-d'))
            ->when($in->documentId !== null, fn ($q) => $q->where('d.id', '<>', $in->documentId));
        $count = (clone $past)->count();
        if ($count < self::AT_LEAST) {
            return [];
        }
        $used = (clone $past)->join('document_lines as l', fn ($j) => $j->on('l.company_id', '=', 'd.company_id')->on('l.document_id', '=', 'd.id'))
            ->distinct()->pluck('l.account_id')->map(fn ($id) => (string) $id)->all();

        return $accounts->reject(fn ($a) => in_array((string) $a->getKey(), $used, true))->map(fn ($a) => [
            'message' => "{$a->code} {$a->name} has not been used for {$in->contact->name} before. Check it is the right account.",
            'reason' => "None of their {$count} posted {$in->documents()} of the last two years went to it.",
        ])->values()->all();
    }
}
