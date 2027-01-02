<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\BankDeposits;
use App\Domain\Banking\Models\BankDeposit;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\PaymentTerm;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Bank deposits (131): the list, one deposit with its versions, what the form offers, and making, editing and voiding a
 * deposit. Seeing them is banking.view; changing them is banking.deposit.
 */
final class BankDepositController extends Controller
{
    use Concerns\ConfirmsEdits;

    public function __construct(private readonly CurrentCompany $current, private readonly BankDeposits $deposits)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'bank_account_id' => ['nullable', 'uuid'],
            'status' => ['nullable', 'in:posted,voided'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);
        $search = ListSearch::text($q['search'] ?? null);
        // "DEP-12" and "12" both find deposit 12. A figure alone is also looked for in the slip number; anything else in
        // the slip number and the memo.
        $number = ListSearch::numbered($search, 'DEP-');
        $rows = DB::table('bank_deposits as d')->where('d.company_id', $this->current->id())
            ->join('accounts as a', 'a.id', '=', 'd.bank_account_id')
            ->leftJoin('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'd.company_id')->on('e.id', '=', 'd.journal_entry_id'))
            ->where('d.status', '<>', 'replaced')   // an edited deposit is listed as it stands
            ->when(isset($q['from']), fn ($w) => $w->where('d.deposit_date', '>=', $q['from']))
            ->when(isset($q['to']), fn ($w) => $w->where('d.deposit_date', '<=', $q['to']))
            ->when(isset($q['bank_account_id']), fn ($w) => $w->where('d.bank_account_id', $q['bank_account_id']))
            ->when(isset($q['status']), fn ($w) => $w->where('d.status', $q['status']))
            ->when($search !== '', fn ($w) => ListSearch::apply($w, $search, ctype_digit($search) ? ['d.slip_number'] : ['d.slip_number', 'd.memo'],
                exact: $number === null ? [] : ['d.number' => $number]))
            ->orderByDesc('d.deposit_date')->orderByDesc('d.number')->limit(500)
            ->get(['d.id', 'd.number', 'd.version', 'd.deposit_date', 'd.status', 'd.slip_number', 'd.memo', 'd.total', 'd.currency',
                'a.code as account_code', 'a.name as account_name', 'd.bank_account_id', 'e.number as entry_number']);
        $counts = DB::table('bank_deposit_lines')->whereIn('deposit_id', $rows->pluck('id')->all())->groupBy('deposit_id')
            ->select('deposit_id', DB::raw('count(*) as n'))->pluck('n', 'deposit_id');
        $waiting = $this->deposits->waiting();

        return response()->json([
            'data' => $rows->map(fn ($r) => ['id' => $r->id, 'number' => $r->number, 'version' => $r->version, 'date' => (string) $r->deposit_date,
                'status' => $r->status, 'slip_number' => $r->slip_number, 'memo' => $r->memo, 'total' => (string) $r->total, 'currency' => $r->currency,
                'account' => ['id' => $r->bank_account_id, 'code' => $r->account_code, 'name' => $r->account_name],
                'entry_number' => $r->entry_number, 'lines' => (int) ($counts[$r->id] ?? 0)]),
            // In the company's currency: each payment at what it was booked at in undeposited funds (170).
            'waiting' => ['count' => $waiting->count(), 'total' => $this->sum($waiting->pluck('booked')->all())],
            'base_currency' => $this->current->get()->base_currency,
            'can' => ['create' => (bool) $this->current->membership()?->can('banking.deposit')],
        ]);
    }

    /**
     * What the form offers: the accounts to deposit into, each with its currency (170); the payments waiting, each with
     * its currency and what it was booked at in the company's; the accounts, names, dimensions and tax rates for other
     * lines (171: the company's VAT and turnover tax rates, the form keeping those in force on the deposit's date), and
     * whether amounts are typed before tax or including it, as the company's documents are.
     */
    public function options(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate(['deposit_id' => ['nullable', 'uuid']]);
        $editing = isset($q['deposit_id']) ? BankDeposit::query()->find($q['deposit_id']) : null;
        $company = $this->current->get();
        $base = $company->base_currency;

        $banks = Account::query()->where('is_active', true)->whereIn('subtype', BankAccountController::KINDS)
            ->where(fn ($w) => $w->whereNull('system_key')->orWhere('system_key', '<>', 'undeposited_funds'))
            ->orderBy('code')->get(['id', 'code', 'name', 'subtype', 'parent_id', 'currency']);
        $undeposited = Account::system('undeposited_funds');
        // Each balance in its account's own currency: an account kept in another one sums its amounts in it (137).
        $balances = DB::table('journal_lines')->where('company_id', $company->getKey())->whereIn('account_id', [...$banks->pluck('id')->all(), $undeposited->getKey()])
            ->groupBy('account_id')->select('account_id', DB::raw('sum(debit - credit)::numeric(20,2)::text as base'), DB::raw('sum(amount_txn)::numeric(20,2)::text as txn'))
            ->get()->keyBy('account_id');
        $balance = fn (Account $a) => (($a->currency ?? $base) === $base ? $balances[$a->getKey()]->base ?? null : $balances[$a->getKey()]->txn ?? null) ?? '0.00';
        // Any currency: the form lists those the deposit's currency cannot take, greyed, with the reason.
        $accounts = Account::query()->where('is_active', true)
            ->where(fn ($w) => $w->whereNull('subtype')->orWhereNotIn('subtype', ManualJournal::KEPT_KINDS))
            ->where(fn ($w) => $w->whereNull('system_key')->orWhereNotIn('system_key', ['accounts_receivable', 'accounts_payable', 'inventory', 'grni', 'retained_earnings']))
            ->orderBy('code')->get(['id', 'code', 'name', 'type', 'subtype', 'system_key', 'parent_id', 'currency']);
        // A bank account's balance only for whoever may see balances (BalanceAccess, 160).
        $balancesShown = \App\Domain\Ledger\BalanceAccess::allows($this->current);
        $next = DB::table('company_sequences')->where(['company_id' => $company->getKey(), 'key' => 'bank_deposit'])->value('next_value');
        // 171: the rates a line may take (LineTax::refusal says the same): VAT or turnover tax, never a reverse charge.
        $taxRates = DB::table('tax_rates')->where('company_id', $company->getKey())->whereIn('kind', ['vat', 'tot'])->where('reverse_charge', false)
            ->orderBy('code')->orderByDesc('effective_from')->get(['id', 'code', 'name', 'kind', 'rate', 'effective_from', 'effective_to']);

        return response()->json([
            'base_currency' => $base,
            'next_number' => $editing?->number ?? (int) ($next ?? 1),
            'bank_accounts' => $banks->map(fn (Account $a) => ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'kind' => $a->subtype,
                'parent_id' => $a->parent_id, 'currency' => $a->currency ?? $base, ...($balancesShown ? ['balance' => $balance($a)] : [])]),
            ...($balancesShown ? ['undeposited_balance' => $balances[$undeposited->getKey()]->base ?? '0.00'] : []),
            'waiting' => $this->deposits->waiting($editing?->getKey())->values(),
            'accounts' => $accounts->map(fn (Account $a) => ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'type' => $a->type,
                'subtype' => $a->subtype, 'system_key' => $a->system_key, 'parent_id' => $a->parent_id, 'currency' => $a->currency ?? $base]),
            // The main accounts above those that a deposit may not use itself: headings in the account lists.
            'accounts_above' => Account::above($accounts),
            'names' => Contact::query()->where('is_active', true)->orderBy('name')->limit(5000)->get(['id', 'name', 'is_customer', 'is_vendor'])
                ->map(fn ($c) => ['id' => $c->id, 'name' => $c->name, 'kind' => $c->is_customer ? 'customer' : ($c->is_vendor ? 'supplier' : 'other')]),
            'dimensions' => Dimension::query()->where('is_active', true)->orderBy('kind')->orderBy('name')->get(['id', 'kind', 'name']),
            'tax_rates' => $taxRates->map(fn ($r) => ['id' => $r->id, 'code' => $r->code, 'name' => $r->name, 'kind' => $r->kind, 'rate' => (string) $r->rate,
                'effective_from' => (string) $r->effective_from, 'effective_to' => $r->effective_to === null ? null : (string) $r->effective_to])->values(),
            // An edit keeps the deposit's own; a new one starts as the company's documents do (182: out of scope of tax too).
            'amounts_are' => $editing?->amounts_are
                ?? (in_array($company->settings['amounts_are'] ?? null, ['inclusive', 'out_of_scope'], true) ? $company->settings['amounts_are'] : 'exclusive'),
            // A customer or supplier added from Received from (2 Jan 2027): what the small form asks (the terms in use,
            // the company's currencies, its country), and whether this person may add one at all.
            'payment_terms' => PaymentTerm::query()->where('is_active', true)->orderByDesc('kind')->orderBy('days')->orderBy('day_of_month')->orderBy('name')
                ->get(['id', 'name', 'kind', 'days', 'day_of_month', 'next_month_within', 'is_active']),
            'currencies' => [$base, ...DB::table('company_currencies')->where('company_id', $company->getKey())->where('is_enabled', true)
                ->where('currency', '<>', $base)->orderBy('currency')->pluck('currency')->all()],
            'country' => $company->country_code,
            'can' => ['create' => (bool) $this->current->membership()?->can('banking.deposit'),
                'add_contact' => (bool) $this->current->membership()?->can('contacts.create')],
        ]);
    }

    public function show(string $bankDeposit): JsonResponse
    {
        $this->authorizeCompany('banking.view');

        return response()->json($this->present($this->find($bankDeposit)));
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.deposit');
        $data = $this->asTheFormKeeps($request->validate($this->rules()));
        $deposit = $this->deposits->save($data, $request->user()->getKey(), $this->current->membership());

        return response()->json($this->present($deposit), 201);
    }

    /** An edit: the deposit as it stood is kept, its entry reversed, and the corrected one posted as its next version. */
    public function update(Request $request, string $bankDeposit): JsonResponse
    {
        $this->authorizeCompany('banking.deposit');
        $replaces = $this->find($bankDeposit);
        $data = $this->asTheFormKeeps($request->validate([...$this->rules(), 'reason' => ['required', 'string', 'min:3', 'max:500']]));
        $deposit = $this->deposits->save($data, $request->user()->getKey(), $this->current->membership(), $replaces, trim($data['reason']), $this->acknowledged($request));

        return response()->json($this->present($deposit));
    }

    public function void(Request $request, string $bankDeposit): JsonResponse
    {
        $this->authorizeCompany('banking.deposit');
        $deposit = $this->find($bankDeposit);
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);

        return response()->json($this->present($this->deposits->void($deposit, trim($data['reason']), $request->user()->getKey(), $this->current->membership(),
            $this->acknowledged($request))));
    }

    /**
     * The deposit as its form keeps it: a class, location or project the company turned off for the deposit form
     * (Settings › Forms) is not stored on a line, whatever was sent.
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    private function asTheFormKeeps(array $data): array
    {
        return is_array($data['lines'] ?? null)
            ? [...$data, 'lines' => \App\Domain\Sales\FormContent::tracked($this->current->get(), 'bank_deposit', $data['lines'])]
            : $data;
    }

    /** One of the company's deposits, loaded through the company-scoped model after the permission check (CLAUDE.md rules 2 and 4). */
    private function find(string $id): BankDeposit
    {
        return Str::isUuid($id) ? BankDeposit::query()->findOrFail($id) : abort(404);
    }

    /** @return array<string, list<mixed>> */
    private function rules(): array
    {
        return [
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'bank_account_id' => ['required', 'uuid'],
            // 170: the rate of a deposit into an account in another currency; the company's rate for the date when left out.
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'memo' => ['nullable', 'string', 'max:4000'],
            'slip_number' => ['nullable', 'string', 'max:40'],
            'payments' => ['nullable', 'array', 'max:500'],
            'payments.*' => ['required', 'uuid', 'distinct'],
            // 170: what the bank gave, in the company's currency, for a payment in another currency, by payment id.
            'banked' => ['nullable', 'array', 'max:500'],
            'banked.*' => ['nullable', 'decimal:0,2', 'gt:0'],
            'lines' => ['nullable', 'array', 'max:200'],
            'lines.*.account_id' => ['required', 'uuid'],
            'lines.*.amount' => ['required', 'decimal:0,2', 'not_in:0'],
            'lines.*.contact_id' => ['nullable', 'uuid'],
            'lines.*.description' => ['nullable', 'string', 'max:500'],
            'lines.*.method' => ['nullable', 'string', 'max:40'],
            'lines.*.payment_method_id' => ['nullable', 'uuid'],   // 173: one of the company's methods
            'lines.*.reference' => ['nullable', 'string', 'max:60'],
            'lines.*.location_id' => ['nullable', 'uuid'],
            'lines.*.class_id' => ['nullable', 'uuid'],
            'lines.*.project_id' => ['nullable', 'uuid'],
            // 171: a VAT or turnover tax rate on other money, and whether its amounts are before tax or include it; 182: or
            // are out of scope of tax, when no line keeps a rate.
            'lines.*.tax_rate_id' => ['nullable', 'uuid'],
            'amounts_are' => ['nullable', 'in:exclusive,inclusive,out_of_scope'],
            'cash_back_account_id' => ['nullable', 'uuid'],
            'cash_back_amount' => ['nullable', 'decimal:0,2', 'min:0'],
            'cash_back_memo' => ['nullable', 'string', 'max:255'],
        ];
    }

    /** A moment as ISO 8601 with its offset, so the screen shows it in the company's time zone. */
    private function iso(mixed $at): ?string
    {
        return $at === null ? null : \Illuminate\Support\Carbon::parse($at)->toIso8601String();
    }

    /** @param list<string> $amounts */
    private function sum(array $amounts): string
    {
        $base = $this->current->get()->base_currency;

        return array_reduce($amounts, fn ($s, $a) => $s->plus(\App\Domain\Ledger\Money::of($a, $base)), \App\Domain\Ledger\Money::zero($base))->toDecimalString();
    }

    /** @return array<string, mixed> */
    private function present(BankDeposit $d): array
    {
        $d->loadMissing('lines');
        $accountIds = array_values(array_filter([$d->bank_account_id, $d->cash_back_account_id, ...$d->lines->pluck('account_id')->all()]));
        $accounts = DB::table('accounts')->whereIn('id', $accountIds)->get(['id', 'code', 'name', 'subtype', 'system_key'])->keyBy('id');
        // kind: a bank, wallet or cash account (money that came from another of the company's money accounts); else null.
        $account = fn (?string $id) => $id === null ? null : ['id' => $id, 'code' => $accounts[$id]->code ?? null, 'name' => $accounts[$id]->name ?? null,
            'kind' => isset($accounts[$id]) && in_array($accounts[$id]->subtype, BankAccountController::KINDS, true) && $accounts[$id]->system_key !== 'undeposited_funds' ? $accounts[$id]->subtype : null];
        $contacts = DB::table('contacts')->whereIn('id', array_values(array_filter($d->lines->pluck('contact_id')->all())))->pluck('name', 'id');
        $payments = DB::table('payments')->whereIn('id', array_values(array_filter($d->lines->pluck('payment_id')->all())))
            ->get(['id', 'payment_date', 'currency', 'amount', 'fee'])->keyBy('id');
        $base = $this->current->get()->base_currency;
        // 170: a payment in another currency than the deposit's: what it was, in its own (less the fee).
        $own = fn (?string $id) => $id === null || ! isset($payments[$id]) || $payments[$id]->currency === $d->currency ? null
            : ['currency' => $payments[$id]->currency, 'amount' => \App\Domain\Ledger\Money::of((string) $payments[$id]->amount, $payments[$id]->currency)
                ->minus(\App\Domain\Ledger\Money::of((string) $payments[$id]->fee, $payments[$id]->currency))->toDecimalString()];
        $dimensions = DB::table('dimensions')->whereIn('id', array_values(array_filter([...$d->lines->pluck('location_id')->all(), ...$d->lines->pluck('class_id')->all(), ...$d->lines->pluck('project_id')->all()])))
            ->pluck('name', 'id');
        $users = DB::table('users')->whereIn('id', array_values(array_filter([$d->created_by, $d->voided_by])))->pluck('name', 'id');
        // 171: each line's tax code, and the tax by code (as a document's totals show it).
        $rateIds = array_values(array_unique(array_filter($d->lines->pluck('tax_rate_id')->all())));
        $rates = $rateIds === [] ? collect() : DB::table('tax_rates')->whereIn('id', $rateIds)->get(['id', 'code', 'name', 'rate'])->keyBy('id');
        $money = fn ($v) => \App\Domain\Ledger\Money::of((string) $v, $d->currency);
        $taxes = [];
        foreach ($d->lines as $l) {
            if ($l->tax_rate_id === null || ! isset($rates[$l->tax_rate_id])) {
                continue;
            }
            $r = $rates[$l->tax_rate_id];
            $was = $taxes[$r->id] ?? ['tax_rate_id' => $r->id, 'code' => $r->code, 'name' => $r->name, 'rate' => (string) $r->rate, 'taxable' => $money(0), 'tax' => $money(0)];
            $taxes[$r->id] = [...$was, 'taxable' => $was['taxable']->plus($money($l->amount)), 'tax' => $was['tax']->plus($money($l->tax_amount))];
        }
        $subtotal = $d->lines->reduce(fn ($s, $l) => $s->plus($money($l->amount)), $money(0));
        $entry = DB::table('journal_entries')->where(['company_id' => $d->company_id, 'id' => $d->journal_entry_id])->first(['id', 'number', 'status']);
        // In another currency: what the account took in the company's (170).
        $worth = $d->currency === $base ? null : (string) DB::table('journal_lines')
            ->where(['company_id' => $d->company_id, 'journal_entry_id' => $d->journal_entry_id, 'account_id' => $d->bank_account_id])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text as worth')->value('worth');

        // Every version under this number, oldest first: each edit says who made it, when and why.
        // A number is one deposit's: its versions share it, and no other deposit takes it (131).
        $chain = BankDeposit::query()->where('number', $d->number)
            ->orderBy('version')->get(['id', 'version', 'status', 'created_at', 'created_by', 'edit_reason', 'replaces_id']);
        $chainUsers = DB::table('users')->whereIn('id', $chain->pluck('created_by')->filter()->all())->pluck('name', 'id');
        $replacedBy = $chain->firstWhere('replaces_id', $d->getKey());
        $blocked = $this->deposits->blockedReason($d);
        $m = $this->current->membership();

        return [
            'id' => $d->getKey(), 'number' => $d->number, 'version' => $d->version, 'status' => $d->status, 'date' => (string) $d->deposit_date,
            'currency' => $d->currency, 'fx_rate' => \App\Domain\Banking\Transfers::rate($d->fx_rate), 'base_currency' => $base,
            'total_base' => $worth === null ? null : \App\Domain\Ledger\Money::of($worth, $base)->toDecimalString(),
            'bank_account' => $account($d->bank_account_id), 'memo' => $d->memo, 'slip_number' => $d->slip_number,
            'cash_back' => (string) $d->cash_back_amount === '0.00' ? null
                : ['account' => $account($d->cash_back_account_id), 'amount' => (string) $d->cash_back_amount, 'memo' => $d->cash_back_memo],
            'total' => (string) $d->total,
            // 171: before tax, the tax by code, and with it the total (less any cash back).
            'amounts_are' => $d->amounts_are, 'subtotal' => $subtotal->toDecimalString(),
            'tax_total' => array_reduce($taxes, fn ($s, $t) => $s->plus($t['tax']), $money(0))->toDecimalString(),
            'taxes' => array_values(array_map(fn ($t) => [...$t, 'taxable' => $t['taxable']->toDecimalString(), 'tax' => $t['tax']->toDecimalString()], $taxes)),
            'lines' => $d->lines->map(fn ($l) => [
                'line_no' => $l->line_no, 'kind' => $l->kind, 'payment_id' => $l->payment_id,
                'payment_date' => $l->payment_id ? (string) ($payments[$l->payment_id]->payment_date ?? '') : null,
                'payment' => $own($l->payment_id),
                'contact_id' => $l->contact_id, 'received_from' => $l->contact_id ? ($contacts[$l->contact_id] ?? null) : null,
                'account' => $l->kind === 'other' ? $account($l->account_id) : null, 'description' => $l->description, 'method' => $l->method,
                'payment_method_id' => $l->payment_method_id, 'reference' => $l->reference, 'amount' => (string) $l->amount,
                'tax_rate_id' => $l->tax_rate_id, 'tax_code' => $l->tax_rate_id ? ($rates[$l->tax_rate_id]->code ?? null) : null,
                'tax_rate' => $l->tax_rate_id ? (isset($rates[$l->tax_rate_id]) ? (string) $rates[$l->tax_rate_id]->rate : null) : null, 'tax_amount' => (string) $l->tax_amount,
                'location_id' => $l->location_id, 'class_id' => $l->class_id, 'project_id' => $l->project_id,
                'location' => $l->location_id ? ($dimensions[$l->location_id] ?? null) : null, 'class' => $l->class_id ? ($dimensions[$l->class_id] ?? null) : null,
                'project' => $l->project_id ? ($dimensions[$l->project_id] ?? null) : null,
            ])->values(),
            'journal_entry' => $entry === null ? null : ['id' => $entry->id, 'number' => $entry->number],
            'created_by' => $users[$d->created_by] ?? null, 'created_at' => $this->iso($d->created_at),
            'voided' => $d->status === 'voided' ? ['at' => $this->iso($d->voided_at), 'by' => $users[$d->voided_by] ?? null, 'reason' => $d->void_reason] : null,
            'edit_reason' => $d->edit_reason,
            'replaced_by' => $replacedBy === null ? null : ['id' => $replacedBy->id, 'version' => $replacedBy->version],
            'versions' => $chain->map(fn ($v) => ['id' => $v->id, 'version' => $v->version, 'status' => $v->status, 'at' => $this->iso($v->created_at),
                'by' => $chainUsers[$v->created_by] ?? null, 'reason' => $v->edit_reason])->values(),
            'blocked' => $blocked,
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched to a bank statement line,
            // closed books). These are not refusals: the screen asks.
            'edit_warnings' => $this->deposits->editWarnings($d, $m),
            'can' => ['edit' => $blocked === null && (bool) $m?->can('banking.deposit'), 'void' => $blocked === null && (bool) $m?->can('banking.deposit')],
        ];
    }
}
