<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\JournalReferences;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\PostingService;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 6: manual journals above the company's approval limit, waiting for someone other than the person who asked.
 * Approved, the journal is checked again and posted as it was asked, by the approver (and reversed on the day it was
 * set to reverse, if it was); rejected, with a note; or
 * withdrawn by the person who asked. The database keeps these rules too (033).
 */
final class JournalRequestController extends Controller
{
    use Concerns\ConfirmsEdits;

    public function __construct(private readonly CurrentCompany $current, private readonly PostingService $posting, private readonly AuditLogger $audit)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('accounting.view');
        $status = $request->validate(['status' => ['nullable', Rule::in(['pending', 'approved', 'rejected', 'withdrawn', 'all'])]])['status'] ?? 'pending';
        $ids = DB::table('journal_requests')->where('company_id', $this->current->id())
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))->orderByDesc('created_at')->limit(200)->pluck('id');

        return response()->json([
            'status' => $status,
            'data' => $ids->map(fn (string $id) => $this->present($id, withLines: false))->values(),
            'pending' => DB::table('journal_requests')->where(['company_id' => $this->current->id(), 'status' => 'pending'])->count(),
        ]);
    }

    public function show(string $journalRequest): JsonResponse
    {
        $this->authorizeCompany('accounting.view');

        return response()->json($this->present($this->load($journalRequest)->id));
    }

    /**
     * Approve: someone other than the person who asked; the journal is checked again and posted as asked.
     *
     * 150: an approved edit of a posted journal is made now, by the approver. What it touches on this day (a
     * reconciliation, a matched statement line, closed books) is the approver's to confirm, with `acknowledge`:
     * unconfirmed, the answer is 409 NeedsConfirmation, nothing is changed and the request still waits. The person who
     * asked confirmed what applied when they asked; that is not carried over, because the acknowledgement on record
     * names the person who made the change and what was true when they made it. Closed books are for an approver who
     * is an owner or admin, as before.
     */
    public function approve(Request $request, string $journalRequest, JournalController $journals): JsonResponse
    {
        $this->authorizeCompany('journals.approve');
        $userId = $request->user()->getKey();
        $company = $this->current->get();
        $acknowledge = $this->acknowledged($request);

        $entry = DB::transaction(function () use ($journalRequest, $userId, $company, $journals, $acknowledge) {
            $r = $this->load($journalRequest, lock: true);
            $this->assertPending($r);
            if ($r->requested_by === $userId) {
                throw ValidationException::withMessages(['status' => ['You asked for this journal: someone else approves it.']]);
            }
            $lines = json_decode((string) $r->lines, true, 512, JSON_THROW_ON_ERROR);
            $currency = $r->currency !== null ? trim((string) $r->currency) : $company->base_currency;
            if ($r->replaces_entry_id !== null) {
                // An edit of a posted journal: done now, as asked, by the person approving it (who is recorded).
                $old = \App\Domain\Ledger\Models\JournalEntry::query()->findOrFail($r->replaces_entry_id);
                $entry = $journals->guarded(fn () => app(\App\Domain\Ledger\EditPostedJournal::class)->handle($old,
                    ['date' => (string) $r->entry_date, 'memo' => (string) $r->memo, 'lines' => $lines, 'currency' => $currency, 'fx_rate' => (string) $r->fx_rate, 'reference' => $r->reference],
                    (string) $r->edit_reason, $userId, $this->current->membership(), $r->id, $acknowledge));
            } else {
                $draft = ManualJournal::draft($company, (string) $r->entry_date, (string) $r->memo, $lines, $r->id, 'manual', $currency, (string) $r->fx_rate, $r->reference);
                // Asked for without a number (a reclassification): it gets the next free one as it posts.
                $entry = $journals->guarded(fn () => $r->reference !== null ? $this->posting->post($draft, $userId)
                    : JournalReferences::postWithNext($company->getKey(), fn (string $next) => $this->posting->post($draft->withReference($next), $userId)));
            }
            if ($r->reverse_on !== null) {
                $journals->autoReverse($entry, (string) $r->reverse_on, $userId);
            }
            DB::table('journal_requests')->where('id', $r->id)->update([
                'status' => 'approved', 'decided_by' => $userId, 'decided_at' => now(), 'journal_entry_id' => $entry->getKey(),
            ]);
            $this->audit->record($company->getKey(), 'journal_approved', 'journal_request', $r->id, ['status' => 'pending'],
                ['status' => 'approved', 'journal_entry' => $entry->number, 'total' => (string) $r->total], userId: $userId);

            return $entry->refresh();
        });

        return response()->json($journals->present($entry), 201);
    }

    public function reject(Request $request, string $journalRequest): JsonResponse
    {
        $this->authorizeCompany('journals.approve');
        $this->load($journalRequest);   // another company's request is not found, whatever the body says
        $data = $request->validate(['note' => ['required', 'string', 'min:3', 'max:500']], ['note.required' => 'Say why, so the person who asked can put it right.']);

        return $this->decide($request, $journalRequest, 'rejected', $data['note']);
    }

    /** Withdraw: only the person who asked, while it waits. */
    public function withdraw(Request $request, string $journalRequest): JsonResponse
    {
        $this->authorizeCompany('journals.create');

        return $this->decide($request, $journalRequest, 'withdrawn', null);
    }

    private function decide(Request $request, string $id, string $status, ?string $note): JsonResponse
    {
        $userId = $request->user()->getKey();
        DB::transaction(function () use ($id, $status, $note, $userId) {
            $r = $this->load($id, lock: true);
            $this->assertPending($r);
            if ($status === 'rejected' && $r->requested_by === $userId) {
                throw ValidationException::withMessages(['status' => ['You asked for this journal: withdraw it instead.']]);
            }
            if ($status === 'withdrawn' && $r->requested_by !== $userId) {
                throw ValidationException::withMessages(['status' => ['Only the person who asked withdraws a request.']]);
            }
            DB::table('journal_requests')->where('id', $r->id)->update(['status' => $status, 'decided_by' => $userId, 'decided_at' => now(), 'decision_note' => $note]);
            $this->audit->record($this->current->id(), "journal_{$status}", 'journal_request', $r->id, ['status' => 'pending'], ['status' => $status], $note, userId: $userId);
        });

        return response()->json($this->present($id));
    }

    private function load(string $id, bool $lock = false): object
    {
        $query = DB::table('journal_requests')->where(['company_id' => $this->current->id(), 'id' => $id]);
        $r = ($lock ? $query->lockForUpdate() : $query)->first();
        if ($r === null) {
            abort(404);
        }

        return $r;
    }

    private function assertPending(object $r): void
    {
        if ($r->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ["This request is already {$r->status}."]]);
        }
    }

    /** @return array<string, mixed> */
    public function present(string $id, bool $withLines = true): array
    {
        $r = $this->load($id);
        $names = DB::table('users')->whereIn('id', array_filter([$r->requested_by, $r->decided_by]))->pluck('name', 'id');
        $lines = json_decode((string) $r->lines, true, 512, JSON_THROW_ON_ERROR);
        $accounts = $withLines ? DB::table('accounts')->where('company_id', $this->current->id())->whereIn('id', array_column($lines, 'account_id'))->get(['id', 'code', 'name'])->keyBy('id') : collect();
        $entry = $r->journal_entry_id ? DB::table('journal_entries')->where(['company_id' => $this->current->id(), 'id' => $r->journal_entry_id])->value('number') : null;
        $replaces = $r->replaces_entry_id ? DB::table('journal_entries')->where(['company_id' => $this->current->id(), 'id' => $r->replaces_entry_id])->value('number') : null;
        // The journal numbers people see (the entries' own numbers are internal).
        $numbers = EntryNumbers::for($this->current->id(), [$r->journal_entry_id, $r->replaces_entry_id]);
        $base = $this->current->get()->base_currency;
        $membership = $this->current->membership();
        $userId = auth()->id();
        // 150: what approving a waiting edit asks the approver to confirm, as things stand now (one request's page only).
        $old = $withLines && $r->status === 'pending' && $r->replaces_entry_id !== null
            ? \App\Domain\Ledger\Models\JournalEntry::query()->with('lines')->find($r->replaces_entry_id) : null;
        $editWarnings = $old === null ? [] : app(\App\Domain\Ledger\EditGuard::class)->preview([$old], $membership, ['date' => substr((string) $r->entry_date, 0, 10),
            'account_ids' => array_values(array_unique(array_map('strval', array_filter(array_column($lines, 'account_id')))))]);

        return [
            'id' => $r->id, 'date' => $r->entry_date, 'memo' => $r->memo, 'total' => (string) $r->total, 'status' => $r->status, 'reverse_on' => $r->reverse_on,
            'reference' => $r->reference, 'currency' => $r->currency !== null ? trim((string) $r->currency) : $base, 'base_currency' => $base, 'fx_rate' => (string) $r->fx_rate,
            'replaces' => $r->replaces_entry_id ? ['id' => $r->replaces_entry_id, 'number' => (int) $replaces, 'display_number' => $numbers[$r->replaces_entry_id]['display_number'] ?? null, 'reason' => $r->edit_reason] : null,
            'requested_by' => $names[$r->requested_by] ?? null, 'requested_at' => $r->created_at,
            'decided_by' => $r->decided_by ? ($names[$r->decided_by] ?? null) : null, 'decided_at' => $r->decided_at, 'note' => $r->decision_note,
            'journal_entry' => $r->journal_entry_id ? ['id' => $r->journal_entry_id, 'number' => (int) $entry, 'display_number' => $numbers[$r->journal_entry_id]['display_number'] ?? null] : null,
            'lines' => $withLines ? array_map(fn (array $l) => [
                'account_id' => $l['account_id'], 'code' => $accounts[$l['account_id']]->code ?? null, 'account' => $accounts[$l['account_id']]->name ?? null,
                'debit' => $l['debit'] ?? null, 'credit' => $l['credit'] ?? null, 'description' => $l['description'] ?? null, 'contact_id' => $l['contact_id'] ?? null,
            ], $lines) : null,
            'edit_warnings' => $editWarnings,
            'can' => [
                'approve' => $r->status === 'pending' && $r->requested_by !== $userId && (bool) $membership?->can('journals.approve'),
                'withdraw' => $r->status === 'pending' && $r->requested_by === $userId,
            ],
        ];
    }
}
