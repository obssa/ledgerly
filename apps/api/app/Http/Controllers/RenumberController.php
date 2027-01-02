<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Sales\Actions\RenumberDocument;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * POST documents/{document}/number: another number for a posted invoice, credit note, bill, supplier credit, expense
 * or cash sale, kept in its history (RenumberDocument, 117 and 177). The same permission as editing a posted document.
 */
final class RenumberController extends Controller
{
    public function update(Request $request, Document $document, RenumberDocument $renumber, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $data = $request->validate([
            // Ours is up to 40 characters (013); a supplier's number up to 60 (019).
            'number' => ['required', 'string', 'max:' . ((RenumberDocument::FIELDS[$document->type][0] ?? 'number') === 'reference' ? 60 : 40)],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'lock_version' => ['sometimes', 'integer'],
        ]);

        $saved = $renumber->handle($document, $data['number'], $data['reason'], $data['lock_version'] ?? null,
            $request->user()->getKey(), $current->membership());

        return response()->json([
            'id' => $saved->getKey(), 'type' => $saved->type, 'number' => $saved->number, 'reference' => $saved->reference,
            'lock_version' => $saved->lock_version,
        ]);
    }
}
