<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use App\Domain\Receivables\JournalItems;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * An old balance on a sub-account under accounts receivable or accounts payable, moved onto the control account for one
 * customer or supplier.
 *
 * Before 135 and 140 a payment to a supplier entered by journal went on a sub-account under accounts payable (a journal
 * could not touch the control account), where the supplier's account, the ageing and Pay bills never read it. No new
 * sub-account goes there now (SubAccounts::NO_SUB_ACCOUNTS); the old ones with a balance are listed in the chart's
 * Needs attention and in the payables and receivables check. This plans the fix the user asks for, one account at a
 * time: one manual journal that takes the amount out of the sub-account and puts the same amount, on the same side, on
 * the control account for the name chosen. The line on the control account is that name's open item (140): a debit
 * balance moved under accounts payable is a credit not applied, ready to use against a bill. Nothing is applied here,
 * and nothing is ever moved without being asked.
 *
 * It only checks and plans: the journal posts through the manual journal's own path (ManualJournal, the posting
 * service), so the approval limit, closed periods and every database rule hold as for any journal. Every account and
 * name is loaded through the company's scope (CLAUDE.md rule 4); every query is the query builder with bound values.
 */
final class MoveToControl
{
    /** The control account as a sentence names it: "Accounts payable", whatever the company calls account 2000. */
    public const LABELS = ['receivable' => 'Accounts receivable', 'payable' => 'Accounts payable'];

    /**
     * The control account a sub-account sits under (at any depth) and the side it keeps, or null for any other account
     * (a control account itself included).
     *
     * @return ?array{control: Account, side: string}
     */
    public static function controlOf(Account $account): ?array
    {
        $up = $account->parent_id;
        for ($n = 0; $up !== null && $n < 10; $n++) {
            $parent = Account::query()->find($up);
            if ($parent === null) {
                return null;
            }
            $side = JournalItems::CONTROL[$parent->system_key ?? ''] ?? null;
            if ($side !== null) {
                return ['control' => $parent, 'side' => $side];
            }
            $up = $parent->parent_id;
        }

        return null;
    }

    /** What the account holds: debits less credits of every line on it, in the company's currency. */
    public static function balance(Account $account): string
    {
        return (string) (DB::table('journal_lines')->where(['company_id' => $account->company_id, 'account_id' => $account->getKey()])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b') ?? '0.00');
    }

    /**
     * The move, checked: the journal's memo and two lines, and what it does in figures.
     *
     * @return array{memo: string, lines: list<array<string, mixed>>, amount: string, balance: string, left: string, side: string,
     *     direction: string, control: Account, contact: Contact}
     *
     * @throws ValidationException naming what is wrong: the account, the name or the amount
     */
    public static function plan(Company $company, Account $account, string $contactId, ?string $amount, ?string $memo): array
    {
        $base = (string) $company->base_currency;
        $under = self::controlOf($account);
        if ($under === null) {
            throw ValidationException::withMessages(['account' => ["{$account->code} {$account->name} is not a sub-account under accounts receivable or accounts payable: only a balance kept there is moved this way."]]);
        }
        ['control' => $control, 'side' => $side] = $under;
        $label = self::LABELS[$side];
        $word = JournalItems::WORDS[$side];
        if (! $account->is_active) {
            throw ValidationException::withMessages(['account' => ["{$account->code} {$account->name} is archived: restore it in the chart of accounts first."]]);
        }
        if (in_array($account->subtype, ManualJournal::KEPT_KINDS, true) || in_array($account->system_key, ManualJournal::KEPT_KEYS, true)) {
            throw ValidationException::withMessages(['account' => ["{$account->code} {$account->name} is " . SubAccounts::kindAccount($account->subtype)
                . ' kept by its documents, so a journal entry cannot take its balance out: correct the documents that put it there.']]);
        }
        if (($account->currency ?? $base) !== $base || ($control->currency ?? $base) !== $base) {
            $kept = ($account->currency ?? $base) !== $base ? $account : $control;
            throw ValidationException::withMessages(['account' => ["{$kept->code} {$kept->name} is kept in {$kept->currency}: move its balance with a journal entry in {$kept->currency} that names the {$word}."]]);
        }

        $balance = Money::of(self::balance($account), $base);
        if ($balance->isZero()) {
            throw ValidationException::withMessages(['account' => ["{$account->code} {$account->name} has no balance: there is nothing to move."]]);
        }
        $debitBalance = ! $balance->isNegative();
        $whole = $debitBalance ? $balance : $balance->negated();
        $move = $amount === null || $amount === '' ? $whole : Money::of($amount, $base);
        if ($move->isZero() || $move->isNegative()) {
            throw ValidationException::withMessages(['amount' => ['The amount to move is above zero.']]);
        }
        if ($whole->minus($move)->isNegative()) {
            throw ValidationException::withMessages(['amount' => ["{$account->code} {$account->name} holds {$whole->toDecimalString()}: no more than that can be moved."]]);
        }

        $contact = Contact::query()->find($contactId);
        if ($contact === null || ! $contact->is_active) {
            throw ValidationException::withMessages(['contact_id' => ["Choose an active {$word} of this company."]]);
        }
        if (! ($side === 'receivable' ? $contact->is_customer : $contact->is_vendor)) {
            throw ValidationException::withMessages(['contact_id' => ["{$contact->name} is not a {$word}: a balance under {$label} goes on a {$word}'s account."]]);
        }

        $value = $move->toDecimalString();
        $memo = $memo !== null && trim($memo) !== '' ? trim($memo) : "Moved from {$account->code} {$account->name} to {$label} for {$contact->name}";
        $description = mb_substr("From {$account->code} {$account->name}", 0, 255);
        // The amount leaves the sub-account and goes on the control account on the same side it stood on.
        $lines = [
            ['account_id' => $account->getKey(), ($debitBalance ? 'credit' : 'debit') => $value, 'description' => mb_substr("To {$label} for {$contact->name}", 0, 255)],
            ['account_id' => $control->getKey(), ($debitBalance ? 'debit' : 'credit') => $value, 'contact_id' => $contact->getKey(), 'description' => $description],
        ];

        return ['memo' => mb_substr($memo, 0, 500), 'lines' => $lines, 'amount' => $value, 'balance' => $balance->toDecimalString(),
            'left' => ($debitBalance ? $balance->minus($move) : $balance->plus($move))->toDecimalString(), 'side' => $side,
            'direction' => JournalItems::direction($side, $debitBalance), 'control' => $control, 'contact' => $contact];
    }

    /**
     * What the form offers before anything is posted: the account's balance, the side, and the name to preselect when
     * the sub-account's lines carry exactly one name of the right kind, or one active name of that kind is called
     * exactly what the sub-account is. Null when the account is not one this moves.
     *
     * @return ?array{side: string, label: string, control: array{id: string, code: string, name: string}, balance: string, amount: string, direction: string, contact: ?array{id: string, name: string}}
     */
    public static function offer(Company $company, Account $account): ?array
    {
        $under = self::controlOf($account);
        if ($under === null) {
            return null;
        }
        ['control' => $control, 'side' => $side] = $under;
        $balance = Money::of(self::balance($account), (string) $company->base_currency);
        $kind = $side === 'receivable' ? 'is_customer' : 'is_vendor';
        $onLines = DB::table('journal_lines')->where(['company_id' => $account->company_id, 'account_id' => $account->getKey()])->whereNotNull('contact_id')
            ->distinct()->limit(2)->pluck('contact_id')->all();
        $found = count($onLines) === 1 ? Contact::query()->where('is_active', true)->where($kind, true)->find($onLines[0]) : null;
        if ($found === null) {
            $named = Contact::query()->where('is_active', true)->where($kind, true)->whereRaw('lower(name) = lower(?)', [trim((string) $account->name)])->limit(2)->get();
            $found = $named->count() === 1 ? $named->first() : null;
        }

        return ['side' => $side, 'label' => self::LABELS[$side], 'control' => ['id' => $control->getKey(), 'code' => $control->code, 'name' => $control->name],
            'balance' => $balance->toDecimalString(), 'amount' => ($balance->isNegative() ? $balance->negated() : $balance)->toDecimalString(),
            'direction' => JournalItems::direction($side, ! $balance->isNegative()),
            'contact' => $found === null ? null : ['id' => $found->getKey(), 'name' => $found->name]];
    }
}
