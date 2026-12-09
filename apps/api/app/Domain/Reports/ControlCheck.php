<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\Standing;
use App\Domain\Ledger\SubAccounts;
use App\Domain\Receivables\OpenItems;
use Illuminate\Support\Facades\DB;

/**
 * Payables and receivables check: does each control account (accounts receivable, accounts payable) agree with its open
 * items at a date? For each: the ledger balance next to the open items' total (what is owed less credits not applied),
 * each customer or supplier whose two figures differ, the lines on the account with no customer or supplier, and
 * sub-accounts under it that hold a balance (none should: SubAccounts::NO_SUB_ACCOUNTS). It only reports; nothing is
 * changed. Amounts in the company's currency, the receivable as a debit balance and the payable as a credit balance.
 * Every query takes its values as bound parameters; the company is bound on every table.
 */
final class ControlCheck
{
    /** The most lines with no customer or supplier listed per account; the count and total cover them all. */
    public const MAX_LINES = 200;

    public function __construct(private readonly OpenItems $openItems)
    {
    }

    /** @return array{as_of: string, currency: string, accounts: list<array<string, mixed>>, problems: int} */
    public function run(string $companyId, string $base, string $asOf): array
    {
        $accounts = [];
        foreach (['accounts_receivable' => 'receivable', 'accounts_payable' => 'payable'] as $key => $side) {
            $account = Account::query()->where(['company_id' => $companyId, 'system_key' => $key])->first();
            if ($account !== null) {
                $accounts[] = $this->account($companyId, $base, $asOf, $account, $side);
            }
        }
        $problems = array_sum(array_map(fn (array $a) => count($a['contacts']) + ($a['no_contact']['count'] > 0 ? 1 : 0) + count($a['sub_accounts']), $accounts));

        return ['as_of' => $asOf, 'currency' => $base, 'accounts' => $accounts, 'problems' => $problems];
    }

    /** @return array<string, mixed> */
    private function account(string $companyId, string $base, string $asOf, Account $account, string $side): array
    {
        $natural = fn (string $debitLessCredit): Money => $side === 'payable' ? Money::of($debitLessCredit, $base)->negated() : Money::of($debitLessCredit, $base);
        $zero = Money::zero($base);

        // The ledger, per customer or supplier (and the lines with none).
        $byContact = DB::table('journal_lines')->where(['company_id' => $companyId, 'account_id' => $account->getKey()])->where('entry_date', '<=', $asOf)
            ->groupBy('contact_id')->select('contact_id')->selectRaw('sum(debit - credit)::text AS balance')->get();
        $ledger = [];
        $noContact = $zero;
        $ledgerTotal = $zero;
        foreach ($byContact as $r) {
            $balance = $natural((string) $r->balance);
            $ledgerTotal = $ledgerTotal->plus($balance);
            if ($r->contact_id === null) {
                $noContact = $balance;
            } else {
                $ledger[$r->contact_id] = $balance;
            }
        }

        // The open items, per customer or supplier: owed less credits not applied.
        $items = $this->openItems->at($companyId, $account->getKey(), $base, $asOf);
        $open = [];
        foreach ($items['owed'] as $i) {
            $open[$i['contact_id']] = ($open[$i['contact_id']] ?? $zero)->plus(Money::of($i['base_open'], $base));
        }
        foreach ($items['credits'] as $i) {
            $open[$i['contact_id']] = ($open[$i['contact_id']] ?? $zero)->minus(Money::of($i['base_open'], $base));
        }
        $openTotal = array_reduce($open, fn (Money $s, Money $m) => $s->plus($m), $zero);

        $contacts = [];
        foreach (array_unique([...array_keys($ledger), ...array_keys($open)]) as $contactId) {
            $l = $ledger[$contactId] ?? $zero;
            $o = $open[$contactId] ?? $zero;
            $difference = $l->minus($o);
            if (! $difference->isZero()) {
                $contacts[] = ['contact_id' => $contactId, 'ledger' => $l->toDecimalString(), 'open_items' => $o->toDecimalString(), 'difference' => $difference->toDecimalString()];
            }
        }
        $names = DB::table('contacts')->where('company_id', $companyId)->whereIn('id', array_column($contacts, 'contact_id'))->pluck('name', 'id');
        foreach ($contacts as &$c) {
            $c['name'] = $names[$c['contact_id']] ?? '';
        }
        unset($c);
        usort($contacts, fn (array $a, array $b) => strcasecmp($a['name'], $b['name']));

        // Lines on the account with no customer or supplier: not part of anyone's balance.
        $lineQuery = DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where(['l.company_id' => $companyId, 'l.account_id' => $account->getKey()])->whereNull('l.contact_id')->where('l.entry_date', '<=', $asOf)
            ->where('e.status', '<>', Standing::REPLACED);   // 142: an edited entry is listed as it stands, once
        $count = (clone $lineQuery)->count();
        $lines = $count === 0 ? collect() : (clone $lineQuery)->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')->limit(self::MAX_LINES)
            ->get(['l.entry_date', 'e.id as entry_id', 'e.number', 'e.source_type', 'e.memo', 'l.description', 'l.debit', 'l.credit']);
        $numbers = EntryNumbers::for($companyId, $lines->pluck('entry_id')->all());
        $noContactLines = $lines->map(fn ($l) => ['date' => substr((string) $l->entry_date, 0, 10), 'entry_id' => $l->entry_id,
            'journal_no' => $numbers[(string) $l->entry_id]['display_number'] ?? (string) $l->number, 'source_type' => $l->source_type,
            'memo' => $l->description ?? $l->memo, 'debit' => (string) $l->debit, 'credit' => (string) $l->credit])->values()->all();

        // Sub-accounts under the control account holding a balance at the date.
        $below = SubAccounts::below($account);
        $subBalances = $below->isEmpty() ? collect() : DB::table('journal_lines')->where('company_id', $companyId)->whereIn('account_id', $below->map->getKey()->all())
            ->where('entry_date', '<=', $asOf)->groupBy('account_id')->select('account_id')->selectRaw('sum(debit - credit)::text AS balance')->pluck('balance', 'account_id');
        $subAccounts = [];
        foreach ($below as $a) {
            $balance = $natural((string) ($subBalances[$a->getKey()] ?? '0'));
            if (! $balance->isZero()) {
                $subAccounts[] = ['account_id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'balance' => $balance->toDecimalString()];
            }
        }

        return [
            'side' => $side, 'account_id' => $account->getKey(), 'code' => $account->code, 'name' => $account->name,
            'ledger' => $ledgerTotal->toDecimalString(), 'open_items' => $openTotal->toDecimalString(),
            'difference' => $ledgerTotal->minus($openTotal)->toDecimalString(),
            'contacts' => $contacts,
            'no_contact' => ['count' => $count, 'total' => $noContact->toDecimalString(), 'lines' => $noContactLines],
            'sub_accounts' => $subAccounts,
        ];
    }
}
