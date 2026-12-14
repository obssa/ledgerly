<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\Models\Transfer;
use App\Domain\Ledger\Acknowledged;
use App\Domain\Ledger\EditGuard;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Exceptions\StaleDocument;
use App\Domain\Ledger\ExchangeRates;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Transfers between the company's own bank, wallet and cash accounts (148): each has a record of its own, numbered
 * TRF-1, TRF-2 …, that names its entry (two entries between two different foreign currencies, the entry out and the
 * entry in, joined through "Money between currencies").
 *
 *   make:  the entry is posted with the transfer as its source, then the transfer that names it.
 *   edit:  the transfer as it stood is kept; each of its entries is replaced in place under its own entry number (kept,
 *          and cancelled on its own date, neither shown as a reversal: 142), and the corrected transfer is the next
 *          version under the same number, with the reason.
 *   void:  its entries are reversed on the transfer's date, for everyone to see.
 *
 * Making and editing build their entries with the same code (plan()), so both refuse the same things. Closed books are
 * reopened for an edit or a void by an admin only, and closed again; both steps are audited. Every id from the request
 * is loaded through a company-scoped model (CLAUDE.md rule 4).
 *
 * What an edit or a void touches that the person confirms first (150, EditGuard): an entry ticked in a completed bank
 * reconciliation, a statement line matched to it, a line dated inside its account's reconciled days, closed books.
 * Without `acknowledge` naming each kind the answer is NeedsConfirmation (409) and nothing is changed; with it the change
 * goes ahead on record: an edit carries each tick and match to the corrected entry when the bank's side is what it was
 * (same account, same amount, still inside the statement), and releases it otherwise; a void releases them.
 */
final class Transfers
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly BankingPostingBuilder $builder,
        private readonly AuditLogger $audit,
        private readonly ExchangeRates $rates,
        private readonly EditGuard $guard,
    ) {
    }

    /** What the form sends, for a new transfer and for an edit alike. @return array<string, list<mixed>> */
    public function rules(): array
    {
        return [
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'from_account_id' => ['required', 'uuid', 'different:to_account_id'],
            'to_account_id' => ['required', 'uuid'],
            'amount' => ['required', 'decimal:0,2', 'gt:0'],                  // sent, in the source account's currency
            'amount_received' => ['nullable', 'decimal:0,2', 'gt:0'],         // in the destination's currency, when it differs
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],                 // base per unit of the foreign currency; else the day's rate
            'fx_rate_to' => ['nullable', 'decimal:0,6', 'gt:0'],              // between two foreign currencies: the destination's rate
            'fee' => ['nullable', 'decimal:0,2', 'min:0'],                    // in the source account's currency
            'memo' => ['nullable', 'string', 'max:255'],
        ];
    }

    /**
     * Why a transfer cannot be edited or voided now, in words for the screen; null when it can. One the bank's statement
     * agrees with (matched, reconciled) is changed after a warning the person confirms (150): not a refusal, so not here.
     */
    public function blockedReason(Transfer $transfer): ?string
    {
        if ($transfer->status === 'voided') {
            return "Transfer {$transfer->label()} is voided.";
        }
        if ($transfer->status !== 'posted') {
            return "This is an earlier version of transfer {$transfer->label()}: open the transfer as it stands.";
        }

        return null;
    }

    /**
     * What an edit or a void of the transfer would ask the person to confirm first, for its page (EditGuard::preview):
     * each fact once, over its entry or its two entries.
     *
     * @return list<array<string, mixed>>
     */
    public function editWarnings(Transfer $transfer, ?Membership $membership): array
    {
        return $transfer->status !== 'posted' ? [] : EditGuard::reopening($this->guard->preview($this->entries($transfer), $membership));
    }

    /**
     * Makes a transfer, or (with $replaces and $reason) edits one. $version is the version the editor read: another
     * version standing by now is a stale edit. $acknowledge: the kinds of warning the person confirmed (150).
     *
     * @param array{date: string, from_account_id: string, to_account_id: string, amount: string, amount_received?: ?string,
     *              fx_rate?: ?string, fx_rate_to?: ?string, fee?: ?string, memo?: ?string} $data
     */
    public function save(array $data, string $userId, ?Membership $membership, ?Transfer $replaces = null, ?string $reason = null, ?int $version = null, array $acknowledge = []): Transfer
    {
        $company = $this->current->get();
        if ($replaces !== null) {
            $this->assertStands($replaces, $version);
        }
        $plan = $this->plan($company, $data);
        if ($replaces !== null && $plan['two'] !== ($replaces->out_entry_id !== null)) {
            throw new LedgerException($plan['two']
                ? "Transfer {$replaces->label()} has one entry, and between {$plan['currency']} and {$plan['received_currency']} it would need two: void it and enter the transfer again."
                : "Transfer {$replaces->label()} is between two foreign currencies and has two entries; this change would leave it one: void it and enter the transfer again.");
        }

        // Closed books: an edit dated in them, or of a transfer dated in them, is for an admin, who reopens them for it.
        [$reopen, $closedUntil] = $replaces === null ? [false, null]
            : $this->closedBooks([(string) $replaces->transfer_date, $data['date']], $membership, "transfer {$replaces->label()}");

        // What the edit touches that the person confirms first (150), of the entries as they stand and the date they would
        // be given; asked once more inside, when the accounts of the corrected entries are known.
        $warnings = [];
        if ($replaces !== null) {
            $warnings = $this->guard->warnings($this->entries($replaces), ['date' => $data['date']]);
            if ($reopen) {
                $warnings = EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]);
            }
            $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, "edit transfer {$replaces->label()}");
        }

        $transferId = DB::transaction(function () use ($data, $userId, $company, $plan, $replaces, $reason, $version, $reopen, $closedUntil, $warnings, $membership, $acknowledge) {
            $before = null;
            if ($replaces !== null) {
                $replaces = Transfer::query()->lockForUpdate()->findOrFail($replaces->getKey());
                $this->assertStands($replaces, $version);
                $this->reopen($reopen, $closedUntil, "To edit transfer {$replaces->label()}: {$reason}", $userId);
                $before = $this->snapshot($replaces);
            }

            $transferId = (string) Str::uuid7();
            $number = $replaces?->number ?? $this->posting->nextNumber($company->getKey(), 'transfer');
            $label = 'TRF-' . $number;
            /** @var list<JournalDraft> $drafts the entry, or the entry out then the entry in */
            $drafts = $plan['drafts']($transferId);

            // An edit: each corrected entry takes the place of the old version's entry, under its entry number; that one
            // is kept, replaced, and the old version of the transfer with it.
            $replacements = [];
            $ack = null;
            if ($replaces === null) {
                $entries = array_map(fn (JournalDraft $draft) => $this->posting->post($draft, $userId), $drafts);
            } else {
                $old = $plan['two'] ? [(string) $replaces->out_entry_id, (string) $replaces->journal_entry_id] : [(string) $replaces->journal_entry_id];
                // The corrected entries are known now: the same question with their accounts, decided with what was asked
                // before. Not confirmed: NeedsConfirmation, and the transaction undoes all of the above.
                $asked = [$warnings];
                foreach ($drafts as $i => $draft) {
                    $asked[] = $this->guard->warnings([JournalEntry::query()->with('lines')->findOrFail($old[$i])], [
                        'date' => $draft->date->format('Y-m-d'),
                        'account_ids' => array_values(array_unique(array_map(fn ($line) => $line->accountId, $draft->lines()))),
                    ]);
                }
                $ack = $this->guard->decide(EditGuard::together(...$asked), $membership, $acknowledge, $userId, $reason, "edit transfer {$label}");
                foreach ($drafts as $i => $draft) {
                    $replacements[] = $this->posting->replace($old[$i], $draft, $userId, $ack);
                }
                $entries = array_map(fn ($replacement) => $replacement->entry, $replacements);
                DB::table('transfers')->where(['company_id' => $company->getKey(), 'id' => $replaces->getKey()])->update(['status' => 'replaced']);
            }
            $main = $entries[count($entries) - 1];
            $out = $plan['two'] ? $entries[0] : null;

            DB::table('transfers')->insert([
                'id' => $transferId, 'company_id' => $company->getKey(), 'number' => $number,
                'version' => $replaces === null ? 1 : $replaces->version + 1, 'replaces_id' => $replaces?->getKey(),
                'edit_reason' => $replaces === null ? null : $reason,
                'transfer_date' => $data['date'], 'from_account_id' => $plan['from']->getKey(), 'to_account_id' => $plan['to']->getKey(),
                'currency' => $plan['currency'], 'received_currency' => $plan['received_currency'],
                'amount' => $plan['amount'], 'amount_received' => $plan['amount_received'],
                'fx_rate' => $plan['rate'], 'fx_rate_to' => $plan['rate_to'], 'fee' => $plan['fee'], 'memo' => $plan['memo'],
                'journal_entry_id' => $main->getKey(), 'out_entry_id' => $out?->getKey(), 'created_by' => $userId,
            ]);

            $after = $this->snapshot(Transfer::query()->findOrFail($transferId));
            if ($replaces === null) {
                // As before transfers had a record: on the account the money left, now naming the transfer too.
                $this->audit->record($company->getKey(), 'money_transferred', 'bank_account', $plan['from']->getKey(), null,
                    ['to' => $plan['to']->name, 'amount' => $data['amount'], 'currency' => $plan['currency'],
                        'received' => $plan['currency'] === $plan['received_currency'] ? $data['amount'] : ($data['amount_received'] ?? $data['amount']),
                        'received_currency' => $plan['received_currency'], 'rate' => $plan['audit_rate'],
                        ...($plan['two'] ? ['rate_to' => $plan['rate_to']] : []),
                        'fee' => $data['fee'] ?? '0', 'journal_entry' => $entries[0]->number,
                        ...($plan['two'] ? ['journal_entry_in' => $main->number] : []),
                        'transfer' => $label, 'transfer_id' => $transferId], userId: $userId);
            } else {
                // One record per entry replaced, each with its three entry ids; the first carries what changed and which
                // version it kept.
                foreach ($replacements as $i => $replacement) {
                    $leg = $plan['two'] ? ['leg' => $i === 0 ? 'out' : 'in'] : [];
                    $this->audit->record($company->getKey(), 'transfer_edited', 'transfer', $transferId,
                        $i === 0 ? $before : ['number' => $label, ...$leg],
                        [...($i === 0 ? [...$after, 'version_saved' => $replaces->version] : ['number' => $label]), ...$leg,
                            'journal_entry' => $replacement->entry->number, ...$replacement->ids(),
                            ...($i === 0 && $ack !== null && $ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])],
                        $reason, $userId);
                }
            }
            $this->relock($reopen, $closedUntil, $replaces === null ? null : "After editing transfer {$label}", $userId);

            return $transferId;
        });

        return Transfer::query()->findOrFail($transferId);
    }

    /**
     * Voids a posted transfer: its entries are reversed on its own date, where everyone sees them.
     *
     * @param  list<string>  $acknowledge  the kinds of warning the person confirmed (150)
     */
    public function void(Transfer $transfer, string $reason, string $userId, ?Membership $membership, array $acknowledge = []): Transfer
    {
        $this->assertStands($transfer, null);
        [$reopen, $closedUntil] = $this->closedBooks([(string) $transfer->transfer_date], $membership, "transfer {$transfer->label()}");

        DB::transaction(function () use ($transfer, $reason, $userId, $membership, $acknowledge, $reopen, $closedUntil) {
            $transfer = Transfer::query()->lockForUpdate()->findOrFail($transfer->getKey());
            $this->assertStands($transfer, null);
            // Every refusal is behind us: what the void touches, confirmed or asked (150). The reversals are dated the
            // transfer's own day, so the reconciled days are asked of that day.
            $warnings = $this->guard->warnings($this->entries($transfer), ['reversed_on' => (string) $transfer->transfer_date]);
            if ($reopen) {
                $warnings = EditGuard::reopening(EditGuard::together($warnings, [['kind' => Acknowledged::CLOSED_PERIOD, 'closed_until' => $closedUntil]]));
            }
            $ack = $this->guard->decide($warnings, $membership, $acknowledge, $userId, $reason, "void transfer {$transfer->label()}");
            $this->reopen($reopen, $closedUntil, "To void transfer {$transfer->label()}: {$reason}", $userId);
            $on = new DateTimeImmutable((string) $transfer->transfer_date);
            $reversals = [];
            foreach ($this->entryIds($transfer) as $entryId) {
                $reversals[] = $this->posting->reverse($entryId, $on, $userId, false, $ack)->number;
            }
            DB::table('transfers')->where(['company_id' => $transfer->company_id, 'id' => $transfer->getKey()])
                ->update(['status' => 'voided', 'voided_at' => now(), 'voided_by' => $userId, 'void_reason' => $reason]);
            $this->audit->record((string) $transfer->company_id, 'transfer_voided', 'transfer', $transfer->getKey(),
                ['status' => 'posted', 'number' => $transfer->label(), 'amount' => (string) $transfer->amount, 'currency' => trim((string) $transfer->currency)],
                ['status' => 'voided', 'reversal_entry' => $reversals[0], 'reversal_entries' => $reversals,
                    ...($ack->kinds !== [] ? ['acknowledged' => $ack->kinds] : [])], $reason, $userId);
            $this->relock($reopen, $closedUntil, "After voiding transfer {$transfer->label()}", $userId);
        });

        return Transfer::query()->findOrFail($transfer->getKey());
    }

    /**
     * The transfer as it stands, for the audit record and the history: its fields in words.
     *
     * @return array<string, mixed>
     */
    public function snapshot(Transfer $t): array
    {
        $accounts = DB::table('accounts')->where('company_id', $t->company_id)->whereIn('id', [$t->from_account_id, $t->to_account_id])
            ->get(['id', 'code', 'name'])->keyBy('id');
        $label = fn (string $id) => trim(($accounts[$id]->code ?? '') . ' ' . ($accounts[$id]->name ?? ''));

        return [
            'number' => $t->label(), 'version' => $t->version, 'date' => (string) $t->transfer_date,
            'from_account' => $label((string) $t->from_account_id), 'to_account' => $label((string) $t->to_account_id),
            'amount' => (string) $t->amount, 'currency' => trim((string) $t->currency),
            'amount_received' => (string) $t->amount_received, 'received_currency' => trim((string) $t->received_currency),
            'fx_rate' => self::rate($t->fx_rate), 'fx_rate_to' => self::rate($t->fx_rate_to), 'fee' => (string) $t->fee, 'memo' => $t->memo,
        ];
    }

    /** A stored rate without its trailing zeros ("154.500000" is 154.5), as text; null when there is none. */
    public static function rate(mixed $rate): ?string
    {
        if ($rate === null || $rate === '') {
            return null;
        }
        $text = (string) $rate;

        return str_contains($text, '.') ? rtrim(rtrim($text, '0'), '.') : $text;
    }

    /** The transfer's entries, in the order they were posted: the entry out first, between two foreign currencies. @return list<string> */
    public function entryIds(Transfer $transfer): array
    {
        return array_values(array_filter([$transfer->out_entry_id === null ? null : (string) $transfer->out_entry_id, (string) $transfer->journal_entry_id]));
    }

    /** The transfer's entries as they stand, with their lines (company-scoped). @return list<JournalEntry> */
    private function entries(Transfer $transfer): array
    {
        return JournalEntry::query()->with('lines')->whereIn('id', $this->entryIds($transfer))->get()->all();
    }

    /** Refuses what is not the standing transfer the editor read: a stale edit (409), a voided one, one held by the statement. */
    private function assertStands(Transfer $transfer, ?int $version): void
    {
        if ($transfer->status === 'replaced' || ($version !== null && $version !== $transfer->version)) {
            throw StaleDocument::for("Transfer {$transfer->label()}");
        }
        if (($blocked = $this->blockedReason($transfer)) !== null) {
            throw new LedgerException($blocked);
        }
    }

    /**
     * What a transfer comes to: the two accounts, the amounts and rates as kept, and the entries to post. Three shapes:
     * both accounts in the company's currency (one entry); the company's currency and one foreign currency, or within
     * one foreign currency (one entry in that currency); two different foreign currencies (two entries, 'two').
     *
     * @param array<string, mixed> $data
     * @return array{from: Account, to: Account, currency: string, received_currency: string, amount: string, amount_received: string,
     *               fee: string, rate: ?string, rate_to: ?string, audit_rate: ?string, memo: ?string, two: bool, drafts: \Closure(string): list<JournalDraft>}
     */
    private function plan(Company $company, array $data): array
    {
        $base = $company->base_currency;
        $from = $this->moneyAccount($data['from_account_id'], 'from_account_id');
        $to = $this->moneyAccount($data['to_account_id'], 'to_account_id');
        if ($from->getKey() === $to->getKey()) {
            throw ValidationException::withMessages(['to_account_id' => ['Choose two different accounts.']]);
        }
        $fromCurrency = $from->currency ?? $base;
        $toCurrency = $to->currency ?? $base;
        $given = isset($data['memo']) && trim((string) $data['memo']) !== '' ? (string) $data['memo'] : null;
        $memo = $given ?? "Transfer from {$from->name} to {$to->name}";
        $date = new DateTimeImmutable($data['date']);
        $companyId = $company->getKey();
        $fee = isset($data['fee']) ? Money::of($data['fee'], $fromCurrency) : null;
        $sent = Money::of($data['amount'], $fromCurrency);
        $two = $fromCurrency !== $base && $toCurrency !== $base && $fromCurrency !== $toCurrency;
        if ($fromCurrency !== $toCurrency && ! isset($data['amount_received'])) {
            throw ValidationException::withMessages(['amount_received' => ["Enter how much {$toCurrency} arrived in {$to->name}."]]);
        }
        $received = Money::of($fromCurrency === $toCurrency ? $data['amount'] : $data['amount_received'], $toCurrency);
        $kept = ['from' => $from, 'to' => $to, 'currency' => $fromCurrency, 'received_currency' => $toCurrency,
            'amount' => $sent->toDecimalString(), 'amount_received' => $received->toDecimalString(),
            'fee' => ($fee ?? Money::zero($fromCurrency))->toDecimalString(), 'memo' => $given, 'two' => $two];

        if ($fromCurrency === $base && $toCurrency === $base) {
            return [...$kept, 'rate' => null, 'rate_to' => null, 'audit_rate' => null,
                'drafts' => fn (string $transferId) => [$this->builder->transfer($companyId, $date, $from->getKey(), $to->getKey(), $sent,
                    $fee, Account::system('bank_charges')->getKey(), $memo, $transferId)]];
        }
        if (! $two) {
            $foreign = $fromCurrency !== $base ? $fromCurrency : $toCurrency;
            $rate = $this->rates->forDocument($company, $foreign, $data['date'], $data['fx_rate'] ?? null);

            return [...$kept, 'rate' => $rate, 'rate_to' => null, 'audit_rate' => $rate,
                'drafts' => fn (string $transferId) => [$this->builder->currencyTransfer($companyId, $date, $base, $from->getKey(), $to->getKey(),
                    $sent, $received, $rate, Account::system('fx_gain_loss')->getKey(), $fee, Account::system('bank_charges')->getKey(), $memo, $transferId)]];
        }

        // Between two foreign currencies (dollars to euros): one entry in each currency, each at its own rate (given, or
        // the day's), joined through "Money between currencies", which they leave at nothing. The first takes the amount
        // sent (and any fee) out of the source account; the second puts what arrived into the destination, and the
        // difference between the two values in the base currency is the exchange gain or loss.
        $fromRate = $this->rates->forDocument($company, $fromCurrency, $data['date'], $data['fx_rate'] ?? null);
        $toRate = $this->rates->forDocument($company, $toCurrency, $data['date'], $data['fx_rate_to'] ?? null);
        $sentBase = $sent->convertTo($base, $fromRate)->roundToCurrency();
        $receivedBase = $received->convertTo($base, $toRate)->roundToCurrency();

        return [...$kept, 'rate' => $fromRate, 'rate_to' => $toRate, 'audit_rate' => $fromRate,
            'drafts' => function (string $transferId) use ($company, $companyId, $base, $date, $from, $to, $fromCurrency, $toCurrency, $fromRate, $toRate, $sent, $received, $sentBase, $receivedBase, $fee, $memo) {
                $transit = $this->transitAccount($company);
                $first = new JournalDraft($companyId, $date, $base, $fromCurrency, $fromRate, "{$memo} ({$fromCurrency} out)", 'transfer', $transferId);
                $first->add(JournalLineDraft::credit($from->getKey(), $sentBase, $sent, 'Transfer out'));
                $first->add(JournalLineDraft::debit($transit->getKey(), $sentBase, Money::zero($fromCurrency), "To {$to->name} in {$toCurrency}"));
                if ($fee !== null && ! $fee->isZero()) {
                    $feeBase = $fee->convertTo($base, $fromRate)->roundToCurrency();
                    $first->add(JournalLineDraft::debit(Account::system('bank_charges')->getKey(), $feeBase, $fee, 'Transfer fee'));
                    $first->add(JournalLineDraft::credit($from->getKey(), $feeBase, $fee, 'Transfer fee'));
                }

                $second = new JournalDraft($companyId, $date, $base, $toCurrency, $toRate, "{$memo} ({$toCurrency} in)", 'transfer', $transferId);
                $second->add(JournalLineDraft::debit($to->getKey(), $receivedBase, $received, 'Transfer in'));
                $second->add(JournalLineDraft::credit($transit->getKey(), $sentBase, Money::zero($toCurrency), "From {$from->name} in {$fromCurrency}"));
                $difference = $sentBase->minus($receivedBase);
                if (! $difference->isZero()) {
                    $fx = Account::system('fx_gain_loss')->getKey();
                    $second->add($difference->isNegative()
                        ? JournalLineDraft::credit($fx, $difference->negated(), Money::zero($toCurrency), 'Exchange gain on transfer')
                        : JournalLineDraft::debit($fx, $difference, Money::zero($toCurrency), 'Exchange loss on transfer'));
                }

                return [$first, $second];
            }];
    }

    /**
     * "Money between currencies", made the first time two foreign currencies are exchanged: an asset each such transfer
     * passes through and leaves at nothing.
     */
    private function transitAccount(Company $company): Account
    {
        $existing = Account::query()->where('system_key', 'currency_transit')->first();
        if ($existing !== null) {
            return $existing;
        }
        $taken = DB::table('accounts')->where('company_id', $company->getKey())->pluck('code')->all();
        $code = collect(['1190', ...array_map(fn ($n) => (string) $n, range(1191, 1199))])->first(fn ($c) => ! in_array($c, $taken, true)) ?? 'FXT-' . Str::upper(Str::random(4));
        $account = new Account();
        $account->forceFill(['company_id' => $company->getKey(), 'code' => $code, 'name' => 'Money between currencies', 'type' => 'asset',
            'system_key' => 'currency_transit', 'is_active' => true])->save();

        return $account;
    }

    /** One of the company's own active money accounts, in any currency, loaded through the company-scoped model (CLAUDE.md rule 4). */
    private function moneyAccount(string $id, string $field): Account
    {
        $account = Account::query()->where('is_active', true)->whereIn('subtype', ['bank', 'mobile_money', 'cash'])->find($id);
        if ($account === null) {
            throw ValidationException::withMessages([$field => ['Choose an active bank, mobile money, cash account of this company.']]);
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
