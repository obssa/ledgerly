<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Receivables\JournalItems;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Edits a posted manual journal in place, without losing anything, as a posted invoice is edited (142):
 *
 *   1. the journal as it was is kept, marked replaced, and cancelled on its own date by an entry that is kept with it;
 *      neither shows in any list, ledger or report, and nothing shows as a reversal
 *   2. the corrected journal stands in its place under the same entry number, with its journal number unless that is
 *      changed, and with the tags the journal had
 *   3. journal_versions keeps the journal as it was, the entry it was, the entry that replaced it, who and why (130)
 *   4. the audit log keeps every changed field, before and after, in one record of the edit
 *
 * A journal with open items (140, a line on accounts receivable or payable): each item of the journal as it was closes
 * on the journal's own date, so it is open on no day, and the corrected journal's lines get their own; a line still on the same
 * account for the same name keeps its due date unless another is given. Never two open items for one line. While an item
 * is applied to an invoice or a bill the journal is not edited: it is un-applied first.
 *
 * All in one transaction. While the books are open, anyone who writes journals may edit one; an entry dated in closed
 * books only an admin may (periods.reopen), and the reopening and re-closing are themselves recorded. Only manual
 * journals are edited here: an entry a document or payment made is corrected through that document.
 *
 * What the edit touches that the person confirms first (150, EditGuard): a line ticked in a completed bank
 * reconciliation, an old or a new line dated in its account's reconciled days, a bank statement line matched to the
 * journal, closed books. Without `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is
 * changed; with it the edit goes ahead, the acknowledgement is on record (edit_overrides, and `acknowledged` in the
 * edit's audit record), and each tick and match follows the journal or is released (PostingService::replace).
 * The person who confirms is the person who makes the edit: for an edit that waited for approval, the approver.
 */
final class EditPostedJournal
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly AuditLogger $audit,
        private readonly EditGuard $guard,
    ) {
    }

    /** Why this entry cannot be edited, in words for the screen; null when it can. */
    public function blockedReason(JournalEntry $entry): ?string
    {
        if ($entry->source_type !== 'manual') {
            return 'This entry was made by another part of the books: correct it where it was made (the document, payment or transfer).';
        }
        if ($entry->status === Standing::REPLACED) {
            return 'This is the journal as it was before it was edited: edit the journal as it stands now.';
        }
        if ($entry->status !== 'posted') {
            return 'This journal is reversed: a reversed journal is not edited. Enter a new journal instead.';
        }
        if (DB::table('journal_requests')->where(['company_id' => $entry->company_id, 'replaces_entry_id' => $entry->getKey(), 'status' => 'pending'])->exists()) {
            return 'An edit of this journal is waiting for approval: withdraw it, or wait for the decision.';
        }
        if (JournalItems::applied((string) $entry->company_id, (string) $entry->getKey())) {
            return 'An open item of this journal is applied: un-apply it first, then edit the journal.';
        }
        // 168: dated on or before the conversion date of locked opening balances, it stands for good.
        $until = OpeningLock::until((string) $entry->company_id);
        if ($until !== null && substr((string) $entry->entry_date, 0, 10) <= $until) {
            $date = (new \DateTimeImmutable($until))->format('d/m/Y');

            return "The opening balances are locked as at {$date} and this journal is dated on or before it: it stands as it is. Record the correction as a new journal dated after {$date}.";
        }

        return null;
    }

    /**
     * Whether the edit needs the books reopened: the entry or its new date falls in closed books. Null when not; the
     * date the books are closed until when it does.
     */
    public function closedUntil(JournalEntry $entry, string $newDate): ?string
    {
        $closed = DB::table('companies')->where('id', $entry->company_id)->value('books_closed_until');
        if ($closed === null) {
            return null;
        }
        $closed = substr((string) $closed, 0, 10);

        return min(substr((string) $entry->entry_date, 0, 10), $newDate) <= $closed ? $closed : null;
    }

    /**
     * @param array{date: string, memo: string, reference?: ?string, currency?: ?string, fx_rate?: ?string, lines: list<array<string, mixed>>} $data
     *   validated, with the currency and rate already settled (ManualJournal::rate)
     * @param ?string $sourceId the approved request the edit comes from, when it waited for approval
     * @param list<string> $acknowledge the kinds of warning the person making the edit confirmed (the request's `acknowledge`)
     *
     * @throws \App\Domain\Ledger\Exceptions\NeedsConfirmation a warning applies that $acknowledge does not name: nothing is changed
     */
    public function handle(JournalEntry $entry, array $data, string $reason, string $userId, Membership $membership, ?string $sourceId = null, array $acknowledge = []): JournalEntry
    {
        if (($blocked = $this->blockedReason($entry)) !== null && $sourceId === null) {
            throw new LedgerException($blocked);
        }
        if (mb_strlen(trim($reason)) < 3) {
            throw new LedgerException('Say what changed and why: the reason is kept with the edit.');
        }
        $company = $this->current->get();
        $closedUntil = $this->closedUntil($entry, $data['date']);
        if ($closedUntil !== null && ! $membership->can('periods.reopen')) {
            throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can edit journal " . EntryNumbers::label($entry->reference, $entry->number) . '.');
        }
        $ack = $this->confirmed($entry, $data, $reason, $userId, $membership, $acknowledge);

        return DB::transaction(function () use ($entry, $data, $reason, $userId, $company, $closedUntil, $sourceId, $ack) {
            $entry = JournalEntry::query()->with('lines')->lockForUpdate()->findOrFail($entry->getKey());
            if ($entry->status !== 'posted' || $entry->source_type !== 'manual') {
                throw new LedgerException('Journal ' . EntryNumbers::label($entry->reference, $entry->number) . ' was changed meanwhile: open it again.');
            }
            if ($closedUntil !== null) {
                $this->audit->record($company->getKey(), 'period_reopened', 'company', $company->getKey(),
                    ['books_closed_until' => $closedUntil], ['books_closed_until' => null], 'To edit journal ' . EntryNumbers::label($entry->reference, $entry->number) . ": {$reason}", $userId);
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => null]);
            }
            $before = $this->snapshot($entry);
            // A line still on the same control account for the same name keeps its open item's due date, unless one is given.
            $kept = JournalItems::dueDates((string) $entry->company_id, (string) $entry->getKey());
            foreach ($data['lines'] as $i => $line) {
                $key = ($line['account_id'] ?? '') . '|' . ($line['contact_id'] ?? '');
                if (! array_key_exists('due_date', $line) && ! empty($kept[$key])) {
                    $was = array_shift($kept[$key]);
                    $data['lines'][$i]['due_date'] = $was !== null && $was >= $data['date'] ? $was : null;
                }
            }

            // 1 and 2. The corrected journal takes the place of the journal as it stands, under its entry number: that
            //    one is kept, replaced and cancelled on its own date, and its journal number is free for the corrected
            //    one. Its open items close with it (an applied one stops the edit here).
            $reference = array_key_exists('reference', $data) ? $data['reference'] : $entry->reference;
            $draft = ManualJournal::draft($company, $data['date'], $data['memo'], $data['lines'], $sourceId, 'manual',
                $data['currency'] ?? null, isset($data['fx_rate']) ? (string) $data['fx_rate'] : null, $reference);
            $replacement = $this->posting->replace((string) $entry->getKey(), $draft, $userId, $ack);
            $edited = $replacement->entry;
            $this->carryTags((string) $company->getKey(), (string) $entry->getKey(), (string) $edited->getKey());

            // 3. Keep the version it was.
            $chain = DB::table('journal_versions')->where(['company_id' => $company->getKey(), 'replaced_by' => $entry->getKey()])->value('chain_id') ?? $entry->getKey();
            $version = (int) DB::table('journal_versions')->where(['company_id' => $company->getKey(), 'chain_id' => $chain])->max('version') + 1;
            DB::table('journal_versions')->insert([
                'id' => (string) Str::uuid7(), 'company_id' => $company->getKey(), 'chain_id' => $chain, 'version' => $version,
                'journal_entry_id' => $entry->getKey(), 'replaced_by' => $edited->getKey(),
                'snapshot' => json_encode($before, JSON_THROW_ON_ERROR), 'reason' => trim($reason), 'edited_by' => $userId,
            ]);

            // 4. Record what changed.
            $after = $this->snapshot($edited->refresh()->load('lines'));
            $this->audit->record($company->getKey(), 'journal_edited', 'journal_entry', $edited->getKey(),
                [...self::compared($before), 'entry' => $before['number']],
                [...self::compared($after), 'entry' => $after['number'], 'version_saved' => $version, ...$replacement->ids(),
                    ...($replacement->openItems !== [] ? ['open_items' => $replacement->openItems] : []),
                    // 150: what the person was warned of and confirmed, when there was something.
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                trim($reason), userId: $userId);

            if ($closedUntil !== null) {
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => $closedUntil]);
                $this->audit->record($company->getKey(), 'period_relocked', 'company', $company->getKey(),
                    ['books_closed_until' => null], ['books_closed_until' => $closedUntil], 'After editing journal ' . EntryNumbers::label($entry->reference, $entry->number), $userId);
            }

            return $edited->refresh();
        });
    }

    /**
     * What the edit touches, confirmed or asked (150): the journal as it stands, and the date and the accounts it would
     * be saved with. Every refusal comes before this and nothing has been written. Closed books refuse anyone but an
     * owner or admin; a warning $acknowledge does not name answers NeedsConfirmation; otherwise the acknowledgement
     * replace() takes. The controller asks the same before it sends an edit above the approval limit for approval.
     *
     * @param array{date: string, lines: list<array<string, mixed>>} $data
     * @param list<string> $acknowledge
     */
    public function confirmed(JournalEntry $entry, array $data, string $reason, string $userId, ?Membership $membership, array $acknowledge): Acknowledged
    {
        $warnings = $this->guard->warnings([$entry], ['date' => $data['date'],
            'account_ids' => array_values(array_unique(array_map('strval', array_filter(array_column($data['lines'], 'account_id')))))]);
        if (($closedUntil = $this->closedUntil($entry, $data['date'])) !== null) {
            $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
        }

        return $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, 'edit journal ' . EntryNumbers::label($entry->reference, $entry->number));
    }

    /**
     * The tags on the journal as it was go on the journal in its place (094): rows are only added, with who tagged it
     * first. A tag switched off since is not put on again (the database refuses one).
     */
    private function carryTags(string $companyId, string $from, string $to): void
    {
        $tags = DB::table('transaction_tags as t')->join('tags as g', fn ($j) => $j->on('g.company_id', '=', 't.company_id')->on('g.id', '=', 't.tag_id'))
            ->where(['t.company_id' => $companyId, 't.journal_entry_id' => $from, 'g.is_active' => true])->orderBy('t.created_at')->get(['t.tag_id', 't.created_by']);
        foreach ($tags as $tag) {
            DB::table('transaction_tags')->insert(['id' => (string) Str::uuid7(), 'company_id' => $companyId, 'tag_id' => $tag->tag_id,
                'journal_entry_id' => $to, 'created_by' => $tag->created_by]);
        }
    }

    /**
     * The journal as it stands: header and lines with the names they had, for its version and for the history's
     * before-and-after.
     *
     * @return array<string, mixed>
     */
    public function snapshot(JournalEntry $entry): array
    {
        $lines = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->leftJoin('dimensions as dl', 'dl.id', '=', 'l.location_id')->leftJoin('dimensions as dc', 'dc.id', '=', 'l.class_id')->leftJoin('dimensions as dp', 'dp.id', '=', 'l.project_id')
            ->leftJoin('tax_rates as r', 'r.id', '=', 'l.tax_rate_id')
            ->where(['l.company_id' => $entry->company_id, 'l.journal_entry_id' => $entry->getKey()])->orderBy('l.line_no')
            ->get(['l.id', 'l.line_no', 'l.account_id', 'a.code', 'a.name as account', 'l.description', 'l.debit', 'l.credit', 'l.amount_txn', 'l.contact_id', 'c.name as contact',
                'l.location_id', 'dl.name as location', 'l.class_id', 'dc.name as class', 'l.project_id', 'dp.name as project', 'l.tax_rate_id', 'r.code as tax', 'l.tax_line']);
        $items = JournalItems::ofEntry((string) $entry->company_id, (string) $entry->getKey());

        return [
            'id' => $entry->getKey(), 'number' => (int) $entry->number, 'reference' => $entry->reference, 'date' => substr((string) $entry->entry_date, 0, 10),
            'memo' => $entry->memo, 'currency' => $entry->currency, 'fx_rate' => (string) $entry->fx_rate,
            'lines' => $lines->map(fn ($l) => [
                'line_no' => (int) $l->line_no, 'account_id' => $l->account_id, 'account' => trim("{$l->code} {$l->account}"), 'description' => $l->description,
                'debit' => (string) $l->debit, 'credit' => (string) $l->credit, 'amount_txn' => (string) $l->amount_txn,
                'contact_id' => $l->contact_id, 'contact' => $l->contact, 'location_id' => $l->location_id, 'location' => $l->location,
                'class_id' => $l->class_id, 'class' => $l->class, 'project_id' => $l->project_id, 'project' => $l->project,
                'tax_rate_id' => $l->tax_rate_id, 'tax' => $l->tax, 'tax_line' => (bool) $l->tax_line,
                ...(isset($items[$l->id]) ? ['due_date' => $items[$l->id]->due_date === null ? null : substr((string) $items[$l->id]->due_date, 0, 10)] : []),
            ])->values()->all(),
        ];
    }

    /** @param array<string, mixed> $s @return array<string, mixed> what the audit compares: the header and readable lines */
    private static function compared(array $s): array
    {
        return [
            'reference' => $s['reference'], 'date' => $s['date'], 'memo' => $s['memo'], 'currency' => $s['currency'], 'fx_rate' => $s['fx_rate'],
            'lines' => array_map(fn (array $l) => array_intersect_key($l, array_flip(['account', 'description', 'debit', 'credit', 'amount_txn', 'contact', 'location', 'class', 'project', 'tax', 'due_date'])), $s['lines']),
        ];
    }
}
