<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Sales\Models\Document;
use App\Domain\Tax\WithholdingCertificateNumber;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * POST documents/{document}/withholding-certificate: the certificate number of the tax withheld on a posted invoice,
 * bill, expense or cash sale, entered or corrected once it is known, with the number before kept in its history
 * (WithholdingCertificateNumber, 181). The same permission as editing a posted document.
 */
final class WithholdingCertificateController extends Controller
{
    public function update(Request $request, Document $document, WithholdingCertificateNumber $certificate, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $data = $request->validate([
            // Up to 60 characters, as where it is typed on the form (172); nothing takes it away.
            'certificate' => ['present', 'nullable', 'string', 'max:60'],
            'reason' => ['sometimes', 'nullable', 'string', 'min:3', 'max:500'],
            'lock_version' => ['sometimes', 'integer'],
        ]);

        $saved = $certificate->handle($document, $data['certificate'] ?? null, $data['reason'] ?? null, $data['lock_version'] ?? null,
            $request->user()->getKey(), $current->membership());

        return response()->json([
            'id' => $saved->getKey(), 'type' => $saved->type, 'number' => $saved->number,
            'withholding_certificate' => $saved->withholding_certificate, 'lock_version' => $saved->lock_version,
        ]);
    }
}
