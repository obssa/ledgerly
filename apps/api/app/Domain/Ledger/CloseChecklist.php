<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Reports\Budgets;
use App\Domain\Tax\TaxCalendar;
use App\Domain\Tenancy\Models\Company;
use App\Support\DateFormat;
use Illuminate\Support\Facades\DB;

/**
 * Module 6, period close: what to check before closing the books through a date. Each item is ok or a warning with
 * what is left to do and where to do it. Light controls (CLAUDE.md): the checklist informs the close and is kept in
 * its audit record; it does not block it. Every query is static SQL with bound values.
 */
final class CloseChecklist
{
    /** @return array{period_end: string, items: list<array<string, mixed>>, warnings: int} */
    /** The company the checklist is for: its dates are written its way (Settings, Date format). */
    private ?Company $company = null;

    /** The most of one item's records listed; the detail counts them all. */
    private const LISTED = 10;

    public function run(Company $company, string $periodEnd): array
    {
        $this->company = $company;
        $id = $company->getKey();
        $base = $company->base_currency;
        $items = [
            $this->openingLocked($company),
            $this->banksReconciled($id, $periodEnd),
            $this->statementLines($id, $periodEnd),
            $this->stockValued($id, $base, $periodEnd),
            $this->receivablesPayables($id, $base, $periodEnd),
            $this->unappliedCredits($id, $periodEnd),
            $this->wrongSide($company, $periodEnd),
            $this->suspense($id, $base, $periodEnd),
            $this->openDocuments($id, $periodEnd),
            $this->journalRequests($id, $periodEnd),
            $this->unusualEntries($company, $periodEnd),
            $this->depreciation($id, $periodEnd),
            $this->undeposited($id, $base, $periodEnd),
            $this->foreignRevalued($id, $base, $periodEnd),
            $this->taxReturn($company, $periodEnd),
            $this->balanced($id, $base, $periodEnd),
        ];

        return ['period_end' => $periodEnd, 'items' => $items, 'warnings' => count(array_filter($items, fn ($i) => $i['status'] !== 'ok'))];
    }

    /** A day as the company writes it (27/11/2026), for the sentences below. */
    private function day(?string $day): string
    {
        return $day === null || $this->company === null ? (string) $day : (string) DateFormat::format($day, $this->company);
    }

    /** An amount with its thousands grouped: "557000.00" as "557,000.00", without going through a float. */
    private static function amount(string $value): string
    {
        $negative = str_starts_with($value, '-');
        [$whole, $cents] = array_pad(explode('.', ltrim($value, '-')), 2, '00');

        return ($negative ? '-' : '') . preg_replace('/\B(?=(\d{3})+(?!\d))/', ',', $whole) . '.' . str_pad(substr($cents, 0, 2), 2, '0');
    }

    /** Every bank and wallet account with entries up to the date is reconciled through it. */
    private function banksReconciled(string $company, string $end): array
    {
        $accounts = DB::table('accounts as a')->where('a.company_id', $company)->whereIn('a.subtype', ['bank', 'mobile_money'])
            ->whereExists(fn ($q) => $q->from('journal_lines as l')->whereColumn('l.company_id', 'a.company_id')->whereColumn('l.account_id', 'a.id')->where('l.entry_date', '<=', $end))
            ->orderBy('a.code')->get(['a.id', 'a.code', 'a.name']);
        $through = DB::table('reconciliations')->where(['company_id' => $company, 'status' => 'completed'])->whereIn('account_id', $accounts->pluck('id')->all())
            ->groupBy('account_id')->select('account_id')->selectRaw('max(statement_date)::text AS through')->pluck('through', 'account_id');
        $behind = $accounts->filter(fn ($a) => ($through[$a->id] ?? '') < $end)->values();

        return ['key' => 'banks_reconciled', 'label' => 'Bank and wallet accounts reconciled', 'status' => $behind->isEmpty() ? 'ok' : 'warn',
            'detail' => $behind->isEmpty() ? "Every bank and wallet account is reconciled through {$this->day($end)}." : "{$behind->count()} not reconciled through {$this->day($end)}.",
            'items' => $behind->map(fn ($a) => ['id' => $a->id, 'label' => "{$a->code} {$a->name}", 'note' => isset($through[$a->id]) ? "reconciled through {$this->day($through[$a->id])}" : 'never reconciled',
                'link' => "/banking/{$a->id}/reconcile"])->all()];
    }

    /** No imported statement line up to the date is still waiting to be matched, categorised or excluded. */
    private function statementLines(string $company, string $end): array
    {
        $rows = DB::table('bank_transactions as t')->join('accounts as a', 'a.id', '=', 't.account_id')
            ->where(['t.company_id' => $company, 't.status' => 'imported'])->where('t.posted_on', '<=', $end)
            ->groupBy('a.id', 'a.code', 'a.name')->select('a.id', 'a.code', 'a.name')->selectRaw('count(*) AS n')->get();
        $n = (int) $rows->sum('n');

        return ['key' => 'statement_lines', 'label' => 'Statement lines reviewed', 'status' => $n === 0 ? 'ok' : 'warn',
            'detail' => $n === 0 ? 'No statement line is waiting.' : "{$n} statement line" . ($n === 1 ? ' is' : 's are') . ' still to review.',
            'items' => $rows->map(fn ($r) => ['id' => $r->id, 'label' => "{$r->code} {$r->name}", 'note' => "{$r->n} to review", 'link' => "/banking/{$r->id}/statement"])->all()];
    }

    /** The inventory account agrees with the stock on hand valued move by move. */
    private function stockValued(string $company, string $base, string $end): array
    {
        $stock = Money::of((string) DB::table('stock_moves')->where('company_id', $company)->where('moved_on', '<=', $end)->sum('amount'), $base);
        $inventory = DB::table('accounts')->where(['company_id' => $company, 'system_key' => 'inventory'])->value('id');
        $ledger = Money::of((string) ($inventory ? DB::table('journal_lines')->where(['company_id' => $company, 'account_id' => $inventory])
            ->where('entry_date', '<=', $end)->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS v')->value('v') : '0'), $base);
        $difference = $ledger->minus($stock);

        return ['key' => 'stock_valued', 'label' => 'Stock valued', 'status' => $difference->isZero() ? 'ok' : 'warn',
            'detail' => $difference->isZero() ? 'Stock on hand (' . self::amount($stock->toDecimalString()) . ') agrees with the inventory account.'
                : 'The inventory account (' . self::amount($ledger->toDecimalString()) . ') and the stock on hand (' . self::amount($stock->toDecimalString()) . ') differ by ' . self::amount($difference->toDecimalString()) . '.',
            'items' => [], 'link' => "/reports/inventory-valuation?as_of={$end}"];
    }

    /** Accounts receivable and payable agree with their open items (the Payables and receivables check). */
    private function receivablesPayables(string $company, string $base, string $end): array
    {
        $check = app(\App\Domain\Reports\ControlCheck::class)->run($company, $base, $end);
        $link = "/reports/payables-receivables-check?as_of={$end}";
        $items = [];
        foreach ($check['accounts'] as $a) {
            $label = "{$a['code']} {$a['name']}";
            $n = count($a['contacts']);
            if ($n > 0 || $a['difference'] !== '0.00') {
                $items[] = ['id' => $a['account_id'], 'label' => $label, 'link' => $link,
                    'note' => "differs from its open items by " . self::amount($a['difference']) . ($n > 0 ? " ({$n} " . ($a['side'] === 'payable' ? 'supplier' : 'customer') . ($n === 1 ? '' : 's') . ')' : '')];
            }
            if ($a['no_contact']['count'] > 0) {
                $items[] = ['id' => $a['account_id'], 'label' => $label, 'link' => $link,
                    'note' => "{$a['no_contact']['count']} line" . ($a['no_contact']['count'] === 1 ? '' : 's') . ' with no ' . ($a['side'] === 'payable' ? 'supplier' : 'customer')];
            }
            foreach ($a['sub_accounts'] as $s) {
                $items[] = ['id' => $s['account_id'], 'label' => "{$s['code']} {$s['name']}", 'link' => $link,
                    'note' => "sub-account of {$a['code']} holding " . self::amount($s['balance'])];
            }
        }
        $ok = $check['problems'] === 0;

        return ['key' => 'receivables_payables', 'label' => 'Receivables and payables agree with open items', 'status' => $ok ? 'ok' : 'warn',
            'detail' => $ok ? 'Accounts receivable and payable equal their open invoices, bills and credits.'
                : 'Accounts receivable or payable does not equal its open items: see the Payables and receivables check.',
            'items' => $items, 'link' => $link];
    }

    /** Documents of the period still drafts or waiting for approval: not in the books yet. */
    /** 168: the opening balances finished and locked, so the figures the books start from stay as they are. */
    private function openingLocked(Company $company): array
    {
        $date = $company->conversion_date?->format('Y-m-d');
        $open = $date !== null && $company->opening_locked_at === null;

        return ['key' => 'opening_locked', 'label' => 'Opening balances finished and locked', 'status' => $open ? 'warn' : 'ok',
            'detail' => $date === null ? 'No conversion date: nothing was brought in from old books.'
                : ($open ? 'They can still be changed. Check them against the old books and lock them, so the figures the books start from stay as they are.'
                    : 'Locked as at ' . $this->day($date) . '.'),
            'items' => [], 'link' => '/opening-balances'];
    }

    private function openDocuments(string $company, string $end): array
    {
        $rows = DB::table('documents')->where('company_id', $company)->whereIn('status', ['draft', 'awaiting_approval'])->where('issue_date', '<=', $end)
            ->groupBy('type', 'status')->select('type', 'status')->selectRaw('count(*) AS n')->get();
        $n = (int) $rows->sum('n');
        $noun = fn ($r) => ['vendor_credit' => 'supplier credit', 'sales_receipt' => 'cash sale'][$r->type] ?? str_replace('_', ' ', $r->type);
        $label = fn ($r) => $r->status === 'draft' ? "{$r->n} draft {$noun($r)}" . ($r->n > 1 ? 's' : '') : "{$r->n} {$noun($r)}" . ($r->n > 1 ? 's' : '') . ' awaiting approval';

        return ['key' => 'open_documents', 'label' => 'Documents of the period posted', 'status' => $n === 0 ? 'ok' : 'warn',
            'detail' => $n === 0 ? 'No draft or unapproved document is dated in the period.' : "{$n} document" . ($n === 1 ? ' is' : 's are') . ' dated in the period and not posted.',
            'items' => $rows->map(fn ($r) => ['id' => null, 'label' => $label($r), 'note' => '',
                'link' => in_array($r->type, ['bill', 'vendor_credit'], true) ? '/bills'
                    : (['expense' => '/expenses?status=draft', 'sales_receipt' => '/sales-receipts?status=draft'][$r->type] ?? '/invoices')])->all()];
    }

    private function journalRequests(string $company, string $end): array
    {
        $n = DB::table('journal_requests')->where(['company_id' => $company, 'status' => 'pending'])->where('entry_date', '<=', $end)->count();

        return ['key' => 'journal_requests', 'label' => 'Manual journals decided', 'status' => $n === 0 ? 'ok' : 'warn',
            'detail' => $n === 0 ? 'No manual journal of the period is waiting for approval.' : "{$n} manual journal" . ($n === 1 ? ' is' : 's are') . ' waiting for approval.',
            'items' => [], 'link' => '/journal'];
    }

    /** Depreciation posted through the last month end of the period, when assets were due by then (042). */
    private function depreciation(string $company, string $end): array
    {
        $date = new \DateTimeImmutable($end);
        $monthEnd = $date->format('Y-m-d') === $date->modify('last day of this month')->format('Y-m-d') ? $end : $date->modify('last day of previous month')->format('Y-m-d');
        $due = DB::table('fixed_assets')->where(['company_id' => $company, 'status' => 'active'])->where('depreciation_starts_on', '<=', $monthEnd)->count();
        $latest = DB::table('depreciation_runs')->where('company_id', $company)->max('period_end');
        $ok = $due === 0 || ($latest !== null && $latest >= $monthEnd);

        return ['key' => 'depreciation', 'label' => 'Depreciation posted', 'status' => $ok ? 'ok' : 'warn',
            'detail' => $due === 0 ? 'No fixed asset is depreciated by then.' : ($ok ? "Depreciation is posted through {$this->day($latest)}."
                : 'Depreciation is posted ' . ($latest ? "through {$this->day($latest)}" : 'for no month yet') . ": run it through {$this->day($monthEnd)}."),
            'items' => [], 'link' => '/fixed-assets'];
    }

    /** Receipts kept as undeposited funds at the date: money received but not yet in a bank. */
    private function undeposited(string $company, string $base, string $end): array
    {
        $account = DB::table('accounts')->where(['company_id' => $company, 'system_key' => 'undeposited_funds'])->value('id');
        $balance = Money::of((string) ($account ? DB::table('journal_lines')->where(['company_id' => $company, 'account_id' => $account])
            ->where('entry_date', '<=', $end)->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS v')->value('v') : '0'), $base);

        return ['key' => 'undeposited', 'label' => 'Receipts banked', 'status' => $balance->isZero() ? 'ok' : 'warn',
            'detail' => $balance->isZero() ? 'Nothing is waiting to be banked.' : self::amount($balance->toDecimalString()) . " of receipts was not yet banked at {$this->day($end)}.",
            'items' => [], 'link' => '/banking'];
    }

    /** Credit notes and supplier credits posted by the date and not yet set against an invoice or bill (step 8). */
    private function unappliedCredits(string $company, string $end): array
    {
        $rows = DB::table('documents as d')->join('contacts as c', 'c.id', '=', 'd.contact_id')->where('d.company_id', $company)
            ->whereIn('d.type', ['credit_note', 'vendor_credit'])->whereIn('d.status', ['posted', 'part_paid'])->where('d.amount_due', '>', 0)->where('d.issue_date', '<=', $end)
            ->orderBy('d.issue_date')->limit(self::LISTED + 1)->get(['d.id', 'd.type', 'd.number', 'd.currency', 'd.amount_due', 'c.name']);
        $n = DB::table('documents')->where('company_id', $company)->whereIn('type', ['credit_note', 'vendor_credit'])->whereIn('status', ['posted', 'part_paid'])
            ->where('amount_due', '>', 0)->where('issue_date', '<=', $end)->count();

        return ['key' => 'unapplied_credits', 'label' => 'Credits applied', 'status' => $n === 0 ? 'ok' : 'warn',
            'detail' => $n === 0 ? 'Every credit note and supplier credit is set against an invoice or bill, or refunded.'
                : "{$n} credit" . ($n === 1 ? ' is' : 's are') . ' not yet set against an invoice or bill, or refunded.',
            'items' => $rows->take(self::LISTED)->map(fn ($r) => ['id' => $r->id, 'label' => ($r->type === 'credit_note' ? 'Credit note ' : 'Supplier credit ') . "{$r->number}, {$r->name}",
                'note' => self::amount((string) $r->amount_due) . " {$r->currency} left", 'link' => ($r->type === 'credit_note' ? '/invoices/' : '/bills/') . $r->id])->all()];
    }

    /**
     * Balances on the side they are not usually on: a bank, wallet or cash account in credit at the date (overdrawn, or
     * a payment recorded twice), an income account in debit or an expense account in credit for the fiscal year so far
     * (a reversal on the wrong account, a refund posted as income...). Each may be right; each is worth a look (step 8).
     */
    private function wrongSide(Company $company, string $end): array
    {
        $id = (string) $company->getKey();
        $calendar = app(Budgets::class)->calendar($company);
        $yearStart = $calendar->yearContaining(new \DateTimeImmutable($end, new \DateTimeZone('UTC')))['start']->format('Y-m-d');
        $money = DB::table('accounts as a')->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'a.company_id')->on('l.account_id', '=', 'a.id'))
            ->where('a.company_id', $id)->whereIn('a.subtype', ['bank', 'cash', 'mobile_money'])->where('l.entry_date', '<=', $end)
            ->groupBy('a.id', 'a.code', 'a.name')->havingRaw('sum(l.debit - l.credit) < 0')
            ->select(['a.id', 'a.code', 'a.name'])->selectRaw("'money' AS kind, sum(l.debit - l.credit)::numeric(20,2)::text AS balance")->get();
        $results = DB::table('accounts as a')->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'a.company_id')->on('l.account_id', '=', 'a.id'))
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where('a.company_id', $id)->whereIn('a.type', ['income', 'expense'])->whereBetween('l.entry_date', [$yearStart, $end])->where('e.source_type', '<>', 'closing')
            ->groupBy('a.id', 'a.code', 'a.name', 'a.type')
            ->havingRaw("(a.type = 'income' AND sum(l.credit - l.debit) < 0) OR (a.type = 'expense' AND sum(l.debit - l.credit) < 0)")
            ->select(['a.id', 'a.code', 'a.name'])->selectRaw("a.type AS kind, sum(l.debit - l.credit)::numeric(20,2)::text AS balance")->get();
        $all = $money->concat($results)->sortBy('code')->values();
        $note = fn ($r) => match ($r->kind) {
            'money' => 'in credit by ' . self::amount(ltrim((string) $r->balance, '-')) . " at {$this->day($end)}",
            'income' => 'in debit by ' . self::amount((string) $r->balance) . ' this fiscal year',
            default => 'in credit by ' . self::amount(ltrim((string) $r->balance, '-')) . ' this fiscal year',
        };

        return ['key' => 'wrong_side', 'label' => 'Balances on their usual side', 'status' => $all->isEmpty() ? 'ok' : 'warn',
            'detail' => $all->isEmpty() ? 'No bank, cash, income or expense account has a balance on its unusual side.'
                : "{$all->count()} account" . ($all->count() === 1 ? ' has' : 's have') . ' a balance on the side it is not usually on. It may be right; check it.',
            'items' => $all->take(self::LISTED)->map(fn ($r) => ['id' => $r->id, 'label' => "{$r->code} {$r->name}", 'note' => $note($r),
                'link' => "/reports/general-ledger?account_code={$r->code}&range=custom&from=" . ($r->kind === 'money' ? '2000-01-01' : $yearStart) . "&to={$end}"])->all()];
    }

    /** A suspense or clearing account, for what is not yet known, holding a balance at the date (step 8). */
    private function suspense(string $company, string $base, string $end): array
    {
        $rows = DB::table('accounts as a')->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'a.company_id')->on('l.account_id', '=', 'a.id'))
            ->where('a.company_id', $company)->where(fn ($q) => $q->where('a.name', 'ilike', '%suspense%')->orWhere('a.name', 'ilike', '%clearing%'))
            ->where('l.entry_date', '<=', $end)->groupBy('a.id', 'a.code', 'a.name')->havingRaw('sum(l.debit - l.credit) <> 0')
            ->select(['a.id', 'a.code', 'a.name'])->selectRaw('sum(l.debit - l.credit)::numeric(20,2)::text AS balance')->orderBy('a.code')->get();

        return ['key' => 'suspense', 'label' => 'Suspense accounts cleared', 'status' => $rows->isEmpty() ? 'ok' : 'warn',
            'detail' => $rows->isEmpty() ? 'No suspense or clearing account holds a balance.' : "{$rows->count()} suspense or clearing account" . ($rows->count() === 1 ? ' holds' : 's hold') . ' a balance: move each amount to where it belongs.',
            'items' => $rows->map(fn ($r) => ['id' => $r->id, 'label' => "{$r->code} {$r->name}", 'note' => self::amount((string) $r->balance) . " {$base}",
                'link' => "/reports/general-ledger?account_code={$r->code}&range=custom&from=2000-01-01&to={$end}"])->all()];
    }

    /** The manual journals of the period that look unusual (the review queue) and are not yet marked as reviewed (step 8). */
    private function unusualEntries(Company $company, string $end): array
    {
        $from = (new \DateTimeImmutable($end))->modify('first day of this month')->format('Y-m-d');
        $rows = app(ReviewQueue::class)->entries($company, $from, $end, false)['data'];
        $n = count($rows);

        return ['key' => 'unusual_entries', 'label' => 'Unusual entries reviewed', 'status' => $n === 0 ? 'ok' : 'warn',
            'detail' => $n === 0 ? "Every unusual entry from {$this->day($from)} is reviewed." : "{$n} unusual entr" . ($n === 1 ? 'y' : 'ies') . " from {$this->day($from)} not yet reviewed.",
            'items' => array_map(fn (array $r) => ['id' => $r['id'], 'label' => 'Journal ' . ($r['display_number'] ?? $r['number']) . ($r['memo'] ? ", {$r['memo']}" : ''),
                'note' => implode(' ', array_map(fn (string $f) => ReviewQueue::FLAGS[$f], $r['flags'])), 'link' => "/journal/{$r['id']}"], array_slice($rows, 0, self::LISTED)),
            'link' => "/journal/review?range=custom&from={$from}&to={$end}"];
    }

    /**
     * Balances in another currency at the date with no revaluation at that date (IAS 21: monetary items at the closing
     * rate): accounts kept in another currency, and open invoices, bills and credits in one (step 8).
     */
    private function foreignRevalued(string $company, string $base, string $end): array
    {
        $accounts = DB::table('accounts as a')->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'a.company_id')->on('l.account_id', '=', 'a.id'))
            ->where('a.company_id', $company)->whereNotNull('a.currency')->where('a.currency', '<>', $base)->where('l.entry_date', '<=', $end)
            ->groupBy('a.id')->havingRaw('sum(l.amount_txn) <> 0')->select('a.id')->get()->count();
        $documents = DB::table('documents')->where('company_id', $company)->where('currency', '<>', $base)->whereIn('status', ['posted', 'part_paid'])
            ->where('amount_due', '>', 0)->where('issue_date', '<=', $end)->count();
        $done = DB::table('fx_revaluations')->where(['company_id' => $company, 'as_of' => $end])->exists();
        $n = $accounts + $documents;
        $ok = $n === 0 || $done;

        return ['key' => 'foreign_revalued', 'label' => 'Foreign balances revalued', 'status' => $ok ? 'ok' : 'warn',
            'detail' => $n === 0 ? 'Nothing is held or owed in another currency.' : ($done ? "Revalued at {$this->day($end)}."
                : "{$n} balance" . ($n === 1 ? ' is' : 's are') . " in another currency and not revalued at {$this->day($end)}."),
            'items' => [], 'link' => '/revaluation'];
    }

    /** The tax returns of the month the period ends in, where the country's rules file them monthly (step 8). */
    private function taxReturn(Company $company, string $end): array
    {
        $names = ['vat' => 'VAT', 'withholding' => 'Withholding tax', 'tot' => 'Turnover tax'];
        $left = [];
        $any = false;
        foreach (app(TaxCalendar::class)->for($company, $end)['kinds'] as $kind => $k) {
            foreach ($k['periods'] as $p) {
                if ($p['period_start'] <= $end && $p['period_end'] >= $end) {
                    $any = true;
                    if ($p['return'] === null) {
                        $left[] = ['id' => null, 'label' => ($names[$kind] ?? $kind) . ' return', 'note' => "due on {$this->day($p['due_on'])}",
                            'link' => '/tax?' . http_build_query([...($kind === 'vat' ? [] : ['kind' => $kind]), 'range' => 'custom', 'from' => $p['period_start'], 'to' => $p['period_end']])];
                    }
                }
            }
        }

        return ['key' => 'tax_return', 'label' => 'Tax returns of the period prepared', 'status' => $left === [] ? 'ok' : 'warn',
            'detail' => ! $any ? 'No monthly tax return covers the period.' : ($left === [] ? 'Every monthly return of the period is prepared.'
                : count($left) . ' return' . (count($left) === 1 ? ' is' : 's are') . ' not prepared yet.'),
            'items' => $left, 'link' => '/tax'];
    }

    /** Debits equal credits in the books up to the date (the database keeps them so; checked here for the record). */
    private function balanced(string $company, string $base, string $end): array
    {
        $row = DB::table('journal_lines')->where('company_id', $company)->where('entry_date', '<=', $end)
            ->selectRaw('coalesce(sum(debit), 0)::numeric(20,2)::text AS d, coalesce(sum(credit), 0)::numeric(20,2)::text AS c')->first();
        $ok = Money::of((string) $row->d, $base)->equals(Money::of((string) $row->c, $base));

        return ['key' => 'balanced', 'label' => 'Books balance', 'status' => $ok ? 'ok' : 'warn',
            'detail' => $ok ? 'Debits and credits agree (' . self::amount((string) $row->d) . ').' : 'Debits (' . self::amount((string) $row->d) . ') and credits (' . self::amount((string) $row->c) . ') differ.', 'items' => [], 'link' => "/reports/trial-balance?as_of={$end}"];
    }
}
