<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\BankLearning;
use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\BankRules;
use App\Domain\Banking\Models\BankTransaction;
use App\Domain\Banking\StatementFormats;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\EntryReference;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 5, statements: import a bank, wallet or cash statement and review each line. A line is matched to the entry
 * already in the books (a payment, a transfer, an expense), categorised (a new entry against the account it belongs to,
 * such as bank charges or interest), or excluded with a reason. Every step can be undone; undoing a categorised line reverses
 * the entry it made, and a reconciled one asks to confirm first. The statement file itself is never stored.
 */
final class StatementController extends Controller
{
    use Concerns\ConfirmsEdits;

    /** Days either side of the bank's date an entry can be and still be suggested as the match. */
    public const MATCH_WINDOW_DAYS = 7;

    /** Accounts a statement line is never categorised to: these have their own documents (invoices, bills, payments, stock). */
    private const NOT_FOR_CATEGORISING = ['receivable', 'payable', 'inventory', 'opening_balance', 'retained_earnings'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly AuditLogger $audit,
        private readonly PostingService $posting,
        private readonly StatementFormats $formats,
        private readonly ExchangeRates $rates,
        private readonly BankRules $rules,
        private readonly EditGuard $guard,
        private readonly BankLearning $learning,
    ) {
    }

    /** The account's statement lines, newest first; lines still to review carry up to three suggested matches. */
    public function index(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate(['status' => ['nullable', Rule::in([...BankTransaction::STATUSES, 'all'])]]);
        $status = $q['status'] ?? 'imported';

        $lines = BankTransaction::query()->where('account_id', $bankAccount->getKey())
            ->when($status !== 'all', fn ($b) => $b->where('status', $status))
            ->orderByDesc('posted_on')->orderBy('created_at')->orderBy('id')->limit(500)->get();
        $counts = BankTransaction::query()->where('account_id', $bankAccount->getKey())->groupBy('status')
            ->select('status')->selectRaw('count(*) AS n')->pluck('n', 'status');

        $explained = $this->entriesFor($lines->pluck('journal_line_id')->filter()->values()->all());
        $suggestions = $this->suggestions($bankAccount, $lines->where('status', 'imported'));
        $rules = $this->rules->active();   // 076: the bank rule that fits each line to review
        $fits = $lines->where('status', 'imported')->mapWithKeys(fn (BankTransaction $t) => [$t->getKey() => $this->rules->fit($t, $rules)]);
        // The assistant: for a line no rule fits, the account lines like it went to before (Domain/Assist/BankLearning).
        $learned = AssistantSetting::offered($this->current->membership(), $this->current->get())
            ? $this->learning->for($lines->where('status', 'imported')->filter(fn (BankTransaction $t) => $fits[$t->getKey()] === null)) : [];

        return response()->json([
            'account' => ['id' => $bankAccount->getKey(), 'code' => $bankAccount->code, 'name' => $bankAccount->name, 'currency' => $this->currencyOf($bankAccount),
                'kind' => $bankAccount->system_key === 'undeposited_funds' ? 'undeposited_funds' : $bankAccount->subtype],
            'status' => $status,
            'counts' => collect(BankTransaction::STATUSES)->mapWithKeys(fn ($s) => [$s => (int) ($counts[$s] ?? 0)]),
            'data' => $lines->map(fn (BankTransaction $t) => [
                ...$this->present($t),
                'entry' => $t->journal_line_id ? ($explained[$t->journal_line_id] ?? null) : null,
                'suggestions' => $suggestions[$t->getKey()] ?? [],
                'rule' => ($r = $fits[$t->getKey()] ?? null) !== null ? BankRules::present($r) : null,
                'learned' => $learned[$t->getKey()] ?? null,
            ])->values(),
            'can' => ['review' => (bool) $this->current->membership()?->can('banking.review')],
        ]);
    }

    /**
     * Import a statement exported as CSV, OFX or QFX, MT940 or camt.053 (the form is told by the text). Lines already imported
     * (the same statement twice, overlapping months) are skipped.
     */
    public function import(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate([
            'csv' => ['required', 'string', 'max:2000000'],
            'file_name' => ['nullable', 'string', 'max:200'],
        ]);
        if ($bankAccount->system_key === 'undeposited_funds' || ! in_array($bankAccount->subtype, BankAccountController::KINDS, true) || ! $bankAccount->is_active) {
            throw ValidationException::withMessages(['csv' => ["{$bankAccount->name} has no statement of its own: import into the active bank, wallet or cash account the money is in."]]);
        }

        $parsed = $this->formats->parse($data['csv'], $this->current->today(), \App\Support\DateFormat::of($this->current->get()) === 'MM/DD/YYYY');   // CSV, OFX/QFX, MT940 or camt.053
        $lines = collect($parsed['lines']);
        $known = BankTransaction::query()->where('account_id', $bankAccount->getKey())
            ->whereIn('external_id', $lines->pluck('external_id')->all())->pluck('external_id')->flip();
        $new = $lines->reject(fn (array $l) => isset($known[$l['external_id']]));

        $userId = $request->user()->getKey();
        DB::transaction(function () use ($new, $bankAccount, $userId) {
            foreach ($new as $line) {
                BankTransaction::query()->create([
                    'account_id' => $bankAccount->getKey(), 'posted_on' => $line['posted_on'], 'description' => $line['description'],
                    'amount' => $line['amount'], 'balance_after' => $line['balance_after'], 'source' => 'statement',
                    'external_id' => $line['external_id'], 'reference' => $line['reference'], 'imported_by' => $userId,
                ]);
            }
        });

        $summary = [
            'file_name' => $data['file_name'] ?? null, 'format' => $parsed['format'], 'imported' => $new->count(), 'skipped' => $lines->count() - $new->count(),
            'from' => $lines->min('posted_on'), 'to' => $lines->max('posted_on'), 'columns' => $parsed['columns'],
        ];
        $this->audit->record($this->current->id(), 'statement_imported', 'bank_account', $bankAccount->getKey(), null,
            array_diff_key($summary, ['columns' => true]), userId: $userId);

        return response()->json($summary, 201);
    }

    /** Explain the line with an entry already in the books: on this account, for the same amount, not explaining another line. */
    public function match(Request $request, BankTransaction $statementLine): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate(['journal_line_id' => ['required', 'uuid']]);
        $this->assertToReview($statementLine);
        $account = Account::query()->findOrFail($statementLine->account_id);

        $line = $this->openLines($account)->where('l.id', $data['journal_line_id'])->first();
        if ($line === null) {
            throw ValidationException::withMessages(['journal_line_id' => ["Choose a posted entry on {$account->name} that no other statement line is matched to."]]);
        }
        $amount = $this->amountOn($account, $line);
        if ($amount !== $this->decimal($statementLine->amount)) {
            throw ValidationException::withMessages(['journal_line_id' => ["Journal " . \App\Domain\Ledger\EntryNumbers::label($line->ref_number, $line->entry) . " is for {$amount}; the bank line is for {$this->decimal($statementLine->amount)}."]]);
        }

        $this->explain($statementLine, 'matched', $line->id);
        $this->audit->record($this->current->id(), 'statement_line_matched', 'bank_transaction', $statementLine->getKey(), null,
            ['journal_entry' => $line->entry, 'amount' => $amount, 'bank_date' => $statementLine->posted_on, 'entry_date' => $line->entry_date],
            userId: $request->user()->getKey());

        return $this->show($statementLine);
    }

    /** Explain the line with a new entry: the bank account against the account the money belongs to (bank charges, interest ...). */
    public function categorise(Request $request, BankTransaction $statementLine): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate([
            'account_id' => ['required', 'uuid'],
            'contact_id' => ['nullable', 'uuid'],
            'memo' => ['nullable', 'string', 'max:255'],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],   // a foreign-currency account's line: base per unit; else the day's rate
            'class_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'class')->where('is_active', true)],   // The class on the line categorised
        ], ['class_id.exists' => 'Choose an active class of this company.']);
        $this->assertToReview($statementLine);
        $target = Account::query()->where('is_active', true)->find($data['account_id'])
            ?? throw ValidationException::withMessages(['account_id' => ['Choose another active account of this company.']]);
        $contact = isset($data['contact_id']) ? Contact::query()->find($data['contact_id']) : null;
        if (isset($data['contact_id']) && $contact === null) {
            throw ValidationException::withMessages(['contact_id' => ['Choose a customer or supplier of this company.']]);
        }
        $this->categoriseLine($statementLine, $target, $contact, $data['memo'] ?? null, $data['fx_rate'] ?? null, $request->user()->getKey(), null, $data['class_id'] ?? null);

        return $this->show($statementLine);
    }

    /**
     * 076: every line to review on the account that a bank rule fits is categorised by it, each through the same entry as
     * categorising it by hand. A line the rule cannot categorise (no rate for its currency, an account no longer usable)
     * stays to review, with the reason.
     */
    public function applyRules(Request $request, Account $bankAccount): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $rules = $this->rules->active();
        $lines = BankTransaction::query()->where(['account_id' => $bankAccount->getKey(), 'status' => 'imported'])->orderBy('posted_on')->orderBy('id')->limit(500)->get();
        $done = 0;
        $skipped = [];
        foreach ($lines as $line) {
            $r = $this->rules->fit($line, $rules);
            if ($r === null) {
                continue;
            }
            $target = Account::query()->where('is_active', true)->find($r->target_account_id);
            $contact = $r->contact_id ? Contact::query()->find($r->contact_id) : null;
            try {
                if ($target === null) {
                    throw ValidationException::withMessages(['account_id' => ["{$r->target_name} is no longer an active account."]]);
                }
                $this->categoriseLine($line, $target, $contact, $r->memo, null, $request->user()->getKey(), (string) $r->name, $r->class_id);
                $done++;
            } catch (ValidationException $e) {
                $skipped[] = ['line_id' => $line->getKey(), 'rule' => $r->name, 'reason' => collect($e->errors())->flatten()->first()];
            } catch (\App\Domain\Ledger\Exceptions\LedgerException $e) {
                $skipped[] = ['line_id' => $line->getKey(), 'rule' => $r->name, 'reason' => $e->getMessage()];   // a closed period, say
            }
        }

        return response()->json(['categorised' => $done, 'skipped' => $skipped]);
    }

    /** One line categorised: a new entry, Dr or Cr the bank, the other side to the account given (027). */
    private function categoriseLine(BankTransaction $statementLine, Account $target, ?Contact $contact, ?string $memoGiven, ?string $fxRate, string $userId, ?string $rule = null, ?string $classId = null): void
    {
        $this->categoriseParts($statementLine, [['account' => $target, 'contact' => $contact, 'memo' => $memoGiven, 'amount' => null, 'class_id' => $classId]], $fxRate, $userId, $rule);
    }

    /**
     * 077: a statement line split over several accounts: one entry, the whole line on the bank, each part on its own
     * account (with its own contact and memo); the parts add up exactly to the line. A part with no amount is the
     * whole line. In a foreign currency each part is converted at the line's rate, the last taking what rounding leaves.
     *
     * @param list<array{account: Account, contact: ?Contact, memo: ?string, amount: ?string}> $parts
     */
    private function categoriseParts(BankTransaction $statementLine, array $parts, ?string $fxRate, string $userId, ?string $rule = null): void
    {
        $company = $this->current->get();
        $bank = Account::query()->findOrFail($statementLine->account_id);
        $currency = $this->currencyOf($bank);
        foreach ($parts as $n => $part) {
            $target = $part['account'];
            $field = count($parts) === 1 ? 'account_id' : "parts.{$n}.account_id";
            if ($target->getKey() === $bank->getKey()) {
                throw ValidationException::withMessages([$field => ['Choose another active account of this company.']]);
            }
            // A bank, cash or wallet account without a currency of its own is in the base currency; other accounts take any.
            $targetCurrency = in_array($target->subtype, ['bank', 'cash', 'mobile_money'], true) ? $this->currencyOf($target) : $target->currency;
            if ($targetCurrency !== null && $targetCurrency !== $currency) {
                throw ValidationException::withMessages([$field => ["{$target->name} is kept in {$targetCurrency}: a {$currency} line goes to an account in {$currency} or with no currency of its own."]]);
            }
            if (in_array($target->subtype, self::NOT_FOR_CATEGORISING, true)) {
                throw ValidationException::withMessages([$field => ["{$target->name} is kept by its own documents: record a payment, bill or stock entry and match the line to it instead."]]);
            }
        }

        // A foreign-currency account's line is in its currency, entered at the day's rate (or the one given).
        $base = $company->base_currency;
        $rate = $currency === $base ? '1' : $this->rates->forDocument($company, $currency, substr((string) $statementLine->posted_on, 0, 10), $fxRate);
        $amount = Money::of($this->decimal($statementLine->amount), $currency);
        $in = ! $amount->isNegative();
        $txn = $in ? $amount : $amount->negated();
        $size = $currency === $base ? $txn : $txn->convertTo($base, $rate)->roundToCurrency();
        $given = array_reduce($parts, fn (Money $sum, array $p) => $sum->plus(Money::of($p['amount'] ?? $txn->amount, $currency)), Money::zero($currency));
        if (! $given->minus($txn)->isZero()) {
            throw ValidationException::withMessages(['parts' => ["The parts add up to {$given->toDecimalString()}; the line is {$txn->toDecimalString()}."]]);
        }

        $memoOf = fn (array $p) => $p['memo'] ?? $statementLine->description;
        $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($statementLine->posted_on), $base, $currency,
            $rate, mb_substr(count($parts) === 1 ? $memoOf($parts[0]) : $statementLine->description, 0, 255), 'bank_transaction', $statementLine->getKey());
        $single = count($parts) === 1 ? $parts[0]['contact']?->getKey() : null;
        $draft->add($in ? JournalLineDraft::debit($bank->getKey(), $size, $txn, $statementLine->description, $single)
            : JournalLineDraft::credit($bank->getKey(), $size, $txn, $statementLine->description, $single));
        $left = $size;
        $audit = [];
        foreach (array_values($parts) as $n => $p) {
            $partTxn = Money::of($p['amount'] ?? $txn->amount, $currency);
            $partBase = $n === count($parts) - 1 ? $left : ($currency === $base ? $partTxn : $partTxn->convertTo($base, $rate)->roundToCurrency());
            $left = $left->minus($partBase);
            $contact = $p['contact']?->getKey();
            // The class on the categorised side (the bank side has none, as on a document's control line).
            $dims = empty($p['class_id']) ? [] : ['class_id' => (string) $p['class_id']];
            $draft->add($in ? JournalLineDraft::credit($p['account']->getKey(), $partBase, $partTxn, $memoOf($p), $contact, $dims)
                : JournalLineDraft::debit($p['account']->getKey(), $partBase, $partTxn, $memoOf($p), $contact, $dims));
            $audit[] = ['account' => "{$p['account']->code} {$p['account']->name}", 'amount' => $partTxn->toDecimalString()];
        }

        DB::transaction(function () use ($draft, $userId, $statementLine, $bank, $amount, $size, $rule, $audit) {
            $entry = $this->posting->post($draft, $userId);
            $bankLine = DB::table('journal_lines')->where(['company_id' => $entry->company_id, 'journal_entry_id' => $entry->getKey(), 'account_id' => $bank->getKey()])->value('id');
            $this->explain($statementLine, 'categorised', $bankLine);
            $this->audit->record($this->current->id(), 'statement_line_categorised', 'bank_transaction', $statementLine->getKey(), null,
                [...(count($audit) === 1 ? ['account' => $audit[0]['account']] : ['parts' => $audit]), 'amount' => $amount->toDecimalString(), 'currency' => $amount->currency,
                    'base' => $size->toDecimalString(), 'journal_entry' => $entry->number, ...($rule !== null ? ['rule' => $rule] : [])], userId: $userId);
        });
    }

    /** 077: a statement line split over several accounts in one entry; the parts add up to the line. */
    public function split(Request $request, BankTransaction $statementLine): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate([
            'parts' => ['required', 'array', 'min:2', 'max:20'],
            'parts.*.account_id' => ['required', 'uuid'],
            'parts.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            'parts.*.contact_id' => ['nullable', 'uuid'],
            'parts.*.memo' => ['nullable', 'string', 'max:255'],
            'parts.*.class_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'class')->where('is_active', true)],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
        ], ['parts.*.class_id.exists' => 'Choose an active class of this company.']);
        $this->assertToReview($statementLine);
        $parts = [];
        foreach ($data['parts'] as $n => $p) {
            // Loaded through the company-scoped models (CLAUDE.md rule 4).
            $account = Account::query()->where('is_active', true)->find($p['account_id'])
                ?? throw ValidationException::withMessages(["parts.{$n}.account_id" => ['Choose an active account of this company.']]);
            $contact = isset($p['contact_id']) ? (Contact::query()->find($p['contact_id'])
                ?? throw ValidationException::withMessages(["parts.{$n}.contact_id" => ['Choose a customer or supplier of this company.']])) : null;
            $parts[] = ['account' => $account, 'contact' => $contact, 'memo' => $p['memo'] ?? null, 'amount' => (string) $p['amount'], 'class_id' => $p['class_id'] ?? null];
        }
        $this->categoriseParts($statementLine, $parts, $data['fx_rate'] ?? null, $request->user()->getKey());

        return $this->show($statementLine);
    }

    /** Leave the line out of the books, saying why: a duplicate, a line of another account, a hold the bank released. */
    public function exclude(Request $request, BankTransaction $statementLine): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:300']]);
        $this->assertToReview($statementLine);

        $statementLine->status = 'excluded';
        $statementLine->note = $data['reason'];
        $statementLine->save();
        $this->audit->record($this->current->id(), 'statement_line_excluded', 'bank_transaction', $statementLine->getKey(), null,
            ['amount' => $this->decimal($statementLine->amount)], $data['reason'], userId: $request->user()->getKey());

        return $this->show($statementLine);
    }

    /**
     * Back to review. A matched or excluded line just goes back; a categorised line's entry is reversed on its own date.
     * A reconciled line goes back too when the entry is its own (it was categorised from this line): that entry is
     * reversed and the reconciliation keeps a record of the change (150). A reconciled line matched to a transaction
     * entered elsewhere stays: that transaction is the thing to change (its edit or void asks to confirm), or the
     * reconciliation is undone.
     *
     * What the reversal touches is confirmed first (EditGuard): the reconciliation, closed books (owner or admin;
     * reopened for the undo and closed again). Without `acknowledge` naming each kind the answer is 409 and nothing changes.
     */
    public function undo(Request $request, BankTransaction $statementLine): JsonResponse
    {
        $this->authorizeCompany('banking.review');
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:300']]);
        $acknowledge = $this->acknowledged($request);
        if (! in_array($statementLine->status, ['matched', 'categorised', 'excluded', 'reconciled'], true)) {
            throw ValidationException::withMessages(['status' => ['This line is still to review.']]);
        }
        $companyId = $this->current->id();
        $entryId = $statementLine->journal_line_id === null ? null
            : DB::table('journal_lines')->where(['company_id' => $companyId, 'id' => $statementLine->journal_line_id])->value('journal_entry_id');
        $entry = $entryId === null ? null : JournalEntry::query()->with('lines')->find($entryId);
        // The entry this line made, when it was categorised (or categorised, then reconciled).
        $own = $entry !== null && $entry->status === 'posted' && $entry->source_type === 'bank_transaction'
            && (string) $entry->source_id === (string) $statementLine->getKey();
        if ($statementLine->status === 'reconciled' && ! $own) {
            throw ValidationException::withMessages(['status' => ['This line is reconciled and matched to a transaction entered elsewhere: '
                . 'edit or void that transaction (you are asked to confirm), or undo the reconciliation.']]);
        }
        $reverse = $statementLine->status === 'reconciled' || ($statementLine->status === 'categorised' && $entry?->status === 'posted');

        $userId = $request->user()->getKey();
        $before = ['status' => $statementLine->status, 'note' => $statementLine->note];
        $postedOn = new DateTimeImmutable($statementLine->posted_on);
        $ack = null;
        $closedUntil = null;
        if ($reverse) {
            // A categorised line's own match is what the undo takes back, so it is not asked about; a reconciled line's is.
            $warnings = $this->guard->warnings([$entry], ['reversed_on' => $postedOn->format('Y-m-d')],
                $statementLine->status === 'categorised' ? [Acknowledged::MATCHED] : []);
            $closed = $this->current->get()->books_closed_until?->format('Y-m-d');
            if ($closed !== null && $postedOn->format('Y-m-d') <= $closed) {
                $closedUntil = $closed;
                $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closed]]);
            }
            $ack = $this->guard->decide($warnings, $this->current->membership(), $acknowledge, $userId, $data['reason'] ?? null,
                'undo this statement line');
        }

        DB::transaction(function () use ($statementLine, $entryId, $userId, $before, $data, $reverse, $ack, $postedOn, $closedUntil, $companyId) {
            if ($closedUntil !== null) {
                $this->audit->record($companyId, 'period_reopened', 'company', $companyId, ['books_closed_until' => $closedUntil],
                    ['books_closed_until' => null], 'To undo a statement line: ' . ($data['reason'] ?? 'no reason given'), $userId);
                DB::table('companies')->where('id', $companyId)->update(['books_closed_until' => null]);
            }
            if ($statementLine->status !== 'reconciled') {
                $statementLine->status = 'imported';
                $statementLine->journal_line_id = null;
                $statementLine->note = null;
                $statementLine->save();
            }
            // A reconciled line is released by the reversal itself, under the acknowledgement (150 allows nothing else).
            $reversal = $reverse ? $this->posting->reverse($entryId, $postedOn, $userId, false, $ack) : null;
            if ($closedUntil !== null) {
                DB::table('companies')->where('id', $companyId)->update(['books_closed_until' => $closedUntil]);
                $this->audit->record($companyId, 'period_relocked', 'company', $companyId, ['books_closed_until' => null],
                    ['books_closed_until' => $closedUntil], 'After undoing a statement line', $userId);
            }
            $this->audit->record($companyId, 'statement_line_reopened', 'bank_transaction', $statementLine->getKey(), $before,
                ['status' => 'imported', 'reversal' => $reversal?->number, ...($ack !== null && $ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                $data['reason'] ?? null, userId: $userId);
        });

        return $this->show($statementLine);
    }

    private function show(BankTransaction $line): JsonResponse
    {
        $line->refresh();

        return response()->json([...$this->present($line), 'entry' => $line->journal_line_id ? ($this->entriesFor([$line->journal_line_id])[$line->journal_line_id] ?? null) : null]);
    }

    private function assertToReview(BankTransaction $line): void
    {
        if ($line->status !== 'imported') {
            throw ValidationException::withMessages(['status' => ["This line is already {$line->status}: undo that first."]]);
        }
    }

    private function explain(BankTransaction $line, string $status, string $journalLineId): void
    {
        $line->status = $status;
        $line->journal_line_id = $journalLineId;
        try {
            DB::transaction(fn () => $line->save());
        } catch (QueryException $e) {
            // Another statement line took this entry a moment ago (bank_transactions_one_line_each, 027).
            if ($e->getCode() === '23505') {
                throw ValidationException::withMessages(['journal_line_id' => ['Another statement line was matched to this entry a moment ago.']]);
            }
            throw $e;
        }
    }

    /**
     * Posted entries on the account that no statement line explains yet; reversed entries and reversals are left out,
     * because together they never moved money.
     */
    private function openLines(Account $account): \Illuminate\Database\Query\Builder
    {
        $companyId = $this->current->id();

        return EntryReference::add(DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->where(['l.company_id' => $companyId, 'l.account_id' => $account->getKey(), 'e.status' => 'posted'])
            ->where('e.source_type', '<>', 'reversal')
            ->whereNotExists(fn ($q) => $q->from('bank_transactions as bt')->whereColumn('bt.company_id', 'l.company_id')->whereColumn('bt.journal_line_id', 'l.id'))
            ->select(['l.id', 'l.entry_date', 'l.debit', 'l.credit', 'l.amount_txn', 'l.description', 'e.number as entry', 'e.memo', 'e.source_type', 'c.name as contact']));
    }

    /**
     * Up to three entries per line to review: same account, same amount, within a week of the bank's date; an entry whose
     * memo carries the bank's reference first, then the closest date.
     *
     * @param Collection<int, BankTransaction> $lines
     * @return array<string, list<array<string, mixed>>>
     */
    private function suggestions(Account $account, Collection $lines): array
    {
        if ($lines->isEmpty()) {
            return [];
        }
        $window = self::MATCH_WINDOW_DAYS;
        $from = (new DateTimeImmutable((string) $lines->min('posted_on')))->modify("-{$window} days")->format('Y-m-d');
        $to = (new DateTimeImmutable((string) $lines->max('posted_on')))->modify("+{$window} days")->format('Y-m-d');
        $open = $this->openLines($account)->whereBetween('l.entry_date', [$from, $to])->orderBy('l.entry_date')->limit(5000)->get()
            ->groupBy(fn ($l) => $this->amountOn($account, $l));

        $out = [];
        foreach ($lines as $t) {
            $bankDate = new DateTimeImmutable($t->posted_on);
            $out[$t->getKey()] = collect($open[$this->decimal($t->amount)] ?? [])
                ->map(fn ($l) => [$l, (int) abs((int) $bankDate->diff(new DateTimeImmutable($l->entry_date))->format('%r%a'))])
                ->filter(fn ($p) => $p[1] <= $window)
                ->sortBy(fn ($p) => [($t->reference && str_contains(($p[0]->memo ?? '') . ' ' . ($p[0]->description ?? ''), $t->reference)) ? 0 : 1, $p[1]])
                ->take(3)
                ->map(fn ($p) => ['journal_line_id' => $p[0]->id, 'entry' => $p[0]->entry, 'date' => $p[0]->entry_date, 'memo' => $p[0]->memo,
                    'description' => $p[0]->description, 'contact' => $p[0]->contact, 'source_type' => $p[0]->source_type,
                    'type' => $p[0]->ref_type, 'number' => $p[0]->ref_number, 'days_apart' => $p[1]])
                ->values()->all();
        }

        return $out;
    }

    /** @param list<string> $ids @return array<string, array<string, mixed>> the entry each journal line belongs to */
    private function entriesFor(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $rows = EntryReference::add(DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where('l.company_id', $this->current->id())->whereIn('l.id', $ids)
            ->select(['l.id', 'e.id as entry_id', 'e.number', 'e.entry_date', 'e.memo', 'e.source_type', 'e.status']))->get();
        // What the entry opens (`source`): the record that made it, looked up once for the page, within the company.
        $numbers = EntryNumbers::for($this->current->id(), $rows->pluck('entry_id'));

        return $rows->mapWithKeys(fn ($r) => [$r->id => ['id' => $r->entry_id, 'entry_id' => $r->entry_id, 'number' => $r->number, 'date' => $r->entry_date, 'memo' => $r->memo,
                'source' => EntryNumbers::sourceOf($numbers, (string) $r->entry_id),
                'source_type' => $r->source_type, 'status' => $r->status, 'type' => $r->ref_type, 'reference' => $r->ref_number]])->all();
    }

    /** The journal line's amount in the account's own currency, signed like the statement (+ in, - out). */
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
        return (string) \Brick\Math\BigDecimal::of($value)->toScale(2);
    }

    /** @return array<string, mixed> */
    private function present(BankTransaction $t): array
    {
        return [
            'id' => $t->getKey(), 'account_id' => $t->account_id, 'date' => $t->posted_on, 'description' => $t->description,
            'reference' => $t->reference, 'amount' => $this->decimal($t->amount), 'balance_after' => $t->balance_after === null ? null : $this->decimal($t->balance_after),
            'status' => $t->status, 'note' => $t->note, 'source' => $t->source,
        ];
    }
}
