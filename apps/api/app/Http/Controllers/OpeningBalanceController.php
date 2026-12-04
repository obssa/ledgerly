<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Ledger\Rounding;
use App\Domain\Sales\Actions\EnterOpeningDocument;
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
 * If the lines do not balance, the difference goes to Opening balance equity and is flagged, so the books balance
 * and someone looks at it before the first period is closed. Entering them again reverses the previous opening entry
 * and posts the new one; nothing is overwritten.
 *
 * Receivables, payables and stock are not entered here as one figure: they come from the open invoices, bills and
 * stock counts behind them, so the control account always equals its detail.
 *
 * A bank, cash or wallet account kept in another currency is entered with its balance in that currency
 * (foreign_debit or foreign_credit) and the rate on the conversion date (fx_rate; the company's own rate for that
 * day, or the week before, when none is given). Its value in the company's currency is that amount at the rate (IAS
 * 21: a monetary item at the closing rate); the line keeps the foreign amount, so the account's balance in its own
 * currency starts from it, as a transfer into it would.
 */
final class OpeningBalanceController extends Controller
{
    /** Control accounts whose balance must come from their detail records. */
    public const FROM_DETAIL = ['accounts_receivable', 'accounts_payable', 'inventory'];

    public const DIFFERENCE = 'Opening balance difference: check it before closing the first period';

    public function __construct(private readonly AuditLogger $audit)
    {
    }

    public function show(CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('accounting.view');

        return response()->json($this->present($current->get()->conversion_date?->format('Y-m-d'), $current->get()->base_currency));
    }

    public function update(Request $request, CurrentCompany $current, PostingService $posting, ExchangeRates $rates): JsonResponse
    {
        $this->authorizeCompany('accounting.opening');
        $company = $current->get();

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
        DB::transaction(function () use ($company, $date, $lines, $base, $posting, $userId) {
            $previous = $this->openingEntry();
            if ($previous !== null) {
                $posting->reverse($previous->getKey(), new DateTimeImmutable($date), $userId);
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
            $entry = $posting->post($draft, $userId);

            $this->audit->record($company->getKey(), $previous === null ? 'opening_balances_entered' : 'opening_balances_replaced', 'journal_entry', $entry->getKey(),
                $previous === null ? null : ['journal_entry' => $previous->number],
                ['journal_entry' => $entry->number, 'as_at' => $date, 'lines' => count($lines), 'difference' => $difference->toDecimalString()],
                userId: $userId);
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

    private function openingEntry(): ?JournalEntry
    {
        return JournalEntry::query()->where(['source_type' => 'opening', 'status' => 'posted'])->orderByDesc('number')->first();
    }

    /** @return array<string, mixed> */
    private function present(?string $date, string $base): array
    {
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
            if ($line->account_id === $equity && $line->description === self::DIFFERENCE) {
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
            // The company's rate for each currency an account is kept in, on the conversion date or the week before
            // (null when there is none: the rate is then entered with the balance).
            'rates' => (object) $rates,
            // Open invoices and bills brought in at conversion (057), oldest first; voided ones are left out.
            'documents' => Document::query()->where('opening', true)->where('status', '<>', 'void')->with('contact:id,name')
                ->orderBy('type')->orderBy('issue_date')->orderBy('id')->limit(500)
                ->get(['id', 'type', 'number', 'reference', 'contact_id', 'issue_date', 'due_date', 'currency', 'total', 'amount_due', 'status'])
                ->map(fn (Document $d) => [...$d->only(['id', 'type', 'number', 'reference', 'issue_date', 'due_date', 'currency', 'total', 'amount_due', 'status']),
                    'contact' => $d->contact?->only(['id', 'name'])])->values(),
            // Whether the signed-in member may enter them; the API checks again on save.
            'can' => ['enter' => (bool) app(CurrentCompany::class)->membership()?->can('accounting.opening')],
        ];
    }
}
