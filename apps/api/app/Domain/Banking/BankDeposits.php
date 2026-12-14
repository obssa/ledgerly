<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\Models\BankDeposit;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\ManualJournal;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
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
 * In the company's own currency. Closed books are reopened for an edit or a void by an admin only, and closed again; both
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
    ) {
    }

    /**
     * Payments received into undeposited funds, in the company's currency, not on a standing deposit; with $except, that
     * deposit's own too (its edit may keep them).
     *
     * @return Collection<int, object{id: string, date: string, contact_id: ?string, received_from: ?string, method: string, reference: ?string, amount: string}>
     */
    public function waiting(?string $except = null): Collection
    {
        $company = $this->current->get();
        $undeposited = Account::system('undeposited_funds')->getKey();

        return DB::table('payments as p')
            ->leftJoin('contacts as c', 'c.id', '=', 'p.contact_id')
            ->where(['p.company_id' => $company->getKey(), 'p.direction' => 'in', 'p.status' => 'posted', 'p.account_id' => $undeposited,
                'p.currency' => $company->base_currency])
            ->whereNull('p.account_amount')
            ->whereNotExists(fn ($q) => $q->from('bank_deposit_lines as l')->join('bank_deposits as d', 'd.id', '=', 'l.deposit_id')
                ->whereColumn('l.payment_id', 'p.id')->where('d.status', 'posted')
                ->when($except !== null, fn ($q) => $q->where('d.id', '<>', $except)))
            ->orderBy('p.payment_date')->orderBy('p.created_at')
            ->get(['p.id', 'p.payment_date as date', 'p.contact_id', 'c.name as received_from', 'p.method', 'p.reference', 'p.amount', 'p.fee'])
            ->map(fn ($p) => (object) ['id' => $p->id, 'date' => (string) $p->date, 'contact_id' => $p->contact_id, 'received_from' => $p->received_from,
                'method' => $p->method, 'reference' => $p->reference,
                // What it put in undeposited funds: the amount less the fee the bank kept.
                'amount' => Money::of((string) $p->amount, $company->base_currency)->minus(Money::of((string) $p->fee, $company->base_currency))->toDecimalString()]);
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
     * @param array{date: string, bank_account_id: string, memo?: ?string, slip_number?: ?string, payments?: list<string>,
     *              lines?: list<array<string, mixed>>, cash_back_account_id?: ?string, cash_back_amount?: ?string, cash_back_memo?: ?string} $data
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
        if ($bank->currency !== null && $bank->currency !== $base) {
            throw ValidationException::withMessages(['bank_account_id' => ["{$bank->name} is kept in {$bank->currency}: deposits are made in {$base}. Move money into it with a transfer."]]);
        }

        $lines = [...$this->paymentLines($data['payments'] ?? [], $replaces), ...$this->otherLines($data['lines'] ?? [], $bank, $base)];
        if ($lines === []) {
            throw ValidationException::withMessages(['payments' => ['Select a payment to deposit, or add other money on a line.']]);
        }

        $cashBack = Money::of((string) ($data['cash_back_amount'] ?? '0') ?: '0', $base);
        $cashBackAccount = null;
        if (! $cashBack->isZero()) {
            $cashBackAccount = $this->account($data['cash_back_account_id'] ?? null, 'cash_back_account_id', $bank, 'cash back');
        }
        $total = array_reduce($lines, fn (Money $s, array $l) => $s->plus($l['amount']), Money::zero($base));
        $banked = $total->minus($cashBack);
        if ($banked->isZero() || $banked->isNegative()) {
            throw ValidationException::withMessages([$cashBack->isZero() ? 'lines' : 'cash_back_amount' => [
                "The deposit comes to {$banked->toDecimalString()}: what goes into {$bank->name} must be more than nothing."]]);
        }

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

        $depositId = DB::transaction(function () use ($data, $userId, $company, $base, $bank, $lines, $cashBack, $cashBackAccount, $banked, $replaces, $reason, $reopen, $closedUntil, $warnings, $membership, $acknowledge) {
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
                $company->getKey(), new DateTimeImmutable($data['date']), $depositId, $bank->getKey(),
                array_map(fn (array $l) => ['account_id' => $l['account_id'], 'amount' => $l['amount'], 'description' => $l['entry_description'],
                    'contact_id' => $l['contact_id'], 'dimensions' => $l['dimensions']], $lines),
                $cashBackAccount?->getKey(), $cashBack, 'Deposit ' . $number . ($memo ? ': ' . Str::limit(str_replace("\n", ' ', $memo), 200) : ''),
                $data['cash_back_memo'] ?? null,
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
                'deposit_date' => $data['date'], 'bank_account_id' => $bank->getKey(), 'currency' => $base, 'memo' => $memo,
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
                    'method' => $l['method'], 'reference' => $l['reference'], 'amount' => $l['amount']->toDecimalString(),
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

        return [
            'number' => $d->number, 'version' => $d->version, 'date' => (string) $d->deposit_date, 'account' => $label($d->bank_account_id),
            'memo' => $d->memo, 'slip_number' => $d->slip_number, 'total' => (string) $d->total,
            'cash_back' => (string) $d->cash_back_amount === '0.00' ? null : ['account' => $label($d->cash_back_account_id), 'amount' => (string) $d->cash_back_amount, 'memo' => $d->cash_back_memo],
            'lines' => $d->lines->map(fn ($l) => [
                'kind' => $l->kind, 'received_from' => $l->contact_id ? ($contacts[$l->contact_id] ?? null) : null,
                'account' => $l->kind === 'payment' ? 'Undeposited funds' : $label($l->account_id), 'description' => $l->description,
                'method' => $l->method, 'reference' => $l->reference, 'amount' => (string) $l->amount,
            ])->all(),
        ];
    }

    /** @return list<array<string, mixed>> the chosen waiting payments as lines */
    private function paymentLines(array $ids, ?BankDeposit $replaces): array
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
            $out[] = ['kind' => 'payment', 'payment_id' => $p->id, 'account_id' => $undeposited, 'contact_id' => $p->contact_id,
                'amount' => Money::of($p->amount, $base), 'description' => null, 'method' => $p->method, 'reference' => $p->reference, 'dimensions' => [],
                'entry_description' => 'Payment from ' . ($p->received_from ?? 'a customer') . ($p->reference ? " ({$p->reference})" : '')];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }

    /** @return list<array<string, mixed>> the other money on the deposit, each line's account, name and dimensions checked */
    private function otherLines(array $lines, Account $bank, string $base): array
    {
        $lines = array_values($lines);
        $dimensions = ManualJournal::activeDimensions($lines);
        $contacts = Contact::query()->whereIn('id', array_values(array_filter(array_column($lines, 'contact_id'))))->where('is_active', true)->get(['id', 'name'])->keyBy('id');
        $errors = [];
        $out = [];
        foreach ($lines as $i => $l) {
            try {
                $account = $this->account($l['account_id'] ?? null, "lines.{$i}.account_id", $bank, 'this line');
            } catch (ValidationException $e) {
                $errors = [...$errors, ...$e->errors()];
                continue;
            }
            $amount = Money::of((string) $l['amount'], $base);
            if ($amount->isZero()) {
                $errors["lines.{$i}.amount"] = ['Enter the amount, or remove the line.'];
            }
            $contactId = $l['contact_id'] ?? null;
            if ($contactId !== null && ! isset($contacts[$contactId])) {
                $errors["lines.{$i}.contact_id"] = ['Not an active customer, supplier or other name of this company.'];
            }
            $description = isset($l['description']) && trim((string) $l['description']) !== '' ? trim((string) $l['description']) : null;
            $out[] = ['kind' => 'other', 'payment_id' => null, 'account_id' => $account->getKey(), 'contact_id' => $contactId, 'amount' => $amount,
                'description' => $description, 'method' => $l['method'] ?? null, 'reference' => $l['reference'] ?? null, 'dimensions' => $dimensions[$i] ?? [],
                'entry_description' => $description ?? (isset($contacts[$contactId]) ? 'From ' . $contacts[$contactId]->name : 'Deposited')];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }

    /** An active account of the company that money on a deposit may come from or go to: not one kept by documents, not the account deposited into. */
    private function account(?string $id, string $field, Account $bank, string $what): Account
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
        if ($account->currency !== null && $account->currency !== $this->current->get()->base_currency) {
            throw ValidationException::withMessages([$field => ["{$account->name} is kept in {$account->currency}: a deposit is in {$this->current->get()->base_currency}."]]);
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
