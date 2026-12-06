<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Edits a posted manual journal without losing anything, as a posted invoice is edited:
 *
 *   1. the journal is reversed on its own date, never changed or deleted
 *   2. the corrected journal is posted as a new entry, keeping its journal number unless it is changed
 *   3. journal_versions keeps the journal as it was, the entry it was, the entry that replaced it, who and why (130)
 *   4. the audit log keeps every changed field, before and after
 *
 * All in one transaction. While the books are open, anyone who writes journals may edit one; an entry dated in closed
 * books only an admin may (periods.reopen), and the reopening and re-closing are themselves recorded. Only manual
 * journals are edited here: an entry a document or payment made is corrected through that document.
 */
final class EditPostedJournal
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly AuditLogger $audit,
    ) {
    }

    /** Why this entry cannot be edited, in words for the screen; null when it can. */
    public function blockedReason(JournalEntry $entry): ?string
    {
        if ($entry->source_type !== 'manual') {
            return 'This entry was made by another part of the books: correct it where it was made (the document, payment or transfer).';
        }
        if ($entry->status !== 'posted') {
            return 'This journal is reversed: a reversed journal is not edited. Enter a new journal instead.';
        }
        if (DB::table('journal_requests')->where(['company_id' => $entry->company_id, 'replaces_entry_id' => $entry->getKey(), 'status' => 'pending'])->exists()) {
            return 'An edit of this journal is waiting for approval: withdraw it, or wait for the decision.';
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
     */
    public function handle(JournalEntry $entry, array $data, string $reason, string $userId, Membership $membership, ?string $sourceId = null): JournalEntry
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

        return DB::transaction(function () use ($entry, $data, $reason, $userId, $company, $closedUntil, $sourceId) {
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

            // 1. Reverse the journal as it stands, on its own date: its number is free for the corrected one.
            $this->posting->reverse($entry->getKey(), new DateTimeImmutable(substr((string) $entry->entry_date, 0, 10)), $userId);

            // 2. Post the corrected journal.
            $reference = array_key_exists('reference', $data) ? $data['reference'] : $entry->reference;
            $draft = ManualJournal::draft($company, $data['date'], $data['memo'], $data['lines'], $sourceId, 'manual',
                $data['currency'] ?? null, isset($data['fx_rate']) ? (string) $data['fx_rate'] : null, $reference);
            $edited = $this->posting->post($draft, $userId);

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
                [...self::compared($before), 'entry' => $before['number']], [...self::compared($after), 'entry' => $after['number'], 'version_saved' => $version],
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
            ->where(['l.company_id' => $entry->company_id, 'l.journal_entry_id' => $entry->getKey()])->orderBy('l.line_no')
            ->get(['l.line_no', 'l.account_id', 'a.code', 'a.name as account', 'l.description', 'l.debit', 'l.credit', 'l.amount_txn', 'l.contact_id', 'c.name as contact',
                'l.location_id', 'dl.name as location', 'l.class_id', 'dc.name as class', 'l.project_id', 'dp.name as project']);

        return [
            'id' => $entry->getKey(), 'number' => (int) $entry->number, 'reference' => $entry->reference, 'date' => substr((string) $entry->entry_date, 0, 10),
            'memo' => $entry->memo, 'currency' => $entry->currency, 'fx_rate' => (string) $entry->fx_rate,
            'lines' => $lines->map(fn ($l) => [
                'line_no' => (int) $l->line_no, 'account_id' => $l->account_id, 'account' => trim("{$l->code} {$l->account}"), 'description' => $l->description,
                'debit' => (string) $l->debit, 'credit' => (string) $l->credit, 'amount_txn' => (string) $l->amount_txn,
                'contact_id' => $l->contact_id, 'contact' => $l->contact, 'location_id' => $l->location_id, 'location' => $l->location,
                'class_id' => $l->class_id, 'class' => $l->class, 'project_id' => $l->project_id, 'project' => $l->project,
            ])->values()->all(),
        ];
    }

    /** @param array<string, mixed> $s @return array<string, mixed> what the audit compares: the header and readable lines */
    private static function compared(array $s): array
    {
        return [
            'reference' => $s['reference'], 'date' => $s['date'], 'memo' => $s['memo'], 'currency' => $s['currency'], 'fx_rate' => $s['fx_rate'],
            'lines' => array_map(fn (array $l) => array_intersect_key($l, array_flip(['account', 'description', 'debit', 'credit', 'amount_txn', 'contact', 'location', 'class', 'project'])), $s['lines']),
        ];
    }
}
