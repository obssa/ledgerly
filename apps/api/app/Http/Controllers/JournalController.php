<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\EditPostedJournal;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\OpeningLock;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\JournalReferences;
use App\Domain\Ledger\JournalSources;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\MoveToControl;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Ledger\Standing;
use App\Domain\Receivables\JournalItems;
use App\Domain\Search\ListSearch;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 6, journal entries: every entry the books hold, from every module, and the accountant's own (manual) journals.
 * A manual journal never touches an account kept by documents (032), except accounts receivable and payable when the
 * line names a customer or a supplier: that line is an open item on their account (140, JournalItems). It carries its own journal number (unique among
 * the company's standing journals), may be in another of the company's currencies at a rate, and is corrected by an
 * edit in place that keeps its number and every version of it (EditPostedJournal, 142), or by reversing it. An
 * entry made by a document (an invoice, a payment) is corrected through that document instead.
 *
 * The list shows the entries that stand: an edited entry once, as it is now. A reversed entry and its reversal are both
 * listed, because someone reversed it. The entries an edit replaced are kept and listed only when asked for.
 */
final class JournalController extends Controller
{
    use Concerns\ConfirmsEdits;

    public function __construct(private readonly CurrentCompany $current, private readonly PostingService $posting, private readonly AuditLogger $audit)
    {
    }

    /** Entries newest first, 50 at a time; by date, by source (manual journals or any module), or by words in the memo. */
    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('accounting.view');
        $q = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'source' => ['nullable', Rule::in(JournalSources::filters())],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1', 'max:10000'],
            // An edited entry shows as it stands now. With this, the entries each edit replaced (and the entries that
            // cancel them) are listed too: they are always kept. `earlier` is the same switch under its first name.
            'versions' => ['nullable', 'boolean'],
            'earlier' => ['nullable', 'boolean'],
        ]);
        $companyId = $this->current->id();
        $page = (int) ($q['page'] ?? 1);
        $search = ListSearch::text($q['search'] ?? null);   // the memo or the journal number
        $rows = DB::table('journal_entries as e')
            ->leftJoin('users as u', 'u.id', '=', 'e.posted_by')
            ->where('e.company_id', $companyId)
            ->when(! ($q['versions'] ?? $q['earlier'] ?? false), fn ($b) => Standing::only($b, 'e'))
            ->when($q['from'] ?? null, fn ($b, $v) => $b->where('e.entry_date', '>=', $v))
            ->when($q['to'] ?? null, fn ($b, $v) => $b->where('e.entry_date', '<=', $v))
            ->when($q['source'] ?? null, fn ($b, $v) => JournalSources::narrow($b, $v, 'e'))
            ->when($search !== '', fn ($b) => ListSearch::apply($b, $search, ['e.memo', 'e.reference']))
            ->orderByDesc('e.number')->offset(($page - 1) * 50)->limit(51)
            ->get(['e.id', 'e.number', 'e.reference', 'e.entry_date', 'e.memo', 'e.source_type', 'e.source_id', 'e.status', 'e.currency', 'u.name as posted_by']);
        $totals = DB::table('journal_lines')->where('company_id', $companyId)->whereIn('journal_entry_id', $rows->pluck('id')->all())
            ->groupBy('journal_entry_id')->select('journal_entry_id')->selectRaw('sum(debit)::numeric(20,2)::text AS total')->pluck('total', 'journal_entry_id');
        // The journal number people see (the entry's own number is internal), and the record that made the entry.
        $numbers = EntryNumbers::for($companyId, $rows->take(50)->pluck('id'));

        return response()->json([
            'data' => $rows->take(50)->map(fn ($e) => [
                'id' => $e->id, 'number' => (int) $e->number, 'display_number' => $numbers[$e->id]['display_number'] ?? null, 'reference' => $e->reference,
                'date' => $e->entry_date, 'memo' => $e->memo, 'source_type' => $e->source_type, 'source_label' => $this->sourceLabel($e->source_type),
                'source_id' => $e->source_id, 'source' => $numbers[$e->id]['source'] ?? null,
                'status' => $e->status, 'currency' => $e->currency, 'total' => $totals[$e->id] ?? '0.00', 'posted_by' => $e->posted_by,
            ])->values(),
            'page' => $page,
            'more' => $rows->count() > 50,
            'can' => ['create' => (bool) $this->current->membership()?->can('journals.create')],
        ]);
    }

    /**
     * One entry with its lines, who posted it, where it came from, and what reversed it. An entry an edit replaced (or
     * the entry that cancels one) is still found by its id, as it was, and names the entry that stands in its place.
     */
    public function show(JournalEntry $entry): JsonResponse
    {
        $this->authorizeCompany('accounting.view');

        return response()->json($this->present($entry));
    }

    /** Who made the entry (asked for it, when it needed approval) and posted it, and everything since. */
    public function history(JournalEntry $entry, \App\Domain\Audit\RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('accounting.view');

        return response()->json($history->journalEntry($entry));
    }

    /**
     * A manual journal: balanced lines on the company's own active accounts, not on accounts kept by documents. Above the
     * company's approval limit (settings.approval.journal_above) it is not posted but waits for someone else to approve
     * it (202, the request); otherwise it posts at once (201, the entry).
     *
     * With reverse_on (an accrual, a prepayment), its reversal is posted with it, dated that day: after the journal and
     * within a year of it. A journal waiting for approval keeps the date and reverses when it is approved.
     */
    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $data = $request->validate([...ManualJournal::rules($this->current->today()), 'reverse_on' => ['nullable', 'date_format:Y-m-d', 'after:date']],
            [...self::MESSAGES, 'reverse_on.after' => 'A journal reverses on a day after its own date.']);
        // A class, location or project turned off for the journal form (Settings › Forms) is not stored on a line.
        $data['lines'] = \App\Domain\Sales\FormContent::tracked($this->current->get(), 'journal', $data['lines']);
        $reverseOn = $data['reverse_on'] ?? null;
        if ($reverseOn !== null && $reverseOn > (new DateTimeImmutable($data['date']))->modify('+1 year')->format('Y-m-d')) {
            throw ValidationException::withMessages(['reverse_on' => ['A journal reverses within a year of its date.']]);
        }

        [$currency, $rate] = ManualJournal::rate($this->current->get(), $data['date'], $data['currency'] ?? null, isset($data['fx_rate']) ? (string) $data['fx_rate'] : null);
        // Every journal has a number: the form suggests the next; left blank, the next free one is given as it posts.
        $reference = $this->freeReference($data['reference'] ?? null);

        return $this->submit($request, $data['date'], $data['memo'], $data['lines'], $reverseOn, $currency, $rate, $reference);
    }

    private const MESSAGES = [
        'memo.required' => 'Say what the entry is for: the memo is how it is found again.',
        'reference.max' => 'A journal number is 40 characters at most.',
        'lines.min' => 'A journal has at least two lines: a debit and a credit.',
    ];

    /**
     * Edit a posted manual journal: reversed and posted again as corrected, keeping its journal number and every
     * version (EditPostedJournal). Above the approval limit the edit waits for someone else to approve it (202).
     *
     * 150: what the edit touches (a reconciliation, a matched statement line, closed books) is confirmed first, with
     * `acknowledge`; unconfirmed, the answer is 409 NeedsConfirmation and nothing is written, not even a request for
     * approval. The person who asks for an edit above the limit confirms when asking (kept in the request's audit
     * record); the edit itself is made by the approver, who confirms what applies on the day it is approved
     * (JournalRequestController::approve).
     */
    public function update(Request $request, JournalEntry $entry, EditPostedJournal $edit): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $data = $request->validate([...ManualJournal::rules($this->current->today()), 'reason' => ['required', 'string', 'min:3', 'max:500']],
            [...self::MESSAGES, 'reason.required' => 'Say what changed and why: it is kept with the edit.']);
        // As when it was made: a column turned off for the journal form is not stored.
        $data['lines'] = \App\Domain\Sales\FormContent::tracked($this->current->get(), 'journal', $data['lines']);
        $acknowledge = $this->acknowledged($request);
        if (($blocked = $edit->blockedReason($entry)) !== null) {
            throw ValidationException::withMessages(['entry' => [$blocked]]);
        }
        $company = $this->current->get();
        [$currency, $rate] = ManualJournal::rate($company, $data['date'], $data['currency'] ?? null, isset($data['fx_rate']) ? (string) $data['fx_rate'] : null);
        // An edit keeps the journal's number unless another is typed.
        $reference = $this->freeReference(array_key_exists('reference', $data) ? $data['reference'] : null, $entry->getKey()) ?? $entry->reference;
        $closed = $edit->closedUntil($entry, $data['date']);
        if ($closed !== null && ! $this->current->membership()?->can('periods.reopen')) {
            throw ValidationException::withMessages(['date' => ["Books are closed until {$closed}: only an admin can edit journal " . EntryNumbers::labelOf($this->current->id(), $entry->getKey(), $entry->number) . '.']]);
        }
        $draft = ManualJournal::draft($company, $data['date'], $data['memo'], $data['lines'], null, 'manual', $currency, $rate, $reference);
        // Every refusal above is behind us and nothing is written yet: what the edit touches, confirmed or asked (150).
        $ack = $edit->confirmed($entry, $data, $data['reason'], $request->user()->getKey(), $this->current->membership(), $acknowledge);
        $limit = ManualJournal::approvalLimit($company);
        if ($limit !== null && $limit->minus($draft->totalDebit())->isNegative()) {
            $id = $this->request($request, $data['date'], $data['memo'], $data['lines'], null, $currency, $rate, $reference, $draft->totalDebit()->toDecimalString(),
                ['replaces_entry_id' => $entry->getKey(), 'edit_reason' => trim($data['reason'])]);
            $this->audit->record($company->getKey(), 'journal_edit_requested', 'journal_entry', $entry->getKey(), null,
                ['request' => $id, 'total' => $draft->totalDebit()->toDecimalString(), 'limit' => $limit->toDecimalString(),
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], trim($data['reason']), userId: $request->user()->getKey());

            return response()->json(['request' => app(JournalRequestController::class)->present($id)], 202);
        }
        $edited = $this->guarded(fn () => $edit->handle($entry, [...$data, 'currency' => $currency, 'fx_rate' => $rate, 'reference' => $reference],
            $data['reason'], $request->user()->getKey(), $this->current->membership(), null, $acknowledge));

        return response()->json($this->present($edited));
    }

    /**
     * The journal number check as it is typed, and the next number to suggest. With entry_id, that journal may keep its
     * own number. Free numbers say so; a taken one names the entry that has it and suggests the next free one.
     */
    public function reference(Request $request): JsonResponse
    {
        $this->authorizeCompany('accounting.view');
        $data = $request->validate(['reference' => ['nullable', 'string', 'max:40'], 'entry_id' => ['nullable', 'uuid']]);
        $typed = trim((string) ($data['reference'] ?? ''));
        $next = JournalReferences::next($this->current->id());
        if ($typed === '') {
            return response()->json(['free' => true, 'next' => $next, 'message' => null, 'suggestion' => null]);
        }
        $taken = JournalReferences::taken($this->current->id(), $typed, $data['entry_id'] ?? null);
        if ($taken === null) {
            return response()->json(['free' => true, 'next' => $next, 'message' => null, 'suggestion' => null]);
        }
        // Counting on from the number as it was written ("JE-0041", not the "je-0041" typed).
        $suggestion = JournalReferences::following($this->current->id(), (string) $taken->reference) ?? $next;

        return response()->json(['free' => false, 'next' => $next, 'suggestion' => $suggestion,
            'message' => "Journal no. {$typed} is already used by the journal of {$taken->entry_date}." . ($suggestion ? " Use {$suggestion}?" : '')]);
    }

    /** A number given for a journal, trimmed (empty is none), refused when another standing journal has it. */
    private function freeReference(?string $reference, ?string $except = null): ?string
    {
        $reference = $reference === null ? null : trim($reference);
        if ($reference === null || $reference === '') {
            return null;
        }
        if (($taken = JournalReferences::taken($this->current->id(), $reference, $except)) !== null) {
            throw ValidationException::withMessages(['reference' => [$this->takenMessage($reference, (string) $taken->reference)]]);
        }

        return $reference;
    }

    /** "Journal no. JV-7 is already used. Use JV-8?" */
    private function takenMessage(string $typed, string $existing): string
    {
        $suggestion = JournalReferences::following($this->current->id(), $existing) ?? JournalReferences::next($this->current->id());

        return "Journal no. {$typed} is already used." . ($suggestion ? " Use {$suggestion}?" : '');
    }

    /**
     * Reclassify in bulk: lines posted to one account move to another, by one manual journal that takes each line off
     * the account it is on and puts it on the new one, keeping its description and dimensions. The lines are loaded
     * through the company; every one is on the same account, on a standing entry, and dated on or before the journal.
     * The journal is checked and approved like any other (an account kept by documents is refused on either side).
     */
    public function reclassify(Request $request): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $data = $request->validate([
            'line_ids' => ['required', 'array', 'min:1', 'max:200'],
            'line_ids.*' => ['required', 'uuid', 'distinct'],
            'to_account_id' => ['required', 'uuid'],
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'memo' => ['nullable', 'string', 'min:3', 'max:500'],
        ], ['line_ids.required' => 'Choose the lines to move.']);
        $companyId = $this->current->id();
        $lines = DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.company_id', $companyId)->whereIn('l.id', $data['line_ids'])
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')
            ->get(['l.id', 'l.account_id', 'a.code', 'a.name', 'l.entry_date', 'l.debit', 'l.credit', 'l.description', 'l.location_id', 'l.class_id', 'l.project_id',
                'e.id as entry_id', 'e.number', 'e.status', 'e.source_type']);
        if ($lines->count() !== count($data['line_ids'])) {
            throw ValidationException::withMessages(['line_ids' => ['Choose lines of this company\'s books.']]);
        }
        $from = $lines->first();
        if ($lines->pluck('account_id')->unique()->count() > 1) {
            throw ValidationException::withMessages(['line_ids' => ['Choose lines of one account: they move from it to the new account.']]);
        }
        if ($from->account_id === $data['to_account_id']) {
            throw ValidationException::withMessages(['to_account_id' => ["The lines are already on {$from->code} {$from->name}."]]);
        }
        if ($lines->contains(fn ($l) => $l->status !== 'posted' || $l->source_type === 'reversal')) {
            throw ValidationException::withMessages(['line_ids' => ['A reversed entry and its reversal cancel out: leave their lines where they are.']]);
        }
        // Onto accounts receivable or payable: a line there is one customer's or supplier's open item (140), which a
        // reclassification cannot name. Said here, in its own words, before the journal's own check asks for a name.
        $to = DB::table('accounts')->where(['company_id' => $companyId, 'id' => $data['to_account_id']])->first(['code', 'name', 'system_key']);
        if ($to !== null && ($side = JournalItems::CONTROL[$to->system_key ?? ''] ?? null) !== null) {
            $word = JournalItems::WORDS[$side];
            throw ValidationException::withMessages(['to_account_id' => ["{$to->name} holds each {$word}'s account: move an amount there with a journal entry that names the {$word}."]]);
        }
        if ($lines->max('entry_date') > $data['date']) {
            throw ValidationException::withMessages(['date' => ["The latest line is dated {$lines->max('entry_date')}: the reclassification is dated on or after it."]]);
        }
        $journal = [];
        // Each line says which journal it came from, by the number people see.
        $numbers = EntryNumbers::for($companyId, $lines->pluck('entry_id'));
        foreach ($lines as $l) {
            $debit = Money::of((string) $l->debit, $this->current->get()->base_currency);
            $amount = $debit->isZero() ? (string) $l->credit : (string) $l->debit;
            $dims = array_filter(['location_id' => $l->location_id, 'class_id' => $l->class_id, 'project_id' => $l->project_id]);
            $came = EntryNumbers::label($numbers[$l->entry_id]['display_number'] ?? null, $l->number);
            $description = mb_substr($came . ($l->description ? ": {$l->description}" : ''), 0, 255);
            $journal[] = [...$dims, 'account_id' => $l->account_id, ($debit->isZero() ? 'debit' : 'credit') => $amount, 'description' => $description];
            $journal[] = [...$dims, 'account_id' => $data['to_account_id'], ($debit->isZero() ? 'credit' : 'debit') => $amount, 'description' => $description];
        }
        $memo = $data['memo'] ?? ("Reclassification from {$from->code} {$from->name}" . ($to ? " to {$to->code} {$to->name}" : ''));
        $response = $this->submit($request, $data['date'], $memo, $journal, null, $this->current->get()->base_currency, '1', null);
        $this->audit->record($companyId, 'journal_reclassified', 'account', $from->account_id, ['account_id' => $from->account_id],
            ['account_id' => $data['to_account_id'], 'lines' => $lines->count(), 'line_ids' => $lines->pluck('id')->all(), 'status' => $response->status() === 201 ? 'posted' : 'waiting for approval'],
            userId: $request->user()->getKey());

        return $response;
    }

    /**
     * What "Move to Accounts payable" (or receivable) would do for a sub-account under a control account: its balance, the
     * side, and the customer or supplier to suggest. 404 for any other account. Nothing is posted.
     */
    public function moveOffer(Account $account): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $offer = MoveToControl::offer($this->current->get(), $account);
        if ($offer === null) {
            // The account is the company's own, so it is found: it is refused, with the reason.
            throw ValidationException::withMessages(['account' => "{$account->code} {$account->name} holds no balance to move: only a sub-account under accounts receivable or payable with a balance is moved."]);
        }

        return response()->json(['account' => ['id' => $account->getKey(), 'code' => $account->code, 'name' => $account->name], ...$offer,
            'approval_limit' => ManualJournal::approvalLimit($this->current->get())?->toDecimalString()]);
    }

    /**
     * An old balance on a sub-account under accounts receivable or payable, moved onto the control account for one
     * customer or supplier (MoveToControl): one manual journal, posted the way any is (above the approval limit it waits
     * for approval). Its line on the control account is the name's open item, not applied to anything yet.
     */
    public function moveToControl(Request $request, Account $account): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $today = $this->current->today();
        $data = $request->validate([
            'contact_id' => ['required', 'uuid'],
            'date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:' . $today],
            'amount' => ['nullable', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'memo' => ['nullable', 'string', 'min:3', 'max:500'],
        ], ['contact_id.required' => 'Choose the customer or supplier the amount belongs to.', 'date.before_or_equal' => 'Date the move today or earlier.',
            'amount.gt' => 'The amount to move is above zero.']);
        $company = $this->current->get();
        $date = $data['date'] ?? $today;
        // Said here in the form's own field; the posting service and the database refuse a closed day again.
        $closedUntil = DB::table('companies')->where('id', $company->getKey())->value('books_closed_until');
        if ($closedUntil !== null && $date <= substr((string) $closedUntil, 0, 10)) {
            throw ValidationException::withMessages(['date' => ['The books are closed through ' . substr((string) $closedUntil, 0, 10) . ': date the move after that day.']]);
        }
        $plan = MoveToControl::plan($company, $account, $data['contact_id'], isset($data['amount']) ? (string) $data['amount'] : null, $data['memo'] ?? null);

        $response = $this->submit($request, $date, $plan['memo'], $plan['lines'], null, $company->base_currency, '1', null);
        $posted = $response->status() === 201;
        $body = $response->getData(true);
        $item = $posted ? DB::table('journal_open_items')->where(['company_id' => $company->getKey(), 'journal_entry_id' => $body['id']])->first(['id', 'direction', 'amount', 'amount_open']) : null;
        $moved = [
            'account' => ['id' => $account->getKey(), 'code' => $account->code, 'name' => $account->name], 'amount' => $plan['amount'],
            'balance_left' => $posted ? MoveToControl::balance($account) : $plan['balance'],
            'side' => $plan['side'], 'direction' => $plan['direction'], 'control' => ['id' => $plan['control']->getKey(), 'code' => $plan['control']->code, 'name' => $plan['control']->name],
            'contact' => ['id' => $plan['contact']->getKey(), 'name' => $plan['contact']->name],
            'entry_id' => $posted ? $body['id'] : null,
            'request_id' => $posted ? null : ($body['request']['id'] ?? null),
            'item' => $item === null ? null : ['id' => $item->id, 'direction' => $item->direction, 'amount' => (string) $item->amount, 'amount_open' => (string) $item->amount_open],
            'status' => $posted ? 'posted' : 'waiting for approval',
        ];
        $this->audit->record($company->getKey(), 'moved_to_control', 'account', $account->getKey(), ['balance' => $plan['balance']],
            ['amount' => $plan['amount'], 'balance' => $posted ? $moved['balance_left'] : $plan['balance'], 'to' => "{$plan['control']->code} {$plan['control']->name}",
                'contact' => $plan['contact']->name, 'contact_id' => $plan['contact']->getKey(), 'date' => $date,
                'journal_entry' => $posted ? ($body['display_number'] ?? $body['number']) : null, 'journal_entry_id' => $moved['entry_id'],
                'journal_request_id' => $posted ? null : ($body['request']['id'] ?? null), 'status' => $moved['status']],
            userId: $request->user()->getKey());

        return response()->json([...$body, 'moved' => $moved], $response->status());
    }

    /**
     * Post a manual journal, or (above the approval limit) ask for it to be approved: 201 with the entry, 202 with the
     * request. With $reverseOn, its reversal posts with it, or on approval.
     *
     * @param list<array<string, mixed>> $lines
     */
    private function submit(Request $request, string $date, string $memo, array $lines, ?string $reverseOn, string $currency, string $rate, ?string $reference): JsonResponse
    {
        $company = $this->current->get();
        $draft = ManualJournal::draft($company, $date, $memo, $lines, null, 'manual', $currency, $rate, $reference);

        $limit = ManualJournal::approvalLimit($company);
        if ($limit !== null && $limit->minus($draft->totalDebit())->isNegative()) {
            $id = $this->request($request, $date, $memo, $lines, $reverseOn, $currency, $rate, $reference, $draft->totalDebit()->toDecimalString());
            $this->audit->record($company->getKey(), 'journal_requested', 'journal_request', $id, null,
                ['memo' => $memo, 'reference' => $reference, 'currency' => $currency, 'total' => $draft->totalDebit()->toDecimalString(), 'limit' => $limit->toDecimalString(), 'reverse_on' => $reverseOn],
                userId: $request->user()->getKey());

            return response()->json(['request' => app(JournalRequestController::class)->present($id)], 202);
        }
        // Without a number of its own (left blank, a reclassification), the journal gets the next free one as it posts.
        $entry = $this->guarded(fn () => $reference !== null
            ? $this->posting->post($draft, $request->user()->getKey())
            : JournalReferences::postWithNext($company->getKey(), fn (string $next) => $this->posting->post($draft->withReference($next), $request->user()->getKey())));
        $this->audit->record($company->getKey(), 'journal_posted', 'journal_entry', $entry->getKey(), null,
            ['number' => $entry->number, 'reference' => $entry->reference, 'date' => $date, 'memo' => $memo, 'currency' => $currency, 'fx_rate' => $rate,
                'total' => $draft->totalDebit()->toDecimalString(), 'reverse_on' => $reverseOn, ...$this->openItemsMade($entry)],
            userId: $request->user()->getKey());
        if ($reverseOn !== null) {
            $this->autoReverse($entry, $reverseOn, $request->user()->getKey());
        }

        return response()->json($this->present($entry->refresh()), 201);
    }

    /**
     * A journal waiting for approval, as asked: its lines as typed (in its currency), its number, currency and rate,
     * and, for an edit, the entry it replaces and why.
     *
     * @param list<array<string, mixed>> $lines
     * @param array{replaces_entry_id?: string, edit_reason?: string} $edit
     */
    private function request(Request $request, string $date, string $memo, array $lines, ?string $reverseOn, string $currency, string $rate, ?string $reference, string $total, array $edit = []): string
    {
        $id = (string) Str::uuid7();
        $base = $this->current->get()->base_currency;
        DB::table('journal_requests')->insert([
            'id' => $id, 'company_id' => $this->current->id(), 'entry_date' => $date, 'memo' => $memo,
            'lines' => json_encode(array_values($lines), JSON_THROW_ON_ERROR), 'total' => $total,
            'requested_by' => $request->user()->getKey(), 'reverse_on' => $reverseOn,
            'currency' => $currency === $base ? null : $currency, 'fx_rate' => $currency === $base ? '1' : $rate, 'reference' => $reference,
            ...$edit,
        ]);

        return $id;
    }

    /**
     * For the audit record of a journal: the open items its lines on accounts receivable or payable made (140), each with
     * the name it is for; nothing when it made none.
     *
     * @return array{open_items?: list<array<string, mixed>>}
     */
    private function openItemsMade(JournalEntry $entry): array
    {
        $items = DB::table('journal_open_items as i')->join('contacts as c', 'c.id', '=', 'i.contact_id')
            ->where(['i.company_id' => $this->current->id(), 'i.journal_entry_id' => $entry->getKey()])->orderBy('i.created_at')->orderBy('i.id')
            ->get(['c.name', 'i.side', 'i.direction', 'i.currency', 'i.amount', 'i.due_date']);

        return $items->isEmpty() ? [] : ['open_items' => $items->map(fn ($i) => ['name' => $i->name, 'side' => $i->side, 'direction' => $i->direction,
            'currency' => trim((string) $i->currency), 'amount' => (string) $i->amount, 'due_date' => $i->due_date])->all()];
    }

    /** Post the reversal a journal was set up with, dated $on, and record it. */
    public function autoReverse(JournalEntry $entry, string $on, string $userId): JournalEntry
    {
        $reversal = $this->guarded(fn () => $this->posting->reverse($entry->getKey(), new DateTimeImmutable($on), $userId));
        $this->audit->record($this->current->id(), 'journal_reversed', 'journal_entry', $entry->getKey(), ['status' => 'posted'],
            ['status' => 'reversed', 'reversal' => $reversal->number, 'date' => $on], 'Set to reverse when it was entered', userId: $userId);

        return $reversal;
    }

    /**
     * Reverse a manual journal on a day on or after it, saying why. Entries made by documents are reversed through them.
     *
     * 150: a journal ticked in a completed bank reconciliation or matched to a statement line, or a reversal dated in
     * an account's reconciled days, is confirmed first with `acknowledge` (409 NeedsConfirmation until then, nothing
     * written); the tick and the match are then released, on record. Closed books are not asked about here: the
     * reversal is a new entry on the day chosen, and a day in closed books is refused as for any new entry, while a
     * journal of a closed period is reversed on an open day by whoever writes journals, as before.
     */
    public function reverse(Request $request, JournalEntry $entry): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'after_or_equal:' . substr((string) $entry->entry_date, 0, 10), 'before_or_equal:' . $this->current->today()],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ], ['date.after_or_equal' => 'A reversal is dated on or after the entry (' . substr((string) $entry->entry_date, 0, 10) . ').']);
        $acknowledge = $this->acknowledged($request);
        // 168: an entry on or before the conversion date of locked opening balances is never reversed, whatever made it.
        OpeningLock::assertAfter($this->current->id(), substr((string) $entry->entry_date, 0, 10),
            'Journal ' . EntryNumbers::labelOf($this->current->id(), $entry->getKey(), $entry->number));
        if ($entry->source_type !== 'manual') {
            throw ValidationException::withMessages(['date' => ["This entry was made by a {$this->sourceLabel($entry->source_type)}: correct it there (void, reverse or credit it), so the document and the books agree."]]);
        }
        if ($entry->status !== 'posted') {
            throw ValidationException::withMessages(['date' => ['Journal ' . EntryNumbers::labelOf($this->current->id(), $entry->getKey(), $entry->number)
                . ($entry->status === Standing::REPLACED ? ' was edited since: reverse the journal as it stands now.' : ' is already reversed.')]]);
        }
        // The refusals a reversal meets anyway, before the person is asked to confirm anything: a day in closed books, an
        // open item of the journal that is applied (140).
        $label = EntryNumbers::labelOf($this->current->id(), $entry->getKey(), $entry->number);
        $closedUntil = $this->current->get()->books_closed_until?->format('Y-m-d');
        if ($closedUntil !== null && $data['date'] <= $closedUntil) {
            throw PeriodLocked::until($closedUntil, $data['date']);
        }
        JournalItems::assertNotApplied($this->current->id(), (string) $entry->getKey(), $label);
        $ack = app(EditGuard::class)->confirm([$entry], $this->current->membership(), $acknowledge, $request->user()->getKey(), $data['reason'],
            ['reversed_on' => $data['date']], "reverse journal {$label}", [Acknowledged::CLOSED_PERIOD]);
        $reversal = $this->guarded(fn () => $this->posting->reverse($entry->getKey(), new DateTimeImmutable($data['date']), $request->user()->getKey(), false, $ack));
        $this->audit->record($this->current->id(), 'journal_reversed', 'journal_entry', $entry->getKey(), ['status' => 'posted'],
            ['status' => 'reversed', 'reversal' => $reversal->number, 'date' => $data['date'], ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
            $data['reason'], userId: $request->user()->getKey());

        return response()->json($this->present($reversal), 201);
    }

    /** @return array<string, mixed> */
    public function present(JournalEntry $entry): array
    {
        $companyId = $this->current->id();
        $lines = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->leftJoin('dimensions as dl', 'dl.id', '=', 'l.location_id')->leftJoin('dimensions as dc', 'dc.id', '=', 'l.class_id')->leftJoin('dimensions as dp', 'dp.id', '=', 'l.project_id')
            ->leftJoin('tax_rates as r', 'r.id', '=', 'l.tax_rate_id')
            ->where(['l.company_id' => $companyId, 'l.journal_entry_id' => $entry->getKey()])->orderBy('l.line_no')
            ->get(['l.id', 'l.line_no', 'l.account_id', 'a.code', 'a.name as account', 'a.type', 'a.system_key', 'l.description', 'l.debit', 'l.credit', 'l.amount_txn', 'l.contact_id', 'c.name as contact',
                'l.location_id', 'dl.name as location', 'l.class_id', 'dc.name as class', 'l.project_id', 'dp.name as project', 'l.tax_rate_id', 'r.code as tax', 'r.name as tax_name', 'l.tax_line']);
        // 140: the open item of each line on accounts receivable or payable (a reversal's lines have none).
        $items = JournalItems::ofEntry($companyId, (string) $entry->getKey());
        // 141: what each open item is applied to, or what is applied to it.
        $applied = app(\App\Domain\Receivables\Applications::class)->ofEntry($companyId, (string) $entry->getKey());
        $item = fn (object $l): ?array => ! isset($items[$l->id]) ? null : [
            'applications' => $applied[$items[$l->id]->id] ?? [],
            'id' => $items[$l->id]->id, 'side' => $items[$l->id]->side, 'direction' => $items[$l->id]->direction, 'currency' => trim((string) $items[$l->id]->currency),
            'amount' => (string) $items[$l->id]->amount, 'amount_open' => (string) $items[$l->id]->amount_open,
            'due_date' => $items[$l->id]->due_date === null ? null : substr((string) $items[$l->id]->due_date, 0, 10), 'status' => $items[$l->id]->status,
            'closed_on' => $items[$l->id]->closed_on === null ? null : substr((string) $items[$l->id]->closed_on, 0, 10),
        ];
        $postedBy = DB::table('users')->where('id', $entry->posted_by)->value('name');
        // What reversed it, when someone did. The entry that cancels an edited one is not a reversal anyone asked for (142).
        $reversedBy = DB::table('journal_entries')->where(['company_id' => $companyId, 'source_type' => 'reversal', 'source_id' => $entry->getKey()])
            ->where('status', '<>', Standing::REPLACED)->first(['id', 'number', 'entry_date']);
        // An earlier version of an edited entry, or the entry that cancels one: the entry that stands in its place today.
        $standing = $entry->status === Standing::REPLACED ? Standing::of($companyId, (string) $entry->getKey()) : null;
        $standing = $standing !== null && $standing['id'] !== (string) $entry->getKey() ? $standing : null;
        $reverses = $entry->source_type === 'reversal' && $entry->source_id
            ? DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $entry->source_id])->first(['id', 'number', 'entry_date']) : null;
        $document = DB::table('documents')->where(['company_id' => $companyId, 'journal_entry_id' => $entry->getKey()])->first(['id', 'type', 'number']);
        $payment = $document === null ? DB::table('payments')->where(['company_id' => $companyId, 'journal_entry_id' => $entry->getKey()])->first(['id', 'direction', 'kind']) : null;
        // An edited journal: the entry that replaced this one, or the version this one is.
        $replacedBy = DB::table('journal_versions as v')->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'v.company_id')->on('e.id', '=', 'v.replaced_by'))
            ->where(['v.company_id' => $companyId, 'v.journal_entry_id' => $entry->getKey()])->first(['e.id', 'e.number', 'v.version']);
        $chain = DB::table('journal_versions')->where('company_id', $companyId)
            ->where(fn ($q) => $q->where('replaced_by', $entry->getKey())->orWhere('journal_entry_id', $entry->getKey()))->value('chain_id');
        $versions = $chain === null ? 0 : (int) DB::table('journal_versions')->where(['company_id' => $companyId, 'chain_id' => $chain])->max('version') + 1;
        $editor = app(EditPostedJournal::class);
        $membership = $this->current->membership();
        $blocked = $editor->blockedReason($entry);
        $base = $this->current->get()->base_currency;
        // 168: dated on or before the conversion date of locked opening balances: neither edited nor reversed.
        $lockedUntil = OpeningLock::until($companyId);
        $beforeLock = $lockedUntil !== null && substr((string) $entry->entry_date, 0, 10) <= $lockedUntil;
        // The journal numbers people see, for this entry and the ones it links to (the entry's own number is internal).
        $numbers = EntryNumbers::for($companyId, [$entry->getKey(), $reversedBy?->id, $reverses?->id, $replacedBy?->id, $standing['id'] ?? null]);
        $shown = fn (?object $e) => $e === null ? null : ($numbers[$e->id]['display_number'] ?? null);

        return [
            'id' => $entry->getKey(), 'number' => (int) $entry->number, 'display_number' => $numbers[$entry->getKey()]['display_number'] ?? null,
            'reference' => $entry->reference, 'date' => substr((string) $entry->entry_date, 0, 10), 'memo' => $entry->memo,
            'source_type' => $entry->source_type, 'source_label' => $this->sourceLabel($entry->source_type), 'source' => $numbers[$entry->getKey()]['source'] ?? null,
            'status' => $entry->status,
            'currency' => $entry->currency, 'base_currency' => $base, 'fx_rate' => (string) $entry->fx_rate, 'posted_by' => $postedBy, 'posted_at' => $entry->posted_at,
            'lines' => $lines->map(fn ($l) => [
                'line_no' => (int) $l->line_no, 'account_id' => $l->account_id, 'code' => $l->code, 'account' => $l->account, 'type' => $l->type,
                'description' => $l->description, 'debit' => (string) $l->debit, 'credit' => (string) $l->credit, 'amount_txn' => (string) $l->amount_txn,
                'contact_id' => $l->contact_id, 'contact' => $l->contact, 'location_id' => $l->location_id, 'location' => $l->location,
                'class_id' => $l->class_id, 'class' => $l->class, 'project_id' => $l->project_id, 'project' => $l->project,
                // 159: the line's tax code; tax_line marks the line that is that tax (left out when the journal is edited:
                // it is worked out again from the line before it).
                'tax_rate_id' => $l->tax_rate_id, 'tax' => $l->tax, 'tax_name' => $l->tax_name, 'tax_line' => (bool) $l->tax_line,
                'control' => JournalItems::CONTROL[$l->system_key] ?? null, 'open_item' => $item($l),
            ])->values(),
            'total' => (string) $lines->reduce(fn ($t, $l) => $t->plus((string) $l->debit), \Brick\Math\BigDecimal::zero())->toScale(2),
            'document' => $document ? ['id' => $document->id, 'type' => $document->type, 'number' => $document->number] : null,
            'payment' => $payment ? ['id' => $payment->id, 'direction' => $payment->direction, 'kind' => $payment->kind] : null,
            'reversed_by' => $reversedBy ? ['id' => $reversedBy->id, 'number' => (int) $reversedBy->number, 'display_number' => $shown($reversedBy), 'date' => $reversedBy->entry_date] : null,
            'reverses' => $reverses ? ['id' => $reverses->id, 'number' => (int) $reverses->number, 'display_number' => $shown($reverses), 'date' => $reverses->entry_date] : null,
            'replaced_by' => $replacedBy ? ['id' => $replacedBy->id, 'number' => (int) $replacedBy->number, 'display_number' => $shown($replacedBy), 'version' => (int) $replacedBy->version] : null,
            'versions' => $versions,
            'standing' => $standing === null ? null : ['id' => $standing['id'], 'number' => $standing['number'], 'display_number' => $numbers[$standing['id']]['display_number'] ?? null],
            'edit_blocked' => $entry->source_type === 'manual' && $entry->status === 'posted' ? $blocked : null,
            // 168: the conversion date when the opening balances are locked and this entry is dated on or before it.
            'opening_locked' => $beforeLock ? $lockedUntil : null,
            // 150: what an edit or a reversal of a manual journal asks the person to confirm first (reconciled, matched to a
            // bank statement line; closed books for an edit). Not refusals: can.edit and can.reverse are not changed by them.
            'edit_warnings' => $entry->source_type === 'manual' && $entry->status === 'posted' ? $this->editWarnings((string) $entry->getKey()) : [],
            'can' => [
                'reverse' => $entry->source_type === 'manual' && $entry->status === 'posted' && ! $beforeLock && (bool) $membership?->can('journals.create'),
                'edit' => $blocked === null && (bool) $membership?->can('journals.create'),
                // 141: its open items are applied and un-applied by whoever records that side's payments.
                'apply' => ['receivable' => (bool) $membership?->can('payments.receive'), 'payable' => (bool) $membership?->can('payments.pay')],
            ],
        ];
    }

    private function sourceLabel(string $type): string
    {
        return JournalSources::label($type);
    }

    /** A rule the database checks (a closed period, a reconciled account, an account kept by documents) as a 422. */
    public function guarded(callable $post): JournalEntry
    {
        try {
            return $post();
        } catch (QueryException $e) {
            if (JournalReferences::isTaken($e)) {
                // The database names the entry by its internal number: leave that out. (No query here: the statement failed.)
                $message = preg_match('/Journal no\. (.+?) is already used/s', $e->getMessage(), $m)
                    ? "Journal no. {$m[1]} is already used: give the journal another number." : 'That journal number is already used.';
                throw ValidationException::withMessages(['reference' => [$message]]);
            }
            if ($e->getCode() === '23514') {
                $message = preg_match('/ERROR:\s+(.+?)(?:\s+CONTEXT:|\s+\(Connection:|\s+\(SQL:|$)/s', $e->getMessage(), $m) ? trim($m[1]) : 'The books refused this entry.';
                throw ValidationException::withMessages(['lines' => [$message]]);
            }
            throw $e;
        }
    }
}
