<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\Collections;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;

/**
 * Who to chase first (step 10 of the assistant): GET assist/collections, the customers with overdue invoices ranked,
 * each with the next step and, for a role that sends reminders (invoices.create), the words of the reminder in its
 * stage and a WhatsApp link. It takes no input, reads only and writes nothing, so it has no audit record; sending
 * goes through the existing reminder and statement routes, which check and audit for themselves.
 */
final class AssistCollectionsController extends Controller
{
    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function index(Collections $collections): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        $membership = $this->current->membership();
        if (! AssistantSetting::offered($membership, $this->current->get())) {
            abort(response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403));
        }
        $this->authorizeCompany('invoices.view');
        $may = $membership !== null && $membership->can('invoices.create');

        return response()->json([...$collections->for($this->current->get(), $this->current->today(), $may), 'can' => ['remind' => $may]]);
    }
}
