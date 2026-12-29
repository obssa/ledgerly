<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Search\FindByNumber;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Ctrl+K's lookup by number (step 13): a number typed in the search box anywhere in the app finds the document,
 * payment, refund, deposit, transfer or manual journal that carries it, to open its page. Every role may ask
 * (company.view); each kind is read only for a role whose permission opens that kind's own list (FindByNumber), so a
 * role that may not see bills finds no bill. It does not need the assistant. It reads only, writes nothing and keeps
 * nothing of what was typed, so it has no audit record.
 */
final class SearchController extends Controller
{
    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function documents(Request $request): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $data = $request->validate(['number' => FindByNumber::RULE]);

        return response()->json(FindByNumber::anything($this->current->membership(), (string) $data['number']));
    }
}
