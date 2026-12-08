<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\JournalDraft;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The open items a manual journal makes (schema 140): a line of a manual journal or an audit adjustment on accounts
 * receivable names a customer, on accounts payable a supplier, and is an open item on that name's account. It does not
 * settle an invoice or a bill by itself.
 *
 * Direction: a debit on the receivable or a credit on the payable is 'owed' (it raises what the customer owes, or what
 * the company owes the supplier); the other way round is 'credit' (it lowers it). In another currency the item is in the
 * journal's currency, with the line's value in the company's.
 *
 * The posting service writes each item in the transaction that writes its line, and closes it in the transaction that
 * reverses its journal, on the reversal's date; the database refuses a line without its item, an item that does not say
 * what its line says, and a reversed journal with an item left open. Every read and write here is the query builder with
 * bound values, always within the company (CLAUDE.md rules 1 and 4).
 */
final class JournalItems
{
    /** The entries whose lines on a control account are open items: what the database's rule covers (032, 037, 140). */
    public const SOURCES = ['manual', 'adjustment'];

    /** The control accounts, by system key, and the side each keeps. */
    public const CONTROL = ['accounts_receivable' => 'receivable', 'accounts_payable' => 'payable'];

    /** What each side calls the name on its lines. */
    public const WORDS = ['receivable' => 'customer', 'payable' => 'supplier'];

    /** @return array<string, string> the company's control accounts: account id => side */
    public static function controlAccounts(string $companyId): array
    {
        return DB::table('accounts')->where('company_id', $companyId)->whereIn('system_key', array_keys(self::CONTROL))->pluck('system_key', 'id')
            ->map(fn (string $key) => self::CONTROL[$key])->all();
    }

    /** Whether a line on that side raises what is owed ('owed') or lowers it ('credit'). */
    public static function direction(string $side, bool $debit): string
    {
        return ($side === 'receivable') === $debit ? 'owed' : 'credit';
    }

    /**
     * The items of an entry just written, one per line on a control account. Called by the posting service inside its
     * transaction, with the line rows as it inserted them (in the draft's order).
     *
     * @param list<array<string, mixed>> $rows
     * @return list<array{side: string, direction: string, contact_id: string, currency: string, amount: string, due_date: ?string}> what was made, for the audit record
     */
    public static function record(JournalDraft $draft, string $entryId, array $rows, ?string $userId): array
    {
        if (! in_array($draft->sourceType, self::SOURCES, true)) {
            return [];
        }
        $control = self::controlAccounts($draft->companyId);
        $date = $draft->date->format('Y-m-d');
        $lines = $draft->lines();
        $items = [];
        $made = [];
        foreach ($rows as $i => $row) {
            $side = $control[$row['account_id']] ?? null;
            if ($side === null || $row['contact_id'] === null) {
                continue;   // not a control account; one with no name is refused by the database, in its own words
            }
            $debit = ! $lines[$i]->debit->isZero();
            $base = $debit ? $row['debit'] : $row['credit'];
            $amount = $draft->currency === $draft->baseCurrency ? $base : ltrim((string) $row['amount_txn'], '-');
            $due = $lines[$i]->dueDate;
            $items[] = [
                'id' => (string) Str::uuid7(), 'company_id' => $draft->companyId, 'journal_entry_id' => $entryId, 'journal_line_id' => $row['id'],
                'contact_id' => $row['contact_id'], 'account_id' => $row['account_id'], 'side' => $side, 'direction' => self::direction($side, $debit),
                'currency' => $draft->currency, 'fx_rate' => $draft->fxRate, 'amount' => $amount, 'base_amount' => $base, 'amount_open' => $amount,
                'item_date' => $date, 'due_date' => $due, 'created_by' => $userId,
            ];
            $made[] = ['side' => $side, 'direction' => self::direction($side, $debit), 'contact_id' => (string) $row['contact_id'],
                'currency' => $draft->currency, 'amount' => (string) $amount, 'due_date' => $due];
        }
        if ($items !== []) {
            DB::table('journal_open_items')->insert($items);
        }

        return $made;
    }

    /** An entry's items by the id of the line each belongs to. */
    public static function ofEntry(string $companyId, string $entryId): Collection
    {
        return DB::table('journal_open_items')->where(['company_id' => $companyId, 'journal_entry_id' => $entryId])->get()->keyBy('journal_line_id');
    }

    /** Whether any part of an item of the entry is applied (to an invoice or a bill). */
    public static function applied(string $companyId, string $entryId): bool
    {
        return DB::table('journal_open_items')->where(['company_id' => $companyId, 'journal_entry_id' => $entryId])->whereColumn('amount_open', '<', 'amount')
            ->where('status', 'open')->exists();
    }

    /**
     * Before an entry is reversed (or edited, which reverses it): its items are locked, and one that is partly or fully
     * applied stops the reversal until it is un-applied, as a reconciled line stops it until the reconciliation is undone.
     *
     * @throws LedgerException
     */
    public static function assertNotApplied(string $companyId, string $entryId, string $label): void
    {
        $items = DB::table('journal_open_items')->where(['company_id' => $companyId, 'journal_entry_id' => $entryId, 'status' => 'open'])
            ->lockForUpdate()->get(['id', 'side', 'amount', 'amount_open']);
        foreach ($items as $item) {
            if ((string) $item->amount_open !== (string) $item->amount) {
                $what = $item->side === 'receivable' ? 'an invoice' : 'a bill';
                throw new LedgerException("Journal {$label} has an open item that is applied to {$what}: un-apply it first, then reverse or edit the journal.");
            }
        }
    }

    /**
     * The entry was reversed on $on: its mirrored lines make no items; each of its items is closed on that date instead.
     * So an item is open from its own date to the day before the reversal, and on no day from the reversal's date.
     */
    public static function close(string $companyId, string $entryId, string $on): int
    {
        return DB::table('journal_open_items')->where(['company_id' => $companyId, 'journal_entry_id' => $entryId, 'status' => 'open'])
            ->update(['status' => 'closed', 'amount_open' => '0', 'closed_on' => $on]);
    }

    /**
     * The due dates an entry's open items carry, by account and name, in line order: what an edit keeps for a line that
     * is still on the same account for the same name.
     *
     * @return array<string, list<?string>> "account id|contact id" => due dates
     */
    public static function dueDates(string $companyId, string $entryId): array
    {
        $out = [];
        $rows = DB::table('journal_open_items as i')
            ->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'i.company_id')->on('l.id', '=', 'i.journal_line_id'))
            ->where(['i.company_id' => $companyId, 'i.journal_entry_id' => $entryId])->orderBy('l.line_no')->get(['i.account_id', 'i.contact_id', 'i.due_date']);
        foreach ($rows as $r) {
            $out["{$r->account_id}|{$r->contact_id}"][] = $r->due_date === null ? null : substr((string) $r->due_date, 0, 10);
        }

        return $out;
    }
}
