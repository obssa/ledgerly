<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Receivables\JournalItems;
use Brick\Math\BigDecimal;
use Illuminate\Support\Collection;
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
 *
 * An entry the bank's statement agrees with (ticked in a completed reconciliation, matched to a statement line, or on
 * an account reconciled through its date) is replaced or reversed only with an Acknowledged: the person was shown what
 * the change touches and went ahead (schema 150). Without one, replace() and reverse() refuse exactly as they always
 * did. With one, the acknowledgement is written first (edit_overrides: the database opens its own rules only for that
 * row, in that transaction), the entries are posted, and each tick and statement match of the old entry is carried to
 * the line written in its place or released, on record. Closed books are not this class's to open: the callers reopen
 * and close them again for an owner or admin, as before.
 */
final class PostingService
{
    /** The accounts a filed tax return locks (039), by system key; a key that starts vat_ is VAT's, the rest withholding's. */
    private const TAX_KEYS = ['vat_payable', 'vat_receivable', 'withholding_payable', 'withholding_receivable'];

    public function post(JournalDraft $draft, ?string $userId = null): JournalEntry
    {
        return $this->posted($draft, $userId);
    }

    /** post(), and the reversal reverse() writes: $reconciledAcknowledged as write() takes it, for that reversal only. */
    private function posted(JournalDraft $draft, ?string $userId, bool $reconciledAcknowledged = false): JournalEntry
    {
        $draft->assertBalanced();

        return DB::transaction(function () use ($draft, $userId, $reconciledAcknowledged) {
            $written = $this->write($draft, $userId, reconciledAcknowledged: $reconciledAcknowledged);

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
     * $reconciledAcknowledged: the entry cancels or replaces one whose change was acknowledged as touching a
     * reconciliation (150), so "the account is reconciled through this date" is not said here. The database still asks
     * for that acknowledgement, of this transaction and for that entry, before it takes a line.
     *
     * @return array{id: string, number: int, date: string, open_items: list<array<string, mixed>>}
     */
    private function write(JournalDraft $draft, ?string $userId, ?int $number = null, string $status = 'posted', ?string $replacesId = null, bool $reconciledAcknowledged = false, bool $filedTaxKept = false): array
    {
        $draft->assertBalanced();
        DB::select('select pg_advisory_xact_lock_shared(ledger_period_lock_key(?::uuid))', [$draft->companyId]);

        // Read after the lock: a close that was in flight has committed by now. The database checks the
        // same rule (and the subscription and company state) in its own trigger.
        $closedUntil = DB::table('companies')->where('id', $draft->companyId)->value('books_closed_until');
        $date = $draft->date->format('Y-m-d');

        // Nothing on or before the conversion date once the opening balances are locked (168). Said before closed books:
        // reopening them would not help, so that is the reason that counts.
        OpeningLock::assertAfter($draft->companyId, $date);
        if ($closedUntil !== null && $date <= $closedUntil) {
            throw PeriodLocked::until($closedUntil, $date);
        }

        $this->assertAccountsUsable($draft);
        $this->assertForeignAmounts($draft);
        // A reconciled period is locked per account (028): the database refuses it too; this says it plainly.
        $accountIds = array_values(array_unique(array_map(fn (JournalLineDraft $l) => $l->accountId, $draft->lines())));
        $reconciled = $reconciledAcknowledged ? null : $this->reconciledThrough($draft->companyId, $accountIds, $date);
        if ($reconciled !== null) {
            throw new LedgerException("{$reconciled->code} {$reconciled->name} is reconciled through {$reconciled->statement_date}: date the entry after that, or undo the reconciliation.");
        }
        // A filed tax return locks its period for that tax's accounts (039): the database refuses it too. An edit's two
        // entries are checked together instead, before they are written (assertFiledTaxKept, 154).
        $kinds = $filedTaxKept ? [] : DB::table('accounts')->whereIn('id', $accountIds)
            ->whereIn('system_key', self::TAX_KEYS)->pluck('system_key')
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
                'tax_rate_id' => $line->taxRateId,
                'tax_line' => $line->taxLine,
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
     *
     * $ack (150): without one, an entry in a completed reconciliation or matched to a statement line is refused, and so
     * is a reversal dated inside a reconciled period, as always. With one that names what applies ('reconciled',
     * 'matched'), the acknowledgement is recorded, the reversal posts, and the entry's ticks and statement matches are
     * released, each on record: the money did not move, so nothing is carried. What it does not name is still refused.
     */
    public function reverse(string $entryId, \DateTimeImmutable $date, ?string $userId = null, bool $laterEvent = false, ?Acknowledged $ack = null): JournalEntry
    {
        return DB::transaction(function () use ($entryId, $date, $userId, $laterEvent, $ack) {
            $entry = JournalEntry::query()->with('lines')->lockForUpdate()->findOrFail($entryId);
            // The journal number people see (a manual journal's, the document's); the entry's own number is internal.
            $label = EntryNumbers::labelOf((string) $entry->company_id, (string) $entry->getKey(), $entry->number);

            if ($entry->status !== 'posted') {
                throw new LedgerException($entry->status === 'replaced'
                    ? "Journal {$label} was edited since: open it again and reverse it as it stands now."
                    : "Journal {$label} is already reversed.");
            }
            // An entry on or before the conversion date stands for good once the opening balances are locked (168).
            OpeningLock::assertAfter((string) $entry->company_id, substr((string) $entry->entry_date, 0, 10), "Journal {$label}");
            $afterwards = $laterEvent && $date->format('Y-m-d') > substr((string) $entry->entry_date, 0, 10);
            if (! $afterwards) {
                $this->assertNotOnStatement($entry, $label, $ack);
            }

            // An open item of this journal that is applied would be left settling something with nothing behind it (140).
            JournalItems::assertNotApplied((string) $entry->company_id, (string) $entry->getKey(), $label);

            $this->recordAcknowledgement($entry, $ack);
            $posted = $this->posted($this->mirrorOf($entry, $date, $label), $userId, (bool) $ack?->covers(Acknowledged::RECONCILED));
            DB::table('journal_entries')->where(['company_id' => $entry->company_id, 'id' => $entry->id])->update(['status' => 'reversed']);
            // The mirrored lines make no open items: the journal's own close on the reversal's date (140).
            JournalItems::close((string) $entry->company_id, (string) $entry->getKey(), $date->format('Y-m-d'));
            // A later event leaves the statement as it was (above); anything else under an acknowledgement releases it.
            if ($ack !== null && ! $afterwards) {
                $this->carryOrRelease($entry, null, $ack);
            }
            // A closed fiscal year's closing entry follows what changed in it (its own reversal excepted: YearEnd does that).
            if ($entry->source_type !== 'closing') {
                $this->restateClosedYears((string) $entry->company_id, [(string) $entry->entry_date, $date->format('Y-m-d')], $userId);
            }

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
     *
     * $ack (150): without one, everything above holds as written. With one that names what applies, the edit goes
     * ahead on record: 'reconciled' for an entry ticked in a completed reconciliation, or an old or a new line dated
     * inside its account's reconciled period; 'matched' for an entry a statement line is explained by. Then each tick
     * and each match of the old entry is carried to the line written in its place when the bank's side is what it was
     * (same account, same amount, still on or before the statement date), and released otherwise (carryOrRelease).
     * What the acknowledgement does not name is refused as without one.
     */
    public function replace(string $oldEntryId, JournalDraft $draft, ?string $userId = null, ?Acknowledged $ack = null): Replacement
    {
        $draft->assertBalanced();

        return DB::transaction(function () use ($oldEntryId, $draft, $userId, $ack) {
            $entry = JournalEntry::query()->with('lines')->lockForUpdate()->findOrFail($oldEntryId);
            $label = EntryNumbers::labelOf((string) $entry->company_id, (string) $entry->getKey(), $entry->number);

            if ((string) $entry->company_id !== $draft->companyId) {
                throw new LedgerException('An entry is edited within its own company.');
            }
            if ($entry->status !== 'posted') {
                throw new LedgerException("Journal {$label} was reversed or edited meanwhile: open it again.");
            }
            OpeningLock::assertAfter((string) $entry->company_id, substr((string) $entry->entry_date, 0, 10), "Journal {$label}");
            if ($entry->source_type === 'reversal' || $entry->source_type !== $draft->sourceType) {
                throw new LedgerException("Journal {$label} is edited as what it is: a reversal is not edited, and an entry keeps its kind.");
            }
            $this->assertNotOnStatement($entry, $label, $ack);
            // An open item of this journal that is applied would be left settling something with nothing behind it (140).
            JournalItems::assertNotApplied((string) $entry->company_id, (string) $entry->getKey(), $label);
            // Inside a filed tax return's period only with the return's tax as it was (154).
            $this->assertFiledTaxKept($entry, $draft);

            $on = new \DateTimeImmutable(substr((string) $entry->entry_date, 0, 10));
            $number = (int) $entry->number;
            $reconciledAcknowledged = (bool) $ack?->covers(Acknowledged::RECONCILED);
            // The acknowledgement before anything it allows, while the entry still stands (150).
            $this->recordAcknowledgement($entry, $ack);
            // The old entry first: the database takes its mirror and its successor only once it is replaced.
            DB::table('journal_entries')->where(['company_id' => $entry->company_id, 'id' => $entry->id])->update(['status' => 'replaced']);
            $mirror = $this->write($this->mirrorOf($entry, $on, $label), $userId, $number, 'replaced', reconciledAcknowledged: $reconciledAcknowledged, filedTaxKept: true);
            // The mirrored lines make no open items: the old entry's own close on its date, so they are open on no day (140).
            JournalItems::close((string) $entry->company_id, (string) $entry->getKey(), $on->format('Y-m-d'));
            $written = $this->write($draft, $userId, $number, 'posted', (string) $entry->getKey(), $reconciledAcknowledged, true);
            if ($ack !== null) {
                $this->carryOrRelease($entry, $written['id'], $ack);
            }
            $this->restateClosedYears((string) $entry->company_id, [$on->format('Y-m-d'), (string) $written['date']], $userId);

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
     * What an edit, a void or a reversal of this entry touches that the person is told first (150): one row per fact,
     * for the screen's warning and for EditGuard. Nothing here refuses: replace() and reverse() do, for whatever the
     * acknowledgement they are given does not name.
     *
     *   reconciled      a line of the entry is ticked in a completed reconciliation; or an account of the entry (or of
     *                   the entry as it would be saved, $proposed) is reconciled through the entry's date (or the date
     *                   it would be given), so the entries that cancel and replace it land in a reconciled period.
     *                   One row per account: account_code, account_name, reconciliation_id, statement_date.
     *   matched         a bank statement line is explained by a line of the entry. One row per statement line, with
     *                   the same keys: statement_date is the day the bank gave the line, reconciliation_id the completed
     *                   reconciliation the line is ticked in, when there is one.
     *   closed_period   the entry's date, or the date it would be given, is on or before books_closed_until: closed_until.
     *
     * An entry that no longer stands has none: the change is refused for that instead.
     *
     * A void or a reversal ($proposed['reversed_on']) writes one entry, the reversal, on that day: the account's
     * reconciled period is asked of that day only (reverse() asks nothing of the entry's own day), while the entry's
     * ticks, its matches and the books closed over its own date are asked as for an edit.
     *
     * A later event ($proposed['later_event'], a cheque that bounced) reversed on a day after the entry leaves the
     * entry's ticks and matches standing (reverse()): only the reconciled period of the day it is dated is asked.
     *
     * @param  array{date?: ?string, account_ids?: list<string>, reversed_on?: ?string, later_event?: bool}|null  $proposed  the date (Y-m-d) and the accounts of the entry as it would be saved; or the day its reversal is dated
     * @return list<array<string, mixed>>
     */
    public function editWarnings(JournalEntry $entry, ?array $proposed = null): array
    {
        if ($entry->status !== 'posted') {
            return [];
        }
        $entry->loadMissing('lines');
        $companyId = (string) $entry->company_id;
        $date = substr((string) $entry->entry_date, 0, 10);
        $lineIds = $entry->lines->pluck('id')->all();
        $warnings = [];
        // A later event dated after the entry leaves its ticks and matches as they are: nothing of them to ask.
        $standing = (bool) ($proposed['later_event'] ?? false) && isset($proposed['reversed_on']) && (string) $proposed['reversed_on'] > $date;
        if ($standing) {
            $lineIds = [];
        }

        // The same two questions assertNotOnStatement asks, answered with what the person needs to see.
        $ticks = DB::table('reconciliation_lines as rl')
            ->join('reconciliations as r', fn ($j) => $j->on('r.company_id', '=', 'rl.company_id')->on('r.id', '=', 'rl.reconciliation_id'))
            ->join('accounts as a', 'a.id', '=', 'r.account_id')
            ->where(['rl.company_id' => $companyId, 'r.status' => 'completed'])->whereIn('rl.journal_line_id', $lineIds)
            ->orderBy('r.statement_date')->get(['rl.journal_line_id', 'r.id', 'r.account_id', 'r.statement_date', 'a.code', 'a.name']);
        $said = [];   // the accounts already named as reconciled
        foreach ($ticks as $t) {
            if (! isset($said[(string) $t->account_id])) {
                $said[(string) $t->account_id] = true;
                $warnings[] = ['kind' => Acknowledged::RECONCILED, 'account_code' => $t->code, 'account_name' => $t->name,
                    'reconciliation_id' => (string) $t->id, 'statement_date' => substr((string) $t->statement_date, 0, 10)];
            }
        }
        $tickOf = $ticks->pluck('id', 'journal_line_id');
        $matches = DB::table('bank_transactions as bt')->join('accounts as a', 'a.id', '=', 'bt.account_id')
            ->where('bt.company_id', $companyId)->whereIn('bt.journal_line_id', $lineIds)
            ->orderBy('bt.posted_on')->get(['bt.journal_line_id', 'bt.posted_on', 'a.code', 'a.name']);
        foreach ($matches as $m) {
            $warnings[] = ['kind' => Acknowledged::MATCHED, 'account_code' => $m->code, 'account_name' => $m->name,
                'reconciliation_id' => isset($tickOf[$m->journal_line_id]) ? (string) $tickOf[$m->journal_line_id] : null,
                'statement_date' => substr((string) $m->posted_on, 0, 10)];
        }

        // The question write() asks of the entries that cancel and replace this one: is the account reconciled through the date?
        $accounts = $entry->lines->pluck('account_id')->map(fn ($id) => (string) $id)->unique()->values()->all();
        $reversedOn = $proposed['reversed_on'] ?? null;
        $asked = [[$accounts, $reversedOn === null ? $date : (string) $reversedOn]];
        if ($proposed !== null && $reversedOn === null) {
            $asked[] = [array_values(array_unique(array_map('strval', $proposed['account_ids'] ?? $accounts))), (string) ($proposed['date'] ?? $date)];
        }
        foreach ($asked as [$ids, $on]) {
            foreach ($this->reconciledAccounts($companyId, $ids, $on) as $r) {
                if (! isset($said[(string) $r->account_id])) {
                    $said[(string) $r->account_id] = true;
                    $warnings[] = ['kind' => Acknowledged::RECONCILED, 'account_code' => $r->code, 'account_name' => $r->name,
                        'reconciliation_id' => (string) $r->id, 'statement_date' => substr((string) $r->statement_date, 0, 10)];
                }
            }
        }

        $closedUntil = DB::table('companies')->where('id', $companyId)->value('books_closed_until');
        $closedUntil = $closedUntil === null ? null : substr((string) $closedUntil, 0, 10);
        if ($closedUntil !== null && min($date, (string) ($proposed['date'] ?? $date)) <= $closedUntil) {
            $warnings[] = ['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil];
        }

        return $warnings;
    }

    /**
     * 150: a change written into a closed fiscal year (an owner or admin, the books opened for it) leaves that year's
     * closing entry closing what was there before; YearEnd::restate() closes the year again for what is there now.
     * One read decides whether any closed year holds one of the days at all.
     *
     * @param  list<string>  $dates
     */
    private function restateClosedYears(string $companyId, array $dates, ?string $userId): void
    {
        $days = array_map(fn ($d) => substr($d, 0, 10), $dates);
        $closed = DB::table('fiscal_years')->where(['company_id' => $companyId, 'status' => 'closed'])
            ->where('starts_on', '<=', max($days))->where('ends_on', '>=', min($days))->exists();
        if ($closed) {
            app(YearEnd::class)->restate($companyId, $days, $userId);
        }
    }

    /** The acknowledgement on record (150), before anything it allows: the database opens its rules only for this row. */
    private function recordAcknowledgement(JournalEntry $entry, ?Acknowledged $ack): void
    {
        if ($ack === null || $ack->kinds === []) {
            return;
        }
        DB::table('edit_overrides')->insert([
            'id' => (string) Str::uuid7(),
            'company_id' => $entry->company_id,
            'journal_entry_id' => $entry->getKey(),
            'kinds' => $ack->kindsLiteral(),
            'reason' => $ack->reason,
            'user_id' => $ack->userId,
        ]);
    }

    /**
     * After an acknowledged edit ($successorId: the entry written in the old one's place) or reversal (null): what
     * becomes of each tick the old entry has in a completed reconciliation, and of each statement line matched to it.
     *
     * Carried, when the bank's side is what it was: the successor has a line on the same account for the same amount
     * (in the account's currency) and, for a tick, still dated on or before the statement date. The tick and the match
     * move to that line; the reconciliation clears what it cleared and the statement line stays explained. A carried
     * tick leaves a reconciliation_changes row of kind 'carried', with equal amounts: the saved report names the old
     * line, so the trail says where its tick went. It is not a difference, is not shown as one, and has no audit record
     * of its own (the edit's own record is the caller's).
     *
     * Released, otherwise, and always for a reversal: the tick comes off with a 'released' row (the old amount and
     * date, and the line now on that account when there is one) and a reconciliation_changed audit record; the
     * statement line goes back to review with a statement_line_reopened record, as when a match is undone. A line with
     * both a tick and a match keeps both or loses both. Carries are settled first, so a released line never takes
     * the line another could have been carried to.
     *
     * The database checks every one of these moves (150) and refuses a tick moved or removed without its record.
     */
    private function carryOrRelease(JournalEntry $old, ?string $successorId, Acknowledged $ack): void
    {
        $companyId = (string) $old->company_id;
        $lineIds = $old->lines->pluck('id')->all();
        $ticks = DB::table('reconciliation_lines as rl')
            ->join('reconciliations as r', fn ($j) => $j->on('r.company_id', '=', 'rl.company_id')->on('r.id', '=', 'rl.reconciliation_id'))
            ->where(['rl.company_id' => $companyId, 'r.status' => 'completed'])->whereIn('rl.journal_line_id', $lineIds)
            ->get(['rl.journal_line_id', 'rl.reconciliation_id', 'r.statement_date'])->keyBy('journal_line_id');
        $matches = DB::table('bank_transactions')->where('company_id', $companyId)->whereIn('journal_line_id', $lineIds)
            ->get(['id', 'journal_line_id', 'status', 'note'])->keyBy('journal_line_id');
        if ($ticks->isEmpty() && $matches->isEmpty()) {
            return;
        }

        $new = $successorId === null ? new Collection() : DB::table('journal_lines')
            ->where(['company_id' => $companyId, 'journal_entry_id' => $successorId])->orderBy('line_no')
            ->get(['id', 'account_id', 'debit', 'credit', 'amount_txn', 'entry_date']);
        // An amount as 027 and 028 compare it: in the account's own currency, + in, - out.
        $base = (string) DB::table('companies')->where('id', $companyId)->value('base_currency');
        $currencies = DB::table('accounts')->where('company_id', $companyId)
            ->whereIn('id', $old->lines->pluck('account_id')->unique()->values()->all())->pluck('currency', 'id')->all();
        $amountOn = function (object $line) use ($currencies, $base): string {
            $currency = $currencies[(string) $line->account_id] ?? null;

            return $currency !== null && $currency !== $base
                ? (string) BigDecimal::of((string) $line->amount_txn)->toScale(2)
                : (string) BigDecimal::of((string) $line->debit)->minus((string) $line->credit)->toScale(2);
        };
        $day = fn (object $line): string => substr((string) $line->entry_date, 0, 10);

        $touched = $old->lines->filter(fn ($l) => isset($ticks[$l->id]) || isset($matches[$l->id]))->values();
        $taken = [];
        $carriedTo = [];
        foreach ($touched as $line) {
            $tick = $ticks[$line->id] ?? null;
            $to = $new->first(fn ($n) => ! isset($taken[$n->id]) && (string) $n->account_id === (string) $line->account_id
                && $amountOn($n) === $amountOn($line) && ($tick === null || $day($n) <= substr((string) $tick->statement_date, 0, 10)));
            if ($to !== null) {
                $taken[$to->id] = true;
                $carriedTo[$line->id] = $to;
            }
        }

        $audit = app(AuditLogger::class);
        foreach ($touched as $line) {
            $tick = $ticks[$line->id] ?? null;
            $match = $matches[$line->id] ?? null;
            $to = $carriedTo[$line->id] ?? null;
            $change = fn (string $kind, ?object $now) => [
                'id' => (string) Str::uuid7(), 'company_id' => $companyId, 'reconciliation_id' => $tick->reconciliation_id,
                'account_id' => $line->account_id, 'kind' => $kind, 'old_journal_line_id' => $line->id, 'new_journal_line_id' => $now?->id,
                'old_amount' => $amountOn($line), 'new_amount' => $now === null ? null : $amountOn($now),
                'old_date' => $day($line), 'new_date' => $now === null ? null : $day($now),
                'reason' => $ack->reason, 'user_id' => $ack->userId,
            ];

            if ($to !== null) {
                if ($tick !== null) {
                    DB::table('reconciliation_lines')->where(['company_id' => $companyId, 'journal_line_id' => $line->id])->update(['journal_line_id' => $to->id]);
                    DB::table('reconciliation_changes')->insert($change('carried', $to));
                }
                if ($match !== null) {
                    DB::table('bank_transactions')->where(['company_id' => $companyId, 'id' => $match->id])->update(['journal_line_id' => $to->id]);
                }

                continue;
            }

            // The line now on that account, when the edit left one: what the old amount and date became.
            $now = $new->first(fn ($n) => ! isset($taken[$n->id]) && (string) $n->account_id === (string) $line->account_id);
            if ($now !== null) {
                $taken[$now->id] = true;
            }
            if ($tick !== null) {
                DB::table('reconciliation_lines')->where(['company_id' => $companyId, 'journal_line_id' => $line->id])->delete();
                $row = $change('released', $now);
                DB::table('reconciliation_changes')->insert($row);
                $audit->record($companyId, 'reconciliation_changed', 'bank_account', (string) $line->account_id,
                    ['reconciliation' => (string) $tick->reconciliation_id, 'statement_date' => substr((string) $tick->statement_date, 0, 10),
                        'journal_line_id' => (string) $line->id, 'amount' => $row['old_amount'], 'date' => $row['old_date']],
                    ['change' => 'released', 'by' => $successorId === null ? 'reversal' : 'edit', 'entry_id' => (string) $old->getKey(),
                        'journal_line_id' => $row['new_journal_line_id'], 'amount' => $row['new_amount'], 'date' => $row['new_date']],
                    $ack->reason, userId: $ack->userId);
            }
            if ($match !== null) {
                DB::table('bank_transactions')->where(['company_id' => $companyId, 'id' => $match->id])
                    ->update(['status' => 'imported', 'journal_line_id' => null, 'note' => null]);
                $audit->record($companyId, 'statement_line_reopened', 'bank_transaction', (string) $match->id,
                    ['status' => $match->status, 'note' => $match->note],
                    ['status' => 'imported', 'by' => $successorId === null ? 'reversal' : 'edit', 'entry_id' => (string) $old->getKey()],
                    $ack->reason, userId: $ack->userId);
            }
        }
    }

    /**
     * For each of these accounts reconciled through $date or later (028): its latest completed reconciliation, with
     * the account's code and name. reconciledThrough() below is the first of them.
     *
     * @param  list<string>  $accountIds
     * @return Collection<int, object>
     */
    private function reconciledAccounts(string $companyId, array $accountIds, string $date): Collection
    {
        return DB::table('reconciliations as r')->join('accounts as a', 'a.id', '=', 'r.account_id')
            ->where(['r.company_id' => $companyId, 'r.status' => 'completed'])->whereIn('r.account_id', $accountIds)
            ->where('r.statement_date', '>=', $date)->orderByDesc('r.statement_date')
            ->get(['r.id', 'r.account_id', 'r.statement_date', 'a.code', 'a.name'])->unique('account_id')->values();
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
     * bank statement line is explained by it (027). An acknowledgement lifts the one it names (150), and only that one.
     */
    private function assertNotOnStatement(JournalEntry $entry, string $label, ?Acknowledged $ack = null): void
    {
        $lineIds = $entry->lines->pluck('id')->all();
        // A reconciled entry is part of a statement the books agreed with (028): undo the reconciliation first.
        if (! $ack?->covers(Acknowledged::RECONCILED) && DB::table('reconciliation_lines as rl')
            ->join('reconciliations as r', fn ($j) => $j->on('r.company_id', '=', 'rl.company_id')->on('r.id', '=', 'rl.reconciliation_id'))
            ->where(['rl.company_id' => $entry->company_id, 'r.status' => 'completed'])->whereIn('rl.journal_line_id', $lineIds)->exists()) {
            throw new LedgerException("Journal {$label} is in a completed bank reconciliation: undo the reconciliation first.");
        }
        // A bank statement line explained by this entry would be left pointing at money that never moved (027).
        if (! $ack?->covers(Acknowledged::MATCHED) && DB::table('bank_transactions')->where('company_id', $entry->company_id)->whereIn('journal_line_id', $lineIds)->exists()) {
            throw new LedgerException("Journal {$label} is matched to a bank statement line: undo the match on the statement first.");
        }
    }

    /** The entry that cancels $entry on $date: every line with its side swapped (amount_txn flips sign with it), same name and dimensions. */
    /**
     * An edit dated in, or of an entry dated in, a filed tax return's period (039) is taken when it leaves the return's
     * tax as it was (154): for each tax account and each filed return of its tax, what the entry put into the return's
     * period is what the entry in its place puts there. A memo, a customer, an income account or a day inside the same
     * period may change; the tax may not. The database checks the same when the transaction commits.
     */
    private function assertFiledTaxKept(JournalEntry $entry, JournalDraft $draft): void
    {
        $company = (string) $entry->company_id;
        $base = (string) DB::table('companies')->where('id', $company)->value('base_currency');
        $was = substr((string) $entry->entry_date, 0, 10);
        $now = $draft->date->format('Y-m-d');
        $ids = array_values(array_unique([
            ...$entry->lines->map(fn ($l) => (string) $l->account_id)->all(),
            ...array_map(fn (JournalLineDraft $l) => $l->accountId, $draft->lines()),
        ]));
        $taxed = DB::table('accounts')->where('company_id', $company)->whereIn('id', $ids)->whereIn('system_key', self::TAX_KEYS)->pluck('system_key', 'id');
        foreach ($taxed as $accountId => $key) {
            $kind = str_starts_with((string) $key, 'vat_') ? 'vat' : 'withholding';
            $returns = DB::table('tax_returns')->where(['company_id' => $company, 'kind' => $kind])
                ->where(fn ($q) => $q->where(fn ($q) => $q->where('period_start', '<=', $was)->where('period_end', '>=', $was))
                    ->orWhere(fn ($q) => $q->where('period_start', '<=', $now)->where('period_end', '>=', $now)))
                ->orderBy('period_start')->get(['period_start', 'period_end', 'filed_on']);
            foreach ($returns as $filed) {
                $in = fn (string $day) => $day >= (string) $filed->period_start && $day <= (string) $filed->period_end;
                $moved = Money::zero($base);
                if ($in($was)) {
                    foreach ($entry->lines as $l) {
                        if ((string) $l->account_id === (string) $accountId) {
                            $moved = $moved->minus(Money::of((string) $l->debit, $base))->plus(Money::of((string) $l->credit, $base));
                        }
                    }
                }
                if ($in($now)) {
                    foreach ($draft->lines() as $l) {
                        if ($l->accountId === (string) $accountId) {
                            $moved = $moved->plus($l->debit)->minus($l->credit);
                        }
                    }
                }
                if (! $moved->isZero()) {
                    $what = $kind === 'vat' ? 'VAT' : 'withholding tax';
                    throw new LedgerException("The {$what} return for {$filed->period_start} to {$filed->period_end} was filed on {$filed->filed_on}: this edit changes the tax in it. Leave the tax as it was, or correct it in a later return.");
                }
            }
        }
    }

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

            // 159: a reversal names the same tax rates, so the VAT return counts the journal and its reversal to nothing.
            $reversal->add(($debit->isZero()
                ? JournalLineDraft::debit($line->account_id, Money::of($line->credit, $baseCurrency), $txn, $line->description, $line->contact_id, $dimensions)
                : JournalLineDraft::credit($line->account_id, $debit, $txn->negated(), $line->description, $line->contact_id, $dimensions))
                ->withTaxRate($line->tax_rate_id ?? null, (bool) ($line->tax_line ?? false)));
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
