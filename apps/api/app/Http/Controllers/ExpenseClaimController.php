<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Ledger\Currency;
use App\Domain\Purchases\ClaimRates;
use App\Domain\Purchases\ExpenseClaims;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Contracts\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Module 3: employee expense claims (083). A member with expenses.claim makes, sees and submits their own claims; a
 * member who sees bills (bills.view) sees everyone's, and one who approves bills (bills.approve) approves them through
 * the bill routes, never their own. Claims are loaded through the company-scoped binding; another member's claim is not
 * found by a claimant who cannot see bills.
 */
final class ExpenseClaimController extends Controller
{
    use Concerns\FiltersByDate;

    public function __construct(private readonly ExpenseClaims $claims, private readonly CurrentCompany $current)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $range = $this->dateRange($request);
        $all = (bool) $this->current->membership()?->can('bills.view');
        $claims = Document::query()->where('type', 'bill')->whereNotNull('claimed_by')
            ->when(! $all, fn ($q) => $q->where('claimed_by', $request->user()->getKey()))
            ->with('contact:id,name')->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))->orderByDesc('issue_date')->orderByDesc('created_at')->limit(500)
            ->get(['id', 'number', 'status', 'contact_id', 'issue_date', 'currency', 'total', 'amount_due', 'claimed_by', 'notes']);

        $today = $this->current->today();
        $accounts = \App\Domain\Ledger\Models\Account::query()->where(['type' => 'expense', 'is_active' => true])->orderBy('code')->get(['id', 'code', 'name', 'parent_id']);

        return response()->json(['data' => $claims, 'can' => ['see_all' => $all, 'approve' => (bool) $this->current->membership()?->can('bills.approve')],
            // What a claim may name, for the form: the company's expense accounts in use (each under its main account,
            // which shows as a heading when it is not one of them) and the VAT or TOT rates in force.
            'options' => [
                'accounts' => $accounts,
                'accounts_above' => \App\Domain\Ledger\Models\Account::above($accounts),
                'tax_rates' => DB::table('tax_rates')->where(\App\Domain\Ledger\LineTax::ofCompany($this->current->get()))->whereIn('kind', ['vat', 'tot'])->where('effective_from', '<=', $today)
                    ->where(fn ($q) => $q->whereNull('effective_to')->orWhere('effective_to', '>=', $today))->orderBy('code')->get(['id', 'code', 'name', 'rate']),   // the rate: the form shows the tax in each receipt
                // 163: mileage and daily allowance, each offered only once its rate is set (in the company's currency).
                'kinds' => collect(ClaimRates::settingsOf($this->current->get()))->filter(fn (array $k) => $k['rate'] !== null)
                    ->map(fn (array $k, string $kind) => ['kind' => $kind, 'label' => ClaimRates::KINDS[$kind]['label'], 'unit' => ClaimRates::KINDS[$kind]['unit'],
                        'rate' => $k['rate'], 'currency' => $this->current->get()->base_currency])->values(),
            ]]);
    }

    public function show(Request $request, Document $expenseClaim): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $this->mine($request, $expenseClaim, allowViewers: true);

        return response()->json($this->present($request, $expenseClaim->load(['lines', 'contact:id,name'])));
    }

    /** The claim's history, to whoever may see the claim (its claimant, or someone who sees every claim). */
    public function history(Request $request, Document $expenseClaim, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $this->mine($request, $expenseClaim, allowViewers: true);

        return response()->json($history->document($expenseClaim));
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $data = $this->validated($request);

        return response()->json($this->present($request, $this->claims->claim($data, $request->user())->load(['lines', 'contact:id,name'])), 201);
    }

    /** 163: the claimant's own draft, changed before it is submitted. */
    public function update(Request $request, Document $expenseClaim): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $this->mine($request, $expenseClaim, allowViewers: false);
        $data = $this->validated($request);

        return response()->json($this->present($request, $this->claims->update($expenseClaim, $data, $request->user())->load(['lines', 'contact:id,name'])));
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        $data = $request->validate([
            'issue_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'currency' => ['nullable', Rule::in(Currency::all())],
            'notes' => ['nullable', 'string', 'max:2000'],
            'lines' => ['required', 'array', 'min:1', 'max:100'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            // 163: a receipt (what was paid), mileage (kilometres) or a daily allowance (days), at the company's rate.
            'lines.*.kind' => ['nullable', Rule::in(['receipt', ...array_keys(ClaimRates::KINDS)])],
            'lines.*.amount' => ['nullable', 'decimal:0,2', 'gt:0', 'max:999999999999'],   // a receipt's; ExpenseClaims asks for it
            'lines.*.quantity' => ['nullable', 'decimal:0,2', 'gt:0', 'max:100000'],
            // What it was for: an expense account of the company's own (row-level security), in use. Mileage and
            // allowance go to the account set with their rate.
            'lines.*.account_id' => ['nullable', 'uuid', Rule::exists('accounts', 'id')->where(fn (Builder $q) => $q->where(['type' => 'expense', 'is_active' => true]))],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', \App\Http\Requests\SaveInvoiceRequest::rateOfCompany()->whereIn('kind', ['vat', 'tot'])],
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
        ]);
        $data['currency'] ??= $this->current->get()->base_currency;

        return $data;
    }

    public function submit(Request $request, Document $expenseClaim): JsonResponse
    {
        $this->authorizeCompany('expenses.claim');
        $this->mine($request, $expenseClaim, allowViewers: false);

        return response()->json($this->present($request, $this->claims->submit($expenseClaim, $request->user())->load(['lines', 'contact:id,name'])));
    }

    /** A claim of the person asking (or, to read, any claim for someone who sees bills); anything else is not found. */
    private function mine(Request $request, Document $doc, bool $allowViewers): void
    {
        $own = $doc->claimed_by !== null && $doc->claimed_by === $request->user()->getKey();
        $sees = $allowViewers && $doc->claimed_by !== null && (bool) $this->current->membership()?->can('bills.view');
        if (! $own && ! $sees) {
            throw new NotFoundHttpException();
        }
    }

    /** @return array<string, mixed> */
    private function present(Request $request, Document $claim): array
    {
        $own = $claim->claimed_by === $request->user()->getKey();

        return [...$claim->toArray(), 'can' => [
            'submit' => $own && $claim->status === 'draft',
            'edit' => $own && $claim->status === 'draft',   // 163
            'approve' => ! $own && $claim->status === 'awaiting_approval' && (bool) $this->current->membership()?->can('bills.approve'),
            'attach' => $own && in_array($claim->status, ['draft', 'awaiting_approval'], true),
        ]];
    }
}
