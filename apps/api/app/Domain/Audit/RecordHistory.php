<?php

declare(strict_types=1);

namespace App\Domain\Audit;

use App\Domain\Banking\Models\Transfer;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentVersion;
use App\Domain\Sales\Models\Payment;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Who made a transaction and when, who changed it last and when, and everything that happened to it, newest first,
 * as the "Created by / Last modified by" line and the audit history show. Read from the append-only audit
 * log, the saved versions and each record's own creator columns, so nothing here can be edited.
 *
 * Every query names the company (row-level security would filter anyway) and takes its ids from records the caller
 * has already loaded through company-scoped models. Names only leave the users table: no other sign-in details.
 */
final class RecordHistory
{
    /** The audit subjects a transaction can be: each document type, a document in general, a payment, an entry. */
    public const SUBJECT_TYPES = ['invoice', 'credit_note', 'quote', 'sales_order', 'purchase_order', 'bill', 'vendor_credit',
        'sales_receipt', 'expense', 'document', 'payment', 'journal_entry'];

    /**
     * Actions that tell about a record without changing it (sending, sharing, reminding, and that it was prepared with
     * the assistant): never its last change.
     */
    private const NOT_CHANGES = ['_emailed', '_shared', '_reminder_sent', '_viewed', '_printed', '_exported', '_with_assistant'];

    /** The actions a payment writes when it is made, and which documents it names (by number) in them. */
    private const PAYMENT_MADE = ['payment_received', 'payment_made', 'payment_allocated', 'refund_paid', 'refund_received'];

    public static function isChange(string $action): bool
    {
        foreach (self::NOT_CHANGES as $suffix) {
            if (str_ends_with($action, $suffix)) {
                return false;
            }
        }

        return true;
    }

    /** Leaves out the actions that are not changes, as bound LIKE patterns (fixed strings, nothing from a request). */
    private static function onlyChanges(Builder $q, string $column = 'action'): Builder
    {
        foreach (self::NOT_CHANGES as $suffix) {
            $q->where($column, 'not like', '%'.$suffix);
        }

        return $q;
    }

    /**
     * An invoice, bill, quote, order, credit, cash sale or expense: its own records, its saved versions, and the
     * payments and credits applied to it (from their own records, each marked with what it came from).
     *
     * @return array<string, mixed>
     */
    public function document(Document $document): array
    {
        $company = (string) $document->company_id;
        $id = (string) $document->getKey();
        $own = $this->rows($company, [(string) $document->type, 'document'], [$id]);

        // Payments that settled it: their own records, kept only where they name this document (or undo the payment).
        $payments = DB::table('payment_allocations as pa')->join('payments as p', 'p.id', '=', 'pa.payment_id')
            ->where('pa.company_id', $company)->where('pa.document_id', $id)
            ->get(['p.id', 'p.direction', 'p.kind'])->unique('id')->keyBy('id');
        $related = $payments->isEmpty() ? collect() : $this->rows($company, ['payment'], $payments->keys()->all())
            ->filter(fn ($row) => ! in_array($row->action, self::PAYMENT_MADE, true) || $this->names($row->after, (string) $document->number))
            ->map(function ($row) use ($payments) {
                $p = $payments[$row->subject_id];
                $row->via = ['type' => (($p->kind ?? 'payment') === 'refund') ? 'refund' : ($p->direction === 'out' ? 'payment_made' : 'payment'), 'id' => $p->id];

                return $row;
            });

        // Credits applied to it: the credit's own "credit applied" record naming this document, and "credit unapplied" when
        // the credit was voided (124).
        $credits = DB::table('credit_applications')->where('company_id', $company)->where('invoice_id', $id)->distinct()->pluck('credit_note_id');
        if ($credits->isNotEmpty()) {
            $key = $document->type === 'bill' ? 'bill' : 'invoice';
            $related = $related->merge($this->rows($company, ['credit_note', 'vendor_credit'], $credits->all())
                ->filter(fn ($row) => in_array($row->action, ['credit_applied', 'credit_unapplied'], true) && $this->names($row->after, (string) $document->number, $key))
                ->map(function ($row) use ($document) {
                    $row->via = ['type' => $document->type === 'bill' ? 'vendor_credit' : 'credit_note', 'id' => $row->subject_id];

                    return $row;
                }));
        }

        $versions = DocumentVersion::query()->where('company_id', $company)->where('document_id', $id)->orderByDesc('version')->get();

        // Some documents (cash sales, expenses entered in one step) keep no creator: the first record about it says who.
        $creator = $document->created_by ?? $own->last()?->user_id;

        return $this->shape($company, (string) ($creator ?? ''), $document->created_at, $own, $related, $versions);
    }

    /**
     * A payment received, a payment made or a refund. Payments keep no creator column: the first record about it
     * (it is written when the payment is entered) says who, or else whoever posted its journal entry.
     *
     * @return array<string, mixed>
     */
    public function payment(Payment $payment): array
    {
        $company = (string) $payment->company_id;
        $own = $this->rows($company, ['payment'], [(string) $payment->getKey()]);
        $first = $own->last();
        $by = $first?->user_id;
        if ($by === null && $payment->journal_entry_id) {
            $by = DB::table('journal_entries')->where('company_id', $company)->where('id', $payment->journal_entry_id)->value('posted_by');
        }

        // 147: the payment as it stood before each edit, newest first.
        $versions = DB::table('payment_versions')->where(['company_id' => $company, 'payment_id' => $payment->getKey()])
            ->orderByDesc('version')->get(['id', 'version', 'journal_entry_id', 'snapshot', 'reason', 'edited_by', 'created_at']);

        return $this->shape($company, (string) ($by ?? ''), $payment->created_at, $own, collect(), $versions);
    }

    /**
     * A journal entry: made by whoever asked for it when it needed approval, else by whoever posted it. Its own records
     * and its approval request's. An entry a document made also points to that document, whose history it is part of.
     *
     * @return array<string, mixed>
     */
    public function journalEntry(JournalEntry $entry): array
    {
        $company = (string) $entry->company_id;
        $id = (string) $entry->getKey();
        // An edited journal is one journal through all its entries (130): every version's records are its history, and
        // it was made by whoever made the first.
        $chain = DB::table('journal_versions')->where('company_id', $company)
            ->where(fn ($q) => $q->where('replaced_by', $id)->orWhere('journal_entry_id', $id))->value('chain_id');
        $versions = $chain === null ? collect() : DB::table('journal_versions')->where(['company_id' => $company, 'chain_id' => $chain])
            ->orderByDesc('version')->get(['id', 'version', 'journal_entry_id', 'replaced_by', 'snapshot', 'reason', 'edited_by', 'created_at']);
        $ids = $versions->pluck('journal_entry_id')->merge($versions->pluck('replaced_by'))->push($id)->map(fn ($v) => (string) $v)->unique()->values()->all();
        $own = $this->rows($company, ['journal_entry'], $ids);
        $requests = DB::table('journal_requests')->where('company_id', $company)
            ->where(fn ($q) => $q->whereIn('journal_entry_id', $ids)->orWhereIn('replaces_entry_id', $ids))->orderBy('created_at')->get(['id', 'journal_entry_id', 'requested_by', 'created_at']);
        if ($requests->isNotEmpty()) {
            $own = $own->merge($this->rows($company, ['journal_request'], $requests->pluck('id')->map(fn ($v) => (string) $v)->all()))->sortByDesc('id')->values();
        }
        $first = $chain === null ? $entry : (JournalEntry::query()->where('company_id', $company)->find($chain) ?? $entry);
        $request = $requests->firstWhere('journal_entry_id', (string) $first->getKey());
        $by = $request->requested_by ?? $first->posted_by;
        $at = $request->created_at ?? $first->posted_at;

        return $this->shape($company, (string) ($by ?? ''), $at, $own, collect(), $versions);
    }

    /**
     * A transfer between accounts (148): one transfer through all its versions. Made by whoever made the first; each
     * edit's record is written on the version it made, the void's on the version voided, and the making on the account
     * the money left, naming the transfer. A version is the transfer as it stood before an edit (the edit's own record
     * keeps it), with who edited it, when and why.
     *
     * @return array<string, mixed>
     */
    public function transfer(Transfer $transfer): array
    {
        $company = (string) $transfer->company_id;
        $chain = DB::table('transfers')->where(['company_id' => $company, 'number' => $transfer->number])->orderBy('version')
            ->get(['id', 'version', 'replaces_id', 'edit_reason', 'from_account_id', 'created_by', 'created_at']);
        $first = $chain->first();
        $own = $this->rows($company, ['transfer'], $chain->pluck('id')->map(fn ($v) => (string) $v)->all());
        if ($first !== null) {
            $made = DB::table('audit_log')->where(['company_id' => $company, 'subject_type' => 'bank_account', 'subject_id' => $first->from_account_id,
                'action' => 'money_transferred'])->where('after->transfer_id', (string) $first->id)
                ->get(['id', 'action', 'subject_type', 'subject_id', 'user_id', 'actor_type', 'before', 'after', 'reason', 'ip', 'created_at']);
            $own = $own->merge($made)->sortByDesc('id')->values();
        }
        // The first record of each edit holds the transfer as it stood before it.
        $before = $own->filter(fn ($row) => $row->action === 'transfer_edited' && isset($this->decode($row->before)['date']))
            ->mapWithKeys(fn ($row) => [(string) $row->subject_id => $this->decode($row->before)]);
        $byId = $chain->keyBy('id');
        $versions = $chain->filter(fn ($v) => $v->replaces_id !== null && isset($byId[$v->replaces_id]))->sortByDesc('version')
            ->map(fn ($v) => (object) ['id' => (string) $v->replaces_id, 'version' => (int) $byId[$v->replaces_id]->version, 'transfer_id' => (string) $v->replaces_id,
                'replaced_by' => (string) $v->id, 'snapshot' => $before[(string) $v->id] ?? [], 'reason' => $v->edit_reason,
                'edited_by' => $v->created_by, 'created_at' => $v->created_at])->values();

        return $this->shape($company, (string) ($first->created_by ?? $transfer->created_by ?? ''), $first->created_at ?? $transfer->created_at, $own, collect(), $versions);
    }

    /**
     * A delivery note or goods receipt: its records are written against its order, naming it inside, so only those
     * that name this one are its history.
     *
     * @param  'delivery_notes'|'goods_receipts'  $table
     * @return array<string, mixed>
     */
    public function delivery(string $company, string $table, string $id, string $orderId): array
    {
        [$orderType, $key] = $table === 'delivery_notes' ? ['sales_order', 'delivery_note_id'] : ['purchase_order', 'goods_receipt_id'];
        $record = DB::table($table)->where('company_id', $company)->where('id', $id)->first(['created_by', 'created_at']);
        $own = $this->rows($company, [$orderType], [$orderId])
            ->filter(fn ($row) => (($this->decode($row->after)[$key] ?? null) === $id))->values();

        return $this->shape($company, (string) ($record->created_by ?? ''), (string) ($record->created_at ?? ''), $own, collect(), collect());
    }

    /**
     * For a report: each transaction's last change (who, when), by record id, for documents, payments and journal
     * entries alike, in one query per 500 ids. A record with no change recorded since it was made is left out; the
     * report then shows when and by whom it was created.
     *
     * @param  list<string>  $ids
     * @return array<string, array{by: ?string, at: string, system: bool}>
     */
    public static function lastChanges(string $company, array $ids): array
    {
        $out = [];
        foreach (array_chunk(array_values(array_unique(array_filter($ids))), 500) as $chunk) {
            $latest = self::onlyChanges(DB::table('audit_log')->where('company_id', $company)
                ->whereIn('subject_type', self::SUBJECT_TYPES)->whereIn('subject_id', $chunk))
                ->groupBy('subject_id')->select('subject_id')->selectRaw('max(id) AS id')->pluck('id')->all();
            if ($latest === []) {
                continue;
            }
            $rows = DB::table('audit_log as a')->leftJoin('users as u', 'u.id', '=', 'a.user_id')
                ->where('a.company_id', $company)->whereIn('a.id', $latest)
                ->get(['a.subject_id', 'a.created_at', 'a.actor_type', 'a.user_id', 'u.name']);
            foreach ($rows as $r) {
                $out[(string) $r->subject_id] = ['by' => $r->name, 'at' => self::iso((string) $r->created_at), 'system' => $r->user_id === null];
            }
        }

        return $out;
    }

    /**
     * A moment as ISO 8601 in UTC to the second ("2026-11-29T07:15:09Z"); the screen shows it in the company's zone.
     * Pass a model's date as it is, not cast to a string: the cast drops its offset (the database's zone), and the
     * string would then be read as UTC, three hours out in Addis Ababa.
     */
    public static function iso(\DateTimeInterface|string|null $at): ?string
    {
        if ($at instanceof \DateTimeInterface) {
            return CarbonImmutable::instance($at)->utc()->format('Y-m-d\TH:i:s\Z');
        }

        return $at === null || $at === '' ? null : CarbonImmutable::parse($at)->utc()->format('Y-m-d\TH:i:s\Z');
    }

    /** @param list<string> $types @param list<string> $ids */
    private function rows(string $company, array $types, array $ids): Collection
    {
        return DB::table('audit_log')->where('company_id', $company)->whereIn('subject_type', $types)->whereIn('subject_id', $ids)
            ->orderByDesc('id')
            ->get(['id', 'action', 'subject_type', 'subject_id', 'user_id', 'actor_type', 'before', 'after', 'reason', 'ip', 'created_at']);
    }

    /** @return array<string, mixed> */
    private function decode(mixed $json): array
    {
        if (is_array($json)) {
            return $json;
        }
        $v = is_string($json) ? json_decode($json, true) : null;

        return is_array($v) ? $v : [];
    }

    /** Whether a payment's or credit's record names this document among what it settled. */
    private function names(mixed $after, string $number, ?string $key = null): bool
    {
        $a = $this->decode($after);
        if ($key !== null) {
            return ($a[$key] ?? null) === $number;
        }
        foreach ((array) ($a['allocations'] ?? []) as $row) {
            if (is_array($row) && in_array($number, [$row['invoice'] ?? null, $row['bill'] ?? null, $row['document'] ?? null], true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * The answer: created (who, when), last modified (who, when, what), the versions and every record, newest first,
     * each with its person's name.
     *
     * @return array<string, mixed>
     */
    private function shape(string $company, string $createdBy, \DateTimeInterface|string|null $createdAt, Collection $own, Collection $related, Collection $versions): array
    {
        $all = $own->merge($related)->sortByDesc('id')->values();
        $ids = $all->pluck('user_id')->merge($versions->pluck('edited_by'))->push($createdBy)->filter()->unique()->values();
        $names = $ids->isEmpty() ? collect() : DB::table('users')->whereIn('id', $ids->all())->pluck('name', 'id');

        $created = ['by' => $createdBy !== '' ? ($names[$createdBy] ?? null) : null, 'by_id' => $createdBy !== '' ? $createdBy : null, 'at' => self::iso($createdAt)];
        $last = $own->first(fn ($row) => self::isChange((string) $row->action));
        $modified = $last === null ? [...$created, 'action' => 'created', 'system' => false]
            : ['by' => $last->user_id ? ($names[$last->user_id] ?? null) : null, 'by_id' => $last->user_id, 'at' => self::iso((string) $last->created_at),
                'action' => $last->action, 'system' => $last->user_id === null];
        // A record made before its first audit row (or by the system) is never "modified" before it was created.
        if ($created['at'] !== null && $modified['at'] !== null && $modified['at'] < $created['at']) {
            $modified = [...$created, 'action' => 'created', 'system' => false];
        }

        return [
            'created' => $created,
            'modified' => $modified,
            // A document's versions are models; a journal's are rows whose snapshot is still JSON text.
            'versions' => $versions->map(fn (object $v) => $v instanceof DocumentVersion
                ? [...$v->toArray(), 'edited_by_name' => $names[$v->edited_by] ?? null]
                : [...(array) $v, 'snapshot' => $this->decode($v->snapshot), 'created_at' => self::iso((string) $v->created_at), 'edited_by_name' => $names[$v->edited_by] ?? null])->all(),
            'audit' => $all->map(fn ($row) => [...(array) $row, 'user_name' => $row->user_id ? ($names[$row->user_id] ?? null) : null])->all(),
        ];
    }
}
