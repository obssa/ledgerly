<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Models\Account;
use App\Domain\Purchases\PurchaseRequisitions;
use App\Domain\Sales\DocumentNumbers;
use App\Domain\Sales\Models\Contact;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Contracts\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Module 3: purchase requisitions (084, 132). Asking takes bills.request: the person who asked writes a draft, changes
 * it, submits it and withdraws it, and sees their own. Approving or rejecting takes bills.approve; ordering (a draft
 * purchase order) takes bills.create; someone with either sees every requisition but another person's drafts. Rows are
 * read through row-level security: another company's requisition is not found.
 */
final class PurchaseRequisitionController extends Controller
{
    use Concerns\FiltersByDate;

    public function __construct(private readonly PurchaseRequisitions $requisitions, private readonly CurrentCompany $current)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $range = $this->dateRange($request);
        // The search box: the number, what is wanted, the supplier asked for, or who asked (ListSearch).
        $search = ListSearch::text($request->validate(['search' => ['nullable', 'string', 'max:60']])['search'] ?? null);
        $all = $this->seesAll();
        $me = $request->user()->getKey();
        $rows = DB::table('purchase_requisitions as r')->join('users as u', 'u.id', '=', 'r.requested_by')->leftJoin('contacts as c', 'c.id', '=', 'r.contact_id')
            ->when(! $all, fn ($q) => $q->where('r.requested_by', $me))
            // A draft is its requester's until it is submitted.
            ->where(fn ($q) => $q->where('r.status', '<>', 'draft')->orWhere('r.requested_by', $me))
            ->when($search !== '', fn ($q) => ListSearch::apply($q, $search, ['r.number', 'r.reason', 'c.name', 'u.name']))
            ->when(true, fn ($q) => $this->withinDates($q, 'r.created_at', $range, timestamp: true))   // the period asked for (FiltersByDate)
            ->orderByRaw("CASE r.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END")->orderByDesc('r.created_at')->limit(500)
            ->select(['r.id', 'r.number', 'r.status', 'r.reason', 'r.needed_by', 'r.created_at', 'r.purchase_order_id', 'u.name as requested_by_name', 'r.requested_by',
                'r.contact_id', 'c.name as supplier_name', 'r.currency', 'r.total', 'r.lines'])
            ->selectSub(DB::table('purchase_requisition_lines as pl')->selectRaw('count(*)')->whereColumn('pl.requisition_id', 'r.id'), 'line_count')
            ->get()
            ->map(fn ($r) => [...array_diff_key((array) $r, ['line_count' => true]), 'total' => (string) $r->total,
                'lines' => (int) $r->line_count > 0 ? (int) $r->line_count : count(json_decode((string) $r->lines, true) ?? [])]);
        $m = $this->current->membership();

        return response()->json(['data' => $rows, 'can' => ['see_all' => $all, 'approve' => (bool) $m?->can('bills.approve'), 'order' => (bool) $m?->can('bills.create')]]);
    }

    public function show(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.request');

        return response()->json($this->present($request, $this->visible($request, $purchaseRequisition)));
    }

    /**
     * What the requisition form offers someone who may ask, whether or not they may see the supplier list or the chart:
     * the company's active suppliers, what things may be bought as, the VAT and TOT rates in force, the products and
     * services that are bought, currencies, projects, classes and locations, and how requisitions are numbered.
     */
    public function options(DocumentNumbers $numbers): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $company = $this->current->get();
        $today = $this->current->today();
        $dimensions = DB::table('dimensions')->where('is_active', true)->orderBy('code')->get(['id', 'kind', 'code', 'name']);
        $of = fn (string $kind) => $dimensions->where('kind', $kind)->map(fn ($d) => ['id' => $d->id, 'code' => $d->code, 'name' => $d->name])->values();
        $numbering = $numbers->settings($company->getKey(), 'purchase_requisition');
        $accounts = $this->purchaseAccounts()->orderBy('code')->get(['id', 'code', 'name', 'parent_id']);

        return response()->json([
            'suppliers' => Contact::query()->where(['is_vendor' => true, 'is_active' => true])->whereNull('employee_user_id')->orderBy('name')->limit(1000)
                ->get(['id', 'name', 'tax_id', 'currency', 'payment_terms_days', 'payment_terms_id', 'default_expense_account_id', 'email'])
                ->map(fn (Contact $c) => ['id' => $c->id, 'name' => $c->name, 'tax_id' => $c->tax_id, 'currency' => $c->currency,
                    'payment_terms_days' => $c->payment_terms_days, 'payment_terms_id' => $c->payment_terms_id, 'default_account_id' => $c->default_expense_account_id,
                    'email' => $c->email]),
            // Each under the account it sits under, which comes as a heading when it is not offered itself.
            'accounts' => $accounts,
            'accounts_above' => Account::above($accounts),
            'tax_rates' => DB::table('tax_rates')->where('company_id', $company->getKey())->whereIn('kind', ['vat', 'tot'])
                ->where('effective_from', '<=', $today)->where(fn ($q) => $q->whereNull('effective_to')->orWhere('effective_to', '>=', $today))
                ->orderBy('code')->get(['id', 'code', 'name', 'rate']),
            'items' => DB::table('items')->where('is_active', true)->where('type', '<>', 'bundle')->orderBy('name')->limit(2000)
                ->get(['id', 'name', 'type', 'unit', 'purchase_price', 'expense_account_id', 'sku'])
                ->map(fn ($i) => ['id' => $i->id, 'name' => $i->name, 'type' => $i->type, 'unit' => $i->unit,
                    'price' => $i->purchase_price === null ? null : (string) $i->purchase_price, 'account_id' => $i->expense_account_id, 'sku' => $i->sku]),
            'currencies' => [$company->base_currency, ...DB::table('company_currencies')->where('company_id', $company->getKey())->where('is_enabled', true)
                ->where('currency', '<>', $company->base_currency)->orderBy('currency')->pluck('currency')->all()],
            'base_currency' => $company->base_currency,
            'projects' => $of('project'), 'classes' => $of('class'), 'locations' => $of('location'),
            'numbering' => [...$numbering, 'next_number' => $numbers->preview($company, 'purchase_requisition', new DateTimeImmutable($today))],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $data = $request->validate($this->rules(), $this->messages());

        return response()->json($this->present($request, $this->requisitions->save($data, null, $request->user()->getKey(), $request->boolean('submit'))), 201);
    }

    /** A draft changed by the person who wrote it; submitted too when asked. */
    public function update(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $id = $this->visible($request, $purchaseRequisition)['id'];
        $data = $request->validate($this->rules(), $this->messages());

        return response()->json($this->present($request, $this->requisitions->save($data, $id, $request->user()->getKey(), $request->boolean('submit'))));
    }

    public function submit(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $id = $this->visible($request, $purchaseRequisition)['id'];

        return response()->json($this->present($request, $this->requisitions->submit($id, $request->user()->getKey())));
    }

    public function approve(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.approve');
        $id = $this->visible($request, $purchaseRequisition)['id'];   // another company's requisition, or another's draft, is not found
        $note = $request->validate(['note' => ['nullable', 'string', 'max:500']])['note'] ?? null;

        return response()->json($this->present($request, $this->requisitions->decide($id, true, $note, $request->user()->getKey())));
    }

    public function reject(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.approve');
        $id = $this->visible($request, $purchaseRequisition)['id'];
        $note = $request->validate(['note' => ['required', 'string', 'min:3', 'max:500']], ['note.required' => 'Say why, for the person who asked.'])['note'];

        return response()->json($this->present($request, $this->requisitions->decide($id, false, $note, $request->user()->getKey())));
    }

    public function withdraw(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.request');
        $id = $this->visible($request, $purchaseRequisition)['id'];

        return response()->json($this->present($request, $this->requisitions->withdraw($id, $request->user()->getKey())));
    }

    public function order(Request $request, string $purchaseRequisition): JsonResponse
    {
        $this->authorizeCompany('bills.create');
        $id = $this->visible($request, $purchaseRequisition)['id'];
        $data = $request->validate([
            // The requisition's supplier unless another is chosen.
            'contact_id' => ['nullable', 'uuid'],
            // For lines asked for before 132, which have none: what they are bought as.
            'account_id' => ['nullable', 'uuid', Rule::exists('accounts', 'id')->where(fn (Builder $q) => $q->where('is_active', true)
                ->where(fn (Builder $w) => $w->where('type', 'expense')->orWhere(fn (Builder $a) => $a->where('type', 'asset')->whereIn('subtype', ['fixed_asset', 'prepayment', 'inventory'])))
                ->where(fn (Builder $c) => $c->whereNull('currency')->orWhere('currency', $this->current->get()->base_currency)))],
            'warehouse_id' => ['nullable', 'uuid', Rule::exists('warehouses', 'id')->where('is_active', true)],
            'prices' => ['nullable', 'array', 'max:100'],
            'prices.*' => ['nullable', 'decimal:0,2', 'min:0'],
        ]);

        return response()->json($this->present($request, $this->requisitions->order($id, $data, $request->user()->getKey())));
    }

    /** @return array<string, list<mixed>> as a bill's lines (SaveBillRequest), with what the requisition is for */
    private function rules(): array
    {
        $dimension = fn (string $kind) => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', $kind)->where('is_active', true)];

        return [
            'number' => ['nullable', 'string', 'max:40'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'needed_by' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:' . $this->current->today()],
            'contact_id' => ['nullable', 'uuid', Rule::exists('contacts', 'id')->where('is_vendor', true)->where('is_active', true)],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'prices_include_tax' => ['boolean'],
            'tax_mode' => ['nullable', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            'notes' => ['nullable', 'string', 'max:2000'],
            'class_id' => $dimension('class'),
            'location_id' => $dimension('location'),
            'submit' => ['boolean'],
            'lines' => ['required', 'array', 'min:1', 'max:100'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            'lines.*.quantity' => ['required', 'decimal:0,2', 'gt:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2', 'min:0'],
            'lines.*.account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')->where(fn (Builder $q) => $q->where('is_active', true)
                ->where(fn (Builder $w) => $w->where('type', 'expense')->orWhere(fn (Builder $a) => $a->where('type', 'asset')->whereIn('subtype', ['fixed_asset', 'prepayment'])))
                // 137: kept in the company's currency, never a foreign account
                ->where(fn (Builder $c) => $c->whereNull('currency')->orWhere('currency', $this->current->get()->base_currency)))],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', \App\Http\Requests\SaveInvoiceRequest::rateOfCompany()->whereIn('kind', ['vat', 'tot'])],
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')->where('is_active', true)],
            'lines.*.project_id' => $dimension('project'),
            'lines.*.class_id' => $dimension('class'),
            'lines.*.location_id' => $dimension('location'),
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'reason.required' => 'Say what it is for.',
            'lines.required' => 'Add what is to be bought.',
            'lines.*.account_id.required' => 'Choose what it is bought as.',
            'lines.*.account_id.exists' => "Choose an expense account, or a fixed asset or prepayment account, kept in {$this->current->get()->base_currency}.",
            'needed_by.after_or_equal' => 'Needed by is today or later.',
            'lines.*.quantity.gt' => \App\Domain\Sales\LineSigns::REQUISITION_LINE,
            'lines.*.unit_price.min' => \App\Domain\Sales\LineSigns::REQUISITION_LINE,
        ];
    }

    /** Expense accounts, fixed assets and prepayments in use: what a purchase line may be. */
    private function purchaseAccounts(): \Illuminate\Database\Eloquent\Builder
    {
        return \App\Domain\Ledger\ForeignAccounts::inBase(Account::query()->where('is_active', true)->where(fn ($w) => $w->where('type', 'expense')
            ->orWhere(fn ($a) => $a->where('type', 'asset')->whereIn('subtype', ['fixed_asset', 'prepayment']))), $this->current->get()->base_currency);
    }

    private function seesAll(): bool
    {
        $m = $this->current->membership();

        return (bool) ($m?->can('bills.approve') || $m?->can('bills.create'));
    }

    private function id(string $id): string
    {
        return Str::isUuid($id) && DB::table('purchase_requisitions')->where('id', $id)->exists() ? $id : abort(404);
    }

    /**
     * @return array<string, mixed> one the person asking may see: their own; any but another person's draft for those
     *                              who decide or order
     */
    private function visible(Request $request, string $id): array
    {
        $r = $this->requisitions->find($this->id($id));
        $own = $r['requested_by'] === $request->user()->getKey();
        if (! $own && (! $this->seesAll() || $r['status'] === 'draft')) {
            abort(404);
        }

        return $r;
    }

    /** @param array<string, mixed> $r @return array<string, mixed> */
    private function present(Request $request, array $r): array
    {
        $own = $r['requested_by'] === $request->user()->getKey();
        $m = $this->current->membership();
        $order = $r['status'] === 'approved' && (bool) $m?->can('bills.create');
        $accounts = $order ? \App\Domain\Ledger\ForeignAccounts::inBase(Account::query()->where('is_active', true)->where(fn ($w) => $w->where('type', 'expense')
            ->orWhere(fn ($a) => $a->where('type', 'asset')->whereIn('subtype', ['fixed_asset', 'prepayment', 'inventory']))), $this->current->get()->base_currency)
            ->orderBy('code')->get(['id', 'code', 'name', 'parent_id']) : null;

        return [...$r, 'can' => [
            'edit' => $own && $r['status'] === 'draft',
            'submit' => $own && $r['status'] === 'draft',
            'withdraw' => $own && in_array($r['status'], ['draft', 'requested'], true),
            'decide' => ! $own && $r['status'] === 'requested' && (bool) $m?->can('bills.approve'),
            'order' => $order,
        ], 'options' => $order ? [
            // For the order form: the company's active suppliers, and, for lines asked for before 132, what they are bought as.
            'suppliers' => Contact::query()->where(['is_vendor' => true, 'is_active' => true])->whereNull('employee_user_id')
                ->orderBy('name')->limit(500)->get(['id', 'name']),
            'needs_account' => collect($r['lines'])->contains(fn (array $l) => $l['account_id'] === null),
            'accounts' => $accounts,
            'accounts_above' => Account::above($accounts ?? []),
        ] : null];
    }
}
