<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\AssistEvent;
use App\Domain\Audit\AuditLogger;
use App\Domain\Audit\RecordHistory;
use App\Domain\Inventory\Models\Item;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * What the assistant was used for (schema 165). One route for now: a record saved from a form the assistant had filled
 * in is logged as prepared with the assistant, once, and its history says so. The assistant only fills the form; the
 * person checks it and saves it through the record's own route, and the web app calls this afterwards. It is sent the
 * record's kind and id and nothing else: what the person typed never comes here and is never kept.
 */
final class AssistEventController extends Controller
{
    /** How long after a record is saved it can still be logged as prepared, in minutes. */
    public const FRESH_MINUTES = 15;

    /**
     * The records the assistant prepares. For each: the company-scoped model that finds it and what tells it apart in
     * its table, the permission its own page asks for to show it, the subject its own audit records are written under
     * (so its history shows this one too), and the columns that say who saved it and when. Customers, suppliers and
     * products keep no author, so for them only the time is checked (justSaved).
     */
    private const SUBJECTS = [
        'invoice' => [Document::class, ['type' => 'invoice'], 'invoices.view', 'invoice', 'created_by', 'created_at'],
        'bill' => [Document::class, ['type' => 'bill'], 'bills.view', 'bill', 'created_by', 'created_at'],
        'expense' => [Document::class, ['type' => 'expense'], 'expenses.view', 'expense', 'created_by', 'created_at'],
        'quote' => [Document::class, ['type' => 'quote'], 'invoices.view', 'quote', 'created_by', 'created_at'],
        'sales_order' => [Document::class, ['type' => 'sales_order'], 'invoices.view', 'sales_order', 'created_by', 'created_at'],
        'journal_entry' => [JournalEntry::class, ['source_type' => 'manual'], 'accounting.view', 'journal_entry', 'posted_by', 'posted_at'],
        'customer' => [Contact::class, ['is_customer' => true], 'contacts.view', 'customer', null, 'created_at'],
        'supplier' => [Contact::class, ['is_vendor' => true], 'contacts.view', 'supplier', null, 'created_at'],
        'product' => [Item::class, [], 'inventory.view', 'item', null, 'created_at'],
    ];

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit)
    {
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        if (! AssistantSetting::offered($this->current->membership(), $this->current->get())) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        // Only what names the record is read: anything else sent with it is not looked at and not kept.
        $data = $request->validate([
            'kind' => ['required', 'string', Rule::in(['prepared'])],   // the other kinds of event get routes of their own
            'subject_type' => ['required', 'string', Rule::in(array_keys(self::SUBJECTS))],
            'subject_id' => ['required', 'uuid'],
        ]);
        [$model, $where, $permission, $subject, $by, $at] = self::SUBJECTS[$data['subject_type']];

        // As on the record's own page: nothing is read for someone who may not see that kind of record, and a record
        // of another company is not found (the model's company scope, and row-level security behind it).
        $this->authorizeCompany($permission);
        $record = $model::query()->where($where)->findOrFail($data['subject_id']);

        // It has to be the record this person has just saved.
        $userId = (string) $request->user()->getKey();
        if ($by !== null && (string) $record->{$by} !== $userId) {
            return response()->json(['message' => 'This record was saved by someone else.', 'type' => 'SavedBySomeoneElse'], 403);
        }
        if (! $this->justSaved($record, $at)) {
            return response()->json(['message' => 'This record was saved more than ' . self::FRESH_MINUTES . ' minutes ago: it is not marked as prepared with the assistant.',
                'type' => 'SavedTooLongAgo'], 422);
        }

        // Logged once. Asked again, the event already there is the answer and nothing more is written.
        $named = ['kind' => 'prepared', 'subject_type' => $data['subject_type'], 'subject_id' => (string) $record->getKey()];
        $logged = fn (): ?AssistEvent => AssistEvent::query()->where($named)->first();
        if (($event = $logged()) !== null) {
            return $this->present($event, 200);
        }
        try {
            // In its own savepoint: asked twice at the same moment, the second request finds the first one's event.
            DB::transaction(fn () => AssistEvent::query()->create([...$named, 'user_id' => $userId]));
        } catch (UniqueConstraintViolationException) {
            return $this->present($logged(), 200);
        }
        $this->audit->record($this->current->id(), 'prepared_with_assistant', $subject, (string) $record->getKey(), null, ['with' => 'assistant'], userId: $userId);

        return $this->present($logged(), 201);   // read back: the database writes its time
    }

    /**
     * The person switched on the AI built into their browser (step 13). Counted once per person, so the owner can see
     * how many use it; nothing else is sent or kept: not what they typed, not what the model wrote, not the browser.
     * Nothing in the books changes, so, like a suggestion answered, it has no audit record.
     */
    public function onDevice(Request $request): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        $membership = $this->current->membership();
        if (! AssistantSetting::offered($membership, $this->current->get())) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        if (! AssistantSetting::onDevice($membership, $this->current->get())) {
            return response()->json(['message' => 'The AI built into the browser is not offered.', 'type' => 'OnDeviceOff'], 403);
        }
        $userId = (string) $request->user()->getKey();
        $mine = fn (): ?AssistEvent => AssistEvent::query()->where(['kind' => 'on_device_on', 'user_id' => $userId])->oldest('created_at')->first();
        if (($event = $mine()) !== null) {
            return $this->present($event, 200);
        }
        AssistEvent::query()->create(['kind' => 'on_device_on', 'user_id' => $userId]);

        return $this->present($mine(), 201);
    }

    /**
     * Whether the record was saved within the time allowed. A model that keeps its own timestamps wrote the time with
     * the application's clock, so it is compared the way it was written: by the database, with the application's clock
     * as the parameter. A journal entry's time is written by the database, a moment in its own right, and is compared
     * as one. Either way the answer does not depend on the time zone the database keeps its times in.
     */
    private function justSaved(Model $record, string $at): bool
    {
        $since = now()->subMinutes(self::FRESH_MINUTES);

        return $record->usesTimestamps()
            ? $record->newQuery()->whereKey($record->getKey())->where($at, '>=', $since)->exists()
            : $record->{$at}->gte($since);
    }

    private function present(AssistEvent $event, int $status): JsonResponse
    {
        return response()->json(['data' => [
            'id' => $event->getKey(), 'kind' => $event->kind, 'subject_type' => $event->subject_type, 'subject_id' => $event->subject_id,
            'created_at' => RecordHistory::iso($event->created_at),
        ]], $status);
    }
}
