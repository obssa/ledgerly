<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Models\Document;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Module 2, credit notes: a return or price correction of one posted invoice. It is drafted here and then approved
 * like an invoice (POST /invoices/{id}/approve), which posts it, registers it with the tax authority where that
 * applies, and applies it to the invoice while that still owes. Credit left over can be applied to another open
 * invoice of the same customer.
 */
final class CreditNoteController extends Controller
{
    use Concerns\FiltersByDate;

    public function __construct(private readonly AuditLogger $audit)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('invoices.view');
        $range = $this->dateRange($request);
        // The credit note's number, its reference, the customer's name or the number of the invoice it corrects.
        $search = ListSearch::text($request->validate(['search' => ['nullable', 'string', 'max:60']])['search'] ?? null);

        return response()->json(Document::query()->where('type', 'credit_note')
            ->with(['contact:id,name', 'original:id,number'])
            ->when($search !== '', fn ($q) => ListSearch::apply($q, $search, ['number', 'reference'], ['contact' => ['name'], 'original' => ['number']]))
            ->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('issue_date')->orderBy('id')
            ->cursorPaginate(50));
    }

    /** A draft credit note for a posted invoice: its lines (the items returned or the price taken off) and the reason. */
    public function store(Request $request, Document $invoice, SaveInvoiceDraft $save): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        if ($invoice->type !== 'invoice') {
            throw new NotFoundHttpException();
        }

        return $this->credit($request, $invoice, $save);
    }

    /**
     * 082: a draft credit note for a cash sale, the way a registered one is corrected. It was paid on the spot, so the
     * credit stays as the customer's, to refund or apply to an invoice.
     */
    public function storeForCashSale(Request $request, Document $salesReceipt, SaveInvoiceDraft $save): JsonResponse
    {
        $this->authorizeCompany('invoices.create');
        if ($salesReceipt->type !== 'sales_receipt') {
            throw new NotFoundHttpException();
        }

        return $this->credit($request, $salesReceipt, $save);
    }

    private function credit(Request $request, Document $invoice, SaveInvoiceDraft $save): JsonResponse
    {
        if (! in_array($invoice->status, ['posted', 'part_paid', 'paid'], true)) {
            throw ValidationException::withMessages(['invoice' => ["{$invoice->label()} is not posted: change the draft instead."]]);
        }

        $data = $request->validate([
            'issue_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:' . $invoice->issue_date->format('Y-m-d')],
            'notes' => ['required', 'string', 'min:3', 'max:2000'],   // the reason, printed on the credit note
            'number' => ['nullable', 'string', 'max:40'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            'lines.*.quantity' => ['required', 'decimal:0,2', 'gt:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2', 'gt:0'],
            'lines.*.discount_rate' => ['nullable', 'decimal:0,6', 'between:0,1'],
            'lines.*.account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')->where('type', 'income')],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', \App\Http\Requests\SaveInvoiceRequest::rateOfCompany(), \App\Http\Requests\SaveInvoiceRequest::notWithholding()],   // 172
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
            ...\App\Http\Requests\Concerns\DocumentFieldRules::rules(),   // 111: class, location, custom fields, service date
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')],   // the company's own (row-level security)
            'restock' => ['sometimes', 'boolean'],   // the goods came back into stock (058)
            'reverse_withholding' => ['sometimes', 'boolean'],   // 180: it gives back its part of the tax withheld on the invoice
        ], ['notes.required' => 'Say why: the reason is printed on the credit note.',
            'lines.*.quantity.gt' => \App\Domain\Sales\LineSigns::CREDIT_LINE, 'lines.*.unit_price.gt' => \App\Domain\Sales\LineSigns::CREDIT_LINE]);

        // The customer is the invoice's: exempt from VAT, a line sent without a tax choice takes the exempt rate (CustomerExemption).
        $data = \App\Domain\Tax\CustomerExemption::withDefaults(app(CurrentCompany::class)->get(), [...$data, 'tax_mode' => $invoice->tax_mode], (string) $invoice->contact_id);
        $creditNote = $save->handle([...$data, 'prices_include_tax' => (bool) $invoice->prices_include_tax, 'tax_mode' => $invoice->tax_mode], null, $request->user()->getKey(), $invoice);

        return response()->json($creditNote->load(['lines', 'withholdings']), 201);
    }

    /** Applies credit left on a posted credit note to another open invoice of the same customer and currency. */
    public function apply(Request $request, Document $creditNote, \App\Domain\Receivables\ApplyCredit $apply): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        if ($creditNote->type !== 'credit_note') {
            throw new NotFoundHttpException();
        }
        $data = $request->validate([
            'invoice_id' => ['required', 'uuid'],
            'amount' => ['required', 'decimal:0,2', 'gt:0'],
        ]);

        $applied = $apply->handle($creditNote, $data['invoice_id'], $data['amount'], $request->user()->getKey(), 'invoice_id');

        return response()->json(['credit_note' => $applied['credit'], 'invoice' => $applied['target']]);
    }
}
