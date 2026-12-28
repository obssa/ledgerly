<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\Standing;
use App\Domain\Ledger\SubAccounts;
use App\Domain\Receivables\ApplyCredit;
use App\Domain\Receivables\OpenItems;
use App\Domain\Receivables\PostCreditDifference;
use Illuminate\Support\Facades\DB;

/**
 * Payables and receivables check: does each control account (accounts receivable, accounts payable) agree with its open
 * items at a date? For each: the ledger balance next to the open items' total (what is owed less credits not applied),
 * each customer or supplier whose two figures differ, the lines on the account with no customer or supplier, and
 * sub-accounts under it that hold a balance (none should: SubAccounts::NO_SUB_ACCOUNTS). A revaluation's lines are in
 * the ledger and in no open item: they are named apart as the unrealised exchange difference (Unrealised), not counted
 * as a difference. Credits applied across two rates before 169 booked no exchange difference: each is listed, with
 * the amount and the day it would be posted (PostCreditDifference posts it when asked). It only reports; nothing is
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
        // A credit with no exchange difference is one thing to look at, unless its customer or supplier is listed for it already.
        $problems = array_sum(array_map(fn (array $a) => count($a['contacts']) + ($a['no_contact']['count'] > 0 ? 1 : 0) + count($a['sub_accounts'])
            + count(array_filter($a['credits_without_difference'], fn (array $c) => ! in_array($c['contact_id'], array_column($a['contacts'], 'contact_id'), true))), $accounts));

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

        // A revaluation's lines (and their reversals): in the ledger, in no open item. Named, and not a difference.
        $unrealised = array_map($natural, Unrealised::byContact($companyId, $account->getKey(), $asOf));
        $unrealisedTotal = array_reduce($unrealised, fn (Money $s, Money $m) => $s->plus($m), $zero);

        $contacts = [];
        foreach (array_unique([...array_keys($ledger), ...array_keys($open), ...array_keys($unrealised)]) as $contactId) {
            $l = $ledger[$contactId] ?? $zero;
            $o = $open[$contactId] ?? $zero;
            $u = $unrealised[$contactId] ?? $zero;
            $difference = $l->minus($o)->minus($u);
            if (! $difference->isZero()) {
                $contacts[] = ['contact_id' => (string) $contactId, 'ledger' => $l->toDecimalString(), 'open_items' => $o->toDecimalString(),
                    'unrealised' => $u->toDecimalString(), 'difference' => $difference->toDecimalString()];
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
            'ledger' => $ledgerTotal->toDecimalString(), 'open_items' => $openTotal->toDecimalString(), 'unrealised' => $unrealisedTotal->toDecimalString(),
            'difference' => $ledgerTotal->minus($openTotal)->minus($unrealisedTotal)->toDecimalString(),
            'contacts' => $contacts,
            'credits_without_difference' => $this->creditsWithoutDifference($companyId, $base, $asOf, $side),
            'no_contact' => ['count' => $count, 'total' => $noContact->toDecimalString(), 'lines' => $noContactLines],
            'sub_accounts' => $subAccounts,
        ];
    }

    /**
     * Credits applied across two rates with no exchange difference booked (applied before 169), still applied: each with
     * what posting it moves on the account (in its natural sign), whether it is a gain or a loss, and the day it would be
     * posted. A credit and its document always share a currency (017, 022).
     *
     * @return list<array<string, mixed>>
     */
    private function creditsWithoutDifference(string $companyId, string $base, string $asOf, string $side): array
    {
        $rows = DB::table('credit_applications as ca')
            ->join('documents as c', fn ($j) => $j->on('c.company_id', '=', 'ca.company_id')->on('c.id', '=', 'ca.credit_note_id'))
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'ca.company_id')->on('d.id', '=', 'ca.invoice_id'))
            ->leftJoin('contacts as p', fn ($j) => $j->on('p.company_id', '=', 'c.company_id')->on('p.id', '=', 'c.contact_id'))
            ->where('ca.company_id', $companyId)->whereNull('ca.reversed_at')->whereNull('ca.fx_entry_id')
            ->where('c.type', $side === 'receivable' ? 'credit_note' : 'vendor_credit')
            ->where('c.currency', '<>', $base)->whereColumn('c.fx_rate', '<>', 'd.fx_rate')->where('ca.applied_on', '<=', $asOf)
            ->orderBy('ca.applied_on')->orderBy('ca.id')
            ->get(['ca.id', 'ca.amount', 'ca.applied_on', 'ca.credit_base', 'ca.owed_base', 'c.id as credit_id', 'c.number as credit_number', 'c.currency', 'c.fx_rate as credit_rate',
                'c.contact_id', 'p.name', 'd.id as target_id', 'd.number as target_number', 'd.fx_rate as owed_rate']);
        if ($rows->isEmpty()) {
            return [];
        }
        $bounds = PostCreditDifference::bounds($companyId);
        $out = [];
        foreach ($rows as $r) {
            // What each side moved, when the application keeps it (175): two rates can still move one amount.
            $gap = ApplyCredit::gap($base, Money::of((string) $r->amount, (string) $r->currency), (string) $r->credit_rate, (string) $r->owed_rate,
                $r->credit_base === null ? null : Money::of((string) $r->credit_base, $base), $r->owed_base === null ? null : Money::of((string) $r->owed_base, $base));
            if ($gap->isZero()) {
                continue;   // two rates, one amount in the company's currency: nothing to book
            }
            $appliedOn = substr((string) $r->applied_on, 0, 10);
            $gain = $side === 'receivable' ? ! $gap->isNegative() : $gap->isNegative();
            $out[] = ['id' => (string) $r->id, 'contact_id' => (string) $r->contact_id, 'name' => (string) ($r->name ?? ''),
                'credit_id' => (string) $r->credit_id, 'credit_number' => (string) $r->credit_number, 'target_id' => (string) $r->target_id, 'target_number' => (string) $r->target_number,
                'currency' => trim((string) $r->currency), 'amount' => Money::of((string) $r->amount, (string) $r->currency)->toDecimalString(),
                'credit_rate' => (string) $r->credit_rate, 'owed_rate' => (string) $r->owed_rate, 'applied_on' => $appliedOn,
                'posts_on' => PostCreditDifference::postsOn($appliedOn, $bounds['closed_until'], $bounds['opening_until']),
                'effect' => $gap->toDecimalString(), 'exchange' => $gain ? 'gain' : 'loss', 'size' => ($gap->isNegative() ? $gap->negated() : $gap)->toDecimalString()];
        }

        return $out;
    }
}
