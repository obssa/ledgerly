<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\Models\BankDeposit;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\LineTax;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Ledger\Rounding;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Http\Controllers\BankAccountController;
use DateTimeImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Bank deposits (131): payments waiting in undeposited funds, and other money, taken to a bank, wallet or cash account in
 * one deposit, as on the bank's slip.
 *
 *   make:  the entry is posted (Dr the account, Dr cash back, Cr undeposited funds per payment, Cr each other line's
 *          account), then the deposit and its lines that name it.
 *   edit:  the deposit as it stood is kept; its entry is replaced in place (kept, and cancelled on its own date, neither
 *          shown as a reversal: 142), and the corrected deposit is the next version under the same number, with the reason.
 *   void:  its entry is reversed on its own date; its payments wait to be deposited again.
 *
 * In the currency of the account deposited into (170), at the rate given or the company's rate for the date; the
 * company's own currency at 1.
 *   - Into an account in another currency (USD): the payments waiting in USD, each at the value it was booked at in
 *     undeposited funds (taking money to the bank is no exchange: no gain or loss), and other money and cash back in USD
 *     at the deposit's rate, on accounts in USD or the company's currency, as a journal in USD takes them.
 *   - Into an account in the company's currency: its payments, and any waiting in another currency for what the bank
 *     gave for it ("banked", its booked value unless typed); the difference is an exchange gain or loss (fx_gain_loss).
 *
 * Other money may carry a VAT or turnover tax code (171), as a journal's line may (159), with the deposit's amounts before
 * tax or including it (amounts_are). The tax and the account it goes to are worked out by the code journals use (LineTax):
 * the line is kept before tax with its tax beside it, and the entry has the line and its tax line, both naming the rate,
 * so the VAT return counts the deposit. In another currency the tax is worked out in it and valued at the deposit's rate,
 * as a journal in that currency values its tax. A payment line never has a tax code: its tax was on its invoice.
 * Out of scope of tax (182), the third choice a document has (110): no line carries a tax code, whatever was sent, so
 * the entry names no rate and the VAT return never counts the deposit.
 * Closed books are reopened for an edit or a void by an admin only, and closed again; both
 * steps are audited. Every id from the request is loaded through a company-scoped model (CLAUDE.md rule 4).
 *
 * What an edit or a void touches that the person confirms first (150, EditGuard): the entry ticked in a completed bank
 * reconciliation, a statement line matched to it, a line dated inside its account's reconciled days, closed books.
 * Without `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed; with it the change
 * goes ahead on record: an edit carries the tick and the match to the corrected entry when the bank's side is what it was
 * (same account, same amount, still inside the statement), and releases them otherwise; a void releases them.
 */
final class BankDeposits
{
    /** Accounts another line may not take money from: those kept by their documents (032). Undeposited funds may. */
    private const KEPT_KEYS = ['accounts_receivable', 'accounts_payable', 'inventory', 'grni', 'retained_earnings'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly BankingPostingBuilder $builder,
        private readonly AuditLogger $audit,
        private readonly EditGuard $guard,
        private readonly ExchangeRates $rates,
    ) {
    }

    /**
     * Payments received into undeposited funds, in any currency, not on a standing deposit; with $except, that deposit's
     * own too (its edit may keep them). amount: what it put there, in its own currency (the amount less the fee the bank
     * kept); booked: what that is in the company's currency, as undeposited funds took it in the payment's own entry.
     *
     * @return Collection<int, object{id: string, date: string, contact_id: ?string, received_from: ?string, method: string, reference: ?string, currency: string, amount: string, booked: string}>
     */
    public function waiting(?string $except = null): Collection
    {
        $company = $this->current->get();
        $base = $company->base_currency;
        $undeposited = Account::system('undeposited_funds')->getKey();

        return DB::table('payments as p')
            ->leftJoin('contacts as c', 'c.id', '=', 'p.contact_id')
            ->where(['p.company_id' => $company->getKey(), 'p.direction' => 'in', 'p.status' => 'posted', 'p.account_id' => $undeposited])
            ->whereNotExists(fn ($q) => $q->from('bank_deposit_lines as l')->join('bank_deposits as d', 'd.id', '=', 'l.deposit_id')
                ->whereColumn('l.payment_id', 'p.id')->where('d.status', 'posted')
                ->when($except !== null, fn ($q) => $q->where('d.id', '<>', $except)))
            ->orderBy('p.payment_date')->orderBy('p.created_at')
            ->select(['p.id', 'p.payment_date as date', 'p.contact_id', 'c.name as received_from', 'p.method', 'p.payment_method_id', 'p.reference', 'p.currency', 'p.amount',
                'p.fee', 'p.fx_rate'])
            // What the payment's own entry put in undeposited funds, in the company's currency (a fixed expression).
            ->selectSub(fn ($q) => $q->from('journal_lines as jl')->whereColumn('jl.company_id', 'p.company_id')
                ->whereColumn('jl.journal_entry_id', 'p.journal_entry_id')->whereColumn('jl.account_id', 'p.account_id')
                ->selectRaw('sum(jl.debit - jl.credit)::numeric(20,2)::text'), 'booked')
            ->get()
            ->map(function ($p) use ($base) {
                // What it put in undeposited funds: the amount less the fee the bank kept.
                $amount = Money::of((string) $p->amount, $p->currency)->minus(Money::of((string) $p->fee, $p->currency));
                // A payment without its entry (none the application records) at its own rate.
                $booked = $p->booked !== null ? Money::of((string) $p->booked, $base)
                    : ($p->currency === $base ? $amount : self::atRate($amount, (string) $p->fx_rate, $base));

                return (object) ['id' => $p->id, 'date' => (string) $p->date, 'contact_id' => $p->contact_id, 'received_from' => $p->received_from,
                    'method' => $p->method, 'payment_method_id' => $p->payment_method_id, 'reference' => $p->reference, 'currency' => $p->currency,
                    'amount' => $amount->toDecimalString(), 'booked' => $booked->toDecimalString()];
            });
    }

    /** An amount at a rate, in the company's currency: rounded once, half up, to the cent (as the deposit's entry is). */
    private static function atRate(Money $amount, string $rate, string $base): Money
    {
        return Money::of($amount->amount->multipliedBy($rate)->toScale(2, Rounding::halfUp()), $base);
    }

    /** Why a deposit cannot be edited or voided now, in words for the screen; null when it can. */
    public function blockedReason(BankDeposit $deposit): ?string
    {
        return match ($deposit->status) {
            'posted' => null,
            'voided' => "Deposit {$deposit->number} is voided.",
            default => "This is an earlier version of deposit {$deposit->number}: open the deposit as it stands.",
        };
    }

    /**
     * What an edit or a void of the deposit would ask the person to confirm first, for its page (EditGuard::preview).
     *
     * @return list<array<string, mixed>>
     */
    public function editWarnings(BankDeposit $deposit, ?Membership $membership): array
    {
        $entry = $deposit->status !== 'posted' ? null : JournalEntry::query()->with('lines')->find($deposit->journal_entry_id);

        return $entry === null ? [] : EditGuard::reopening($this->guard->preview([$entry], $membership));
    }

    /**
     * Makes a deposit, or (with $replaces and $reason) edits one. $acknowledge: the kinds of warning the person confirmed (150).
     *
     * @param array{date: string, bank_account_id: string, fx_rate?: ?string, memo?: ?string, slip_number?: ?string, payments?: list<string>,
     *              banked?: array<string, ?string>, lines?: list<array<string, mixed>>, cash_back_account_id?: ?string, cash_back_amount?: ?string,
     *              cash_back_memo?: ?string, amounts_are?: ?string} $data  banked: what the bank gave, in the company's currency, for a payment
     *              in another currency on a deposit in the company's, by payment id (its booked value when left out); amounts_are:
     *              exclusive (other money typed before tax, the default), inclusive (typed with its tax) or out_of_scope (no tax
     *              on any line, whatever was sent: 182)
     */
    public function save(array $data, string $userId, ?Membership $membership, ?BankDeposit $replaces = null, ?string $reason = null, array $acknowledge = []): BankDeposit
    {
        $company = $this->current->get();
        $base = $company->base_currency;
        if ($replaces !== null && ($blocked = $this->blockedReason($replaces)) !== null) {
            throw new LedgerException($blocked);
        }

        $bank = Account::query()->where('is_active', true)->whereIn('subtype', BankAccountController::KINDS)->find($data['bank_account_id']);
        if ($bank === null || $bank->system_key === 'undeposited_funds') {
            throw ValidationException::withMessages(['bank_account_id' => ['Choose an active bank, wallet or cash account of this company.']]);
        }
        // 170: the deposit is in its account's currency, at the rate given or the company's rate for the date.
        $currency = $bank->currency ?? $base;
        $rate = $currency === $base ? '1' : $this->rates->forDocument($company, $currency, $data['date'], $data['fx_rate'] ?? null);

        $mode = in_array($data['amounts_are'] ?? null, ['inclusive', 'out_of_scope'], true) ? $data['amounts_are'] : 'exclusive';
        $inclusive = $mode === 'inclusive';
        // 182: out of scope of tax, no rate and no tax on any line, whatever was sent (as a document's lines are, 110).
        $other = $mode !== 'out_of_scope' ? ($data['lines'] ?? [])
            : array_map(fn ($l) => is_array($l) ? [...$l, 'tax_rate_id' => null] : $l, $data['lines'] ?? []);
        $lines = [...$this->paymentLines($data['payments'] ?? [], $data['banked'] ?? [], $replaces, $currency),
            ...$this->otherLines($other, $bank, $currency, $data['date'], $inclusive, $replaces)];
        if ($lines === []) {
            throw ValidationException::withMessages(['payments' => ['Select a payment to deposit, or add other money on a line.']]);
        }

        $cashBack = Money::of((string) ($data['cash_back_amount'] ?? '0') ?: '0', $currency);
        $cashBackAccount = null;
        if (! $cashBack->isZero()) {
            $cashBackAccount = $this->account($data['cash_back_account_id'] ?? null, 'cash_back_account_id', $bank, 'cash back', $currency);
        }
        // Each line and its tax (171).
        $total = array_reduce($lines, fn (Money $s, array $l) => $s->plus($l['amount'])->plus($l['tax']), Money::zero($currency));
        $banked = $total->minus($cashBack);
        if ($banked->isZero() || $banked->isNegative()) {
            throw ValidationException::withMessages([$cashBack->isZero() ? 'lines' : 'cash_back_amount' => [
                "The deposit comes to {$banked->toDecimalString()}: what goes into {$bank->name} must be more than nothing."]]);
        }
        // In another currency the account takes what the lines are worth in the company's, less the cash back at the rate.
        if ($currency !== $base) {
            $worth = array_reduce($lines, fn (Money $s, array $l) => $s->plus($l['base'] ?? self::atRate($l['amount'], $rate, $base))
                ->plus(self::atRate($l['tax'], $rate, $base)), Money::zero($base))
                ->minus(self::atRate($cashBack, $rate, $base));
            if ($worth->isZero() || $worth->isNegative()) {
                throw ValidationException::withMessages(['fx_rate' => [
                    "At this rate the deposit is worth {$worth->toDecimalString()} {$base}: check the rate and the cash back."]]);
            }
        }
        // A payment in another currency on a deposit in the company's: the difference is an exchange gain or loss.
        $fxAccount = $currency !== $base || array_filter($lines, fn (array $l) => isset($l['base']) && ! $l['base']->equals($l['amount'])) === [] ? null
            : Account::system('fx_gain_loss')->getKey();

        // Closed books: an edit dated in them, or of a deposit dated in them, is for an admin, who reopens them for it.
        [$reopen, $closedUntil] = $replaces === null ? [false, null] : $this->closedBooks([(string) $replaces->deposit_date, $data['date']], $membership, "deposit {$replaces->number}");

        // What the edit touches that the person confirms first (150), of the entry as it stands and the date it would be
        // given; asked once more inside, when the accounts of the corrected entry are known.
        $warnings = [];
        if ($replaces !== null) {
            $standing = JournalEntry::query()->with('lines')->find($replaces->journal_entry_id);
            $warnings = $standing === null ? [] : $this->guard->warnings([$standing], ['date' => $data['date']]);
            if ($reopen) {
                $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
            }
            $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, "edit deposit {$replaces->number}");
        }

        $depositId = DB::transaction(function () use ($data, $userId, $company, $base, $currency, $rate, $fxAccount, $bank, $lines, $mode, $cashBack, $cashBackAccount, $banked, $replaces, $reason, $reopen, $closedUntil, $warnings, $membership, $acknowledge) {
            $before = null;
            if ($replaces !== null) {
                $replaces = BankDeposit::query()->with('lines')->lockForUpdate()->findOrFail($replaces->getKey());
                if (($blocked = $this->blockedReason($replaces)) !== null) {
                    throw new LedgerException($blocked);
                }
                $this->reopen($reopen, $closedUntil, "To edit deposit {$replaces->number}: {$reason}", $userId);
                $before = $this->snapshot($replaces);
            }

            $depositId = (string) Str::uuid7();
            $number = $replaces?->number ?? $this->posting->nextNumber($company->getKey(), 'bank_deposit');
            $memo = $data['memo'] ?? null;
            $draft = $this->builder->deposit(
                $company->getKey(), new DateTimeImmutable($data['date']), $depositId, $bank->getKey(), self::entryLines($lines),
                $cashBackAccount?->getKey(), $cashBack, 'Deposit ' . $number . ($memo ? ': ' . Str::limit(str_replace("\n", ' ', $memo), 200) : ''),
                $data['cash_back_memo'] ?? null, $base, $rate, $fxAccount,
            );
            // An edit: the corrected entry takes the place of the old version's entry, under its entry number; that one
            // is kept, replaced, and the old version of the deposit with it.
            // The corrected entry is known now: the same question with its accounts, decided with what was asked before.
            // Not confirmed: NeedsConfirmation, and the transaction undoes all of the above.
            $ack = null;
            if ($replaces !== null) {
                $old = JournalEntry::query()->with('lines')->findOrFail($replaces->journal_entry_id);
                $ack = $this->guard->decide(EditGuard::together($warnings, $this->guard->warnings([$old], [
                    'date' => $draft->date->format('Y-m-d'),
                    'account_ids' => array_values(array_unique(array_map(fn ($line) => $line->accountId, $draft->lines()))),
                ])), $membership, $acknowledge, $userId, $reason, "edit deposit {$replaces->number}");
            }
            $replacement = $replaces === null ? null : $this->posting->replace((string) $replaces->journal_entry_id, $draft, $userId, $ack);
            if ($replaces !== null) {
                DB::table('bank_deposits')->where('id', $replaces->getKey())->update(['status' => 'replaced']);
            }
            $entry = $replacement?->entry ?? $this->posting->post($draft, $userId);

            DB::table('bank_deposits')->insert([
                'id' => $depositId, 'company_id' => $company->getKey(), 'number' => $number,
                'version' => $replaces === null ? 1 : $replaces->version + 1, 'replaces_id' => $replaces?->getKey(),
                'edit_reason' => $replaces === null ? null : $reason,
                'deposit_date' => $data['date'], 'bank_account_id' => $bank->getKey(), 'currency' => $currency, 'fx_rate' => $rate,
                'amounts_are' => $mode, 'memo' => $memo,
                'slip_number' => $data['slip_number'] ?? null,
                'cash_back_account_id' => $cashBackAccount?->getKey(), 'cash_back_amount' => $cashBack->toDecimalString(),
                'cash_back_memo' => $cashBack->isZero() ? null : ($data['cash_back_memo'] ?? null),
                'total' => $banked->toDecimalString(), 'journal_entry_id' => $entry->getKey(), 'created_by' => $userId,
            ]);
            foreach (array_values($lines) as $i => $l) {
                DB::table('bank_deposit_lines')->insert([
                    'id' => (string) Str::uuid7(), 'company_id' => $company->getKey(), 'deposit_id' => $depositId, 'line_no' => $i + 1,
                    'kind' => $l['kind'], 'payment_id' => $l['payment_id'], 'contact_id' => $l['contact_id'],
                    'account_id' => $l['kind'] === 'other' ? $l['account_id'] : null, 'description' => $l['description'],
                    'method' => $l['method'], 'payment_method_id' => $l['payment_method_id'], 'reference' => $l['reference'], 'amount' => $l['amount']->toDecimalString(),
                    'tax_rate_id' => $l['tax_rate_id'], 'tax_amount' => $l['tax']->toDecimalString(),
                    'location_id' => $l['dimensions']['location_id'] ?? null, 'class_id' => $l['dimensions']['class_id'] ?? null,
                    'project_id' => $l['dimensions']['project_id'] ?? null,
                ]);
            }

            $after = $this->snapshot(BankDeposit::query()->with('lines')->findOrFail($depositId));
            $this->audit->record($company->getKey(), $replaces === null ? 'deposit_made' : 'deposit_edited', 'bank_deposit', $depositId,
                $before, [...$after, 'journal_entry' => $entry->number, ...($replacement?->ids() ?? []),
                    ...($ack !== null && $ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], $reason, $userId);
            $this->relock($reopen, $closedUntil, $replaces === null ? null : "After editing deposit {$replaces->number}", $userId);

            return $depositId;
        });

        return BankDeposit::query()->with('lines')->findOrFail($depositId);
    }

    /**
     * Voids a posted deposit: its entry is reversed on its own date, and its payments wait to be deposited again.
     *
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (150)
     */
    public function void(BankDeposit $deposit, string $reason, string $userId, ?Membership $membership, array $acknowledge = []): BankDeposit
    {
        if (($blocked = $this->blockedReason($deposit)) !== null) {
            throw new LedgerException($blocked);
        }
        [$reopen, $closedUntil] = $this->closedBooks([(string) $deposit->deposit_date], $membership, "deposit {$deposit->number}");

        DB::transaction(function () use ($deposit, $reason, $userId, $membership, $acknowledge, $reopen, $closedUntil) {
            $deposit = BankDeposit::query()->with('lines')->lockForUpdate()->findOrFail($deposit->getKey());
            if (($blocked = $this->blockedReason($deposit)) !== null) {
                throw new LedgerException($blocked);
            }
            // Every refusal is behind us: what the void touches, confirmed or asked (150). The reversal is dated the
            // deposit's own day, so the reconciled days are asked of that day.
            $entry = JournalEntry::query()->with('lines')->find($deposit->journal_entry_id);
            $warnings = $entry === null ? [] : $this->guard->warnings([$entry], ['reversed_on' => (string) $deposit->deposit_date]);
            if ($reopen) {
                $warnings = EditGuard::reopening(EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]));
            }
            $ack = $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, "void deposit {$deposit->number}");
            $this->reopen($reopen, $closedUntil, "To void deposit {$deposit->number}: {$reason}", $userId);
            $reversal = $this->posting->reverse($deposit->journal_entry_id, new DateTimeImmutable((string) $deposit->deposit_date), $userId, false, $ack);
            DB::table('bank_deposits')->where('id', $deposit->getKey())->update(['status' => 'voided', 'voided_at' => now(), 'voided_by' => $userId, 'void_reason' => $reason]);
            $this->audit->record($deposit->company_id, 'deposit_voided', 'bank_deposit', $deposit->getKey(),
                ['status' => 'posted', 'number' => $deposit->number, 'total' => (string) $deposit->total],
                ['status' => 'voided', 'reversal_entry' => $reversal->number, ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], $reason, $userId);
            $this->relock($reopen, $closedUntil, "After voiding deposit {$deposit->number}", $userId);
        });

        return BankDeposit::query()->with('lines')->findOrFail($deposit->getKey());
    }

    /**
     * The deposit as it stands, for the audit record and the history: its fields and lines in words.
     *
     * @return array<string, mixed>
     */
    public function snapshot(BankDeposit $d): array
    {
        $names = fn (string $table, array $ids) => $ids === [] ? collect() : DB::table($table)->whereIn('id', array_values(array_unique(array_filter($ids))))->pluck('name', 'id');
        $accounts = DB::table('accounts')->whereIn('id', array_values(array_filter([$d->bank_account_id, $d->cash_back_account_id, ...$d->lines->pluck('account_id')->all()])))
            ->get(['id', 'code', 'name'])->keyBy('id');
        $label = fn (?string $id) => $id === null ? null : trim(($accounts[$id]->code ?? '') . ' ' . ($accounts[$id]->name ?? ''));
        $contacts = $names('contacts', $d->lines->pluck('contact_id')->all());
        $rateIds = array_values(array_unique(array_filter($d->lines->pluck('tax_rate_id')->all())));
        $codes = $rateIds === [] ? collect() : DB::table('tax_rates')->whereIn('id', $rateIds)->pluck('code', 'id');
        $taxed = $rateIds !== [];

        return [
            'number' => $d->number, 'version' => $d->version, 'date' => (string) $d->deposit_date, 'account' => $label($d->bank_account_id),
            'memo' => $d->memo, 'slip_number' => $d->slip_number, 'total' => (string) $d->total, 'currency' => $d->currency,
            ...($d->currency !== $this->current->get()->base_currency ? ['rate' => Transfers::rate($d->fx_rate)] : []),
            'cash_back' => (string) $d->cash_back_amount === '0.00' ? null : ['account' => $label($d->cash_back_account_id), 'amount' => (string) $d->cash_back_amount, 'memo' => $d->cash_back_memo],
            // 182: a deposit out of scope of tax says so; before or including tax only when a line carries tax.
            ...($d->amounts_are === 'out_of_scope' ? ['amounts_are' => 'Out of scope of tax']
                : ($taxed ? ['amounts_are' => $d->amounts_are === 'inclusive' ? 'Inclusive of tax' : 'Exclusive of tax'] : [])),
            'lines' => $d->lines->map(fn ($l) => [
                'kind' => $l->kind, 'received_from' => $l->contact_id ? ($contacts[$l->contact_id] ?? null) : null,
                'account' => $l->kind === 'payment' ? 'Undeposited funds' : $label($l->account_id), 'description' => $l->description,
                'method' => $l->method, 'reference' => $l->reference, 'amount' => (string) $l->amount,
                ...($l->tax_rate_id !== null ? ['tax_code' => $codes[$l->tax_rate_id] ?? null, 'tax' => (string) $l->tax_amount] : []),
            ])->all(),
        ];
    }

    /**
     * The chosen waiting payments as lines, in the deposit's currency, each with `base`: what it was booked at in the
     * company's currency (170). A payment in the deposit's currency is deposited for what it put in undeposited funds; one
     * in another currency, on a deposit in the company's, for what the bank gave for it ($banked, by payment id: its
     * booked value when left out). Any other is refused.
     *
     * @param array<string, ?string> $banked
     * @return list<array<string, mixed>>
     */
    private function paymentLines(array $ids, array $banked, ?BankDeposit $replaces, string $currency): array
    {
        $waiting = $this->waiting($replaces?->getKey())->keyBy('id');
        $undeposited = Account::system('undeposited_funds')->getKey();
        $base = $this->current->get()->base_currency;
        $errors = [];
        $out = [];
        foreach (array_values($ids) as $i => $id) {
            $p = $waiting[$id] ?? null;
            if ($p === null) {
                $errors["payments.{$i}"] = ['This payment is not waiting to be deposited (it is on another deposit, reversed, or not in undeposited funds).'];
                continue;
            }
            $booked = Money::of($p->booked, $base);
            if ($p->currency === $currency) {
                $amount = Money::of($p->amount, $currency);
            } elseif ($currency === $base) {
                $given = $banked[$id] ?? null;
                $amount = $given === null || $given === '' ? $booked : Money::of((string) $given, $base);
                if ($amount->isZero() || $amount->isNegative()) {
                    $errors["payments.{$i}"] = ["Enter what the bank gave for this {$p->currency} payment, in {$base}."];
                    continue;
                }
            } else {
                $errors["payments.{$i}"] = ["This payment is in {$p->currency}: it goes on a deposit into an account in {$p->currency} or in {$base}, not in {$currency}."];
                continue;
            }
            $out[] = ['kind' => 'payment', 'payment_id' => $p->id, 'account_id' => $undeposited, 'contact_id' => $p->contact_id,
                'amount' => $amount, 'tax' => Money::zero($currency), 'tax_rate_id' => null, 'base' => $booked, 'description' => null, 'method' => $p->method, 'payment_method_id' => $p->payment_method_id, 'reference' => $p->reference, 'dimensions' => [],
                'entry_description' => 'Payment from ' . ($p->received_from ?? 'a customer') . ($p->reference ? " ({$p->reference})" : '')
                    . ($p->currency !== $currency ? ", {$p->currency} {$p->amount}" : '')];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }

    /**
     * The other money on the deposit, in its currency, each line's account, name, dimensions and tax code checked. A line
     * with a tax code (171): its amount before tax, its tax, and the account the tax goes to, as LineTax works them out
     * for a journal's line ($inclusive: the amount typed includes the tax).
     *
     * @return list<array<string, mixed>>
     */
    private function otherLines(array $lines, Account $bank, string $currency, string $date, bool $inclusive, ?BankDeposit $replaces = null): array
    {
        // 173: a method the deposit being edited already has stays on it, switched off since or not.
        $kept = $replaces === null ? [] : $replaces->lines()->whereNotNull('payment_method_id')->pluck('payment_method_id')->map(fn ($id) => (string) $id)->all();
        $company = $this->current->get();
        $lines = array_values($lines);
        $dimensions = ManualJournal::activeDimensions($lines);
        $contacts = Contact::query()->whereIn('id', array_values(array_filter(array_column($lines, 'contact_id'))))->where('is_active', true)->get(['id', 'name'])->keyBy('id');
        $rates = LineTax::rates($company, $lines);
        $accounts = [];
        $errors = [];
        $out = [];
        foreach ($lines as $i => $l) {
            try {
                $account = $this->account($l['account_id'] ?? null, "lines.{$i}.account_id", $bank, 'this line', $currency);
            } catch (ValidationException $e) {
                $errors = [...$errors, ...$e->errors()];
                continue;
            }
            $accounts[$account->getKey()] = $account;
            $amount = Money::of((string) $l['amount'], $currency);
            if ($amount->isZero()) {
                $errors["lines.{$i}.amount"] = ['Enter the amount, or remove the line.'];
            }
            $contactId = $l['contact_id'] ?? null;
            if ($contactId !== null && ! isset($contacts[$contactId])) {
                $errors["lines.{$i}.contact_id"] = ['Not an active customer, supplier or other name of this company.'];
            }
            $rateId = is_string($l['tax_rate_id'] ?? null) && $l['tax_rate_id'] !== '' ? $l['tax_rate_id'] : null;
            if ($rateId !== null && ($why = LineTax::refusal($rates[$rateId] ?? null, $account, $date, 'deposit', ['vat', 'tot'])) !== null) {
                $errors["lines.{$i}.tax_rate_id"] = [$why];
            }
            // 173: one of the company's methods (its kind as the line's method), a kind alone (its built-in), or a word as before.
            $method = ['method' => $l['method'] ?? null, 'payment_method_id' => $l['payment_method_id'] ?? null];
            try {
                $id = is_string($method['payment_method_id']) ? $method['payment_method_id'] : null;
                $method = PaymentMethods::resolve($method, keep: in_array($id, $kept, true) ? $id : null);
            } catch (ValidationException $e) {
                foreach ($e->errors() as $key => $messages) {
                    $errors["lines.{$i}.{$key}"] = $messages;
                }
            }
            $description = isset($l['description']) && trim((string) $l['description']) !== '' ? trim((string) $l['description']) : null;
            $out[] = ['kind' => 'other', 'payment_id' => null, 'account_id' => $account->getKey(), 'contact_id' => $contactId, 'amount' => $amount,
                'tax_rate_id' => $rateId, 'tax' => Money::zero($currency), 'tax_account_id' => null, 'tax_description' => null,
                'description' => $description, 'method' => $method['method'], 'payment_method_id' => $method['payment_method_id'] ?? null,
                'reference' => $l['reference'] ?? null, 'dimensions' => $dimensions[$i] ?? [],
                'entry_description' => $description ?? (isset($contacts[$contactId]) ? 'From ' . $contacts[$contactId]->name : 'Deposited')];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        // The lines as a journal holds them (money in is a credit, money taken out a debit), given their tax lines by the
        // code a journal's lines are; each tax line follows its own line. Read back: each line before tax, and its tax.
        $journal = array_map(fn (array $l) => ['account_id' => $l['account_id'],
            'debit' => $l['amount']->isNegative() ? $l['amount']->negated()->toDecimalString() : null,
            'credit' => $l['amount']->isNegative() ? null : $l['amount']->toDecimalString(),
            'description' => $l['entry_description'], 'contact_id' => $l['contact_id'], 'tax_rate_id' => $l['tax_rate_id']], $out);
        [$withTax] = LineTax::withTaxLines($company, $date, $currency, $journal, $accounts, $rates, array_column($out, 'dimensions'), [], $inclusive);
        $signed = fn (array $j): Money => $j['debit'] !== null ? Money::of((string) $j['debit'], $currency)->negated() : Money::of((string) $j['credit'], $currency);
        $k = -1;
        foreach ($withTax as $j) {
            if (empty($j['tax_line'])) {
                $out[++$k]['amount'] = $signed($j);
                continue;
            }
            $out[$k] = [...$out[$k], 'tax' => $signed($j), 'tax_account_id' => $j['account_id'], 'tax_description' => $j['description']];
        }

        return $out;
    }

    /**
     * The deposit's lines as its entry takes them: each line, and right after one with tax, its tax on the tax account,
     * both naming the rate (171).
     *
     * @param list<array<string, mixed>> $lines
     * @return list<array<string, mixed>>
     */
    private static function entryLines(array $lines): array
    {
        $out = [];
        foreach ($lines as $l) {
            $out[] = ['account_id' => $l['account_id'], 'amount' => $l['amount'], 'base' => $l['base'] ?? null, 'description' => $l['entry_description'],
                'contact_id' => $l['contact_id'], 'dimensions' => $l['dimensions'], 'tax_rate_id' => $l['tax_rate_id']];
            if (! $l['tax']->isZero()) {
                $out[] = ['account_id' => $l['tax_account_id'], 'amount' => $l['tax'], 'description' => $l['tax_description'],
                    'contact_id' => $l['contact_id'], 'dimensions' => $l['dimensions'], 'tax_rate_id' => $l['tax_rate_id'], 'tax_line' => true];
            }
        }

        return $out;
    }

    /**
     * An active account of the company that money on a deposit may come from or go to: not one kept by documents, not the
     * account deposited into, and kept in the deposit's currency or the company's, as a journal in that currency takes.
     */
    private function account(?string $id, string $field, Account $bank, string $what, string $currency): Account
    {
        $account = $id === null ? null : Account::query()->where('is_active', true)->find($id);
        if ($account === null) {
            throw ValidationException::withMessages([$field => ["Choose an active account of this company for {$what}."]]);
        }
        if (in_array($account->subtype, ManualJournal::KEPT_KINDS, true) || in_array($account->system_key, self::KEPT_KEYS, true)) {
            throw ValidationException::withMessages([$field => ["{$account->name} is kept by its documents: record a customer payment, a supplier refund or a stock adjustment instead."]]);
        }
        if ($account->getKey() === $bank->getKey()) {
            throw ValidationException::withMessages([$field => ["{$account->name} is the account deposited into: choose where the money came from."]]);
        }
        $base = $this->current->get()->base_currency;
        $held = $account->currency ?? $base;
        if ($held !== $base && $held !== $currency) {
            throw ValidationException::withMessages([$field => [$currency === $base
                ? "{$account->name} is kept in {$held}: a deposit in {$base} takes accounts in {$base}. Move money between currencies with a transfer."
                : "{$account->name} is kept in {$held}: a deposit in {$currency} takes accounts in {$currency} or {$base}."]]);
        }

        return $account;
    }

    /** @param list<string> $dates @return array{0: bool, 1: ?string} whether the books must be reopened, and until when they are closed */
    private function closedBooks(array $dates, ?Membership $membership, string $what): array
    {
        $closedUntil = $this->current->get()->books_closed_until?->format('Y-m-d');
        $reopen = $closedUntil !== null && min($dates) <= $closedUntil;
        if ($reopen && ! $membership?->can('periods.reopen')) {
            throw new PeriodLocked("Books are closed until {$closedUntil}. Only an admin can change {$what}.");
        }

        return [$reopen, $closedUntil];
    }

    private function reopen(bool $reopen, ?string $closedUntil, string $reason, string $userId): void
    {
        if (! $reopen) {
            return;
        }
        $company = $this->current->id();
        $this->audit->record($company, 'period_reopened', 'company', $company, ['books_closed_until' => $closedUntil], ['books_closed_until' => null], $reason, $userId);
        DB::table('companies')->where('id', $company)->update(['books_closed_until' => null]);
    }

    private function relock(bool $reopen, ?string $closedUntil, ?string $reason, string $userId): void
    {
        if (! $reopen) {
            return;
        }
        $company = $this->current->id();
        DB::table('companies')->where('id', $company)->update(['books_closed_until' => $closedUntil]);
        $this->audit->record($company, 'period_relocked', 'company', $company, ['books_closed_until' => null], ['books_closed_until' => $closedUntil], $reason, $userId);
    }
}
