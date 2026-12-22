<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * How late each customer usually pays: the middle of how many days after the due date their invoices of the last
 * year were paid in full (negative when early), for customers with at least HABIT_OF such invoices. Read with
 * constants and bound values under row-level security; used by What needs attention and Who to chase first.
 */
final class PayingHabit
{
    /** Paid invoices a habit is read from, at least. */
    public const HABIT_OF = 3;

    /** @return array<string, int> customer id => usual days late */
    public function usual(string $companyId, string $today): array
    {
        $yearAgo = (new DateTimeImmutable($today))->modify('-1 year')->format('Y-m-d');
        $paid = DB::table('documents as d')
            ->join('payment_allocations as a', fn ($j) => $j->on('a.company_id', '=', 'd.company_id')->on('a.document_id', '=', 'd.id'))
            ->join('payments as p', fn ($j) => $j->on('p.company_id', '=', 'a.company_id')->on('p.id', '=', 'a.payment_id'))
            ->where('d.company_id', $companyId)->where('d.type', 'invoice')->where('d.status', 'paid')->whereNotNull('d.due_date')
            ->where('p.status', 'posted')->where('p.payment_date', '>=', $yearAgo)
            ->groupBy('d.id', 'd.contact_id', 'd.due_date')
            ->select(['d.contact_id', 'd.due_date'])->selectRaw('max(p.payment_date) AS paid_on')
            ->limit(5000)->get();
        $days = [];
        foreach ($paid as $r) {
            $days[(string) $r->contact_id][] = self::between((string) $r->due_date, substr((string) $r->paid_on, 0, 10));
        }
        $out = [];
        foreach ($days as $contact => $list) {
            if (count($list) >= self::HABIT_OF) {
                sort($list);
                $out[$contact] = $list[intdiv(count($list), 2)];
            }
        }

        return $out;
    }

    /** Days from one date to another, negative when the second is earlier. */
    public static function between(string $from, string $to): int
    {
        $d = (new DateTimeImmutable(substr($from, 0, 10)))->diff(new DateTimeImmutable(substr($to, 0, 10)));

        return $d->invert ? -$d->days : $d->days;
    }
}
