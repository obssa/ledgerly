<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\Money;
use App\Domain\Receivables\OpenItems;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Module 10: the key figures on the home page, read from the books as they stand (base currency):
 *   - cash: what the bank, cash and wallet accounts hold today, and a month ago;
 *   - receivable: what customers owe (the receivables account: owed less what is not applied), and how much is overdue
 *     on open invoices and journals' owed items;
 *   - payable: what is owed to suppliers (the payables account, net the same way), and what is due within seven days;
 *   - this month's sales and net profit to date, against the whole of last month (accrual basis).
 * Every query is the company's own under row-level security; nothing is stored.
 */
final class Kpis
{
    public function __construct(private readonly ReportService $reports, private readonly OpenItems $openItems)
    {
    }

    /** @return array<string, mixed> */
    public function figures(string $companyId, string $currency, string $today, string $calendar = 'gregorian'): array
    {
        $at = new DateTimeImmutable($today);
        $monthAgo = $at->modify('-1 month')->format('Y-m-d');
        $balance = function (string $date, ?array $subtypes, ?string $systemKey, bool $creditPositive = false) use ($companyId): string {
            $q = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
                ->where('l.company_id', $companyId)->where('l.entry_date', '<=', $date)
                ->when($subtypes !== null, fn ($b) => $b->whereIn('a.subtype', $subtypes))
                ->when($systemKey !== null, fn ($b) => $b->where('a.system_key', $systemKey));

            return (string) $q->selectRaw($creditPositive ? 'coalesce(sum(l.credit - l.debit), 0)::numeric(20,2)::text AS b' : 'coalesce(sum(l.debit - l.credit), 0)::numeric(20,2)::text AS b')->value('b');
        };
        // Overdue and due soon come from the open items the ageing reads (OpenItems): invoices or bills and journals' owed
        // items, each for what is still open. Credits and payments not applied are never overdue or due.
        $owed = function (string $side, string $dueBefore) use ($companyId, $currency, $today): array {
            $types = [OpenItems::SIDES[$side]['owed']];
            $n = 0;
            $amount = Money::zero($currency);
            $count = function (?string $due, string $date, string $baseOpen) use (&$n, &$amount, $dueBefore, $currency): void {
                if (($due ?? $date) < $dueBefore) {
                    $n++;
                    $amount = $amount->plus(Money::of($baseOpen, $currency));
                }
            };
            foreach ($this->openItems->documents($companyId, $types, $today) as $d) {
                $count($d->due_date, $d->issue_date, OpenItems::inBase($d->open, $d->currency, $d->fx_rate, $currency));
            }
            foreach ($this->openItems->journalItems($companyId, $today, $side) as $j) {
                if ($j->direction === 'owed') {
                    $count($j->due_date, $j->date, OpenItems::journalBaseOpen($j, $currency));
                }
            }

            return ['n' => $n, 'amount' => $amount->toDecimalString()];
        };
        $overdue = (object) $owed('receivable', $today);
        $dueSoon = (object) $owed('payable', $at->modify('+8 days')->format('Y-m-d'));   // due on or before the seventh day from today

        // This month and last, in the company's calendar (an E.C. month runs Meskerem 1-30; Nehase takes in Pagume).
        $months = new \App\Support\FiscalCalendar($calendar, 1);
        $this_ = $months->monthContaining($at);
        $last = $months->monthContaining($this_['start']->modify('-1 day'));
        $monthStart = $this_['start']->format('Y-m-d');
        $lastStart = $last['start']->format('Y-m-d');
        $lastEnd = $last['end']->format('Y-m-d');
        $pl = $this->reports->profitAndLoss($companyId, $currency, $monthStart, $today, $lastStart, $lastEnd);

        $cash = $balance($today, ['bank', 'cash', 'mobile_money'], null);
        $cashBefore = $balance($monthAgo, ['bank', 'cash', 'mobile_money'], null);

        return [
            'as_of' => $today, 'currency' => $currency,
            'cash' => ['now' => $cash, 'month_ago' => $cashBefore, 'change' => bcsub($cash, $cashBefore, 2)],
            'receivable' => ['balance' => $balance($today, null, 'accounts_receivable'), 'overdue' => (string) $overdue->amount, 'overdue_count' => (int) $overdue->n],
            'payable' => ['balance' => $balance($today, null, 'accounts_payable', true), 'due_this_week' => (string) $dueSoon->amount, 'due_this_week_count' => (int) $dueSoon->n],
            'month' => [
                'from' => $monthStart, 'to' => $today, 'last_from' => $lastStart, 'last_to' => $lastEnd,
                'sales' => $pl['totals']['income']['current'], 'sales_last' => $pl['totals']['income']['previous'],
                'net_profit' => $pl['totals']['net_profit']['current'], 'net_profit_last' => $pl['totals']['net_profit']['previous'],
            ],
        ];
    }
}
