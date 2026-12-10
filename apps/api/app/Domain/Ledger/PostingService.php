<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Receivables\JournalItems;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The ONLY code path that writes to journal_entries / journal_lines.
 * Modules (sales, purchases, banking, inventory) build a JournalDraft and hand it here: post() for a new entry,
 * reverse() for a reversal that is meant to be seen, replace() for an edit (the entry is replaced in place, 142).
 *
 * Locks, always in this order so two postings can never deadlock:
 *   1. the company's period, SHARED: many postings run side by side; closing a period takes it
 *      exclusively, so a posting and a close can never slip past each other
 *   2. the company's journal number sequence row: the instant that makes numbers gapless
 * The company row itself is never locked, so users of one company do not queue behind each other for
 * anything except the number, and companies never wait for one another.
 * The database keeps account_balances in step in the same transaction (002_ledger.sql).
 */
final class PostingService
{
    public function post(JournalDraft $draft, ?string $userId = null): JournalEntry
    {
        $draft->assertBalanced();

        return DB::transaction(function () use ($draft, $userId) {
            $written = $this->write($draft, $userId);

            DB::table('outbox_events')->insert([
                'company_id' => $draft->companyId,
                'event_type' => 'journal_entry.posted',
                'aggregate_type' => 'journal_entry',
                'aggregate_id' => $written['id'],
                'payload' => json_encode([
                    'number' => $written['number'],
                    'date' => $written['date'],
                    'source_type' => $draft->sourceType,
                    'source_id' => $draft->sourceId,
                    'total' => $draft->totalDebit()->toDecimalString(),
                    'currency' => $draft->baseCurrency,
                ], JSON_THROW_ON_ERROR),
            ]);

            DB::table('audit_log')->insert([
                'company_id' => $draft->companyId,
                'user_id' => $userId,
                'actor_type' => $userId ? 'user' : 'system',
                'action' => 'posted',
                'subject_type' => 'journal_entry',
                'subject_id' => $written['id'],
                'after' => json_encode(['number' => $written['number'], 'memo' => $draft->memo, ...($written['open_items'] !== [] ? ['open_items' => $written['open_items']] : [])], JSON_THROW_ON_ERROR),
            ]);

            return JournalEntry::query()->with('lines')->where('company_id', $draft->companyId)->findOrFail($written['id']);
        });
    }

    /**
     * Writes one entry and its lines: the checks every entry passes (the period, the accounts, a reconciled account, a
     * filed tax return, foreign amounts, grant budgets), then the rows. Shared by post() and replace(); the caller is
     * inside a transaction.
     *
     * $number: null takes the next entry number (after every check, so a refused entry uses none); an edit passes the
     * number of the entry it replaces. $status and $replacesId are what an edit writes (schema 142): the entry that
     * cancels the old one is written 'replaced', the one in its place names the old one.
     *
     * @return array{id: string, number: int, date: string, open_items: list<array<string, mixed>>}
     */
    private function write(JournalDraft $draft, ?string $userId, ?int $number = null, string $status = 'posted', ?string $replacesId = null): array
    {
        $draft->assertBalanced();
        DB::select('select pg_advisory_xact_lock_shared(ledger_period_lock_key(?::uuid))', [$draft->companyId]);

        // Read after the lock: a close that was in flight has committed by now. The database checks the
        // same rule (and the subscription and company state) in its own trigger.
        $closedUntil = DB::table('companies')->where('id', $draft->companyId)->value('books_closed_until');
        $date = $draft->date->format('Y-m-d');

        if ($closedUntil !== null && $date <= $closedUntil) {
            throw PeriodLocked::until($closedUntil, $date);
        }

        $this->assertAccountsUsable($draft);
        $this->assertForeignAmounts($draft);
        // A reconciled period is locked per account (028): the database refuses it too; this says it plainly.
        $accountIds = array_values(array_unique(array_map(fn (JournalLineDraft $l) => $l->accountId, $draft->lines())));
        $reconciled = $this->reconciledThrough($draft->companyId, $accountIds, $date);
        if ($reconciled !== null) {
            throw new LedgerException("{$reconciled->code} {$reconciled->name} is reconciled through {$reconciled->statement_date}: date the entry after that, or undo the reconciliation.");
        }
        // A filed tax return locks its period for that tax's accounts (039): the database refuses it too.
        $kinds = DB::table('accounts')->whereIn('id', $accountIds)
            ->whereIn('system_key', ['vat_payable', 'vat_receivable', 'withholding_payable', 'withholding_receivable'])->pluck('system_key')
            ->map(fn (string $key) => str_starts_with($key, 'vat_') ? 'vat' : 'withholding')->unique()->values()->all();
        $filed = $kinds === [] ? null : DB::table('tax_returns')->where('company_id', $draft->companyId)->whereIn('kind', $kinds)
            ->where('period_start', '<=', $date)->where('period_end', '>=', $date)->first(['kind', 'period_start', 'period_end', 'filed_on']);
        if ($filed !== null) {
            $what = $filed->kind === 'vat' ? 'VAT' : 'withholding tax';
            throw new LedgerException("The {$what} return for {$filed->period_start} to {$filed->period_end} was filed on {$filed->filed_on}: date this after the period, or correct it in a later return.");
        }

        $this->assertGrantBudgets($draft);

        $entryId = (string) Str::uuid7(); // time-ordered: new rows land together in the index
        $number ??= $this->nextNumber($draft->companyId, 'journal');

        DB::table('journal_entries')->insert([
            'id' => $entryId,
            'company_id' => $draft->companyId,
            'number' => $number,
            'entry_date' => $date,
            'memo' => $draft->memo,
            'source_type' => $draft->sourceType,
            'source_id' => $draft->sourceId,
            'reference' => $draft->reference,
            'currency' => $draft->currency,
            'fx_rate' => $draft->fxRate,
            'status' => $status,
            'replaces_id' => $replacesId,
            'posted_by' => $userId,
        ]);

        $rows = [];
        foreach ($draft->lines() as $i => $line) {
            $rows[] = [
                'id' => (string) Str::uuid7(),
                'company_id' => $draft->companyId,
                'journal_entry_id' => $entryId,
                'line_no' => $i + 1,
                'account_id' => $line->accountId,
                'description' => $line->description,
                'debit' => $line->debit->toDecimalString(),
                'credit' => $line->credit->toDecimalString(),
                'amount_txn' => $line->amountTxn->toDecimalString(),
                'contact_id' => $line->contactId,
                'location_id' => $line->dimensions['location_id'] ?? null,
                'class_id' => $line->dimensions['class_id'] ?? null,
                'project_id' => $line->dimensions['project_id'] ?? null,
            ];
        }
        DB::table('journal_lines')->insert($rows); // one statement: the balances trigger runs once per entry
        // 140: a manual journal's line on accounts receivable or payable is an open item of the name on it, written
        // with the line (the database refuses one without the other at commit).
        $openItems = JournalItems::record($draft, $entryId, $rows, $userId);

        return ['id' => $entryId, 'number' => $number, 'date' => $date, 'open_items' => $openItems];
    }

    /**
     * Reverse a posted entry with a mirror entry; the original is marked 'reversed', never edited.
     *
     * $laterEvent: the reversal is something that happened afterwards (a cheque that bounced), not a correction saying
     * the entry never happened. Dated after the entry, it leaves the entry's statement match and reconciliation standing:
     * the bank showed the deposit, then the bounce. Posting into a reconciled period is still refused.
     */
    public function reverse(string $entryId, \DateTimeImmutable $date, ?string $userId = null, bool $laterEvent = false): JournalEntry
    {
        return DB::transaction(function () use ($entryId, $date, $userId, $laterEvent) {
            $entry = JournalEntry::query()->with('lines')->lockForUpdate()->findOrFail($entryId);
            // The journal number people see (a manual journal's, the document's); the entry's own number is internal.
            $label = EntryNumbers::labelOf((string) $entry->company_id, (string) $entry->getKey(), $entry->number);

            if ($entry->status !== 'posted') {
                throw new LedgerException($entry->status === 'replaced'
                    ? "Journal {$label} was edited since: open it again and reverse it as it stands now."
                    : "Journal {$label} is already reversed.");
            }
            $afterwards = $laterEvent && $date->format('Y-m-d') > substr((string) $entry->entry_date, 0, 10);
            if (! $afterwards) {
                $this->assertNotOnStatement($entry, $label);
            }

            // An open item of this journal that is applied would be left settling something with nothing behind it (140).
            JournalItems::assertNotApplied((string) $entry->company_id, (string) $entry->getKey(), $label);

            $posted = $this->post($this->mirrorOf($entry, $date, $label), $userId);
            DB::table('journal_entries')->where(['company_id' => $entry->company_id, 'id' => $entry->id])->update(['status' => 'reversed']);
            // The mirrored lines make no open items: the journal's own close on the reversal's date (140).
            JournalItems::close((string) $entry->company_id, (string) $entry->getKey(), $date->format('Y-m-d'));

            return $posted;
        });
    }

    /**
     * An edit (schema 142): the entry is replaced in place, and nothing shows as a reversal. Underneath the books stay
     * append-only, three rows under the one entry number:
     *
     *   the old entry    marked 'replaced', its lines untouched
     *   its mirror       cancels it on its own date, written 'replaced' (source 'reversal' of the old entry)
     *   the successor    $draft, 'posted', naming the old entry; this is the entry that stands
     *
     * The old entry and its mirror come to nothing on one date, so every total is what the successor alone makes it;
     * lists leave out 'replaced' (Standing). Both writes pass every check a posting passes, each on its own date, and
     * what stops a reversal stops an edit: a completed reconciliation, a matched statement line, an applied open item.
     * No entry number is taken. The caller records the edit once (who, why, what changed, the three ids): no "posted"
     * audit rows are written here. One outbox event, journal_entry.replaced, for the successor.
     *
     * Reverse, void, a bounced cheque, the year-end and revaluation keep using reverse(): those are meant to be seen.
     */
    public function replace(string $oldEntryId, JournalDraft $draft, ?string $userId = null): Replacement
    {
        $draft->assertBalanced();

        return DB::transaction(function () use ($oldEntryId, $draft, $userId) {
            $entry = JournalEntry::query()->with('lines')->lockForUpdate()->findOrFail($oldEntryId);
            $label = EntryNumbers::labelOf((string) $entry->company_id, (string) $entry->getKey(), $entry->number);

            if ((string) $entry->company_id !== $draft->companyId) {
                throw new LedgerException('An entry is edited within its own company.');
            }
            if ($entry->status !== 'posted') {
                throw new LedgerException("Journal {$label} was reversed or edited meanwhile: open it again.");
            }
            if ($entry->source_type === 'reversal' || $entry->source_type !== $draft->sourceType) {
                throw new LedgerException("Journal {$label} is edited as what it is: a reversal is not edited, and an entry keeps its kind.");
            }
            $this->assertNotOnStatement($entry, $label);
            // An open item of this journal that is applied would be left settling something with nothing behind it (140).
            JournalItems::assertNotApplied((string) $entry->company_id, (string) $entry->getKey(), $label);

            $on = new \DateTimeImmutable(substr((string) $entry->entry_date, 0, 10));
            $number = (int) $entry->number;
            // The old entry first: the database takes its mirror and its successor only once it is replaced.
            DB::table('journal_entries')->where(['company_id' => $entry->company_id, 'id' => $entry->id])->update(['status' => 'replaced']);
            $mirror = $this->write($this->mirrorOf($entry, $on, $label), $userId, $number, 'replaced');
            // The mirrored lines make no open items: the old entry's own close on its date, so they are open on no day (140).
            JournalItems::close((string) $entry->company_id, (string) $entry->getKey(), $on->format('Y-m-d'));
            $written = $this->write($draft, $userId, $number, 'posted', (string) $entry->getKey());

            DB::table('outbox_events')->insert([
                'company_id' => $draft->companyId,
                'event_type' => 'journal_entry.replaced',
                'aggregate_type' => 'journal_entry',
                'aggregate_id' => $written['id'],
                'payload' => json_encode([
                    'number' => $number,
                    'date' => $written['date'],
                    'source_type' => $draft->sourceType,
                    'source_id' => $draft->sourceId,
                    'total' => $draft->totalDebit()->toDecimalString(),
                    'currency' => $draft->baseCurrency,
                    'replaced_entry_id' => (string) $entry->getKey(),
                    'mirror_entry_id' => $mirror['id'],
                ], JSON_THROW_ON_ERROR),
            ]);

            return new Replacement(
                JournalEntry::query()->with('lines')->where('company_id', $draft->companyId)->findOrFail($written['id']),
                (string) $entry->getKey(), $mirror['id'], $written['open_items'],
            );
        });
    }

    /**
     * Why replace() would refuse this entry on account of the bank's statement, in words for a screen that offers the
     * edit; null when the statement does not stop it. The same checks replace() makes (the entry in a completed
     * reconciliation or matched to a statement line, one of its accounts reconciled through its date), read only: the
     * edit itself still passes through replace(), which checks again.
     */
    public function statementBlock(string $entryId): ?string
    {
        $entry = JournalEntry::query()->with('lines')->find($entryId);
        if ($entry === null || $entry->status !== 'posted') {
            return null;
        }
        try {
            $this->assertNotOnStatement($entry, EntryNumbers::labelOf((string) $entry->company_id, (string) $entry->getKey(), $entry->number));
        } catch (LedgerException $e) {
            return $e->getMessage();
        }
        $reconciled = $this->reconciledThrough((string) $entry->company_id, $entry->lines->pluck('account_id')->unique()->values()->all(), substr((string) $entry->entry_date, 0, 10));

        return $reconciled === null ? null : "{$reconciled->code} {$reconciled->name} is reconciled through {$reconciled->statement_date}: undo the reconciliation first.";
    }

    /**
     * The latest completed reconciliation of any of these accounts that reaches $date (028): the account's code and name
     * and the statement date; null when none does.
     *
     * @param  list<string>  $accountIds
     */
    private function reconciledThrough(string $companyId, array $accountIds, string $date): ?object
    {
        return DB::table('reconciliations as r')->join('accounts as a', 'a.id', '=', 'r.account_id')
            ->where(['r.company_id' => $companyId, 'r.status' => 'completed'])->whereIn('r.account_id', $accountIds)
            ->where('r.statement_date', '>=', $date)->orderByDesc('r.statement_date')->first(['a.code', 'a.name', 'r.statement_date']);
    }

    /**
     * What stops an entry being cancelled as if it never happened: it is part of a completed reconciliation (028), or a
     * bank statement line is explained by it (027).
     */
    private function assertNotOnStatement(JournalEntry $entry, string $label): void
    {
        $lineIds = $entry->lines->pluck('id')->all();
        // A reconciled entry is part of a statement the books agreed with (028): undo the reconciliation first.
        if (DB::table('reconciliation_lines as rl')
            ->join('reconciliations as r', fn ($j) => $j->on('r.company_id', '=', 'rl.company_id')->on('r.id', '=', 'rl.reconciliation_id'))
            ->where(['rl.company_id' => $entry->company_id, 'r.status' => 'completed'])->whereIn('rl.journal_line_id', $lineIds)->exists()) {
            throw new LedgerException("Journal {$label} is in a completed bank reconciliation: undo the reconciliation first.");
        }
        // A bank statement line explained by this entry would be left pointing at money that never moved (027).
        if (DB::table('bank_transactions')->where('company_id', $entry->company_id)->whereIn('journal_line_id', $lineIds)->exists()) {
            throw new LedgerException("Journal {$label} is matched to a bank statement line: undo the match on the statement first.");
        }
    }

    /** The entry that cancels $entry on $date: every line with its side swapped (amount_txn flips sign with it), same name and dimensions. */
    private function mirrorOf(JournalEntry $entry, \DateTimeImmutable $date, string $label): JournalDraft
    {
        $baseCurrency = DB::table('companies')->where('id', $entry->company_id)->value('base_currency');
        $reversal = new JournalDraft(
            $entry->company_id, $date, $baseCurrency, $entry->currency, (string) $entry->fx_rate,
            "Reversal of {$label}" . ($entry->memo ? ": {$entry->memo}" : ''), 'reversal', $entry->id,
        );

        foreach ($entry->lines as $line) {
            $debit = Money::of($line->debit, $baseCurrency);
            $txn = Money::of($line->amount_txn, $entry->currency)->negated();
            $dimensions = array_filter(['location_id' => $line->location_id, 'class_id' => $line->class_id, 'project_id' => $line->project_id]);

            $reversal->add($debit->isZero()
                ? JournalLineDraft::debit($line->account_id, Money::of($line->credit, $baseCurrency), $txn, $line->description, $line->contact_id, $dimensions)
                : JournalLineDraft::credit($line->account_id, $debit, $txn->negated(), $line->description, $line->contact_id, $dimensions));
        }

        return $reversal;
    }

    /** 093: a restricted grant with a budget is spent only on its budget lines; the database refuses it too. */
    private function assertGrantBudgets(JournalDraft $draft): void
    {
        $spent = array_values(array_filter($draft->lines(), fn (JournalLineDraft $l) => ($l->dimensions['project_id'] ?? null) !== null && ! $l->debit->isZero()));
        if ($spent === [] || $draft->sourceType === 'reversal') {
            return;
        }
        $grants = DB::table('project_grants as g')->join('dimensions as d', 'd.id', '=', 'g.project_id')
            ->where(['g.company_id' => $draft->companyId, 'g.restricted' => true])
            ->whereIn('g.project_id', array_values(array_unique(array_map(fn (JournalLineDraft $l) => $l->dimensions['project_id'], $spent))))
            ->whereExists(fn ($q) => $q->from('grant_budget_lines as b')->whereColumn('b.project_id', 'g.project_id'))
            ->pluck('d.code', 'g.project_id');
        if ($grants->isEmpty()) {
            return;
        }
        $budget = DB::table('grant_budget_lines')->where('company_id', $draft->companyId)->whereIn('project_id', $grants->keys()->all())
            ->get(['project_id', 'account_id'])->map(fn ($b) => "{$b->project_id}:{$b->account_id}")->flip();
        $expenses = DB::table('accounts')->where(['company_id' => $draft->companyId, 'type' => 'expense'])
            ->whereIn('id', array_map(fn (JournalLineDraft $l) => $l->accountId, $spent))->get(['id', 'code', 'name'])->keyBy('id');
        foreach ($spent as $l) {
            $project = $l->dimensions['project_id'];
            if (isset($grants[$project], $expenses[$l->accountId]) && ! isset($budget["{$project}:{$l->accountId}"])) {
                $a = $expenses[$l->accountId];
                throw new LedgerException("Grant {$grants[$project]} is restricted: {$a->code} {$a->name} is not one of its budget lines. Use a budget line, or tag the cost to another project.");
            }
        }
    }

    private function assertAccountsUsable(JournalDraft $draft): void
    {
        $ids = array_values(array_unique(array_map(fn (JournalLineDraft $l) => $l->accountId, $draft->lines())));

        $found = DB::table('accounts')
            ->where('company_id', $draft->companyId)
            ->where('is_active', true)
            ->whereIn('id', $ids)
            ->count();

        if ($found !== count($ids)) {
            throw new LedgerException('One or more accounts are inactive or belong to another company.');
        }
    }

    /**
     * 137: a line on an account kept in another currency carries an amount in that currency, or none. The database
     * refuses the rest too; this says it plainly. The opening balances carry each account's own amount, and a reversal
     * mirrors its entry (the database checks both).
     */
    private function assertForeignAmounts(JournalDraft $draft): void
    {
        if ($draft->sourceType === 'reversal' || ($draft->sourceType === 'opening' && $draft->currency === $draft->baseCurrency)) {
            return;
        }
        $ids = array_map(fn (JournalLineDraft $l) => $l->accountId, array_filter($draft->lines(), fn (JournalLineDraft $l) => ! $l->amountTxn->isZero()));
        foreach (ForeignAccounts::among($draft->companyId, $draft->baseCurrency, $ids) as $a) {
            if ($a->currency !== $draft->currency) {
                throw new LedgerException("{$a->code} {$a->name} is kept in {$a->currency}: an entry in {$draft->currency} cannot change its {$a->currency} balance. "
                    . "Choose an account in {$draft->baseCurrency}, or make the entry in {$a->currency}.");
            }
        }
    }

    public function nextNumber(string $companyId, string $key): int
    {
        DB::statement(
            'insert into company_sequences (company_id, key, next_value) values (?, ?, 1) on conflict do nothing',
            [$companyId, $key],
        );

        $row = DB::table('company_sequences')
            ->where(['company_id' => $companyId, 'key' => $key])
            ->lockForUpdate()
            ->first(['next_value']);

        DB::table('company_sequences')
            ->where(['company_id' => $companyId, 'key' => $key])
            ->update(['next_value' => $row->next_value + 1]);

        return (int) $row->next_value;
    }
}
