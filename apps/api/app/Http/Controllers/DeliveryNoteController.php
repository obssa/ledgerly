<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Sales\DeliveredGoods;
use App\Domain\Sales\Delivering;
use App\Domain\Sales\DeliveryNotePdf;
use App\Domain\Sales\DeliveryNoteSetting;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Module 2: delivery notes (071). Seeing them is a sales right (invoices.view); recording or voiding one moves stock and
 * posts the cost of goods sold, so it takes inventory.deliver. A note is recorded from its sales order, and only while
 * the company uses delivery notes (153, Settings, Sales); the notes there are stay readable, printable and voidable.
 * Every query is the company's own under row-level security; an id from another company is simply not found.
 */
final class DeliveryNoteController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly Delivering $delivering, private readonly CurrentCompany $current)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('invoices.view');
        $range = $this->dateRange($request);
        $filters = $request->validate([
            'status' => ['nullable', 'in:posted,void'],
            'sales_order_id' => ['nullable', 'uuid'],
            'proof' => ['nullable', 'in:received,awaiting'],   // 162: delivered with proof, or awaiting it
        ]);

        return response()->json(DB::table('delivery_notes as d')
            ->join('documents as o', 'o.id', '=', 'd.sales_order_id')
            ->join('contacts as c', 'c.id', '=', 'o.contact_id')
            ->join('warehouses as w', 'w.id', '=', 'd.warehouse_id')
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->where('d.status', $status))
            ->when($filters['sales_order_id'] ?? null, fn ($q, $id) => $q->where('d.sales_order_id', $id))
            ->when($filters['proof'] ?? null, fn ($q, $proof) => $proof === 'received'
                ? $q->whereNotNull('d.received_at') : $q->whereNull('d.received_at')->where('d.status', 'posted'))
            ->select(['d.id', 'd.number', 'd.delivered_on', 'd.reference', 'd.status', 'd.sales_order_id', 'o.number as order_number',
                'c.name as customer', 'w.name as warehouse', 'd.received_by', 'd.received_at'])
            ->when(true, fn ($q) => $this->withinDates($q, 'd.delivered_on', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('d.delivered_on')->orderByDesc('d.number')
            ->cursorPaginate(50));
    }

    public function show(string $deliveryNote): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return $this->present($this->delivering->find($deliveryNote));
    }

    /** Who delivered and when, and a void if there was one (written against its order, naming this note). */
    public function history(string $deliveryNote, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('invoices.view');
        $note = $this->delivering->find($deliveryNote);   // 404 for an id that is not the company's

        return response()->json($history->delivery($this->current->id(), 'delivery_notes', (string) $note['id'], (string) $note['sales_order_id']));
    }

    /** 071: the goods that left (order line and quantity), on a delivery note. Only while the company uses them (153). */
    public function deliver(Request $request, Document $document): JsonResponse
    {
        $this->authorizeCompany('inventory.deliver');
        if (! DeliveryNoteSetting::on($this->current->get())) {
            throw ValidationException::withMessages(['delivery_notes' => [DeliveryNoteSetting::OFF]]);
        }
        $data = $request->validate([
            'delivered_on' => ['required', 'date_format:Y-m-d'],
            'warehouse_id' => ['nullable', 'uuid'],
            'reference' => ['nullable', 'string', 'max:100'],
            'note' => ['nullable', 'string', 'max:500'],
            // 156: what the paper copy carries, each optional.
            'delivery_address' => ['nullable', 'string', 'max:500'],
            'packages' => ['nullable', 'integer', 'min:1', 'max:100000'],
            'weight_kg' => ['nullable', 'decimal:0,3', 'gt:0', 'max:99999999999'],
            'driver' => ['nullable', 'string', 'max:100'],
            'vehicle' => ['nullable', 'string', 'max:40'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.line_id' => ['required', 'uuid', 'distinct'],
            'lines.*.quantity' => ['required', 'decimal:0,2', 'min:0'],
        ]);
        $quantities = collect($data['lines'])->mapWithKeys(fn (array $l) => [$l['line_id'] => (string) $l['quantity']])->all();

        return $this->present($this->delivering->deliver($document, $quantities, $data['delivered_on'], $data['warehouse_id'] ?? null,
            $data['reference'] ?? null, $data['note'] ?? null, $request->user()->getKey(),
            array_intersect_key($data, array_flip(['delivery_address', 'packages', 'weight_kg', 'driver', 'vehicle']))), 201);
    }

    /**
     * 162: proof of delivery: who received the goods, when (the company's local date and time), and a note. Recorded by
     * whoever records deliveries, on a note that stands; recorded again to correct it, each change audited.
     */
    public function received(Request $request, string $deliveryNote): JsonResponse
    {
        $this->authorizeCompany('inventory.deliver');
        $this->delivering->find($deliveryNote);   // 404 for an id that is not the company's, before anything else is said about it
        $data = $request->validate([
            'received_by' => ['required', 'string', 'min:1', 'max:100'],
            'received_at' => ['required', 'date_format:Y-m-d\\TH:i'],
            'received_note' => ['nullable', 'string', 'max:500'],
        ]);

        return $this->present($this->delivering->received($deliveryNote, trim($data['received_by']), $data['received_at'],
            isset($data['received_note']) && trim($data['received_note']) !== '' ? trim($data['received_note']) : null, $request->user()->getKey()));
    }

    /** Voids a note: the goods come back and its entry is reversed. Refused while its goods are invoiced. */
    public function void(Request $request, string $deliveryNote): JsonResponse
    {
        $this->authorizeCompany('inventory.deliver');
        $reason = $request->validate(['reason' => ['nullable', 'string', 'max:500']])['reason'] ?? null;
        $this->delivering->find($deliveryNote);   // 404 for an id that is not the company's

        return $this->present($this->delivering->void($deliveryNote, $reason, $request->user()->getKey(), $this->acknowledged($request)));
    }

    /**
     * 153: the note on paper, to go with the goods and come back signed: what left, no prices or cost. A void note prints
     * too, marked VOID with its reason, so the copy kept on file matches the books. Prints whether or not the company
     * still records new notes. Posts nothing.
     */
    public function pdf(string $deliveryNote, DeliveryNotePdf $pdf): \Illuminate\Http\Response
    {
        $this->authorizeCompany('invoices.view');
        $note = $this->delivering->find($deliveryNote);   // 404 for an id that is not the company's
        $company = $this->current->get();

        return $pdf->download($company, $pdf->ofNote($company, $note), (string) $note['number']);
    }

    /**
     * The note by email to the customer, as printed (attached as a PDF): to the address typed when sending, else the
     * sales order's Customer email, else the customer's (DocumentRecipients), with the order's Cc and Bcc. A void note
     * is not sent. Sending is a sales right (invoices.create), as for every document a customer is sent; it is audited
     * against the order, naming the note, so it shows in the note's activity.
     */
    public function email(Request $request, string $deliveryNote, DeliveryNotePdf $pdf, \App\Domain\Documents\DocumentMailer $mailer): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        $data = $request->validate(['note' => ['nullable', 'string', 'max:500'], 'to' => ['nullable', 'string', 'max:500', \App\Http\Requests\Concerns\DocumentFieldRules::emails()]]);
        $note = $this->delivering->find($deliveryNote);   // 404 for an id that is not the company's
        if ($note['status'] !== 'posted') {
            throw ValidationException::withMessages(['to' => ['A void delivery note is not sent.']]);
        }
        $company = $this->current->get();
        $order = Document::query()->findOrFail($note['sales_order_id']);
        $contact = DB::table('contacts')->where(['company_id' => $company->getKey(), 'id' => $order->contact_id])->first(['name', 'email']);
        $number = (string) $note['number'];
        $sent = $mailer->send($company, \App\Domain\Sales\DocumentRecipients::for($order, $contact->email ?? null, $data['to'] ?? null), (string) $contact->name,
            "Delivery note {$number} from " . ($company->trading_name ?: $company->legal_name),
            ["Delivery note {$number} for sales order {$note['order_number']}, delivered on " . \App\Support\DateFormat::format((string) $note['delivered_on'], $company) . '.'],
            $data['note'] ?? null, $pdf->render($company, $pdf->ofNote($company, $note)), DeliveryNotePdf::fileName($number),
            'delivery_note_emailed', 'sales_order', (string) $order->getKey(), (string) $request->user()->getKey(),
            ['delivery_note_id' => (string) $note['id'], 'number' => $number]);

        return response()->json(['sent_to' => $sent]);
    }

    /** Goods delivered not invoiced, line by line: what left and is not yet on an invoice. */
    public function uninvoiced(DeliveredGoods $delivered): JsonResponse
    {
        $this->authorizeCompany('invoices.view');

        return response()->json(['data' => $delivered->outstanding()]);
    }

    /** @param array<string, mixed> $note */
    private function present(array $note, int $status = 200): JsonResponse
    {
        $company = $this->current->id();
        // Where its email goes unless another address is typed: the order's Customer email, else the customer's.
        $saved = DB::table('contacts')->where(['company_id' => $company, 'id' => $note['contact_id']])->value('email');
        $ordered = DB::table('documents')->where(['company_id' => $company, 'id' => $note['sales_order_id']])->value('email_to');
        $posted = $note['status'] === 'posted';

        return response()->json([
            ...$note,
            'email' => ['to' => $ordered ?: $saved, 'saved' => $saved],
            // 150: what a void asks the person to confirm first (closed books, a reconciled account). Not refusals.
            'edit_warnings' => $note['status'] === 'posted' ? $this->editWarnings($note['journal_entry_id'] ?? null) : [],
            // 162: the signed copy and other files kept with it.
            'attachments' => DB::table('attachments')->where(['company_id' => $company, 'delivery_note_id' => $note['id']])->whereNull('removed_at')->count(),
            'can' => ['void' => $posted && (bool) $this->current->membership()?->can('inventory.deliver'),
                'receive' => $posted && (bool) $this->current->membership()?->can('inventory.deliver'),
                'email' => $posted && (bool) $this->current->membership()?->can('invoices.create')],
        ], $status);
    }
}
