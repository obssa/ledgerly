<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Files\Attachments;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Standing;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Files attached to invoices, bills, expenses, quotes, sales and purchase orders and cash sales (SECURITY.md S7, schema
 * 063). Seeing them takes the permission that
 * sees the document, adding or removing them the one that writes it. A file is sent only by this API after that check,
 * as a download that never runs in the browser; there is no public link to it. Rows are read through row-level
 * security and every query names the company.
 */
final class AttachmentController extends Controller
{
    /** The document's kind => [see, write]. */
    private const PERMISSIONS = [
        'invoice' => ['invoices.view', 'invoices.create'], 'credit_note' => ['invoices.view', 'invoices.create'],
        'bill' => ['bills.view', 'bills.create'], 'vendor_credit' => ['bills.view', 'bills.create'],
        'expense' => ['expenses.view', 'expenses.create'],
        'expense_claim' => ['expenses.claim', 'expenses.claim'],   // 083: the claimant's own claim only (see ownClaim)
        'journal' => ['accounting.view', 'journals.create'],   // 086: a journal entry's files
        // 162: a delivery note's signed copy: seen with sales, added by whoever records deliveries.
        'delivery_note' => ['invoices.view', 'inventory.deliver'],
        // The customer's signed quote or order, the supplier's confirmation, the till slip: kept as a bill's receipt is.
        'quote' => ['invoices.view', 'invoices.create'], 'sales_order' => ['invoices.view', 'invoices.create'],
        'purchase_order' => ['bills.view', 'bills.create'], 'sales_receipt' => ['invoices.view', 'invoices.create'],
    ];

    public function __construct(private readonly CurrentCompany $current, private readonly Attachments $files, private readonly AuditLogger $audit)
    {
    }

    /**
     * 086: the files kept with a journal entry. An edited journal is one journal through every version of it (142): a
     * file added before an edit is still its file after it.
     */
    public function indexJournal(JournalEntry $entry): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS['journal'][0]);

        return response()->json([
            'data' => DB::table('attachments as a')->join('users as u', 'u.id', '=', 'a.created_by')
                ->where('a.company_id', $entry->company_id)->whereIn('a.journal_entry_id', Standing::chain((string) $entry->company_id, (string) $entry->getKey()))->whereNull('a.removed_at')
                ->orderBy('a.created_at')->get(['a.id', 'a.file_name', 'a.content_type', 'a.size_bytes', 'a.created_at', 'u.name as added_by']),
            'can' => ['add' => (bool) $this->current->membership()?->can(self::PERMISSIONS['journal'][1])],
        ]);
    }

    public function storeJournal(Request $request, JournalEntry $entry): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS['journal'][1]);
        $request->validate(['file' => ['required', 'file', 'max:' . intdiv((int) config('attachments.max_bytes'), 1024)]],
            ['file.max' => 'A file of 10 MB at most.', 'file.required' => 'Choose the file to attach.']);
        $key = 'attachments:' . $request->user()->getKey();
        if (RateLimiter::tooManyAttempts($key, (int) config('attachments.per_hour'))) {
            throw ValidationException::withMessages(['file' => ['Many files were attached in the last hour: try again later.']]);
        }
        RateLimiter::hit($key, 3600);

        return response()->json($this->files->store($entry, $request->file('file'), $request->user()->getKey()), 201);
    }

    /** 162: the files kept with a delivery note (the signed copy, a photo of the goods received). */
    public function indexDelivery(string $deliveryNote, \App\Domain\Sales\Delivering $delivering): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS['delivery_note'][0]);
        $note = $delivering->find($deliveryNote);   // 404 for an id that is not the company's

        return response()->json([
            'data' => DB::table('attachments as a')->join('users as u', 'u.id', '=', 'a.created_by')
                ->where(['a.company_id' => $this->current->id(), 'a.delivery_note_id' => $note['id']])->whereNull('a.removed_at')
                ->orderBy('a.created_at')->get(['a.id', 'a.file_name', 'a.content_type', 'a.size_bytes', 'a.created_at', 'u.name as added_by']),
            'can' => ['add' => (bool) $this->current->membership()?->can(self::PERMISSIONS['delivery_note'][1])],
        ]);
    }

    public function storeDelivery(Request $request, string $deliveryNote, \App\Domain\Sales\Delivering $delivering): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS['delivery_note'][1]);
        $note = $delivering->find($deliveryNote);   // 404 for an id that is not the company's
        $this->validFile($request);

        return response()->json($this->files->storeForDeliveryNote($this->current->id(), $note, $request->file('file'), $request->user()->getKey()), 201);
    }

    public function index(Request $request, Document $document): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS[(string) $request->route('kind')][0]);
        $this->ownClaim($request, $document);

        return response()->json([
            'data' => DB::table('attachments as a')->join('users as u', 'u.id', '=', 'a.created_by')
                ->where(['a.company_id' => $document->company_id, 'a.document_id' => $document->getKey()])->whereNull('a.removed_at')
                ->orderBy('a.created_at')->get(['a.id', 'a.file_name', 'a.content_type', 'a.size_bytes', 'a.created_at', 'u.name as added_by']),
            'can' => ['add' => (bool) $this->current->membership()?->can(self::PERMISSIONS[(string) $request->route('kind')][1])],
        ]);
    }

    public function store(Request $request, Document $document): JsonResponse
    {
        $this->authorizeCompany(self::PERMISSIONS[(string) $request->route('kind')][1]);
        $this->ownClaim($request, $document);
        $request->validate(['file' => ['required', 'file', 'max:' . intdiv((int) config('attachments.max_bytes'), 1024)]],
            ['file.max' => 'A file of 10 MB at most.', 'file.required' => 'Choose the file to attach.']);
        $key = 'attachments:' . $request->user()->getKey();
        if (RateLimiter::tooManyAttempts($key, (int) config('attachments.per_hour'))) {
            throw ValidationException::withMessages(['file' => ['Many files were attached in the last hour: try again later.']]);
        }
        RateLimiter::hit($key, 3600);

        return response()->json($this->files->store($document, $request->file('file'), $request->user()->getKey()), 201);
    }

    /** The file, as a download: its own type, never sniffed, never cached, never run in the browser. */
    public function download(string $attachment): BinaryFileResponse
    {
        $this->authorizeCompany($this->permissionFor($attachment, 0));
        $a = $this->live($attachment);
        $path = $this->files->path($a->company_id, $a->storage_key);
        if (! is_file($path)) {
            abort(404);
        }

        return response()->download($path, $a->file_name, [
            'Content-Type' => $a->content_type,
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
            // The API's security headers add Content-Security-Policy: default-src 'none' to every answer: nothing in it runs.
        ]);
    }

    /** Taken off the document: kept, marked removed with who and when. */
    public function remove(Request $request, string $attachment): JsonResponse
    {
        $this->authorizeCompany($this->permissionFor($attachment, 1));
        $a = $this->live($attachment);
        DB::table('attachments')->where(['company_id' => $a->company_id, 'id' => $a->id])->whereNull('removed_at')
            ->update(['removed_at' => now(), 'removed_by' => $request->user()->getKey()]);
        $this->audit->record($a->company_id, 'attachment_removed', (string) $a->type, $a->document_id,
            [...($a->delivery_note_id !== null ? ['delivery_note_id' => $a->delivery_note_id] : []), 'attachment' => $a->id, 'file_name' => $a->file_name], null,
            userId: $request->user()->getKey());

        return response()->json(['removed' => $a->id]);
    }

    /** The permission an attachment needs (0 to see it, 1 to change it), by its document's kind; not found: invoices (then 404). */
    private function permissionFor(string $id, int $which): string
    {
        $doc = Str::isUuid($id) ? DB::table('attachments as a')->leftJoin('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $this->current->id(), 'a.id' => $id])->first(['d.type', 'd.claimed_by', 'a.journal_entry_id', 'a.delivery_note_id']) : null;
        if ($doc !== null && $doc->journal_entry_id !== null) {
            return self::PERMISSIONS['journal'][$which];   // 086
        }
        if ($doc !== null && $doc->delivery_note_id !== null) {
            return self::PERMISSIONS['delivery_note'][$which];   // 162
        }
        // 083: a receipt on one's own expense claim is the claimant's to see and remove.
        if ($doc !== null && $doc->claimed_by !== null && $doc->claimed_by === auth()->id() && ! $this->current->membership()?->can(self::PERMISSIONS['bill'][$which])) {
            return 'expenses.claim';
        }

        return (self::PERMISSIONS[$doc->type ?? null] ?? self::PERMISSIONS['invoice'])[$which];
    }

    /** A file of the size allowed, within the hourly limit of files a person attaches. */
    private function validFile(Request $request): void
    {
        $request->validate(['file' => ['required', 'file', 'max:' . intdiv((int) config('attachments.max_bytes'), 1024)]],
            ['file.max' => 'A file of 10 MB at most.', 'file.required' => 'Choose the file to attach.']);
        $key = 'attachments:' . $request->user()->getKey();
        if (RateLimiter::tooManyAttempts($key, (int) config('attachments.per_hour'))) {
            throw ValidationException::withMessages(['file' => ['Many files were attached in the last hour: try again later.']]);
        }
        RateLimiter::hit($key, 3600);
    }

    /** 083: through the expense-claim routes, only the claimant's own claim is found. */
    private function ownClaim(Request $request, Document $document): void
    {
        if ($request->route('kind') === 'expense_claim' && ($document->claimed_by === null || $document->claimed_by !== $request->user()->getKey())) {
            abort(404);
        }
    }

    private function live(string $id): object
    {
        $a = Str::isUuid($id) ? DB::table('attachments as a')->leftJoin('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $this->current->id(), 'a.id' => $id])->whereNull('a.removed_at')
            // 086: a journal entry's file names the entry where a document's names the document; 162: a delivery note's,
            // the note's sales order, as the note's history is kept on it.
            ->leftJoin('delivery_notes as n', 'n.id', '=', 'a.delivery_note_id')
            ->selectRaw("a.id, a.company_id, coalesce(a.document_id, a.journal_entry_id, n.sales_order_id) AS document_id, a.delivery_note_id, a.file_name, a.content_type, a.storage_key,"
                . " coalesce(d.type, CASE WHEN a.delivery_note_id IS NOT NULL THEN 'sales_order' ELSE 'journal_entry' END) AS type")
            ->first() : null;
        if ($a === null) {
            abort(404);
        }

        return $a;
    }
}
