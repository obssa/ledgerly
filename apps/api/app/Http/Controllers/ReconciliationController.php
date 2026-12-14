<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\ReconciliationChanges;
use App\Domain\Banking\Models\Reconciliation;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\EntryReference;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\Standing;
use App\Domain\Tenancy\Support\CurrentCompany;
use Brick\Math\BigDecimal;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 5, reconciliation: agree a bank, wallet or cash account's books with its statement. Start from where the last
 * reconciliation ended, enter the statement's date and ending balance, tick the entries the statement shows; finish when
 * the difference is zero. The report is saved with it and the period is locked for that account. Only the latest
 * reconciliation can be undone, with a reason. The database checks every one of these rules again (028).
 */
final class ReconciliationController extends Controller
{
    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit, private readonly ReconciliationChanges $changes)
    {
    }

    /** How many reconciliations a page of the list across accounts holds. */
    private const PER_PAGE = 50;

    /**
     * Every reconciliation of the company, across its accounts, newest statement first: the list reconciliation reports
     * are found in. Narrowed by account (loaded through the company, so another company's id is not found), by status
     * and by statement date. A finished one carries the totals of its saved report; one in progress has none yet.
     */
    public function all(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate([
            'bank_account_id' => ['nullable', 'uuid'],
            'status' => ['nullable', Rule::in(['draft', 'completed', 'undone'])],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'page' => ['nullable', 'integer', 'min:1', 'max:10000'],
        ]);
        $only = isset($q['bank_account_id']) ? Account::query()->findOrFail($q['bank_account_id']) : null;
        $page = (int) ($q['page'] ?? 1);

        // The saved report's lines stay in the database: only its totals are read (JSON paths, fixed here).
        $rows = Reconciliation::query()
            ->when($only !== null, fn ($b) => $b->where('account_id', $only->getKey()))
            ->when($q['status'] ?? null, fn ($b, $v) => $b->where('status', $v))
            ->when($q['from'] ?? null, fn ($b, $v) => $b->where('statement_date', '>=', $v))
            ->when($q['to'] ?? null, fn ($b, $v) => $b->where('statement_date', '<=', $v))
            ->orderByDesc('statement_date')->orderByDesc('created_at')->orderByDesc('id')
            ->offset(($page - 1) * self::PER_PAGE)->limit(self::PER_PAGE + 1)
            ->get(['id', 'account_id', 'status', 'statement_date', 'opening_balance', 'ending_balance', 'completed_by', 'completed_at', 'undone_at', 'undo_reason',
                'report->cleared_in as report_cleared_in', 'report->cleared_out as report_cleared_out',
                'report->outstanding_total as report_outstanding_total', 'report->book_balance as report_book_balance']);
        $shown = $rows->take(self::PER_PAGE);
        $accounts = Account::query()->whereIn('id', $shown->pluck('account_id')->unique()->values()->all())->get()->keyBy(fn (Account $a) => $a->getKey());
        $people = DB::table('users')->whereIn('id', $shown->pluck('completed_by')->filter()->unique()->values()->all())->pluck('name', 'id');
        $amount = fn (?string $v) => $v === null ? null : $this->decimal($v);
        $changed = $this->changes->summaries($shown->map(fn (Reconciliation $r) => (string) $r->getKey())->values()->all());

        return response()->json([
            'data' => $shown->map(function (Reconciliation $r) use ($accounts, $people, $amount, $changed) {
                $a = $accounts[$r->account_id] ?? null;

                return [...$this->summary($r),
                    'account' => $a === null ? null : ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'currency' => $this->currencyOf($a)],
                    'cleared_in' => $amount($r->report_cleared_in), 'cleared_out' => $amount($r->report_cleared_out),
                    'outstanding_total' => $amount($r->report_outstanding_total), 'book_balance' => $amount($r->report_book_balance),
                    'completed_by' => $r->completed_by === null ? null : ($people[$r->completed_by] ?? null),
                    // 150: changed after it was completed (confirmed edits, voids and reversals): how many, and the net difference.
                    'changed' => $changed[(string) $r->getKey()] ?? null,
                ];
            })->values(),
            'page' => $page,
            'more' => $rows->count() > self::PER_PAGE,
            'can' => ['reconcile' => $this->canReconcile()],
        ]);
    }

    /** The account's reconciliations, newest first, with the draft in progress and where the last completed one ended. */
    public function index(Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $all = Reconciliation::query()->where('account_id', $bankAccount->getKey())->orderByDesc('statement_date')->orderByDesc('created_at')->limit(200)->get();
        $last = $all->firstWhere('status', 'completed');
        $changed = $this->changes->summaries($all->map(fn (Reconciliation $r) => (string) $r->getKey())->values()->all());

        return response()->json([
            'account' => $this->accountOf($bankAccount),
            'data' => $all->map(fn (Reconciliation $r) => [...$this->summary($r), 'changed' => $changed[(string) $r->getKey()] ?? null])->values(),
            'draft_id' => $all->firstWhere('status', 'draft')?->getKey(),
            'reconciled_through' => $last?->statement_date,
            'next_opening' => $last ? $this->decimal($last->ending_balance) : '0.00',
            // 150: lines that came off a completed reconciliation and are not ticked again: the next one starts from the
            // last statement's ending balance, so these are what it should look at.
            'came_off' => $this->changes->open($bankAccount->getKey()),
            'can' => ['reconcile' => $this->canReconcile()],
        ]);
    }

    /**
     * Changes to reconciled transactions (150), across the company's accounts, newest first: each confirmed edit, void or
     * reversal of a transaction a completed reconciliation had ticked, with the old and the new amount, who, when and
     * why. Narrowed by account (loaded through the company), by kind and by the day the change was made.
     */
    public function changes(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate([
            'bank_account_id' => ['nullable', 'uuid'],
            'kind' => ['nullable', Rule::in(['carried', 'released'])],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'page' => ['nullable', 'integer', 'min:1', 'max:10000'],
        ]);
        $only = isset($q['bank_account_id']) ? Account::query()->findOrFail($q['bank_account_id']) : null;
        $page = (int) ($q['page'] ?? 1);
        $report = $this->changes->report(['bank_account_id' => $only?->getKey(), 'kind' => $q['kind'] ?? null, 'from' => $q['from'] ?? null, 'to' => $q['to'] ?? null], $page);

        return response()->json(['data' => $report['rows'], 'difference' => $report['difference'], 'page' => $page, 'more' => $report['more']]);
    }

    /** Start reconciling a statement. Entries the statement's lines are already matched to are ticked for you. */
    public function store(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.reconcile');
        $data = $request->validate([
            'statement_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'ending_balance' => ['required', 'decimal:0,2'],
        ]);
        if ($bankAccount->system_key === 'undeposited_funds' || ! in_array($bankAccount->subtype, BankAccountController::KINDS, true)) {
            throw ValidationException::withMessages(['statement_date' => ["{$bankAccount->name} has no bank statement to reconcile."]]);
        }
        $existing = Reconciliation::query()->where(['account_id' => $bankAccount->getKey(), 'status' => 'draft'])->first();
        if ($existing !== null) {
            throw ValidationException::withMessages(['statement_date' => ["A reconciliation to {$existing->statement_date} is in progress: finish or discard it first."]]);
        }
        $last = Reconciliation::query()->where(['account_id' => $bankAccount->getKey(), 'status' => 'completed'])->orderByDesc('statement_date')->first();
        if ($last !== null && $data['statement_date'] <= $last->statement_date) {
            throw ValidationException::withMessages(['statement_date' => ["{$bankAccount->name} is reconciled through {$last->statement_date}: the next statement ends after that."]]);
        }

        $userId = $request->user()->getKey();
        $reconciliation = DB::transaction(function () use ($bankAccount, $data, $last, $userId) {
            $r = Reconciliation::query()->create([
                'account_id' => $bankAccount->getKey(), 'statement_date' => $data['statement_date'],
                'opening_balance' => $last ? $this->decimal($last->ending_balance) : '0.00', 'ending_balance' => $this->decimal($data['ending_balance']),
                'created_by' => $userId,
            ]);
            // What the statement already explains is on the statement: tick it.
            $onStatement = $this->candidates($r, $bankAccount)->whereNotNull('statement_line_id')->pluck('id')->all();
            $this->tick($r, $onStatement);

            return $r;
        });
        $this->audit->record($this->current->id(), 'reconciliation_started', 'bank_account', $bankAccount->getKey(), null,
            ['statement_date' => $data['statement_date'], 'ending_balance' => $this->decimal($data['ending_balance'])], userId: $userId);

        return response()->json($this->workspace($reconciliation->refresh(), $bankAccount), 201);
    }

    public function show(Reconciliation $reconciliation): JsonResponse
    {
        $this->authorizeCompany('banking.view');

        return response()->json($this->workspace($reconciliation, Account::query()->findOrFail($reconciliation->account_id)));
    }

    /** Save the work in progress: the statement's date and ending balance, and which entries are ticked. */
    public function update(Request $request, Reconciliation $reconciliation): JsonResponse
    {
        $this->authorizeCompany('banking.reconcile');
        $data = $request->validate([
            'statement_date' => ['sometimes', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'ending_balance' => ['sometimes', 'decimal:0,2'],
            'cleared' => ['sometimes', 'array', 'max:5000'],
            'cleared.*' => ['uuid', 'distinct'],
        ]);
        $this->assertDraft($reconciliation);
        $account = Account::query()->findOrFail($reconciliation->account_id);

        DB::transaction(function () use ($reconciliation, $account, $data) {
            if (isset($data['statement_date']) || isset($data['ending_balance'])) {
                $reconciliation->statement_date = $data['statement_date'] ?? $reconciliation->statement_date;
                $reconciliation->ending_balance = isset($data['ending_balance']) ? $this->decimal($data['ending_balance']) : $reconciliation->ending_balance;
                $this->saving(fn () => $reconciliation->save(), 'statement_date');
                // An earlier statement date leaves out what is dated after it.
                $late = DB::table('reconciliation_lines as rl')->join('journal_lines as jl', fn ($j) => $j->on('jl.company_id', '=', 'rl.company_id')->on('jl.id', '=', 'rl.journal_line_id'))
                    ->where(['rl.company_id' => $this->current->id(), 'rl.reconciliation_id' => $reconciliation->getKey()])
                    ->where('jl.entry_date', '>', $reconciliation->statement_date)->pluck('rl.journal_line_id')->all();
                DB::table('reconciliation_lines')->where(['company_id' => $this->current->id(), 'reconciliation_id' => $reconciliation->getKey()])->whereIn('journal_line_id', $late)->delete();
            }
            if (array_key_exists('cleared', $data)) {
                $wanted = array_values(array_unique($data['cleared']));
                $open = $this->candidates($reconciliation, $account)->pluck('id')->flip();
                $unknown = array_filter($wanted, fn ($id) => ! isset($open[$id]));
                if ($unknown !== []) {
                    throw ValidationException::withMessages(['cleared' => ["Tick only entries on {$account->name} dated on or before {$reconciliation->statement_date} that no other reconciliation has cleared."]]);
                }
                DB::table('reconciliation_lines')->where(['company_id' => $this->current->id(), 'reconciliation_id' => $reconciliation->getKey()])
                    ->whereNotIn('journal_line_id', $wanted === [] ? ['00000000-0000-0000-0000-000000000000'] : $wanted)->delete();
                $this->tick($reconciliation, $wanted);
            }
        });

        return response()->json($this->workspace($reconciliation->refresh(), $account));
    }

    /** Finish: only at a zero difference. The report is saved and the account is locked through the statement date. */
    public function complete(Request $request, Reconciliation $reconciliation): JsonResponse
    {
        $this->authorizeCompany('banking.reconcile');
        $this->assertDraft($reconciliation);
        $account = Account::query()->findOrFail($reconciliation->account_id);
        $work = $this->workspace($reconciliation, $account);
        if ($work['difference'] !== '0.00') {
            throw ValidationException::withMessages(['difference' => ["The difference is {$work['difference']}: tick the entries the statement shows, or check its ending balance."]]);
        }

        $userId = $request->user()->getKey();
        $report = [
            'currency' => $work['account']['currency'], 'statement_date' => $reconciliation->statement_date,
            'opening' => $work['opening_balance'], 'ending' => $work['ending_balance'],
            'cleared_in' => $work['cleared_in'], 'cleared_out' => $work['cleared_out'],
            'cleared' => collect($work['lines'])->where('cleared', true)->map(fn ($l) => array_diff_key($l, ['cleared' => 1]))->values()->all(),
            'outstanding' => collect($work['lines'])->where('cleared', false)->map(fn ($l) => array_diff_key($l, ['cleared' => 1]))->values()->all(),
            'outstanding_total' => $work['outstanding_total'], 'book_balance' => $work['book_balance'],
        ];
        $reconciliation->status = 'completed';
        $reconciliation->report = $report;
        $reconciliation->completed_by = $userId;
        $reconciliation->completed_at = now();
        $this->saving(fn () => $reconciliation->save(), 'difference');
        $this->audit->record($this->current->id(), 'reconciliation_completed', 'bank_account', $account->getKey(), null,
            ['reconciliation' => $reconciliation->getKey(), 'statement_date' => $reconciliation->statement_date, 'ending_balance' => $work['ending_balance'],
                'cleared' => count($report['cleared']), 'outstanding' => count($report['outstanding'])], userId: $userId);

        return response()->json($this->workspace($reconciliation->refresh(), $account));
    }

    /** Undo the latest completed reconciliation of the account, with a reason: its entries are free and the period opens again. */
    public function undo(Request $request, Reconciliation $reconciliation): JsonResponse
    {
        $this->authorizeCompany('banking.reconcile');
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:300']]);
        if ($reconciliation->status !== 'completed') {
            throw ValidationException::withMessages(['status' => [$reconciliation->status === 'draft' ? 'This reconciliation is still in progress: discard it instead.' : 'This reconciliation is already undone.']]);
        }
        $later = Reconciliation::query()->where(['account_id' => $reconciliation->account_id, 'status' => 'completed'])
            ->where('statement_date', '>', $reconciliation->statement_date)->orderBy('statement_date')->first();
        if ($later !== null) {
            throw ValidationException::withMessages(['status' => ["Undo the reconciliation to {$later->statement_date} first: the latest is undone first."]]);
        }
        if (Reconciliation::query()->where(['account_id' => $reconciliation->account_id, 'status' => 'draft'])->exists()) {
            throw ValidationException::withMessages(['status' => ['Discard the reconciliation in progress first: it starts from this one.']]);
        }

        $userId = $request->user()->getKey();
        $reconciliation->status = 'undone';
        $reconciliation->undo_reason = $data['reason'];
        $reconciliation->undone_by = $userId;
        $reconciliation->undone_at = now();
        $this->saving(fn () => $reconciliation->save(), 'status');
        $this->audit->record($this->current->id(), 'reconciliation_undone', 'bank_account', $reconciliation->account_id,
            ['reconciliation' => $reconciliation->getKey(), 'statement_date' => $reconciliation->statement_date, 'status' => 'completed'],
            ['status' => 'undone'], $data['reason'], userId: $userId);

        return response()->json($this->workspace($reconciliation->refresh(), Account::query()->findOrFail($reconciliation->account_id)));
    }

    /** Throw away a reconciliation in progress (and its ticks), saying why. */
    public function destroy(Request $request, Reconciliation $reconciliation): JsonResponse
    {
        $this->authorizeCompany('banking.reconcile');
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:300']]);
        $this->assertDraft($reconciliation);
        $before = $this->summary($reconciliation);
        $this->saving(fn () => $reconciliation->delete(), 'status');
        $this->audit->record($this->current->id(), 'reconciliation_discarded', 'bank_account', $reconciliation->account_id, $before, null, $data['reason'],
            userId: $request->user()->getKey());

        return response()->json(['discarded' => true]);
    }

    /**
     * The reconciliation as the screen shows it. For a draft: every entry on the account up to the statement date that no
     * other reconciliation has cleared, ticked or not, and the difference still to explain. For a completed or undone one:
     * the report saved when it was finished.
     *
     * @return array<string, mixed>
     */
    private function workspace(Reconciliation $r, Account $account): array
    {
        $head = [...$this->summary($r), 'account' => $this->accountOf($account), 'can' => ['reconcile' => $this->canReconcile()]];
        if ($r->status !== 'draft') {
            $changes = $this->changes->of([(string) $r->getKey()])[(string) $r->getKey()] ?? [];

            return [...$head, ...$this->linked($r->report ?? []), 'lines' => null, 'undo_reason' => $r->undo_reason, 'undone_at' => $r->undone_at,
                // 150: what confirmed changes did to it since it was completed. The saved report above stays as it was.
                'changes' => $changes, 'changed' => $this->changes->summaries([(string) $r->getKey()])[(string) $r->getKey()] ?? null,
                // Who finished it, for the printed and exported report.
                'completed_by' => $r->completed_by === null ? null : DB::table('users')->where('id', $r->completed_by)->value('name')];
        }

        $currency = $this->currencyOf($account);
        $candidates = $this->candidates($r, $account);
        // 150: lines that came off an earlier reconciliation, to be ticked again if this statement shows them.
        $cameOff = $this->changes->open($account->getKey());
        $offLines = [];
        foreach ($cameOff as $c) {
            $offLines[$c['old']['journal_line_id']] = true;
            if ($c['new'] !== null) {
                $offLines[$c['new']['journal_line_id']] = true;
            }
        }
        // What each line opens (`source`): the record that made its entry, looked up once for the page, within the company.
        // A completed reconciliation saves both with each line of its report.
        $numbers = EntryNumbers::for($this->current->id(), $candidates->pluck('entry_id'));
        $lines = $candidates->map(fn ($l) => [
            'journal_line_id' => $l->id, 'date' => $l->entry_date, 'entry_id' => $l->entry_id, 'entry' => $l->entry,
            'source' => EntryNumbers::sourceOf($numbers, (string) $l->entry_id), 'source_type' => $l->source_type,
            'type' => $l->ref_type, 'number' => $l->ref_number,
            'memo' => $l->memo ?? $l->description, 'contact' => $l->contact, 'amount' => $this->amountOn($account, $l),
            'on_statement' => $l->statement_line_id !== null, 'cleared' => (bool) $l->cleared, 'came_off' => isset($offLines[(string) $l->id]),
        ])->values();
        $sum = fn (Collection $c) => $c->reduce(fn (Money $t, array $l) => $t->plus(Money::of($l['amount'], $currency)), Money::zero($currency));
        $cleared = $lines->where('cleared', true);
        $in = $sum($cleared->filter(fn ($l) => ! str_starts_with($l['amount'], '-')));
        $out = $sum($cleared->filter(fn ($l) => str_starts_with($l['amount'], '-')));
        $opening = Money::of($this->decimal($r->opening_balance), $currency);
        $ending = Money::of($this->decimal($r->ending_balance), $currency);
        $clearedBalance = $opening->plus($in)->plus($out);
        $outstanding = $sum($lines->where('cleared', false));

        return [...$head,
            'lines' => $lines->all(), 'came_off' => $cameOff,
            'cleared_in' => $in->toDecimalString(), 'cleared_out' => $out->negated()->toDecimalString(),
            'cleared_balance' => $clearedBalance->toDecimalString(), 'difference' => $ending->minus($clearedBalance)->toDecimalString(),
            'outstanding_total' => $outstanding->toDecimalString(), 'book_balance' => $ending->plus($outstanding)->toDecimalString(),
        ];
    }

    /** Entries on the account dated up to the statement date, not cleared by another reconciliation; this one's ticks flagged. */
    private function candidates(Reconciliation $r, Account $account): Collection
    {
        $companyId = $this->current->id();

        return EntryReference::add(DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->leftJoin('reconciliation_lines as mine', fn ($j) => $j->on('mine.company_id', '=', 'l.company_id')->on('mine.journal_line_id', '=', 'l.id')
                ->where('mine.reconciliation_id', '=', $r->getKey()))
            ->leftJoin('bank_transactions as bt', fn ($j) => $j->on('bt.company_id', '=', 'l.company_id')->on('bt.journal_line_id', '=', 'l.id'))
            ->where(['l.company_id' => $companyId, 'l.account_id' => $account->getKey()])
            ->where('l.entry_date', '<=', $r->statement_date)
            // 142: only what stands. A line ticked here before its entry was edited stays listed while it is ticked, so it
            // can be seen and un-ticked: what is ticked is always what the cleared balance counts.
            ->where(fn ($w) => $w->where('e.status', '<>', Standing::REPLACED)->orWhereNotNull('mine.journal_line_id'))
            ->whereNotExists(fn ($q) => $q->from('reconciliation_lines as other')->whereColumn('other.company_id', 'l.company_id')
                ->whereColumn('other.journal_line_id', 'l.id')->where('other.reconciliation_id', '<>', $r->getKey()))
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')->limit(5000)
            ->select(['l.id', 'l.entry_date', 'l.debit', 'l.credit', 'l.amount_txn', 'l.description', 'e.id as entry_id', 'e.number as entry', 'e.memo', 'e.source_type',
                'c.name as contact', 'mine.journal_line_id as cleared', 'bt.id as statement_line_id']))->get();
    }

    /**
     * A saved report with every line linked. A report saved since lines carry `entry_id` and `source` is given as it
     * was saved. An earlier one has only each line's entry number: its entries are found by those numbers among this
     * company's entries that stand (one query), and their sources looked up once (EntryNumbers). A number that finds
     * nothing leaves the line without a link.
     *
     * @param  array<string, mixed>  $report
     * @return array<string, mixed>
     */
    private function linked(array $report): array
    {
        $wanted = [];
        foreach (['cleared', 'outstanding'] as $part) {
            foreach ((array) ($report[$part] ?? []) as $line) {
                if (is_array($line) && ! array_key_exists('entry_id', $line) && isset($line['entry']) && is_numeric($line['entry'])) {
                    $wanted[(int) $line['entry']] = true;
                }
            }
        }
        if ($wanted === []) {
            return $report;
        }
        $companyId = $this->current->id();
        $ids = [];
        foreach (array_chunk(array_keys($wanted), 2000) as $chunk) {
            $ids += DB::table('journal_entries')->where('company_id', $companyId)->where('status', '<>', Standing::REPLACED)
                ->whereIn('number', $chunk)->pluck('id', 'number')->map(fn ($id) => (string) $id)->all();
        }
        $numbers = EntryNumbers::for($companyId, array_values($ids));
        foreach (['cleared', 'outstanding'] as $part) {
            if (! is_array($report[$part] ?? null)) {
                continue;
            }
            $report[$part] = array_map(function ($line) use ($ids, $numbers) {
                if (! is_array($line) || array_key_exists('entry_id', $line)) {
                    return $line;
                }
                $entryId = isset($line['entry']) && is_numeric($line['entry']) ? ($ids[(int) $line['entry']] ?? null) : null;

                return [...$line, 'entry_id' => $entryId, 'source' => EntryNumbers::sourceOf($numbers, $entryId)];
            }, $report[$part]);
        }

        return $report;
    }

    /** @param list<string> $ids */
    private function tick(Reconciliation $r, array $ids): void
    {
        $have = DB::table('reconciliation_lines')->where(['company_id' => $this->current->id(), 'reconciliation_id' => $r->getKey()])->pluck('journal_line_id')->flip();
        $rows = collect($ids)->reject(fn ($id) => isset($have[$id]))
            ->map(fn ($id) => ['company_id' => $this->current->id(), 'reconciliation_id' => $r->getKey(), 'journal_line_id' => $id])->values()->all();
        foreach (array_chunk($rows, 500) as $chunk) {
            $this->saving(fn () => DB::table('reconciliation_lines')->insert($chunk), 'cleared');
        }
    }

    /** A rule the database checks (028) answered as a 422 on the field it concerns, not a server error. */
    private function saving(callable $write, string $field): void
    {
        try {
            DB::transaction(fn () => $write());
        } catch (QueryException $e) {
            if (in_array($e->getCode(), ['23514', '23505'], true)) {
                $message = preg_match('/ERROR:\s+(.+?)(?:\s+CONTEXT:|\s+\(Connection:|\s+\(SQL:|$)/s', $e->getMessage(), $m) ? trim($m[1]) : 'The reconciliation was refused.';
                throw ValidationException::withMessages([$field => [$e->getCode() === '23505' ? 'Someone else changed this reconciliation a moment ago.' : $message]]);
            }
            throw $e;
        }
    }

    private function assertDraft(Reconciliation $r): void
    {
        if ($r->status !== 'draft') {
            throw ValidationException::withMessages(['status' => ["This reconciliation is {$r->status}: it does not change."]]);
        }
    }

    /** @return array<string, mixed> */
    private function summary(Reconciliation $r): array
    {
        return [
            'id' => $r->getKey(), 'account_id' => $r->account_id, 'status' => $r->status, 'statement_date' => $r->statement_date,
            'opening_balance' => $this->decimal($r->opening_balance), 'ending_balance' => $this->decimal($r->ending_balance),
            'completed_at' => $r->completed_at, 'undone_at' => $r->undone_at, 'undo_reason' => $r->undo_reason,
        ];
    }

    /** @return array<string, string> */
    private function accountOf(Account $a): array
    {
        // kind: the web app's account tabs (petty cash and cash counts for cash, cheques for a bank).
        return ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'currency' => $this->currencyOf($a), 'kind' => $a->system_key === 'undeposited_funds' ? 'undeposited_funds' : $a->subtype];
    }

    private function amountOn(Account $account, object $line): string
    {
        $base = $this->current->get()->base_currency;
        if ($this->currencyOf($account) !== $base) {
            return $this->decimal((string) $line->amount_txn);
        }

        return Money::of((string) $line->debit, $base)->minus(Money::of((string) $line->credit, $base))->toDecimalString();
    }

    private function currencyOf(Account $account): string
    {
        return $account->currency ?? $this->current->get()->base_currency;
    }

    private function decimal(string $value): string
    {
        return (string) BigDecimal::of($value)->toScale(2);
    }

    private function canReconcile(): bool
    {
        return (bool) $this->current->membership()?->can('banking.reconcile');
    }
}
