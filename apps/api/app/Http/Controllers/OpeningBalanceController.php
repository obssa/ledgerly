<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\JournalReferences;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\OpeningLock;
use App\Domain\Ledger\Exceptions\OpeningLocked;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Ledger\Rounding;
use App\Domain\Receivables\JournalItems;
use App\Domain\Reports\ReportService;
use App\Domain\Sales\Actions\EnterOpeningDocument;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Tenancy\Support\CurrentCompany;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 1, opening balances: the trial balance on the conversion date (the last bank statement date before the
 * company switched to Evenbooks), posted as one journal entry through the PostingService.
 *
 * If the lines do not balance, the difference goes to Opening balance equity, so the books balance. The open invoices,
 * bills, credits and opening stock entered at conversion post their own side against Opening balance equity, so the page
 * counts them with the lines (detail_balances) and shows only what neither explains (unexplained), for someone to look at
 * before the first period is closed. Entering them again replaces the opening entry in place
 * (142): the one before is kept, cancelled on its own date, and the new one stands under its number; nothing is
 * overwritten and nothing shows as a reversal.
 *
 * Receivables, payables and stock are not entered here as one figure: they come from the open invoices, bills and
 * stock counts behind them, so the control account always equals its detail. A customer's credit or an advance paid to a
 * supplier that stood on the conversion date is entered per name too (credit()), as an open item not applied.
 *
 * A bank, cash or wallet account kept in another currency is entered with its balance in that currency
 * (foreign_debit or foreign_credit) and the rate on the conversion date (fx_rate; the company's own rate for that
 * day, or the week before, when none is given). Its value in the company's currency is that amount at the rate (IAS
 * 21: a monetary item at the closing rate); the line keeps the foreign amount, so the account's balance in its own
 * currency starts from it, as a transfer into it would.
 *
 * Finished, an owner or admin locks them for good (lock(), 168): from then on nothing dated on or before the conversion
 * date is posted, changed or voided, and nothing on this page is entered again. A mistake found later is corrected
 * with an entry dated after it. Opening balance equity may be moved to another equity account as they are locked, so
 * it reads zero, as the books started from the old ones should.
 */
final class OpeningBalanceController extends Controller
{
    use Concerns\ConfirmsEdits;

    /** Control accounts whose balance must come from their detail records. */
    public const FROM_DETAIL = ['accounts_receivable', 'accounts_payable', 'inventory'];

    /** The balancing line on Opening balance equity; the open items entered at conversion are set against it. */
    public const DIFFERENCE = 'Balancing line: open invoices, bills and stock entered at conversion are set against it';

    /** The balancing line's wording on entries posted before the open items were counted with it. */
    public const DIFFERENCE_BEFORE = 'Opening balance difference: check it before closing the first period';

    public function __construct(private readonly AuditLogger $audit)
    {
    }

    public function show(CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('accounting.view');

        return response()->json($this->present($current->get()->conversion_date?->format('Y-m-d'), $current->get()->base_currency));
    }

    public function update(Request $request, CurrentCompany $current, PostingService $posting, ExchangeRates $rates, EditGuard $guard): JsonResponse
    {
        $this->authorizeCompany('accounting.opening');
        $company = $current->get();
        OpeningLock::assertOpen($company->getKey(), 'Correct a balance with a journal dated after :date.');
        $acknowledge = $this->acknowledged($request);

        $data = $request->validate([
            'lines' => ['required', 'array', 'min:1', 'max:2000'],
            'lines.*.account_id' => ['required', 'uuid', 'distinct'],
            'lines.*.debit' => ['nullable', 'decimal:0,2', 'min:0', 'max:999999999999999999'],
            'lines.*.credit' => ['nullable', 'decimal:0,2', 'min:0', 'max:999999999999999999'],
            // An account kept in another currency: its balance in that currency, and the rate (base units for one).
            'lines.*.foreign_debit' => ['nullable', 'decimal:0,2', 'min:0', 'max:999999999999999999'],
            'lines.*.foreign_credit' => ['nullable', 'decimal:0,2', 'min:0', 'max:999999999999999999'],
            'lines.*.fx_rate' => ['nullable', 'decimal:0,6', 'gt:0', 'max:999999999'],
        ], ['lines.*.account_id.distinct' => 'Each account appears once.']);

        $date = $company->conversion_date?->format('Y-m-d');
        if ($date === null) {
            throw ValidationException::withMessages(['conversion_date' => ['Set the conversion date under Settings, Accounting first: opening balances are as at that date.']]);
        }

        // Loaded through the company-scoped model: an id from another company is simply not found.
        $accounts = Account::query()->whereIn('id', array_column($data['lines'], 'account_id'))->get()->keyBy('id');
        $base = $company->base_currency;
        $lines = [];
        $errors = [];
        foreach ($data['lines'] as $i => $line) {
            $account = $accounts[$line['account_id']] ?? null;
            $debit = Money::of($line['debit'] ?? '0', $base);
            $credit = Money::of($line['credit'] ?? '0', $base);
            if ($account === null) {
                $errors["lines.{$i}.account_id"] = ['Not an account of this company.'];
            } elseif (! $account->is_active) {
                $errors["lines.{$i}.account_id"] = ["{$account->code} {$account->name} is not active."];
            } elseif (in_array($account->system_key, self::FROM_DETAIL, true)) {
                $errors["lines.{$i}.account_id"] = ["{$account->name} comes from the open invoices, bills or stock behind it, not one figure."];
            } elseif ($account->currency !== null && $account->currency !== $base) {
                $foreign = $this->foreignLine($line, $account, $i, $company->getKey(), $base, $date, $rates);
                if (is_array($foreign)) {
                    $errors += $foreign;
                } elseif ($foreign !== null) {
                    $lines[] = $foreign;
                }
            } elseif (isset($line['foreign_debit']) || isset($line['foreign_credit']) || isset($line['fx_rate'])) {
                $errors["lines.{$i}.foreign_debit"] = ["{$account->name} is kept in {$base}: enter its debit or credit, without a foreign amount or rate."];
            } elseif (! $debit->isZero() && ! $credit->isZero()) {
                $errors["lines.{$i}.debit"] = ['A line is a debit or a credit, not both.'];
            } elseif (! $debit->isZero() || ! $credit->isZero()) {
                $lines[] = $debit->isZero() ? JournalLineDraft::credit($account->getKey(), $credit) : JournalLineDraft::debit($account->getKey(), $debit);
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
        if ($lines === []) {
            throw ValidationException::withMessages(['lines' => ['Enter at least one balance.']]);
        }

        $userId = $request->user()->getKey();
        // Entered again (150): what replacing the opening entry touches is confirmed first. Its bank lines may be
        // reconciled or matched to a statement, and the conversion date may be inside closed books (owner or admin;
        // the books are opened for the change and closed again). The accounts are those of both entries.
        $previous = $this->openingEntry();
        $closedUntil = $company->books_closed_until?->format('Y-m-d');
        $reopen = $previous !== null && $closedUntil !== null && min(substr((string) $previous->entry_date, 0, 10), $date) <= $closedUntil;
        $ack = null;
        if ($previous !== null) {
            $previous->loadMissing('lines');
            $warnings = $guard->warnings([$previous], ['date' => $date, 'account_ids' => [
                ...array_map(fn (JournalLineDraft $l) => $l->accountId, $lines), Account::system('opening_balance_equity')->getKey()]]);
            if ($reopen) {
                $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
            }
            $ack = $guard->decide($warnings, $current->membership(), $acknowledge, $userId, 'Opening balances entered again', 'enter the opening balances again');
        }

        DB::transaction(function () use ($company, $date, $lines, $base, $posting, $userId, $ack, $reopen, $closedUntil) {
            $previous = $this->openingEntry();
            if ($reopen) {
                $this->audit->record($company->getKey(), 'period_reopened', 'company', $company->getKey(), ['books_closed_until' => $closedUntil],
                    ['books_closed_until' => null], 'To enter the opening balances again', $userId);
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => null]);
            }

            $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1', 'Opening balances', 'opening');
            foreach ($lines as $line) {
                $draft->add($line);
            }
            $difference = $draft->totalDebit()->minus($draft->totalCredit());
            if (! $difference->isZero()) {
                $equity = Account::system('opening_balance_equity')->getKey();
                $draft->add($difference->isNegative()
                    ? JournalLineDraft::debit($equity, $difference->negated(), null, self::DIFFERENCE)
                    : JournalLineDraft::credit($equity, $difference, null, self::DIFFERENCE));
            }
            // Entered again: the opening entry before is cancelled on its own date (not the conversion date as it is now,
            // should that have moved), and this one stands in its place.
            $replacement = $previous === null ? null : $posting->replace((string) $previous->getKey(), $draft, $userId, $ack);
            $entry = $replacement?->entry ?? $posting->post($draft, $userId);
            if ($reopen) {
                DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => $closedUntil]);
                $this->audit->record($company->getKey(), 'period_relocked', 'company', $company->getKey(), ['books_closed_until' => null],
                    ['books_closed_until' => $closedUntil], 'After entering the opening balances again', $userId);
            }

            $this->audit->record($company->getKey(), $previous === null ? 'opening_balances_entered' : 'opening_balances_replaced', 'journal_entry', $entry->getKey(),
                $previous === null ? null : ['journal_entry' => $previous->number],
                ['journal_entry' => $entry->number, 'as_at' => $date, 'lines' => count($lines), 'difference' => $difference->toDecimalString(), ...($replacement?->ids() ?? []),
                    ...($ack !== null && $ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                userId: $userId);
        });

        return response()->json($this->present($date, $base));
    }

    /**
     * Finished: the opening balances are locked for good (168), by an owner or admin who has ticked that everything from
     * the old books is in. With move_equity_to, Opening balance equity as it stands on the conversion date is first
     * brought to zero against that equity account, in one entry dated the conversion date (books closed through that day
     * are opened for it and closed again, as entering the balances again does). Then the lock is set, in the same
     * transaction; the audit record keeps what was brought in and the entry's number.
     */
    public function lock(Request $request, CurrentCompany $current, PostingService $posting): JsonResponse
    {
        $this->authorizeCompany('company.lock_opening');
        $data = $request->validate([
            'confirm' => ['required', 'accepted'],
            'move_equity_to' => ['nullable', 'uuid'],
        ], ['confirm.required' => 'Tick that everything from the old books is in and checked.',
            'confirm.accepted' => 'Tick that everything from the old books is in and checked.']);
        $company = $current->get();
        $base = $company->base_currency;
        $date = $company->conversion_date?->format('Y-m-d');
        if ($date === null) {
            throw ValidationException::withMessages(['conversion_date' => ['Set the conversion date under Settings, Accounting first: the opening balances are locked as at that date.']]);
        }
        OpeningLock::assertOpen($company->getKey(), 'They stay as they are: record a correction dated after :date.');
        $target = null;
        if (! empty($data['move_equity_to'])) {
            // Loaded through the company-scoped model: an account of another company is simply not found.
            $target = $this->equityAccounts($base)->firstWhere('id', $data['move_equity_to'])
                ?? throw ValidationException::withMessages(['move_equity_to' => ["Choose an active equity account of this company kept in {$base}, other than Opening balance equity."]]);
        }
        $userId = (string) $request->user()->getKey();

        DB::transaction(function () use ($company, $base, $date, $target, $posting, $userId) {
            $row = DB::table('companies')->where('id', $company->getKey())->lockForUpdate()->first(['opening_locked_at', 'books_closed_until']);
            if ($row->opening_locked_at !== null) {
                throw OpeningLocked::finished($date, 'They stay as they are: record a correction dated after :date.');
            }
            $left = $this->equityLeft($date, $base);
            $entry = null;
            if ($target !== null && ! $left->isZero()) {
                $closedUntil = $row->books_closed_until === null ? null : substr((string) $row->books_closed_until, 0, 10);
                $reopen = $closedUntil !== null && $date <= $closedUntil;
                if ($reopen) {
                    $this->audit->record($company->getKey(), 'period_reopened', 'company', $company->getKey(), ['books_closed_until' => $closedUntil],
                        ['books_closed_until' => null], 'To move Opening balance equity as the opening balances are locked', $userId);
                    DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => null]);
                }
                $equity = Account::system('opening_balance_equity')->getKey();
                $memo = "Opening balance equity moved to {$target->code} {$target->name} as the opening balances were locked";
                $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1', mb_substr($memo, 0, 255), 'opening_equity', $company->getKey());
                // A credit balance (what the company started with) is debited off it; a debit balance credited off.
                $draft->add($left->isNegative() ? JournalLineDraft::credit($equity, $left->negated()) : JournalLineDraft::debit($equity, $left));
                $draft->add($left->isNegative() ? JournalLineDraft::debit($target->getKey(), $left->negated()) : JournalLineDraft::credit($target->getKey(), $left));
                $entry = $posting->post($draft, $userId);
                if ($reopen) {
                    DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => $closedUntil]);
                    $this->audit->record($company->getKey(), 'period_relocked', 'company', $company->getKey(), ['books_closed_until' => null],
                        ['books_closed_until' => $closedUntil], 'After moving Opening balance equity', $userId);
                }
            }
            DB::table('companies')->where('id', $company->getKey())->update(['opening_locked_at' => now(), 'opening_locked_by' => $userId]);
            $this->audit->record($company->getKey(), 'opening_balances_locked', 'company', $company->getKey(), null, [
                'as_at' => $date, 'summary' => $this->summary($date, $base),
                'equity_left' => $left->toDecimalString(),
                'moved_to' => $entry === null ? null : "{$target->code} {$target->name}",
                'journal_entry' => $entry?->number,
            ], 'Opening balances finished and locked', $userId);
        });

        return response()->json($this->present($date, $base));
    }

    /** An invoice a customer still owed on the conversion date, from the old books (057). */
    public function invoice(Request $request, EnterOpeningDocument $enter): JsonResponse
    {
        return $this->openDocument($request, $enter, 'invoice');
    }

    /** A bill the company still owed a supplier on the conversion date, from the old books (057). */
    public function bill(Request $request, EnterOpeningDocument $enter): JsonResponse
    {
        return $this->openDocument($request, $enter, 'bill');
    }

    private function openDocument(Request $request, EnterOpeningDocument $enter, string $type): JsonResponse
    {
        $this->authorizeCompany('accounting.opening');
        OpeningLock::assertOpen(app(CurrentCompany::class)->id(), $type === 'bill'
            ? 'A bill missed then is entered as a new bill dated after :date.' : 'An invoice missed then is entered as a new invoice dated after :date.');
        $data = $request->validate([
            // The company's own customer or supplier: the exists rule reads through row-level security.
            'contact_id' => ['required', 'uuid', Rule::exists('contacts', 'id')->where($type === 'bill' ? 'is_vendor' : 'is_customer', true)],
            'number' => [$type === 'invoice' ? 'required' : 'nullable', 'string', 'max:40'],
            'reference' => [$type === 'bill' ? 'required' : 'prohibited', 'string', 'max:60'],   // the supplier's invoice number
            'issue_date' => ['required', 'date_format:Y-m-d'],
            'due_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:issue_date'],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],   // what was still owed
        ]);
        $document = $enter->handle($type, $data, $request->user()->getKey());

        return response()->json(['id' => $document->getKey(), 'type' => $document->type, 'number' => $document->number, 'reference' => $document->reference,
            'total' => $document->total, 'amount_due' => $document->amount_due, 'journal_entry_id' => $document->journal_entry_id], 201);
    }

    /**
     * A customer's credit, or an advance paid to a supplier, standing on the conversion date (140): what a customer had
     * paid or been credited beyond their invoices, or what a supplier held of the company's money, in the old books. It
     * posts on the conversion date as a manual journal does (ManualJournal, the posting service): a customer's credit Dr
     * opening balance equity, Cr accounts receivable; a supplier's advance Dr accounts payable, Cr opening balance equity.
     * The line on the control account is that name's open item, a credit not applied, used against an invoice or a bill
     * like any other. A mistake is corrected on the journal itself (edited or reversed), which closes the item.
     */
    public function credit(Request $request, CurrentCompany $current, PostingService $posting): JsonResponse
    {
        $this->authorizeCompany('accounting.opening');
        OpeningLock::assertOpen($current->id(), 'A credit missed then is entered as a journal on the customer or supplier, dated after :date.');
        $data = $request->validate([
            'side' => ['required', Rule::in(['receivable', 'payable'])],
            'contact_id' => ['required', 'uuid'],
            'currency' => ['nullable', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0', 'max:1000000'],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'memo' => ['nullable', 'string', 'min:3', 'max:500'],
        ], ['contact_id.required' => 'Choose the customer or supplier the credit belongs to.', 'amount.gt' => 'The credit is above zero.']);
        $company = $current->get();
        $date = $company->conversion_date?->format('Y-m-d');
        if ($date === null) {
            throw ValidationException::withMessages(['conversion_date' => ['Set the conversion date under Settings, Accounting first: opening credits are as at that date.']]);
        }
        $side = (string) $data['side'];
        $word = JournalItems::WORDS[$side];
        // Loaded through the company-scoped model: a name of another company is simply not found.
        $contact = Contact::query()->find($data['contact_id']);
        if ($contact === null || ! $contact->is_active) {
            throw ValidationException::withMessages(['contact_id' => ["Choose an active {$word} of this company."]]);
        }
        if (! ($side === 'receivable' ? $contact->is_customer : $contact->is_vendor)) {
            throw ValidationException::withMessages(['contact_id' => ["{$contact->name} is not a {$word}."]]);
        }
        [$currency, $rate] = ManualJournal::rate($company, $date, $data['currency'] ?? null, isset($data['fx_rate']) ? (string) $data['fx_rate'] : null);
        $amount = Money::of((string) $data['amount'], $currency)->toDecimalString();
        $control = Account::system($side === 'receivable' ? 'accounts_receivable' : 'accounts_payable')->getKey();
        $equity = Account::system('opening_balance_equity')->getKey();
        $memo = isset($data['memo']) && trim((string) $data['memo']) !== '' ? trim((string) $data['memo'])
            : ($side === 'receivable' ? "Opening credit of {$contact->name}" : "Opening advance paid to {$contact->name}");
        $description = 'Brought in from the old books at conversion';
        // The control line lowers what is owed: a credit on the receivable, a debit on the payable.
        $draft = ManualJournal::draft($company, $date, $memo, [
            ['account_id' => $control, ($side === 'receivable' ? 'credit' : 'debit') => $amount, 'contact_id' => $contact->getKey(), 'description' => $description],
            ['account_id' => $equity, ($side === 'receivable' ? 'debit' : 'credit') => $amount, 'description' => $description],
        ], null, 'manual', $currency, $rate);
        $userId = $request->user()->getKey();
        $entry = app(JournalController::class)->guarded(fn () => JournalReferences::postWithNext($company->getKey(), function (string $next) use ($posting, $draft, $userId, $company, $side, $contact, $currency, $amount, $date) {
            $entry = $posting->post($draft->withReference($next), $userId);
            $this->audit->record($company->getKey(), 'opening_credit_entered', 'journal_entry', $entry->getKey(), null,
                ['side' => $side, 'contact' => $contact->name, 'contact_id' => $contact->getKey(), 'currency' => $currency, 'amount' => $amount,
                    'journal_entry' => $next, 'as_at' => $date], userId: $userId);

            return $entry;
        }));
        $item = DB::table('journal_open_items')->where(['company_id' => $company->getKey(), 'journal_entry_id' => $entry->getKey()])->first(['id', 'direction', 'amount', 'amount_open']);

        return response()->json(['journal_entry_id' => $entry->getKey(), 'number' => $entry->reference, 'side' => $side,
            'contact' => ['id' => $contact->getKey(), 'name' => $contact->name], 'currency' => $currency, 'amount' => $amount,
            'item' => $item === null ? null : ['id' => $item->id, 'direction' => $item->direction, 'amount' => (string) $item->amount, 'amount_open' => (string) $item->amount_open]], 201);
    }

    /**
     * Opening credits standing: the open items that journals dated on the conversion date made against opening balance
     * equity, lowering what a customer owes or what a supplier is owed (credit()), oldest first.
     *
     * @return list<array<string, mixed>>
     */
    private function credits(?string $date): array
    {
        $companyId = app(CurrentCompany::class)->id();
        $equity = Account::query()->where('system_key', 'opening_balance_equity')->value('id');
        if ($date === null || $equity === null) {
            return [];
        }
        $rows = DB::table('journal_open_items as i')
            ->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'i.company_id')->on('c.id', '=', 'i.contact_id'))
            ->where(['i.company_id' => $companyId, 'i.direction' => 'credit', 'i.status' => 'open'])->whereDate('i.item_date', $date)
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('journal_lines as l')->whereColumn('l.company_id', 'i.company_id')
                ->whereColumn('l.journal_entry_id', 'i.journal_entry_id')->where('l.account_id', $equity))
            ->orderBy('i.side')->orderBy('i.created_at')->orderBy('i.id')->limit(500)
            ->get(['i.id', 'i.journal_entry_id', 'i.side', 'i.contact_id', 'c.name', 'i.currency', 'i.amount', 'i.amount_open']);
        $numbers = EntryNumbers::for($companyId, $rows->pluck('journal_entry_id')->all());

        return $rows->map(fn ($r) => ['id' => $r->id, 'journal_entry_id' => $r->journal_entry_id, 'number' => $numbers[(string) $r->journal_entry_id]['display_number'] ?? null,
            'side' => $r->side, 'contact' => ['id' => $r->contact_id, 'name' => $r->name], 'currency' => trim((string) $r->currency),
            'amount' => (string) $r->amount, 'amount_open' => (string) $r->amount_open])->values()->all();
    }

    /**
     * The line of an account kept in another currency: its balance in that currency at the rate given, or else at the
     * company's rate for the conversion date. Null when the line is empty; the errors, by field, when it is wrong.
     *
     * @param array<string, mixed> $line
     * @return JournalLineDraft|array<string, list<string>>|null
     */
    private function foreignLine(array $line, Account $account, int $i, string $companyId, string $base, string $date, ExchangeRates $rates): JournalLineDraft|array|null
    {
        $currency = (string) $account->currency;
        $debit = Money::of($line['foreign_debit'] ?? '0', $currency);
        $credit = Money::of($line['foreign_credit'] ?? '0', $currency);
        if (! Money::of($line['debit'] ?? '0', $base)->isZero() || ! Money::of($line['credit'] ?? '0', $base)->isZero()) {
            return ["lines.{$i}.debit" => ["{$account->name} is kept in {$currency}: enter its balance in {$currency} and the rate; its value in {$base} follows from them."]];
        }
        if (! $debit->isZero() && ! $credit->isZero()) {
            return ["lines.{$i}.foreign_debit" => ['A line is a debit or a credit, not both.']];
        }
        if ($debit->isZero() && $credit->isZero()) {
            return null;
        }
        $rate = isset($line['fx_rate']) && $line['fx_rate'] !== '' ? (string) $line['fx_rate'] : ($rates->on($companyId, $currency, $date)['rate'] ?? null);
        if ($rate === null) {
            return ["lines.{$i}.fx_rate" => ["There is no {$currency} rate for {$date} or the week before: enter the rate of the conversion date."]];
        }
        $amount = $debit->isZero() ? $credit : $debit;
        $inBase = $amount->convertTo($base, $rate);
        if ($inBase->isZero()) {
            return ["lines.{$i}.foreign_debit" => ["At {$rate} the balance is less than 0.01 {$base}."]];
        }

        return $debit->isZero()
            ? JournalLineDraft::credit($account->getKey(), $inBase, $amount)
            : JournalLineDraft::debit($account->getKey(), $inBase, $amount);
    }

    /**
     * The balance on the conversion date of each control account kept from its detail (FROM_DETAIL), as the trial
     * balance gives it: what the open invoices, bills, customer credits, supplier advances and opening stock come to,
     * with voided and replaced entries netted out. Accounts with no balance are left out.
     *
     * @return list<array{account_id: string, code: string, name: string, system_key: string, debit: string, credit: string}>
     */
    private function fromDetail(?string $date): array
    {
        if ($date === null) {
            return [];
        }
        $accounts = Account::query()->whereIn('system_key', self::FROM_DETAIL)->orderBy('code')->get(['id', 'code', 'name', 'system_key']);
        $balances = collect(app(ReportService::class)->trialBalance(app(CurrentCompany::class)->id(), $date))->keyBy('account_id');
        $out = [];
        foreach ($accounts as $account) {
            $row = $balances[(string) $account->getKey()] ?? null;
            if ($row === null || (BigDecimal::of((string) $row['debit'])->isZero() && BigDecimal::of((string) $row['credit'])->isZero())) {
                continue;
            }
            $out[] = ['account_id' => (string) $account->getKey(), 'code' => $account->code, 'name' => $account->name,
                'system_key' => (string) $account->system_key, 'debit' => $row['debit'], 'credit' => $row['credit']];
        }

        return $out;
    }

    /**
     * Opening balance equity as at the conversion date, as the trial balance gives it: credit less debit, so what the
     * company started with reads positive. Zero once it has been moved, or when there is nothing on it.
     */
    private function equityLeft(?string $date, string $base): Money
    {
        $equity = Account::query()->where('system_key', 'opening_balance_equity')->value('id');
        if ($date === null || $equity === null) {
            return Money::zero($base);
        }
        $row = collect(app(ReportService::class)->trialBalance(app(CurrentCompany::class)->id(), $date))->firstWhere('account_id', (string) $equity);

        return $row === null ? Money::zero($base) : Money::of((string) $row['credit'], $base)->minus(Money::of((string) $row['debit'], $base));
    }

    /**
     * The accounts Opening balance equity may be moved to as the opening balances are locked: active equity accounts
     * kept in the company's currency, other than Opening balance equity itself; Retained earnings first.
     *
     * @return \Illuminate\Support\Collection<int, Account>
     */
    private function equityAccounts(string $base): \Illuminate\Support\Collection
    {
        return Account::query()->where(['type' => 'equity', 'is_active' => true])
            ->where(fn ($q) => $q->whereNull('currency')->orWhere('currency', $base))
            ->where(fn ($q) => $q->whereNull('system_key')->orWhere('system_key', '<>', 'opening_balance_equity'))
            ->where(fn ($q) => $q->whereNull('subtype')->orWhere('subtype', '<>', 'opening_balance'))
            ->orderBy('code')->get(['id', 'code', 'name', 'system_key'])
            ->sortBy(fn (Account $a) => $a->system_key === 'retained_earnings' ? 0 : 1, SORT_REGULAR)->values();
    }

    /**
     * What was brought in from the old books, for the check before the lock and the audit record of it: the account
     * lines, the open invoices and bills (how many, and what is open by currency), the customers' credits and suppliers'
     * advances, the opening stock on or before the conversion date (products and value) and the fixed assets in use by
     * then (how many and their cost).
     *
     * @return array<string, mixed>
     */
    private function summary(?string $date, string $base): array
    {
        $companyId = app(CurrentCompany::class)->id();
        $entry = $this->openingEntry()?->load('lines');
        $equity = Account::query()->where('system_key', 'opening_balance_equity')->value('id');
        $lines = $entry === null ? 0 : $entry->lines->reject(fn ($l) => $l->account_id === $equity && in_array($l->description, [self::DIFFERENCE, self::DIFFERENCE_BEFORE], true))->count();
        $documents = ['invoice' => ['count' => 0, 'open' => []], 'bill' => ['count' => 0, 'open' => []]];
        $rows = DB::table('documents')->where(['company_id' => $companyId, 'opening' => true])->where('status', '<>', 'void')
            ->groupBy('type', 'currency')->orderBy('type')->orderBy('currency')
            ->selectRaw('type, currency, count(*) as n, coalesce(sum(amount_due), 0) as open')->get();
        foreach ($rows as $r) {
            if (! isset($documents[$r->type])) {
                continue;
            }
            $documents[$r->type]['count'] += (int) $r->n;
            $documents[$r->type]['open'][] = ['currency' => trim((string) $r->currency), 'amount' => (string) BigDecimal::of((string) $r->open)->toScale(2)];
        }
        $credits = ['count' => 0, 'open' => []];
        foreach ($this->credits($date) as $c) {
            $credits['count']++;
            $credits['open'][$c['currency']] = BigDecimal::of($credits['open'][$c['currency']] ?? '0')->plus($c['amount_open'])->toScale(2);
        }
        ksort($credits['open']);
        $credits['open'] = array_map(fn ($cur, $amount) => ['currency' => $cur, 'amount' => (string) $amount], array_keys($credits['open']), array_values($credits['open']));
        $stock = $date === null ? null : DB::table('stock_moves')->where(['company_id' => $companyId, 'kind' => 'opening'])->where('moved_on', '<=', $date)
            ->selectRaw('count(distinct item_id) as items, coalesce(sum(round(quantity * unit_cost, 2)), 0) as value')->first();
        $assets = $date === null ? null : DB::table('fixed_assets')->where(['company_id' => $companyId, 'status' => 'active'])->where('acquired_on', '<=', $date)
            ->selectRaw('count(*) as n, coalesce(sum(cost), 0) as cost')->first();
        $out = [
            'lines' => $lines,
            'invoices' => $documents['invoice'],
            'bills' => $documents['bill'],
            'credits' => $credits,
            'stock' => ['items' => (int) ($stock->items ?? 0), 'value' => (string) BigDecimal::of((string) ($stock->value ?? '0'))->toScale(2)],
            'fixed_assets' => ['count' => (int) ($assets->n ?? 0), 'cost' => (string) BigDecimal::of((string) ($assets->cost ?? '0'))->toScale(2)],
        ];
        // Nothing brought in: a new business, whose books start on the conversion date.
        $out['nothing'] = $lines === 0 && $out['invoices']['count'] === 0 && $out['bills']['count'] === 0 && $credits['count'] === 0
            && $out['stock']['items'] === 0 && $out['fixed_assets']['count'] === 0;

        return $out;
    }

    private function openingEntry(): ?JournalEntry
    {
        return JournalEntry::query()->where(['source_type' => 'opening', 'status' => 'posted'])->orderByDesc('number')->first();
    }

    /** @return array<string, mixed> */
    private function present(?string $date, string $base): array
    {
        $membership = app(CurrentCompany::class)->membership();
        $lock = DB::table('companies')->where('id', app(CurrentCompany::class)->id())->first(['opening_locked_at', 'opening_locked_by']);
        $locked = $lock?->opening_locked_at === null ? null : [
            'at' => (new DateTimeImmutable((string) $lock->opening_locked_at))->format(DATE_ATOM),
            'by' => ['id' => $lock->opening_locked_by, 'name' => DB::table('users')->where('id', $lock->opening_locked_by)->value('name')],
        ];
        $entry = $this->openingEntry()?->load('lines');
        $lines = [];
        $difference = Money::zero($base);
        $equity = Account::query()->where('system_key', 'opening_balance_equity')->value('id');
        // Accounts kept in another currency, active ones and those in the entry: each line of theirs shows its foreign
        // balance and the rate it was entered at; each currency the company's rate on the conversion date.
        $foreign = Account::query()->whereNotNull('currency')->where('currency', '<>', $base)
            ->where(fn ($q) => $q->where('is_active', true)->orWhereIn('id', $entry?->lines->pluck('account_id')->all() ?? []))
            ->pluck('currency', 'id');
        foreach ($entry?->lines ?? [] as $line) {
            if ($line->account_id === $equity && in_array($line->description, [self::DIFFERENCE, self::DIFFERENCE_BEFORE], true)) {
                $difference = Money::of($line->credit, $base)->minus(Money::of($line->debit, $base));
                continue;
            }
            $row = ['account_id' => $line->account_id, 'debit' => (string) $line->debit, 'credit' => (string) $line->credit];
            if (isset($foreign[$line->account_id])) {
                $txn = BigDecimal::of((string) $line->amount_txn);
                $inBase = BigDecimal::of((string) $line->debit)->plus((string) $line->credit);
                $row += ['currency' => $foreign[$line->account_id],
                    'foreign_debit' => $txn->isPositive() ? (string) $txn : '0.00', 'foreign_credit' => $txn->isNegative() ? (string) $txn->negated() : '0.00',
                    'fx_rate' => $txn->isZero() ? null : (string) $inBase->dividedBy($txn->abs(), 6, Rounding::halfUp())];
            }
            $lines[] = $row;
        }
        $detail = $this->fromDetail($date);
        // What neither the lines nor the open items explain: the lines' difference less what the detail sets against it.
        $unexplained = array_reduce($detail, fn (Money $sum, array $d) => $sum->plus(Money::of($d['debit'], $base))->minus(Money::of($d['credit'], $base)), $difference);
        $rates = [];
        if ($date !== null) {
            foreach ($foreign->unique()->sort()->values() as $currency) {
                $rates[$currency] = app(ExchangeRates::class)->on(app(CurrentCompany::class)->id(), $currency, $date);
            }
        }

        return [
            'conversion_date' => $date,
            'base_currency' => $base,
            'journal_entry' => $entry === null ? null : ['id' => $entry->getKey(), 'number' => $entry->number, 'entry_date' => $entry->entry_date->format('Y-m-d')],
            'lines' => $lines,
            // Debits minus credits of the lines entered; booked to Opening balance equity so the books still balance.
            'difference' => $difference->toDecimalString(),
            'from_detail' => self::FROM_DETAIL,
            // Receivables, payables and stock on the conversion date, from the open invoices, bills, credits and opening
            // stock behind them: the trial balance's own figures, so this page and the report always agree.
            'detail_balances' => $detail,
            // Zero when the lines and the open items together balance; otherwise what is still to be found.
            'unexplained' => $unexplained->toDecimalString(),
            // The company's rate for each currency an account is kept in, on the conversion date or the week before
            // (null when there is none: the rate is then entered with the balance).
            'rates' => (object) $rates,
            // Open invoices and bills brought in at conversion (057), oldest first; voided ones are left out.
            'documents' => Document::query()->where('opening', true)->where('status', '<>', 'void')->with('contact:id,name')
                ->orderBy('type')->orderBy('issue_date')->orderBy('id')->limit(500)
                ->get(['id', 'type', 'number', 'reference', 'contact_id', 'issue_date', 'due_date', 'currency', 'total', 'amount_due', 'status'])
                ->map(fn (Document $d) => [...$d->only(['id', 'type', 'number', 'reference', 'issue_date', 'due_date', 'currency', 'total', 'amount_due', 'status']),
                    'contact' => $d->contact?->only(['id', 'name'])])->values(),
            // Customers' credits and advances to suppliers brought in at conversion (140): open items, not documents.
            'credits' => $this->credits($date),
            // 168: when and by whom they were locked; null while they are open. Once locked nothing here changes.
            'locked' => $locked,
            // What was brought in, for the check before locking (and what the audit record of the lock keeps).
            'summary' => $this->summary($date, $base),
            // Opening balance equity on the conversion date; offered to be moved to zero as they are locked.
            'equity_left' => $this->equityLeft($date, $base)->toDecimalString(),
            // Where it may be moved: active equity accounts in the company's currency, Retained earnings first.
            'equity_accounts' => $locked !== null ? [] : $this->equityAccounts($base)->map(fn (Account $a) => [
                'id' => (string) $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'system_key' => $a->system_key])->values()->all(),
            // Whether the signed-in member may enter them, and lock them (owner or admin); the API checks again on save.
            'can' => ['enter' => $locked === null && (bool) $membership?->can('accounting.opening'),
                'lock' => $locked === null && $date !== null && (bool) $membership?->can('company.lock_opening'),
                // Whether this member's role enters or locks them at all, locked or not: Getting started lists the step for them.
                'take_part' => (bool) $membership?->can('accounting.opening') || (bool) $membership?->can('company.lock_opening')],
        ];
    }
}
