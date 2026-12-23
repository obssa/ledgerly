<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Staff\StaffLog;
use App\Support\ClientAddress;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Questions the assistant could not answer (schema 166), read by Evenbooks support staff in the staff console so the
 * missing answers and ways of asking are added to the guide. Read through the database's own function, which checks
 * the staff token: the same question counted together over the last 90 days, how often and in how many companies, the
 * pages, and when last. Never the company or the person. Every listing is in the staff log.
 */
final class StaffAssistQuestionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'between:1,1000'],
        ]);
        $page = (int) ($data['page'] ?? 1);
        $staff = $request->attributes->get('staff');

        return DB::transaction(function () use ($request, $data, $page, $staff) {
            $rows = DB::select('SELECT question, asked, companies, array_to_json(pages) AS pages, last_asked, total FROM staff_assist_questions(?, ?, ?, ?)',
                [$request->attributes->get('staff_token_hash'), (string) ($data['search'] ?? ''), 50, ($page - 1) * 50]);
            StaffLog::write($staff->staff_id, null, null, 'assist_questions_listed', ['search' => (string) ($data['search'] ?? ''), 'page' => $page], ClientAddress::of($request));

            return response()->json([
                'data' => array_map(fn (object $r) => ['question' => $r->question, 'asked' => (int) $r->asked, 'companies' => (int) $r->companies,
                    'pages' => $r->pages === null ? [] : json_decode((string) $r->pages, true), 'last_asked' => $r->last_asked], $rows),
                'total' => $rows === [] ? 0 : (int) $rows[0]->total,
                'page' => $page,
            ]);
        });
    }
}
