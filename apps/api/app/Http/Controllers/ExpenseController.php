<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\PaymentMethods;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Actions\ApproveInvoice;
use App\Domain\Sales\Actions\EditPostedInvoice;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Models\Document;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 3, expenses paid on the spot: fuel, utilities, small purchases paid by cash, card, bank or wallet. Recorded
 * and posted in one step (Dr cost and input VAT, Cr the account paid from), with the company's own number (EXP-) and
 * the receipt's number as the reference.
 *
 * Save as draft (E1): intent=draft keeps it unposted, as a bill draft is; it is changed (update) and posted later
 * (post), or voided. A draft touches no ledger.
 *
 * A mistake on a posted expense is edited in place (update, with a reason; EditPostedInvoice, 142): the expense keeps
 * its number and its entry number and shows the new figures, and the version before stays in its history. An expense
 * that should never have been recorded is voided (the entry is reversed).
 */
final class ExpenseController extends Controller
{
    use Concerns\ConfirmsEdits;
    use Concerns\FiltersByDate;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    private function present(Document $expense, int $status = 200): JsonResponse
    {
        $membership = $this->current->membership();
        $draft = $expense->isEditable();
        $posted = $expense->isPosted();
        $blocked = $posted ? app(EditPostedInvoice::class)->blockedReason($expense) : null;
        $expense->loadMissing('withholdings');   // 179: the tax withheld, line by line

        return response()->json([
            ...$expense->toArray(),
            // Why a posted expense cannot be edited in place (it came in with the opening balances…); null when it can.
            'correct_blocked' => $blocked,
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched to a bank statement line,
            // closed books). These are not refusals: can.correct stays true, and the screen asks.
            'edit_warnings' => $posted ? $this->editWarnings($expense->journal_entry_id) : [],
            // 172: what the tax withheld was worked out on (before VAT, goods and services), for the certificate.
            'withholding_base' => bccomp((string) $expense->withholding, '0', 2) > 0
                ? app(\App\Domain\Purchases\WithholdingBase::class)->ofDocuments($this->current->id(), [$expense->getKey()])[$expense->getKey()] ?? null : null,
            'can' => [
                'void' => $expense->status !== 'void' && (bool) $membership?->can('transactions.edit'),
                // A draft is changed and posted by whoever may record expenses (posting it is what recording did).
                'edit' => $draft && (bool) $membership?->can('expenses.create'),
                'post' => $draft && (bool) $membership?->can('expenses.create'),
                // A posted expense edited in place (EditPostedInvoice): allowed for this member, and nothing in the way.
                'correct' => $posted && (bool) $membership?->can('transactions.edit') && $blocked === null,
                // 177: another number for a posted expense, the old one kept in its history (RenumberDocument).
                'renumber' => (bool) $membership?->can('transactions.edit') && \App\Domain\Sales\Actions\RenumberDocument::possible($expense),
                // 181: the certificate number of its tax withheld, entered once it is known: paid ones too.
                'certificate' => (bool) $membership?->can('transactions.edit') && \App\Domain\Tax\WithholdingCertificateNumber::possible($expense),
            ],
        ], $status);
    }

    /**
     * 172: what the country's rules say about withholding on an expense paid to this supplier (the rate, the threshold,
     * an exemption), for the suggestion on the form. Whoever records expenses may ask.
     */
    public function withholding(\App\Domain\Sales\Models\Contact $supplier, \App\Domain\Purchases\WithholdingAdvice $advice): JsonResponse
    {
        $this->authorizeCompany('expenses.create');
        if (! $supplier->is_vendor) {
            throw new \Symfony\Component\HttpKernel\Exception\NotFoundHttpException();
        }

        return response()->json($advice->for($this->current->get(), $supplier));
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('expenses.view');
        $range = $this->dateRange($request);
        $q = $request->validate(['contact_id' => ['nullable', 'uuid'], 'status' => ['nullable', 'in:draft,posted,paid,void'],
            'search' => ['nullable', 'string', 'max:60']]);   // the number, the receipt's number, or the supplier's name
        $search = ListSearch::text($q['search'] ?? null);

        return response()->json(Document::query()->where('type', 'expense')
            ->with(['contact:id,name', 'paidFrom:id,code,name'])
            ->when($search !== '', fn ($b) => ListSearch::apply($b, $search, ['number', 'reference'], ['contact' => ['name']]))
            ->when($q['contact_id'] ?? null, fn ($b, $id) => $b->where('contact_id', $id))
            ->when($q['status'] ?? null, fn ($b, $status) => $b->where('status', $status))
            ->when(true, fn ($q) => $this->withinDates($q, 'issue_date', $range))   // the period asked for (FiltersByDate)
            ->orderByDesc('issue_date')->orderByDesc('created_at')
            ->cursorPaginate(50));
    }

    public function show(Document $expense): JsonResponse
    {
        $this->authorizeCompany('expenses.view');

        return $this->present($expense->load(['lines', 'contact:id,name,tax_id', 'paidFrom:id,code,name']));
    }

    /** Who recorded the expense and when, who changed it last, and everything that happened to it. */
    public function history(Document $expense, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('expenses.view');

        return response()->json($history->document($expense));
    }

    /** Saves and posts at once (the money has already been spent), or saves a draft with intent=draft. */
    public function store(Request $request, SaveInvoiceDraft $save, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('expenses.create');
        $data = $this->validated($request);

        $userId = $request->user()->getKey();
        $draft = $save->handle($data, null, $userId, newType: 'expense');
        $saved = ($data['intent'] ?? 'post') === 'draft' ? $draft : $approve->handle($draft, $userId);

        return $this->present($saved->load(['lines', 'contact:id,name,tax_id', 'paidFrom:id,code,name']), 201);
    }

    /**
     * A draft changed (with the lock_version it was read at), and posted too with intent=post: expenses.create.
     *
     * A posted expense edited in place, with a reason: transactions.edit, as for a posted invoice or bill (in a closed
     * period, an admin). It is checked as a new expense is, keeps its number and its entry number, and the version
     * before is kept in its history (EditPostedInvoice). It is never saved back as a draft. A void expense is not changed.
     */
    public function update(Request $request, Document $expense, SaveInvoiceDraft $save, ApproveInvoice $approve, EditPostedInvoice $edit): JsonResponse
    {
        $this->authorizeCompany($expense->isPosted() ? 'transactions.edit' : 'expenses.create');
        $userId = $request->user()->getKey();
        if ($expense->isPosted()) {
            if ($request->input('intent') === 'draft') {
                throw new LedgerException("Expense {$expense->number} is posted: it is not saved back as a draft. Edit it with a reason, or void it.");
            }
            $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];
            $data = $this->validated($request, keep: $expense->payment_method_id);

            return $this->present($edit->handle($expense, $data, $reason, $userId, $this->current->membership(), $this->acknowledged($request))
                ->load(['lines', 'contact:id,name,tax_id', 'paidFrom:id,code,name']));
        }
        if (! $expense->isEditable()) {
            throw new LedgerException("Expense {$expense->number} is {$expense->status}: it is not changed. Record it again.");
        }
        $data = $this->validated($request, draft: true, keep: $expense->payment_method_id);

        $saved = $save->handle($data, $expense, $userId);
        if (($data['intent'] ?? 'draft') === 'post') {
            $saved = $approve->handle($saved, $userId);
        }

        return $this->present($saved->load(['lines', 'contact:id,name,tax_id', 'paidFrom:id,code,name']));
    }

    /** Post a draft: the entry is made as recording it would have made it, and it keeps the number it was saved with. */
    public function post(Request $request, Document $expense, ApproveInvoice $approve): JsonResponse
    {
        $this->authorizeCompany('expenses.create');
        $version = $request->validate(['lock_version' => ['nullable', 'integer', 'min:1']])['lock_version'] ?? null;
        if ($expense->isEditable() && ! $expense->lines()->exists()) {
            throw ValidationException::withMessages(['lines' => ['Add what was paid for before posting the expense.']]);
        }

        return $this->present($approve->handle($expense, $request->user()->getKey(), $version === null ? null : (int) $version)
            ->load(['lines', 'contact:id,name,tax_id', 'paidFrom:id,code,name']));
    }

    /** Void a recorded expense: its entry is reversed, the number is kept, the reason is audited. A draft is voided as it is. */
    public function void(Request $request, Document $expense, InvoiceWorkflow $workflow): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];

        return $this->present($workflow->void($expense, $reason, $request->user()->getKey(), $this->current->membership(), $this->acknowledged($request)));
    }

    /**
     * The expense as sent, checked: a supplier, one of the company's money accounts in the expense's currency or the
     * company's, cost lines kept in the company's currency. A draft is checked the same way, so posting it later
     * needs nothing more. intent: draft or post (store: post when not sent; update: draft when not sent). How it was paid
     * is one of the company's methods (PaymentMethods); a change keeps one since switched off ($keep).
     *
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $draft = false, ?string $keep = null): array
    {
        $base = $this->current->get()->base_currency;
        $data = $request->validate([
            'intent' => ['nullable', Rule::in(['draft', 'post'])],
            'lock_version' => ['nullable', 'integer', 'min:1'],
            'contact_id' => ['required', 'uuid', Rule::exists('contacts', 'id')->where('is_vendor', true)],
            'paid_from_account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')
                ->where(fn (Builder $q) => $q->where('is_active', true)->whereIn('subtype', ['bank', 'cash', 'mobile_money']))],
            ...PaymentMethods::rules('payment_method'),
            'reference' => ['nullable', 'string', 'max:60'],   // the receipt's number
            // The expense's own number: the next in the sequence when none is typed, or the person's own, each once
            // (SaveInvoiceDraft::draftNumber). Without this rule a number typed on the form never reached it.
            'number' => ['nullable', 'string', 'max:40'],
            'issue_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'prices_include_tax' => ['boolean'],
            // 110: the tax mode (Amounts are). Given, it decides; else prices_include_tax does (exclusive or inclusive).
            'tax_mode' => ['nullable', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            'notes' => ['nullable', 'string', 'max:2000'],
            // 172: the tax withheld from the supplier (less than the total, none from an exempt supplier: DocumentWithholding)
            // and the number of the withholding certificate given for it. 179: a line for each tax withheld.
            ...\App\Domain\Tax\DocumentWithholding::rules(),
            'lines' => ['required', 'array', 'min:1', 'max:100'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            // As on a bill, a line may be below zero (a discount, a deposit returned); the total is above zero and a stock
            // item's quantity is not below it (LineSigns, in SaveInvoiceDraft).
            'lines.*.quantity' => ['required', 'decimal:0,2', 'not_in:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2'],
            // As a bill's line (LineAccounts): kept in the company's currency (137), each refusal saying why.
            'lines.*.account_id' => ['required', 'uuid', \App\Domain\Purchases\LineAccounts::rule(\App\Domain\Purchases\LineAccounts::BILL, $base)],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', \App\Http\Requests\SaveInvoiceRequest::rateOfCompany()->whereIn('kind', ['vat', 'tot'])],
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
            // Step 10: item details, as on a bill. A stock item's line goes to inventory and brings the goods in (DocumentStock).
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')->where('is_active', true)],
            'lines.*.unit_id' => ['nullable', 'uuid', Rule::exists('item_units', 'id')->where('is_active', true)],   // 072
            'lines.*.batch_number' => ['nullable', 'string', 'max:2000'],   // 074: the batch coming in
            'lines.*.batch_expires_on' => ['nullable', 'date_format:Y-m-d'],
            'warehouse_id' => ['nullable', 'uuid', Rule::exists('warehouses', 'id')->where('is_active', true)],   // where stock lines arrive
            ...\App\Http\Requests\Concerns\DocumentFieldRules::rules(),   // 111: class, location, custom fields, service date
        ]);
        $data['intent'] ??= $draft ? 'draft' : 'post';
        $data = PaymentMethods::resolve($data, 'payment_method', keep: $keep);

        // Loaded through the company-scoped model (CLAUDE.md rule 4); the account's currency is the expense's.
        $account = Account::query()->findOrFail($data['paid_from_account_id']);
        // In its currency or the company's: a dollar expense through a birr account moves the total at
        // the expense's rate in birr.
        $held = $account->currency ?? $base;
        if ($held !== $data['currency'] && $held !== $base) {
            throw ValidationException::withMessages(['paid_from_account_id' => ["{$account->name} is kept in {$held}: a {$data['currency']} expense goes through an account in {$data['currency']} or in {$base}."]]);
        }

        return $data;
    }
}
