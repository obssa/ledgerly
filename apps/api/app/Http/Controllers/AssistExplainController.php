<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\Explain;
use App\Domain\Ledger\Models\Account;
use App\Domain\Reports\LedgerFilter;
use App\Domain\Reports\ReportService;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * "Why did this change?" (step 7 of the assistant): GET assist/explain for one row of the profit and loss, the
 * customers and suppliers and the largest entries behind its amount (Domain/Assist/Explain). It reads only what the
 * profit and loss shows (reports.view), through the general ledger's own filter, so it has no audit record.
 */
final class AssistExplainController extends Controller
{
    /** The longest period asked about, in days: more is a question for the general ledger. */
    private const DAYS = 3700;

    /** What narrows the profit and loss on its page, and so its row: a location, class or project and a kind of entry. */
    private const NARROWS = ['location_id', 'class_id', 'project_id', 'source'];

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function show(Request $request, Explain $explain, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        $company = $this->current->get();
        if (! AssistantSetting::offered($this->current->membership(), $company)) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        $this->authorizeCompany('reports.view');
        $rules = LedgerFilter::rules();
        $q = $request->validate([
            'account_code' => ['required', ...array_slice($rules['account_code'], 1)],
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            'compare_from' => ['nullable', 'required_with:compare_to', 'date_format:Y-m-d'],
            'compare_to' => ['nullable', 'required_with:compare_from', 'date_format:Y-m-d', 'after_or_equal:compare_from'],
            ...array_intersect_key($rules, array_flip(self::NARROWS)),
        ]);
        foreach ([['from', 'to'], ['compare_from', 'compare_to']] as [$f, $t]) {
            if (isset($q[$f], $q[$t]) && (new \DateTimeImmutable($q[$f]))->diff(new \DateTimeImmutable($q[$t]))->days > self::DAYS) {
                throw ValidationException::withMessages([$t => ['Choose a period of ten years or less.']]);
            }
        }
        // The account through the company's model; only a row of the profit and loss.
        $account = Account::query()->where('code', $q['account_code'])->first();
        if ($account === null || ! in_array($account->type, ['income', 'expense'], true)) {
            throw ValidationException::withMessages(['account_code' => ['Choose an income or expense account of this company.']]);
        }
        $filter = LedgerFilter::from([...array_intersect_key($q, array_flip(self::NARROWS)), 'account_code' => $q['account_code'], 'leave_out' => 'closing'],
            (string) $company->getKey(), $reports);

        return response()->json(['data' => [
            'currency' => $company->base_currency,
            'from' => $q['from'], 'to' => $q['to'], 'compare_from' => $q['compare_from'] ?? null, 'compare_to' => $q['compare_to'] ?? null,
            ...$explain->change((string) $company->getKey(), $account, $filter, $q['from'], $q['to'], $q['compare_from'] ?? null, $q['compare_to'] ?? null),
        ]]);
    }
}
