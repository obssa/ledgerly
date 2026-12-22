<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\PostingPreview;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * "What will this do to my books?" (step 11 of the assistant): GET {invoices|bills|expenses|sales-receipts}/{id}/
 * posting-preview, for a saved draft, with the permission that approves or posts that kind of document. The document
 * is loaded through its company-scoped model (another company's: 404). It reads only and keeps nothing
 * (Domain/Assist/PostingPreview rolls back all it touched), so it has no audit record.
 */
final class AssistPreviewController extends Controller
{
    public function __construct(private readonly CurrentCompany $current)
    {
    }

    /** An invoice or credit note: approved with invoices.approve. */
    public function invoice(Request $request, Document $invoice, PostingPreview $preview): JsonResponse
    {
        $this->authorizeCompany('assistant.use');

        return $this->preview($request, $invoice, ['invoice', 'credit_note'], ['invoices.approve'], $preview);
    }

    /** A bill or supplier credit: approved with bills.approve. */
    public function bill(Request $request, Document $bill, PostingPreview $preview): JsonResponse
    {
        $this->authorizeCompany('assistant.use');

        return $this->preview($request, $bill, ['bill', 'vendor_credit'], ['bills.approve'], $preview);
    }

    /** An expense: posted with expenses.create. */
    public function expense(Request $request, Document $expense, PostingPreview $preview): JsonResponse
    {
        $this->authorizeCompany('assistant.use');

        return $this->preview($request, $expense, ['expense'], ['expenses.create'], $preview);
    }

    /** A cash sale: posted with invoices.create and payments.receive. */
    public function salesReceipt(Request $request, Document $salesReceipt, PostingPreview $preview): JsonResponse
    {
        $this->authorizeCompany('assistant.use');

        return $this->preview($request, $salesReceipt, ['sales_receipt'], ['invoices.create', 'payments.receive'], $preview);
    }

    /**
     * @param  list<string>  $types
     * @param  list<string>  $permissions
     */
    private function preview(Request $request, Document $doc, array $types, array $permissions, PostingPreview $preview): JsonResponse
    {
        if (! AssistantSetting::offered($this->current->membership(), $this->current->get())) {
            abort(response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403));
        }
        foreach ($permissions as $p) {
            $this->authorizeCompany($p);
        }
        abort_unless(in_array($doc->type, $types, true), 404);
        if (! in_array($doc->status, ['draft', 'awaiting_approval'], true)) {
            throw ValidationException::withMessages(['status' => [$doc->status === 'void' ? "{$doc->label()} is void: it posts nothing." : "{$doc->label()} is already posted: its entry is on its page."]]);
        }

        return response()->json(['data' => $preview->of($this->current->get(), $doc, (string) $request->user()->getKey())]);
    }
}
