<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\Reservations;
use App\Domain\Ledger\ReviewQueue;
use App\Domain\Reports\Budgets;
use App\Domain\Reports\ReportService;
use App\Domain\Tax\TaxCalendar;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Models\Membership;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * What needs attention (step 8 of the assistant): notices read from the company's books, each saying why it is shown,
 * ranked with what could cost money first. Each is built only from a module the person's role may view, so nobody is
 * told about books they cannot open: a notice from the bank needs banking.view, from stock inventory.view, and so on.
 *
 * Read only. Every query is the query builder with bound values; the thresholds are constants of this class.
 */
final class Insights
{
    /** A cost this much above its average of the three months before (percent), and at least MIN_AMOUNT. */
    public const COST_JUMP = 50;

    public const MIN_AMOUNT = '1000.00';

    /** Gross margin this many points below its average of the three months before. */
    public const MARGIN_DROP = 5;

    /** One customer this share of the last three months' sales (percent), with at least three customers selling. */
    public const ONE_CUSTOMER = 50;

    /** An expense account this much over its budget for the year so far (percent). */
    public const OVER_BUDGET = 10;

    /** A bank account with lines and no reconciliation for this many days. */
    public const NOT_RECONCILED_DAYS = 45;

    /** A customer this many days later than their habit, with at least HABIT_OF invoices paid in the last year. */
    public const LATER_THAN_USUAL = 15;

    public const HABIT_OF = 3;

    /** A notice put aside is not shown to that person for this many days. */
    public const ASIDE_DAYS = 30;

    private const RANK = ['bad' => 0, 'warn' => 1];

    /** As the tax page names them. */
    private const TAX_NAMES = ['vat' => 'VAT', 'withholding' => 'Withholding tax', 'tot' => 'Turnover tax'];

    public function __construct(
        private readonly ReportService $reports,
        private readonly Budgets $budgets,
        private readonly ReviewQueue $review,
        private readonly TaxCalendar $tax,
        private readonly Reservations $reservations,
    ) {
    }

    /**
     * @param  list<string>  $aside  the keys this person put aside in the last ASIDE_DAYS days
     * @return list<array{key: string, tone: string, title: string, reason: string, href: string}>
     */
    public function for(Company $company, Membership $membership, string $today, array $aside = []): array
    {
        $found = [];
        $can = fn (string $p) => $membership->can($p);
        $cid = (string) $company->getKey();
        if ($can('tax.view')) {
            array_push($found, ...$this->taxDue($company, $today));
        }
        if ($can('invoices.view')) {
            array_push($found, ...$this->laterThanUsual($cid, $today));
            array_push($found, ...$this->oneCustomer($company, $today));
        }
        array_push($found, ...$this->costsAndMargin($company, $today));
        array_push($found, ...$this->overBudget($company, $today));
        if ($can('banking.view')) {
            array_push($found, ...$this->notReconciled($cid, $today));
        }
        if ($can('accounting.view')) {
            array_push($found, ...$this->reviewWaiting($company, $today));
        }
        if ($can('inventory.view')) {
            array_push($found, ...$this->stockLow());
        }
        $found = array_values(array_filter($found, fn (array $i) => ! in_array($i['key'], $aside, true)));
        usort($found, fn (array $a, array $b) => self::RANK[$a['tone']] <=> self::RANK[$b['tone']]);

        return $found;
    }

    /** @return list<array<string, string>> */
    private function taxDue(Company $company, string $today): array
    {
        $out = [];
        foreach ($this->tax->for($company, $today)['kinds'] as $kind => $k) {
            foreach ($k['periods'] as $p) {
                if (! in_array($p['status'], ['overdue', 'due_soon'], true)) {
                    continue;
                }
                $name = self::TAX_NAMES[$kind] ?? (string) $kind;
                $out[] = $this->notice("tax:{$kind}:{$p['period_end']}", $p['status'] === 'overdue' ? 'bad' : 'warn',
                    "{$name} return " . ($p['status'] === 'overdue' ? 'overdue' : 'due soon'),
                    "For {$p['period_start']} to {$p['period_end']}, due on {$p['due_on']}, and not filed.", $kind === 'vat' ? '/tax' : "/tax?kind={$kind}");
            }
        }

        return $out;
    }

    /**
     * A customer whose oldest overdue invoice is far later than they usually pay: their habit is the median of how many
     * days after the due date their invoices of the last year were paid in full.
     *
     * @return list<array<string, string>>
     */
    private function laterThanUsual(string $cid, string $today): array
    {
        $yearAgo = (new DateTimeImmutable($today))->modify('-1 year')->format('Y-m-d');
        $paid = DB::table('documents as d')
            ->join('payment_allocations as a', fn ($j) => $j->on('a.company_id', '=', 'd.company_id')->on('a.document_id', '=', 'd.id'))
            ->join('payments as p', fn ($j) => $j->on('p.company_id', '=', 'a.company_id')->on('p.id', '=', 'a.payment_id'))
            ->where('d.company_id', $cid)->where('d.type', 'invoice')->where('d.status', 'paid')->whereNotNull('d.due_date')
            ->where('p.status', 'posted')->where('p.payment_date', '>=', $yearAgo)
            ->groupBy('d.id', 'd.contact_id', 'd.due_date')
            ->select(['d.contact_id', 'd.due_date'])->selectRaw('max(p.payment_date) AS paid_on')
            ->limit(5000)->get();
        $habit = [];
        foreach ($paid as $r) {
            $habit[(string) $r->contact_id][] = $this->days((string) $r->due_date, substr((string) $r->paid_on, 0, 10));
        }
        $late = DB::table('documents as d')->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'd.company_id')->on('c.id', '=', 'd.contact_id'))
            ->where('d.company_id', $cid)->where('d.type', 'invoice')->whereIn('d.status', ['posted', 'part_paid'])
            ->where('d.due_date', '<', $today)->whereIn('d.contact_id', array_keys($habit))
            ->orderBy('d.due_date')->get(['d.id', 'd.number', 'd.contact_id', 'd.due_date', 'c.name']);
        $out = [];
        foreach ($late->groupBy('contact_id') as $contact => $docs) {
            $days = $habit[(string) $contact];
            if (count($days) < self::HABIT_OF) {
                continue;
            }
            sort($days);
            $usual = $days[intdiv(count($days), 2)];
            $oldest = $docs->first();
            $now = $this->days((string) $oldest->due_date, $today);
            if ($now < max(0, $usual) + self::LATER_THAN_USUAL) {
                continue;
            }
            $habitWords = $usual <= 0 ? 'usually pays on time' : "usually pays {$usual} days after the due date";
            $out[] = $this->notice("late:{$contact}", 'warn', "{$oldest->name} is paying later than usual",
                "{$oldest->name} {$habitWords}; {$oldest->number} is {$now} days late.", "/customers/{$contact}");
        }

        return $out;
    }

    /** @return list<array<string, string>> */
    private function oneCustomer(Company $company, string $today): array
    {
        [$cid, $currency] = [(string) $company->getKey(), (string) $company->base_currency];
        $from = $this->month($company, $today, 3)['start'];
        $rows = DB::table('documents as d')->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'd.company_id')->on('c.id', '=', 'd.contact_id'))
            ->where('d.company_id', $cid)->whereIn('d.type', ['invoice', 'sales_receipt'])->whereIn('d.status', ['posted', 'part_paid', 'paid'])
            ->whereBetween('d.issue_date', [$from, $today])
            ->groupBy('d.contact_id', 'c.name')->select(['d.contact_id', 'c.name'])->selectRaw('sum(d.subtotal * d.fx_rate)::numeric(20,2)::text AS amount')
            ->get();
        if ($rows->count() < 3) {
            return [];
        }
        $total = $rows->reduce(fn (string $s, $r) => bcadd($s, (string) $r->amount, 2), '0.00');
        $top = $rows->sort(fn ($a, $b) => bccomp((string) $b->amount, (string) $a->amount, 2))->first();
        if (bccomp($total, '0', 2) <= 0 || bccomp(bcmul((string) $top->amount, '100', 2), bcmul($total, (string) self::ONE_CUSTOMER, 2), 2) < 0) {
            return [];
        }
        $share = bcdiv(bcmul((string) $top->amount, '100', 2), $total, 0);

        return [$this->notice("one_customer:{$top->contact_id}", 'warn', "Sales rest on {$top->name}",
            "{$share}% of sales since {$from} were to {$top->name} ({$top->amount} {$currency} of {$total}).", "/reports/sales?range=custom&from={$from}&to={$today}")];
    }

    /**
     * Last month's costs against the three months before: an expense well above its average, and the gross margin well
     * below its average. Read from the profit and loss itself.
     *
     * @return list<array<string, string>>
     */
    private function costsAndMargin(Company $company, string $today): array
    {
        [$cid, $currency] = [(string) $company->getKey(), (string) $company->base_currency];
        $m = $this->month($company, $today, 1);
        [$lastFrom, $lastTo] = [$m['start'], $m['end']];
        $last = $this->reports->profitAndLoss($cid, $currency, $lastFrom, $lastTo);
        $before = array_map(function (int $back) use ($company, $today, $cid, $currency) {
            $p = $this->month($company, $today, $back);

            return $this->reports->profitAndLoss($cid, $currency, $p['start'], $p['end']);
        }, [2, 3, 4]);
        $out = [];

        $average = [];
        foreach ($before as $p) {
            foreach ([...$p['sections']['expenses'], ...$p['sections']['cost_of_sales']] as $r) {
                $average[$r['code']] = bcadd($average[$r['code']] ?? '0.00', $r['current'], 2);
            }
        }
        foreach ([...$last['sections']['expenses'], ...$last['sections']['cost_of_sales']] as $r) {
            $avg = bcdiv($average[$r['code']] ?? '0.00', '3', 2);
            if (bccomp($avg, '0', 2) <= 0 || bccomp($r['current'], self::MIN_AMOUNT, 2) < 0) {
                continue;
            }
            $limit = bcdiv(bcmul($avg, (string) (100 + self::COST_JUMP), 2), '100', 2);
            if (bccomp($r['current'], $limit, 2) <= 0) {
                continue;
            }
            $pct = bcdiv(bcmul(bcsub($r['current'], $avg, 2), '100', 2), $avg, 0);
            $out[] = $this->notice("cost:{$r['code']}:{$lastFrom}", 'warn', "{$r['name']} rose {$pct}% last month",
                "{$r['current']} {$currency} against an average of {$avg} over the three months before.",
                "/reports?range=custom&from={$lastFrom}&to={$lastTo}&c1=previous_period");
        }

        $margin = fn (array $p): ?string => bccomp($p['totals']['income']['current'], '0', 2) > 0
            ? bcdiv(bcmul($p['totals']['gross_profit']['current'], '100', 2), $p['totals']['income']['current'], 1) : null;
        $now = $margin($last);
        $was = array_values(array_filter(array_map($margin, $before), fn ($m) => $m !== null));
        if ($now !== null && count($was) === 3) {
            $avg = bcdiv(array_reduce($was, fn (string $s, string $m) => bcadd($s, $m, 1), '0.0'), '3', 1);
            if (bccomp(bcsub($avg, $now, 1), (string) self::MARGIN_DROP, 1) >= 0) {
                $out[] = $this->notice("margin:{$lastFrom}", 'warn', 'Gross margin fell last month',
                    "{$now}% against an average of {$avg}% over the three months before. Check prices and the cost of what was sold.",
                    "/reports?range=custom&from={$lastFrom}&to={$lastTo}&c1=previous_period");
            }
        }

        return $out;
    }

    /** @return list<array<string, string>> */
    private function overBudget(Company $company, string $today): array
    {
        $calendar = $this->budgets->calendar($company);
        $year = $this->budgets->years($calendar, $today)[1]['start'];
        $b = DB::table('budgets')->where('fiscal_year_start', $year)->orderByDesc('updated_at')->first(['id', 'company_id', 'name', 'fiscal_year_start', 'subdivide', 'updated_at']);
        if ($b === null) {
            return [];
        }
        $b->id = (string) $b->id;
        $b->company_id = (string) $b->company_id;
        $periods = $this->budgets->periods($calendar, (string) $b->fiscal_year_start);
        $upTo = 1;
        foreach ($periods as $p) {
            if ($p['start'] <= $today) {
                $upTo = (int) $p['number'];
            }
        }
        $r = $this->budgets->vsActuals((string) $company->getKey(), $b, $periods, 1, $upTo, null, false);
        $out = [];
        foreach ([...$r['sections']['expenses'], ...$r['sections']['cost_of_sales']] as $a) {
            $t = $a['total'];
            if (bccomp((string) $t['budget'], '0', 2) <= 0 || $t['pct'] === null || bccomp((string) $t['pct'], (string) (100 + self::OVER_BUDGET), 1) <= 0) {
                continue;
            }
            $out[] = $this->notice("budget:{$b->id}:{$a['code']}", 'warn', "{$a['name']} is over budget",
                "{$t['actual']} so far this year against a budget of {$t['budget']}: {$t['pct']}% of it.", "/reports/budget-vs-actuals?budget_id={$b->id}&to_period={$upTo}");
        }

        return array_slice($out, 0, 3);
    }

    /** @return list<array<string, string>> */
    private function notReconciled(string $cid, string $today): array
    {
        $since = (new DateTimeImmutable($today))->modify('-' . self::NOT_RECONCILED_DAYS . ' days')->format('Y-m-d');
        $banks = DB::table('accounts as a')->where('a.company_id', $cid)->whereIn('a.subtype', ['bank', 'mobile_money'])->where('a.is_active', true)
            ->whereExists(fn ($q) => $q->from('journal_lines as l')->whereColumn('l.company_id', 'a.company_id')->whereColumn('l.account_id', 'a.id')->where('l.entry_date', '>=', $since))
            ->get(['a.id', 'a.name']);
        $out = [];
        foreach ($banks as $bank) {
            $last = DB::table('reconciliations')->where(['company_id' => $cid, 'account_id' => $bank->id, 'status' => 'completed'])->max('statement_date');
            if ($last !== null && substr((string) $last, 0, 10) >= $since) {
                continue;
            }
            $out[] = $this->notice("reconcile:{$bank->id}", 'warn', "Reconcile {$bank->name}",
                $last === null ? 'It has never been reconciled.' : 'Last reconciled to ' . substr((string) $last, 0, 10) . '.', "/banking/{$bank->id}/reconcile");
        }

        return $out;
    }

    /** @return list<array<string, string>> */
    private function reviewWaiting(Company $company, string $today): array
    {
        $from = (new DateTimeImmutable($today))->modify('-90 days')->format('Y-m-d');
        $n = count($this->review->entries($company, $from, $today, false)['data']);

        return $n === 0 ? [] : [$this->notice('review', 'warn', $n === 1 ? 'An unusual entry to review' : "{$n} unusual entries to review",
            'Entries of the last 90 days that look out of the ordinary (cash by journal, round or large amounts, dated back) and are not yet marked as reviewed.', '/journal/review')];
    }

    /** @return list<array<string, string>> */
    private function stockLow(): array
    {
        $items = Item::query()->where(['is_active' => true, 'type' => 'inventory'])->whereNotNull('reorder_point')->limit(2000)->get(['id', 'name', 'reorder_point']);
        if ($items->isEmpty()) {
            return [];
        }
        $stock = $this->reservations->byItem($items->pluck('id')->map(fn ($id) => (string) $id)->values()->all());
        $low = $items->filter(function ($i) use ($stock) {
            $s = $stock[(string) $i->getKey()] ?? ['on_hand' => '0.00', 'reserved' => '0.00', 'on_order' => '0.00'];

            return bccomp(bcsub(bcadd((string) $s['on_hand'], (string) $s['on_order'], 2), (string) $s['reserved'], 2), (string) $i->reorder_point, 2) <= 0;
        });
        if ($low->isEmpty()) {
            return [];
        }
        $names = $low->take(3)->pluck('name')->implode(', ');

        return [$this->notice('stock_low', 'warn', $low->count() === 1 ? 'A product is running low' : "{$low->count()} products are running low",
            "At or below their reorder point: {$names}" . ($low->count() > 3 ? ' and others.' : '.'), '/inventory')];
    }

    /**
     * The month $back months before the one holding today, in the company's own calendar (Gregorian or Ethiopian), as
     * its fiscal periods are.
     *
     * @return array{start: string, end: string}
     */
    private function month(Company $company, string $today, int $back): array
    {
        $calendar = $this->budgets->calendar($company);
        [$lastYear, $thisYear] = $this->budgets->years($calendar, $today);
        $periods = [...$this->budgets->periods($calendar, $lastYear['start']), ...$this->budgets->periods($calendar, $thisYear['start'])];
        $now = 0;
        foreach ($periods as $i => $p) {
            if ($p['start'] <= $today) {
                $now = $i;
            }
        }
        $p = $periods[max(0, $now - $back)];

        return ['start' => $p['start'], 'end' => $p['end']];
    }

    /** @return array{key: string, tone: string, title: string, reason: string, href: string} */
    private function notice(string $key, string $tone, string $title, string $reason, string $href): array
    {
        return ['key' => $key, 'tone' => $tone, 'title' => $title, 'reason' => $reason, 'href' => $href];
    }

    private function days(string $from, string $to): int
    {
        $d = (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to));

        return $d->invert ? -$d->days : $d->days;
    }
}
