<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\KeptQuestion;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Questions the assistant could not answer (schema 166, the assistant's step 14). When a how-to question typed into the
 * assistant finds no good answer in the guide, the web app sends it here with the page it was asked on, and it is kept
 * 90 days so Evenbooks' support staff can add the answer to the guide. Nothing else typed to the assistant comes here.
 *
 * Before it is kept, an email address, a phone number and any number of four digits or more are masked: the guide
 * needs the question, not the figures or the people in it. The company can switch the keeping off in Settings; then
 * nothing is kept and its kept questions are removed. A person keeps at most PER_DAY a day; past that, nothing more is
 * kept that day. The application can only add a question (it reads none back), so there is nothing to show here.
 *
 * No audit record: a kept question changes nothing in the books, and writing its words into the audit log would keep
 * them past the 90 days. Switching the keeping on or off is audited with every other company setting.
 */
final class AssistQuestionController extends Controller
{
    public const PER_DAY = 30;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        $membership = $this->current->membership();
        $company = $this->current->get();
        if (! AssistantSetting::offered($membership, $company)) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        $data = $request->validate([
            'question' => ['required', 'string', 'min:3', 'max:200', 'not_regex:/[\x00-\x1F\x7F]/'],
            'page' => ['nullable', 'string', 'max:300', 'regex:#^/(?!/)[^\s\\\\]*$#'],
        ]);
        if (! AssistantSetting::keepsQuestions($membership, $company)) {
            return response()->json(['kept' => false]);
        }
        $userId = (string) $request->user()->getKey();
        $key = "assist-questions:{$company->getKey()}:{$userId}";
        if (RateLimiter::tooManyAttempts($key, self::PER_DAY)) {
            return response()->json(['kept' => false]);
        }
        $question = KeptQuestion::masked((string) $data['question']);
        if (mb_strlen(trim(str_replace(['[number]', '[email]'], '', $question))) < 3) {
            return response()->json(['kept' => false]);
        }
        RateLimiter::hit($key, 86400);
        // The table takes only additions from the application role (166): no id or row is read back.
        DB::table('assist_questions')->insert(['company_id' => $company->getKey(), 'user_id' => $userId, 'question' => $question,
            'page_path' => $data['page'] ?? null]);

        return response()->json(['kept' => true], 201);
    }
}
