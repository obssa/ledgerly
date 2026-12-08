<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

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

    public function run(Company $company, string $periodEnd): array
    {
        $this->company = $company;
        $id = $company->getKey();
        $base = $company->base_currency;
        $items = [
            $this->banksReconciled($id, $periodEnd),
            $this->statementLines($id, $periodEnd),
            $this->stockValued($id, $base, $periodEnd),
            $this->receivablesPayables($id, $base, $periodEnd),
            $this->openDocuments($id, $periodEnd),
            $this->journalRequests($id, $periodEnd),
            $this->depreciation($id, $periodEnd),
            $this->undeposited($id, $base, $periodEnd),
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
