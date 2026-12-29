<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\Models\Reconciliation;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\EntryReference;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\Standing;
use App\Domain\Ledger\SubAccounts;
use App\Domain\Tenancy\Support\CurrentCompany;
use Brick\Math\BigDecimal;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 5, bank and cash accounts: every place the company keeps money (banks, mobile-money wallets, cash boxes), each a
 * ledger account of its own with its currency. Listed with balances; opened with the next free code in the chart's range;
 * renamed, given bank details (audited as such) or archived once empty. Its register is every entry on it.
 */
final class BankAccountController extends Controller
{
    public const KINDS = ['bank', 'mobile_money', 'cash'];

    /** Chart ranges new accounts take their code from (IFRS for SMEs chart: 1000 cash, 1100 bank, 1150 mobile money). */
    private const RANGES = ['cash' => [1000, 1049], 'bank' => [1100, 1149], 'mobile_money' => [1150, 1199]];

    private const DETAILS = ['bank_name', 'account_number', 'branch', 'provider', 'wallet_number'];

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $archived = $request->boolean('include_archived');
        $accounts = Account::query()->where(fn ($q) => $q->whereIn('subtype', self::KINDS)->orWhere('system_key', 'undeposited_funds'))
            ->when(! $archived, fn ($q) => $q->where('is_active', true))->orderBy('code')->get();
        $balances = $this->balances($accounts->pluck('id')->all());
        $used = $this->usedCodes();
        // Where each account's latest finished reconciliation ended, and that reconciliation: the list links to its report.
        $reconciled = Reconciliation::query()->where('status', 'completed')->whereIn('account_id', $accounts->pluck('id')->all())
            ->orderByDesc('statement_date')->get(['id', 'account_id', 'statement_date'])->unique('account_id')->keyBy('account_id');

        return response()->json([
            // Each money account with the code its next sub-account takes, so the form shows it before saving.
            'data' => $accounts->map(fn (Account $a) => [...$this->present($a, $balances[$a->getKey()] ?? null),
                'reconciled_through' => isset($reconciled[$a->getKey()]) ? (string) $reconciled[$a->getKey()]->statement_date : null,
                'last_reconciliation_id' => isset($reconciled[$a->getKey()]) ? $reconciled[$a->getKey()]->getKey() : null,
                ...(in_array($a->subtype, self::KINDS, true) && $a->system_key !== 'undeposited_funds' ? ['next_sub_code' => self::nextCode($a->subtype, $a, $used)] : [])]),
            // The code a new account of each kind takes at the top of the chart.
            'next_codes' => array_combine(self::KINDS, array_map(fn (string $k) => self::nextCode($k, null, $used), self::KINDS)),
            // Every currency an account may be kept in: one not yet turned on is turned on as the account opens, by
            // someone who may turn currencies on (company.manage).
            'currency_codes' => Currency::all(),
            'can' => $this->can(),
        ]);
    }

    public function show(Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.view');

        return response()->json([...$this->present($bankAccount, $this->balances([$bankAccount->getKey()])[$bankAccount->getKey()] ?? null), 'can' => $this->can()]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.manage');
        $company = $this->current->get();
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'kind' => ['required', Rule::in(self::KINDS)],
            'currency' => ['nullable', Rule::in(Currency::all())],
            'float_amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'parent_id' => ['nullable', 'uuid'],
            ...$this->detailRules(),
        ]);
        if (isset($data['float_amount']) && $data['kind'] !== 'cash') {
            throw ValidationException::withMessages(['float_amount' => ['Only a cash box or petty cash account keeps a float.']]);
        }
        // A sub-account (a CBE account's savings sub-account): under an active money account of the same kind, in its
        // currency, loaded through the company-scoped model (CLAUDE.md rule 4).
        $parent = null;
        if (isset($data['parent_id'])) {
            $parent = Account::query()->where('is_active', true)->find($data['parent_id']);
            if ($parent === null || $parent->subtype !== $data['kind']) {
                throw ValidationException::withMessages(['parent_id' => ['Choose an active ' . str_replace('_', ' ', $data['kind']) . ' account of this company to put it under.']]);
            }
            if (($refused = SubAccounts::refusal($parent)) !== null) {   // Undeposited funds (135)
                throw ValidationException::withMessages(['parent_id' => ["{$refused} Choose another account, or none."]]);
            }
            $parentCurrency = $parent->currency ?? $company->base_currency;
            if (isset($data['currency']) && $data['currency'] !== $parentCurrency) {
                throw ValidationException::withMessages(['currency' => ["A sub-account keeps its main account's currency, and {$parent->code} {$parent->name} is kept in {$parentCurrency}: for a {$data['currency']} account, leave Sub-account of at None and it opens as a main account beside it."]]);
            }
            $data['currency'] = $parentCurrency;
        }
        $currency = $data['currency'] ?? $company->base_currency;
        // A currency not yet turned on: turned on here, with the account, by someone who may turn currencies on (as in
        // company settings, and recorded the same way); for anyone else it is refused, with who can.
        $turnOn = $currency !== $company->base_currency
            && ! DB::table('company_currencies')->where(['company_id' => $company->getKey(), 'currency' => $currency, 'is_enabled' => true])->exists();
        if ($turnOn && ! $this->current->membership()?->can('company.manage')) {
            throw ValidationException::withMessages(['currency' => ["{$currency} is not turned on for the company yet: an owner or admin turns it on in Settings, under Accounting."]]);
        }

        $code = self::nextCode($data['kind'], $parent, $this->usedCodes());
        if ($code === null) {
            [$low, $high] = self::RANGES[$data['kind']];
            throw ValidationException::withMessages($parent !== null
                ? ['parent_id' => ["{$parent->code} {$parent->name} has no free sub-account code left ({$parent->code}1 to {$parent->code}99). Choose another account to put it under."]]
                : ['kind' => ["The chart has no free code left between {$low} and {$high}."]]);
        }

        if ($turnOn) {
            $before = DB::table('company_currencies')->where(['company_id' => $company->getKey(), 'currency' => $currency])->value('is_enabled');
            $before === null
                ? DB::table('company_currencies')->insert(['company_id' => $company->getKey(), 'currency' => $currency, 'is_enabled' => true])
                : DB::table('company_currencies')->where(['company_id' => $company->getKey(), 'currency' => $currency])->update(['is_enabled' => true, 'updated_at' => now()]);
            $this->audit->record($company->getKey(), 'currency_enabled', 'currency', null,
                $before === null ? null : ['currency' => $currency, 'is_enabled' => (bool) $before],
                ['currency' => $currency, 'is_enabled' => true, 'with_account' => "{$code} {$data['name']}"], userId: $request->user()->getKey());
        }
        $account = Account::query()->create([
            'code' => $code, 'name' => $data['name'], 'type' => 'asset', 'subtype' => $data['kind'], 'parent_id' => $parent?->getKey(),
            'currency' => $currency === $company->base_currency ? null : $currency,
            'bank_details' => $this->details($data) ?: (object) [],   // an empty object, never a list (026)
            'float_amount' => $data['float_amount'] ?? null,
        ]);
        $this->audit->record($company->getKey(), 'created', 'bank_account', $account->getKey(), null,
            ['code' => $code, 'name' => $data['name'], 'kind' => $data['kind'], 'currency' => $currency, 'bank_details' => $this->details($data),
                ...($parent !== null ? ['sub_account_of' => "{$parent->code} {$parent->name}"] : [])],
            userId: $request->user()->getKey());

        return response()->json($this->present($account->refresh(), null), 201);
    }

    public function update(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.manage');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'is_active' => ['sometimes', 'boolean'],
            'float_amount' => ['sometimes', 'nullable', 'decimal:0,2', 'gt:0'],
            ...$this->detailRules(),
        ]);
        if (array_key_exists('float_amount', $data) && $data['float_amount'] !== null && $bankAccount->subtype !== 'cash') {
            throw ValidationException::withMessages(['float_amount' => ['Only a cash box or petty cash account keeps a float.']]);
        }
        $before = ['name' => $bankAccount->name, 'is_active' => $bankAccount->is_active, 'bank_details' => $bankAccount->bank_details ?? [], 'float_amount' => $bankAccount->float_amount];
        if (array_key_exists('is_active', $data) && ! $data['is_active']) {
            $balance = $this->balances([$bankAccount->getKey()])[$bankAccount->getKey()] ?? null;
            $base = $this->current->get()->base_currency;
            $held = $bankAccount->currency ?? $base;
            // In its own currency first (137): a dollar account holds dollars; at nil dollars a value left in the company's
            // currency is cleared to exchange gain or loss, not archived with it.
            if ($balance !== null && $held !== $base && $balance->txn !== '0.00') {
                throw ValidationException::withMessages(['is_active' => ["{$bankAccount->name} still holds {$held} {$balance->txn}: move it out before archiving."]]);
            }
            if ($balance !== null && $balance->base !== '0.00') {
                throw ValidationException::withMessages(['is_active' => [$held !== $base
                    ? "{$bankAccount->name} holds no {$held}, but {$base} {$balance->base} is left over in its value: clear it with \"Clear the {$base} left over\" on its page before archiving."
                    : "{$bankAccount->name} still holds {$base} {$balance->base}: move it out before archiving."]]);
            }
        }
        $bankAccount->fill(array_intersect_key($data, array_flip(['name', 'is_active', 'float_amount'])));
        if (array_intersect_key($data, array_flip(array_map(fn ($k) => "bank_details.{$k}", self::DETAILS))) !== [] || array_key_exists('bank_details', $data)) {
            $bankAccount->bank_details = $this->details($data) ?: (object) [];
        }
        $after = ['name' => $bankAccount->name, 'is_active' => $bankAccount->is_active, 'bank_details' => $bankAccount->bank_details ?? [], 'float_amount' => $bankAccount->float_amount];
        $changes = AuditLogger::diff($before, $after);
        if ($changes !== []) {
            $bankAccount->save();
            $this->audit->record($this->current->id(), array_key_exists('bank_details', $changes) ? 'bank_details_changed' : 'updated', 'bank_account', $bankAccount->getKey(),
                array_map(fn (array $c) => $c['old'], $changes), array_map(fn (array $c) => $c['new'], $changes), userId: $request->user()->getKey());
        }

        return response()->json($this->present($bankAccount->refresh(), $this->balances([$bankAccount->getKey()])[$bankAccount->getKey()] ?? null));
    }

    /**
     * "This is a bank, wallet or cash account": a General asset account opened in the chart for money kept in a bank, a
     * wallet or a cash box becomes a money account of the chosen kind, with its entries and its code (136). At the top
     * of the chart, or under an account of that kind; its General sub-accounts follow it (135, an audit row each). After
     * this it is offered wherever money is paid from or into, reconciled, and takes bank details under Banking.
     */
    public function convert(Request $request, Account $account): JsonResponse
    {
        $this->authorizeCompany('banking.manage');
        $data = $request->validate([
            'kind' => ['required', Rule::in(self::KINDS)],
            'parent_id' => ['nullable', 'uuid'],
        ]);
        $word = SubAccounts::kindAccount($data['kind']);
        $refuse = fn (string $field, string $message) => throw ValidationException::withMessages([$field => [$message]]);
        if ($account->type !== 'asset' || $account->subtype !== null || $account->system_key !== null) {
            $refuse('kind', match (true) {
                $account->system_key !== null => "{$account->code} {$account->name} is a system account: it stays as it is.",
                in_array($account->subtype, self::KINDS, true) => "{$account->code} {$account->name} is " . SubAccounts::kindAccount($account->subtype) . ' already.',
                $account->type !== 'asset' => "{$account->code} {$account->name} is not an asset: only a General asset account can become {$word}.",
                default => "{$account->code} {$account->name} is " . SubAccounts::kindAccount($account->subtype) . ": only a General asset account can become {$word}.",
            });
        }
        if (! $account->is_active) {
            $refuse('kind', "{$account->code} {$account->name} is archived: restore it first.");
        }
        $parent = null;
        if (isset($data['parent_id'])) {
            // The main account, loaded through the company-scoped model (CLAUDE.md rule 4): an active account of the kind
            // chosen, not this account or one below it, in its currency, with room for the branch below four levels.
            $parent = Account::query()->where('is_active', true)->find($data['parent_id']);
            $below = SubAccounts::below($account)->map->getKey()->all();
            if ($parent === null || $parent->subtype !== $data['kind'] || $parent->getKey() === $account->getKey() || in_array($parent->getKey(), $below, true)) {
                $refuse('parent_id', 'Choose an active ' . SubAccounts::word($data['kind']) . ' account of this company to put it under, or none.');
            }
            if (($refused = SubAccounts::refusal($parent)) !== null) {
                $refuse('parent_id', "{$refused} Choose another account, or none.");
            }
            $base = $this->current->get()->base_currency;
            if (($parent->currency ?? $base) !== ($account->currency ?? $base)) {
                $refuse('parent_id', "{$account->name} is kept in " . ($account->currency ?? $base) . " and {$parent->name} in " . ($parent->currency ?? $base)
                    . ': a sub-account is kept in its main account\'s currency. Choose another, or none.');
            }
            $levels = SubAccounts::level($parent) + 1 + SubAccounts::height($account);
            if ($levels > 4) {
                $refuse('parent_id', "Under {$parent->code} {$parent->name}, {$account->name} and its sub-accounts would go {$levels} levels deep: the chart goes at most four. Choose another, or none.");
            }
        }
        if (($blocked = SubAccounts::blockedBelow($account, $data['kind'], false)) !== null) {
            $refuse('kind', $blocked);
        }

        // A money account pays bills without the mark (152): the database takes it off with the change.
        $before = ['kind' => null, 'sub_account_of' => $this->placeOf($account->parent_id), ...($account->pays_bills ? ['pays_bills' => true] : [])];
        try {
            DB::transaction(function () use ($account, $data, $parent) {
                $account->subtype = $data['kind'];
                $account->parent_id = $parent?->getKey();
                $account->save();
            });
        } catch (QueryException $e) {
            if ($e->getCode() === '23514') {
                $refuse('kind', preg_match('/ERROR:\s+(.+?)(?:\s+CONTEXT:|\s+\(Connection:|\s+\(SQL:|$)/s', $e->getMessage(), $m) ? trim($m[1]) : "The chart refused to make it {$word}.");
            }
            throw $e;
        }
        $this->audit->record($this->current->id(), 'made_money_account', 'bank_account', $account->getKey(), $before,
            ['kind' => $data['kind'], 'sub_account_of' => $parent !== null ? "{$parent->code} {$parent->name}" : null, 'code' => $account->code, 'name' => $account->name],
            reason: 'Opened in the chart as a General asset; it is ' . $word, userId: $request->user()->getKey());

        $account->refresh();

        return response()->json($this->present($account, $this->balances([$account->getKey()])[$account->getKey()] ?? null));
    }

    private function placeOf(?string $parentId): ?string
    {
        $parent = $parentId !== null ? Account::query()->find($parentId) : null;

        return $parent !== null ? "{$parent->code} {$parent->name}" : null;
    }

    /** The chart's codes, as given. @return array<string, true> */
    private function usedCodes(): array
    {
        return Account::query()->pluck('code')->mapWithKeys(fn ($c) => [(string) $c => true])->all();
    }

    /**
     * The code a new account takes: at the top of the chart the next free one in its kind's range (1000 cash, 1100 bank,
     * 1150 wallets); under a main account the next free one beside that account's (1100 to 11001, 11002 …, up to 99).
     * Null when none is free.
     *
     * @param array<string, true> $used
     */
    public static function nextCode(string $kind, ?Account $parent, array $used): ?string
    {
        if ($parent !== null) {
            for ($n = 1; $n <= 99; $n++) {
                $code = $parent->code . $n;
                if (strlen($code) <= 20 && ! isset($used[$code])) {
                    return $code;
                }
            }

            return null;
        }
        [$low, $high] = self::RANGES[$kind];
        for ($n = $low; $n <= $high; $n++) {
            if (! isset($used[(string) $n])) {
                return (string) $n;
            }
        }

        return null;
    }

    /** Every entry on the account in a period (default: the last 90 days), with the balance before it and a running balance. */
    public function register(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $to = $q['to'] ?? $this->current->today();
        $from = $q['from'] ?? now($this->current->get()->timezone ?: 'UTC')->subDays(90)->format('Y-m-d');
        $company = $this->current->get();
        $base = $company->base_currency;
        $foreign = $bankAccount->currency !== null && $bankAccount->currency !== $base;

        $opening = DB::table('journal_lines')->where(['company_id' => $company->getKey(), 'account_id' => $bankAccount->getKey()])->where('entry_date', '<', $from)
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS base, coalesce(sum(amount_txn), 0)::numeric(20,2)::text AS txn')->first();
        $rows = EntryReference::add(DB::table('journal_lines as l')->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->where(['l.company_id' => $company->getKey(), 'l.account_id' => $bankAccount->getKey()])->whereBetween('l.entry_date', [$from, $to])
            // 142: an edited deposit or journal is one line, as it stands; what it replaced and the entry that cancels
            // that come to nothing on one date, so the running balance is the same.
            ->where('e.status', '<>', Standing::REPLACED)
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')
            ->select(['l.id as line_id', 'l.entry_date as date', 'e.id as entry_id', 'e.number as entry', 'e.source_type', 'e.memo', 'l.description', 'c.name as contact',
                'l.debit', 'l.credit', 'l.amount_txn']))->get();
        // What each line opens (`source`): the record that made its entry, looked up once for the page, within the company.
        $numbers = EntryNumbers::for($company->getKey(), $rows->pluck('entry_id'));

        $balance = Money::of((string) ($foreign ? $opening->txn : $opening->base), $foreign ? $bankAccount->currency : $base);
        $balanceBase = Money::of((string) $opening->base, $base);   // the value in the company's currency, at the same date
        $lines = $rows->map(function ($r) use (&$balance, &$balanceBase, $foreign, $bankAccount, $base, $numbers) {
            $move = $foreign ? Money::of((string) $r->amount_txn, $bankAccount->currency) : Money::of((string) $r->debit, $base)->minus(Money::of((string) $r->credit, $base));
            $balance = $balance->plus($move);

            // A foreign account's line also in the company's currency, and the rate it was booked at (none for a
            // revaluation, which changes only the value in the company's currency).
            $inBase = Money::of((string) $r->debit, $base)->minus(Money::of((string) $r->credit, $base));
            $balanceBase = $balanceBase->plus($inBase);
            $rate = $foreign && ! $move->isZero() ? $inBase->amount->dividedBy($move->amount->abs(), 6, \App\Domain\Ledger\Rounding::halfUp())->abs() : null;

            return ['line_id' => (string) $r->line_id, 'date' => $r->date, 'entry_id' => $r->entry_id, 'entry' => $r->entry, 'source' => EntryNumbers::sourceOf($numbers, (string) $r->entry_id),
                'source_type' => $r->source_type, 'type' => $r->ref_type, 'number' => $r->ref_number,
                'memo' => $r->memo, 'description' => $r->description,
                'contact' => $r->contact, 'in' => $move->isNegative() ? '0.00' : $move->toDecimalString(),
                'out' => $move->isNegative() ? $move->negated()->toDecimalString() : '0.00', 'balance' => $balance->toDecimalString(),
                ...($foreign ? ['amount_base' => $inBase->toDecimalString(), 'rate' => $rate === null ? null : (string) $rate] : [])];
        });
        // Step 12, the Filter: the lines of a number, a type, words, or an amount in or out as shown. Each keeps its running
        // balance among all the lines; the balances at the start and the end are the account's own.
        $filter = \App\Domain\Reports\ReportFilter::of($request, 'bank-register', (string) $company->getKey());
        if ($filter->any()) {
            $ids = $filter->lineIds(DB::table('journal_lines as l')->where(['l.company_id' => $company->getKey(), 'l.account_id' => $bankAccount->getKey()])
                ->whereBetween('l.entry_date', [$from, $to]), (string) $company->getKey());
            $keep = $ids === null ? null : array_flip(array_map('strval', $ids->pluck('id')->all()));
            $lines = $lines->filter(fn (array $l) => ($keep === null || isset($keep[$l['line_id']]))
                && (! $filter->narrowsAmount() || $filter->amountMatches($l['in'] !== '0.00' ? $l['in'] : $l['out'])))->values();
        }

        return response()->json(['account' => $this->present($bankAccount, $this->balances([$bankAccount->getKey()])[$bankAccount->getKey()] ?? null), 'currency' => $foreign ? $bankAccount->currency : $base, 'from' => $from, 'to' => $to,
            'opening' => $foreign ? (string) $opening->txn : (string) $opening->base, 'lines' => $lines, 'closing' => $balance->toDecimalString(), 'filtered' => $filter->any(),
            // Both figures at the period's end (137): the foreign balance and its value in the company's currency.
            ...($foreign ? ['base_currency' => $base, 'opening_base' => (string) $opening->base, 'closing_base' => $balanceBase->toDecimalString()] : []),
            'can' => $this->can()]);
    }

    /** @param list<string> $ids @return array<string, object{base: string, txn: string}> */
    private function balances(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        return DB::table('journal_lines')->where('company_id', $this->current->id())->whereIn('account_id', $ids)->groupBy('account_id')
            ->selectRaw('account_id, sum(debit - credit)::numeric(20,2)::text AS base, sum(amount_txn)::numeric(20,2)::text AS txn')
            ->get()->keyBy('account_id')->all();
    }

    /** @return array<string, mixed> */
    private function present(Account $a, ?object $balance): array
    {
        $base = $this->current->get()->base_currency;
        $foreign = $a->currency !== null && $a->currency !== $base;
        // The float is in the box's own currency, so is what it takes to top it up (137): a dollar box against its dollars.
        $short = $a->float_amount === null ? null : BigDecimal::of((string) $a->float_amount)->minus(BigDecimal::of((string) (($foreign ? $balance?->txn : $balance?->base) ?? '0')));

        return [
            'id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'kind' => $a->system_key === 'undeposited_funds' ? 'undeposited_funds' : $a->subtype,
            'currency' => $a->currency ?? $base, 'is_active' => (bool) $a->is_active, 'bank_details' => (object) ($a->bank_details ?? []),
            'parent_id' => $a->parent_id,
            'balance' => $foreign ? ($balance->txn ?? '0.00') : ($balance->base ?? '0.00'),
            'balance_base' => $balance->base ?? '0.00',
            // A petty cash float, and what it takes to bring the box back up to it.
            'float_amount' => $a->float_amount === null ? null : (string) $a->float_amount,
            'top_up' => $short === null ? null : (string) ($short->isNegative() ? BigDecimal::zero() : $short)->toScale(2),
        ];
    }

    /** @return array<string, list<mixed>> */
    private function detailRules(): array
    {
        return [
            'bank_details' => ['sometimes', 'array:' . implode(',', self::DETAILS)],
            'bank_details.bank_name' => ['nullable', 'string', 'max:100'],
            'bank_details.account_number' => ['nullable', 'string', 'max:40', 'regex:/^[0-9A-Za-z -]{4,40}$/'],
            'bank_details.branch' => ['nullable', 'string', 'max:100'],
            'bank_details.provider' => ['nullable', 'string', 'max:40'],
            'bank_details.wallet_number' => ['nullable', 'string', 'max:30', 'regex:/^\\+?[0-9 ()-]{6,30}$/'],
        ];
    }

    /** @return array<string, string> the bank details without empty parts */
    private function details(array $data): array
    {
        return array_filter((array) ($data['bank_details'] ?? []), fn ($v) => $v !== null && $v !== '');
    }

    private function can(): array
    {
        $m = $this->current->membership();

        return ['manage' => (bool) $m?->can('banking.manage'), 'turn_on_currencies' => (bool) $m?->can('company.manage'), 'transfer' => (bool) $m?->can('banking.transfer'), 'deposit' => (bool) $m?->can('banking.deposit'),
            'revalue' => (bool) $m?->can('accounting.revalue')];   // clear the value left over at a nil foreign balance (137)
    }
}
