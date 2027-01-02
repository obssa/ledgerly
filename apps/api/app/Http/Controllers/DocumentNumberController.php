<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Sales\DocumentNumbers;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Module 1, numbering, while a form is filled in. Both answers are read-only and only say sooner what saving would:
 *
 *   check      the number a document of this kind dated so would take (the number carries the document's month and
 *              year, so it moves with the date), and whether a number typed is free. Saving checks again
 *              (SaveInvoiceDraft::draftNumber), and the unique index is the last word (108).
 *   reference  whether the other party's own number (an expense's receipt, a cash sale's slip, a supplier's credit
 *              note) is already on another document of theirs. Two suppliers may use the same number, and one supplier
 *              may reuse one, so this warns and never refuses. A bill's number has its own stricter check (118).
 */
final class DocumentNumberController extends Controller
{
    /** Each kind whose other-party number is warned about, with the permission to enter one and the words for it. */
    private const THEIRS = [
        'expense' => ['may' => 'expenses.create', 'what' => 'Receipt number', 'whose' => 'supplier'],
        'sales_receipt' => ['may' => 'payments.receive', 'what' => 'Slip or transaction number', 'whose' => 'customer'],
        'vendor_credit' => ['may' => 'bills.create', 'what' => 'Credit note number', 'whose' => 'supplier'],
    ];

    public function check(Request $request, CurrentCompany $current, DocumentNumbers $numbers): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(DocumentNumbers::DEFAULTS))],
            'date' => ['nullable', 'date_format:Y-m-d'],
            'number' => ['nullable', 'string', 'max:40'],
            'except' => ['nullable', 'uuid'],   // the document being changed, which may keep its own number
        ]);
        $company = $current->get();
        $type = $data['type'];
        // A bill's own number is always from the sequence (its Bill no. is the supplier's); a book is typed.
        $automatic = $type === 'bill' || $numbers->isAutomatic($company->getKey(), $type);
        $next = $automatic ? $numbers->preview($company, $type, new DateTimeImmutable($data['date'] ?? $current->today())) : null;

        $number = trim((string) ($data['number'] ?? ''));
        if ($number === '') {
            return response()->json(['next_number' => $next, 'free' => null, 'message' => null]);
        }
        $free = $numbers->isFree($company->getKey(), $type, $number, $data['except'] ?? null);

        return response()->json(['next_number' => $next, 'free' => $free, 'message' => $free ? null : DocumentNumbers::takenMessage($type, $number)]);
    }

    public function reference(Request $request): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(self::THEIRS))],
            // Only narrows the company's own documents below (the models' company scope, row-level security behind
            // it): a contact that is not this company's finds nothing, as on a list (bills/reference-check does the same).
            'contact_id' => ['required', 'uuid'],
            'reference' => ['required', 'string', 'max:60'],
            'except' => ['nullable', 'uuid'],
        ]);
        $kind = self::THEIRS[$data['type']];
        $this->authorizeCompany($kind['may']);

        $reference = trim($data['reference']);
        $other = $reference === '' ? null : Document::query()
            ->where(['type' => $data['type'], 'contact_id' => $data['contact_id']])->where('status', '<>', 'void')
            ->when(isset($data['except']), fn ($q) => $q->whereKeyNot($data['except']))
            ->where('reference', 'ilike', addcslashes($reference, '%_\\'))   // the text itself, whatever its letter case
            ->orderBy('created_at')->first(['id', 'number', 'status', 'issue_date']);
        if ($other === null) {
            return response()->json(['clash' => null, 'message' => null]);
        }
        $where = $other->number !== null ? $other->number : 'a draft';

        return response()->json([
            'clash' => ['id' => $other->getKey(), 'number' => $other->number, 'status' => $other->status, 'issue_date' => $other->issue_date?->format('Y-m-d')],
            'message' => "{$kind['what']} {$reference} is already on {$where} for this {$kind['whose']}. Check it is not entered twice.",
        ]);
    }
}
