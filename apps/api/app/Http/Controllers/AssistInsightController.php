<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\AssistEvent;
use App\Domain\Assist\Insights;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What needs attention (step 8 of the assistant): GET assist/insights, the notices read from the company's books
 * (Domain/Assist/Insights), each built only from what the person's role may view; POST assist/insights/dismiss puts
 * one aside for that person for Insights::ASIDE_DAYS days, as a row in assist_events (add-only). Nothing in the books
 * changes, so the dismissal is its own record and has no audit row.
 */
final class AssistInsightController extends Controller
{
    /** A notice's key: its kind and what it is about, as Insights writes it. */
    private const KEY = '/^[a-z_]{2,20}(:[A-Za-z0-9._\-]{1,40}){0,3}$/';

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function index(Request $request, Insights $insights): JsonResponse
    {
        $this->allowed();
        // The database's own clock, as it wrote created_at; the number of days is this class's constant, not input.
        $aside = AssistEvent::query()
            ->where(['user_id' => (string) $request->user()->getKey(), 'kind' => 'insight_dismissed'])
            ->whereRaw("created_at >= now() - interval '" . Insights::ASIDE_DAYS . " days'")
            ->limit(500)->get(['detail'])
            ->map(fn (AssistEvent $e) => is_array($e->detail) ? ($e->detail['key'] ?? null) : null)
            ->filter(fn ($k) => is_string($k))->values()->all();

        return response()->json(['data' => $insights->for($this->current->get(), $this->current->membership(), $this->current->today(), $aside)]);
    }

    public function dismiss(Request $request): JsonResponse
    {
        $this->allowed();
        $data = $request->validate(['key' => ['required', 'string', 'max:120', 'regex:' . self::KEY]]);
        AssistEvent::query()->create([
            'user_id' => (string) $request->user()->getKey(),
            'kind' => 'insight_dismissed',
            'subject_type' => 'insight',
            'detail' => ['key' => $data['key']],
        ]);

        return response()->json(['data' => ['key' => $data['key'], 'days' => Insights::ASIDE_DAYS]], 201);
    }

    /** The assistant may be used and is offered, and the person may read reports. */
    private function allowed(): void
    {
        $this->authorizeCompany('assistant.use');
        if (! AssistantSetting::offered($this->current->membership(), $this->current->get())) {
            abort(response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403));
        }
        $this->authorizeCompany('reports.view');
    }
}
