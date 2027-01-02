<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Ledger\Rounding;
use App\Domain\Ledger\Standing;
use App\Domain\Purchases\WithholdingBase;
use App\Domain\Tenancy\Models\Company;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Tax returns (Module 7), built from the ledger. What is filed is what the tax accounts moved in the period (settlement
 * entries left out); the documents behind it are shown rate by rate and one by one, so every figure drills down, and
 * any movement no current document explains (a manual journal, a void, an edit) is listed on its own. A manual journal
 * whose lines carry a tax code (159) is counted with the documents, rate by rate, as a journal.
 *
 *   VAT          output: VAT payable (sales); input: VAT receivable (purchases); net = output - input.
 *   Withholding  what was withheld from suppliers' payments and expenses (withholding payable), to pay the authority.
 *                Tax customers withheld from the company on payments and cash sales (withholding receivable) is a
 *                credit against profit tax, not part of it; so is tax paid in advance on a bill or an expense (at
 *                customs, say). A bill's or an expense's line on withholding payable pays the authority: like a
 *                settlement, it is left out of the period's withholding and listed on its own (172). What customers
 *                withheld is cleared from the register: used against profit tax or written off (clearReceivable).
 *
 * Filing records the return with its figures (039); its period is then locked for that tax's accounts. Settling posts
 * one entry: VAT payable against VAT receivable and the bank for what is due, or withholding payable against the bank
 * for what is still owed (what was paid to the authority after the period counts first: withholdingOwed).
 *
 * A VAT credit (input above output) carries forward: the next VAT return brings it forward and sets it against what it
 * owes, and whatever is still left carries on to the one after. The credit stays in VAT receivable until a settlement
 * sets it against VAT payable, so each settlement credits VAT receivable with all of the output it does not pay from
 * the bank: its own input VAT and the credit brought forward, up to the output.
 */
final class TaxReturns
{
    /** tot: turnover tax, where the country pack (or the company) has TOT rates; it posts to its own account (052). */
    public const KINDS = ['vat', 'withholding', 'tot'];

    private const SALES = ['invoice' => 1, 'sales_receipt' => 1, 'credit_note' => -1];

    private const PURCHASES = ['bill' => 1, 'expense' => 1, 'vendor_credit' => -1];

    private const POSTED = ['posted', 'part_paid', 'paid'];

    private const ACCOUNTS = ['vat' => ['vat_payable', 'vat_receivable'], 'withholding' => ['withholding_payable', 'withholding_receivable'], 'tot' => ['tot_payable', null]];

    /** 172: the entry that clears tax customers withheld (JournalSources). */
    public const CLEARED = 'withholding_cleared';

    /** 172: the payable accounts that are not the profit tax: what is withheld is never used against them. */
    private const NOT_PROFIT_TAX = ['vat_payable', 'withholding_payable', 'tot_payable'];

    public function __construct(private readonly PostingService $posting, private readonly WithholdingBase $withholdingBase)
    {
    }

    /** @return array<string, mixed> the worksheet of a period */
    public function worksheet(Company $company, string $kind, string $from, string $to): array
    {
        $id = $company->getKey();
        [$payableKey, $receivableKey] = self::ACCOUNTS[$kind];
        if ($kind === 'tot' && ! Account::query()->where('system_key', 'tot_payable')->exists()) {
            throw ValidationException::withMessages(['kind' => ['This company has no turnover tax: add a TOT rate first (its country pack has none).']]);
        }
        $payable = Account::system($payableKey)->getKey();
        $receivable = $receivableKey === null ? $payable : Account::system($receivableKey)->getKey();
        $movement = fn (string $account, string $sign) => (string) DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where(['l.company_id' => $id, 'l.account_id' => $account])->whereBetween('l.entry_date', [$from, $to])->where('e.source_type', '<>', 'tax_settlement')
            ->selectRaw($sign === 'credit' ? 'coalesce(sum(l.credit - l.debit), 0)::numeric(20,2)::text AS m' : 'coalesce(sum(l.debit - l.credit), 0)::numeric(20,2)::text AS m')
            ->value('m');
        $base = $company->base_currency;
        $output = Money::of($movement($payable, 'credit'), $base);
        $input = $kind === 'vat' ? Money::of($movement($receivable, 'debit'), $base) : Money::zero($base);

        $explained = [];
        if ($kind === 'vat') {
            // Sales: every tax but turnover tax posts to VAT payable. Purchases: only VAT, and only for a VAT-registered
            // company, is reclaimed; otherwise it is part of the cost (ApproveInvoice).
            $journals = $this->journalTaxLines($id, $from, $to);
            $sales = $this->withJournals($this->vatSide($id, self::SALES, $from, $to, "coalesce(r.kind, '') <> 'tot'"), $id, $journals, 'sales', 'vat');
            // 120: from the day the registration takes effect; bills before it kept their VAT in the cost.
            $since = VatRegistration::since($company);
            $reclaimFrom = $since !== null && $since > $from ? $since : $from;
            $purchases = $this->withJournals($this->vatSide($id, self::PURCHASES, $reclaimFrom <= $to ? $reclaimFrom : $from, $to,
                $since !== null && $reclaimFrom <= $to ? "r.kind = 'vat'" : 'false'), $id, $journals, 'purchases', 'vat');
            // 164: VAT on imported services the company accounts for itself: owed on the sales side, reclaimed on the
            // purchases side when registered on the bill's date (as ApproveInvoice posted it).
            $reverse = $this->reverseCharge($id, $from, $to);
            if ($reverse->isNotEmpty()) {
                $sales = $this->withReverseCharge($sales, $reverse);
                $purchases = $this->reclaimingReverseCharge($purchases, $reverse->filter(fn ($r) => VatRegistration::on($company, substr((string) $r->issue_date, 0, 10))));
            }
            $explained = [...$sales['entries'], ...$purchases['entries']];
            $sides = ['sales' => $sales, 'purchases' => $purchases];
            $documentsOutput = Money::of($sales['tax'], $base);
            $documentsInput = Money::of($purchases['tax'], $base);
        } elseif ($kind === 'tot') {
            // Sales taxed at a TOT rate post their tax to TOT payable (ApproveInvoice); there is nothing to reclaim.
            $sales = $this->withJournals($this->vatSide($id, self::SALES, $from, $to, "r.kind = 'tot'"), $id, $this->journalTaxLines($id, $from, $to), 'sales', 'tot');
            $explained = $sales['entries'];
            $sides = ['sales' => $sales];
            $documentsOutput = Money::of($sales['tax'], $base);
            $documentsInput = Money::zero($base);
        } else {
            $register = $this->withholdingRegister($id, $from, $to, 'out');
            // 172: paid to the authority on a bill's or an expense's line: a payment of the tax, as a settlement is, so it
            // is added back (the period's withholding is what was withheld) and listed on its own.
            $register['paid_to_authority'] = $this->withholdingLines($id, $payable, $from, $to);
            $output = $output->plus(Money::of($register['paid_to_authority']['total'], $base));
            // The credits side, outside the return: what customers withheld, tax paid in advance, and what was cleared.
            $credits = $this->withholdingRegister($id, $from, $to, 'in');
            $credits['paid_in_advance'] = $this->withholdingLines($id, $receivable, $from, $to);
            $credits['cleared'] = $this->clearings($id, $receivable, $from, $to);
            $explained = [...$register['entries'], ...$register['paid_to_authority']['entries'], ...$credits['entries'],
                ...$credits['paid_in_advance']['entries'], ...$credits['cleared']['entries']];
            $sides = ['withheld' => $register, 'withheld_by_customers' => $credits,
                // What each account holds at the end of the period: still owed to the authority, still to claim back.
                'balances' => ['payable' => $this->balanceOn($id, $payable, $to, true), 'receivable' => $this->balanceOn($id, $receivable, $to, false)]];
            $documentsOutput = Money::of($register['tax'], $base);
            $documentsInput = Money::zero($base);
        }
        // Every other movement on the tax's accounts (172: both withholding accounts, as both VAT accounts).
        $other = DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where('l.company_id', $id)->whereIn('l.account_id', array_values(array_unique([$payable, $receivable])))
            ->whereBetween('l.entry_date', [$from, $to])->where('e.source_type', '<>', 'tax_settlement')
            ->where('e.status', '<>', Standing::REPLACED)   // 142: what an edit replaced, and what cancels it, is no movement
            ->whereNotIn('e.id', array_values(array_unique($explained)))
            ->groupBy('e.id', 'e.number', 'e.entry_date', 'e.memo', 'e.source_type')->orderBy('e.entry_date')->orderBy('e.number')
            ->select('e.id', 'e.number', 'e.entry_date', 'e.memo', 'e.source_type')
            ->selectRaw('sum(CASE WHEN l.account_id = ? THEN l.credit - l.debit ELSE 0 END)::numeric(20,2)::text AS output', [$payable])
            ->selectRaw('sum(CASE WHEN l.account_id = ? THEN l.debit - l.credit ELSE 0 END)::numeric(20,2)::text AS input', [$receivable])
            ->limit(500)->get();
        // A VAT credit of an earlier return, set against this one: what is due is the net less it; what it does not use
        // carries on to the next return.
        [$brought, $broughtFrom] = $kind === 'vat' ? $this->creditBroughtForward($id, $from, $to, $base) : [Money::zero($base), null];
        $owed = $output->minus($input)->minus($brought);
        $numbers = EntryNumbers::for($id, $other->pluck('id'));   // the journal numbers people see

        return [
            'kind' => $kind, 'from' => $from, 'to' => $to, 'currency' => $base,
            'output_tax' => $output->toDecimalString(), 'input_tax' => $input->toDecimalString(), 'net' => $output->minus($input)->toDecimalString(),
            'credit_brought_forward' => $brought->toDecimalString(), 'brought_forward_from' => $broughtFrom,
            'due' => ($owed->isNegative() ? Money::zero($base) : $owed)->toDecimalString(),
            'credit_carried_forward' => ($kind === 'vat' && $owed->isNegative() ? $owed->negated() : Money::zero($base))->toDecimalString(),
            ...$sides,
            'other' => [
                'output' => $output->minus($documentsOutput)->toDecimalString(),
                // 172: on a withholding worksheet, what moved withholding receivable otherwise (outside the return).
                'input' => $kind === 'withholding'
                    ? (string) $other->reduce(fn ($t, $e) => $t->plus((string) $e->input), BigDecimal::zero())->toScale(2)
                    : $input->minus($documentsInput)->toDecimalString(),
                'entries' => $other->map(fn ($e) => ['id' => $e->id, 'number' => (int) $e->number, 'display_number' => $numbers[$e->id]['display_number'] ?? null, 'date' => $e->entry_date, 'memo' => $e->memo,
                    'source_type' => $e->source_type, 'output' => $e->output, 'input' => $e->input])->values()->all(),
            ],
        ];
    }

    /**
     * File a return for a period that has ended: its figures are built now and kept with it, and the period is then
     * locked for that tax (039).
     *
     * @return string the return's id
     */
    public function file(Company $company, string $kind, string $from, string $to, string $filedOn, ?string $reference, string $userId): string
    {
        return DB::transaction(function () use ($company, $kind, $from, $to, $filedOn, $reference, $userId) {
            DB::select('select pg_advisory_xact_lock(ledger_period_lock_key(?::uuid))', [$company->getKey()]);   // no posting slips in while it is filed
            $overlap = DB::table('tax_returns')->where(['company_id' => $company->getKey(), 'kind' => $kind])
                ->where('period_start', '<=', $to)->where('period_end', '>=', $from)->first(['period_start', 'period_end']);
            if ($overlap !== null) {
                throw ValidationException::withMessages(['period_start' => ["A {$kind} return already covers {$overlap->period_start} to {$overlap->period_end}."]]);
            }
            $sheet = $this->worksheet($company, $kind, $from, $to);
            $id = (string) Str::uuid7();
            DB::table('tax_returns')->insert([
                'id' => $id, 'company_id' => $company->getKey(), 'kind' => $kind, 'period_start' => $from, 'period_end' => $to,
                'filed_on' => $filedOn, 'reference' => $reference, 'output_tax' => $sheet['output_tax'], 'input_tax' => $sheet['input_tax'], 'net' => $sheet['net'],
                'figures' => json_encode($sheet, JSON_THROW_ON_ERROR), 'filed_by' => $userId,
            ]);

            return $id;
        });
    }

    /**
     * Settle a filed return on a day after its period: one entry, and the return names it.
     *
     * @return array{entry: array{id: string, number: int}, paid: string}
     */
    public function settle(Company $company, object $return, string $date, ?string $bankAccountId, string $userId): array
    {
        // 172: a withholding return pays only what is still owed (settleWithholding); VAT and turnover tax as before.
        if ($return->kind === 'withholding') {
            return $this->settleWithholding($company, $return, $date, $bankAccountId, $userId);
        }
        $base = $company->base_currency;
        $output = Money::of((string) $return->output_tax, $base);
        $input = Money::of((string) $return->input_tax, $base);
        // The credit brought forward as filed (a return filed before credits carried forward has none).
        $figures = json_decode((string) $return->figures, true, 512, JSON_THROW_ON_ERROR);
        $brought = Money::of((string) ($return->kind === 'vat' ? ($figures['credit_brought_forward'] ?? '0') : '0'), $base);
        $due = $output->minus($input)->minus($brought);
        [$payableKey, $receivableKey] = self::ACCOUNTS[$return->kind];
        if ($output->isZero() || $output->isNegative()) {
            throw ValidationException::withMessages(['date' => ['Nothing is due on this return: there is nothing to settle (a credit carries forward).']]);
        }
        $paid = $due->isNegative() ? Money::zero($base) : $due;
        $bank = null;
        if (! $paid->isZero()) {
            $bank = $bankAccountId === null ? null : Account::query()->whereKey($bankAccountId)->whereIn('subtype', ['bank', 'cash', 'mobile_money'])->where('is_active', true)->first();
            if ($bank === null || ($bank->currency !== null && $bank->currency !== $base)) {
                throw ValidationException::withMessages(['bank_account_id' => ["Choose the bank, wallet or cash account the {$paid->toDecimalString()} was paid from, in {$base}."]]);
            }
        }
        $label = match ($return->kind) { 'vat' => 'VAT', 'tot' => 'Turnover tax', default => 'Withholding tax' };
        $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1',
            "{$label} return {$return->period_start} to {$return->period_end} settled" . ($return->reference ? " ({$return->reference})" : ''), 'tax_settlement', $return->id);
        $draft->add(JournalLineDraft::debit(Account::system($payableKey)->getKey(), $output, null, "{$label} due for the period"));
        // VAT: what the bank does not pay is the input VAT and the credit brought forward, set against the output (never
        // more than it); a credit beyond it stays receivable and carries forward to the next return.
        $offset = $output->minus($paid);
        if ($return->kind === 'vat' && ! $offset->isZero()) {
            $draft->add(JournalLineDraft::credit(Account::system($receivableKey)->getKey(), $offset, null,
                $brought->isZero() ? 'Input VAT set against it' : 'Input VAT and the credit brought forward set against it'));
        }
        if ($bank !== null) {
            $draft->add(JournalLineDraft::credit($bank->getKey(), $paid, null, "Paid to the tax authority"));
        }

        return DB::transaction(function () use ($draft, $userId, $return, $date, $paid) {
            $entry = $this->posting->post($draft, $userId);
            DB::table('tax_returns')->where(['company_id' => $return->company_id, 'id' => $return->id])
                ->update(['settlement_entry_id' => $entry->getKey(), 'settled_on' => $date]);

            return ['entry' => ['id' => $entry->getKey(), 'number' => (int) $entry->number], 'paid' => $paid->toDecimalString()];
        });
    }

    /**
     * 172: settle a withholding return for what it still owes on the day (withholdingOwed): the tax withheld in its
     * period, less what was already paid to the authority after it, on a bill or an expense line, by a void or by an
     * earlier return's settlement. One entry: withholding payable against the bank for that amount. Debiting the whole
     * return when part of it was paid on a bill would take the account below zero; nothing left to pay is refused, as a
     * return is never marked settled without its entry (039).
     *
     * @return array{entry: array{id: string, number: int}, paid: string}
     */
    private function settleWithholding(Company $company, object $return, string $date, ?string $bankAccountId, string $userId): array
    {
        $base = $company->base_currency;
        if (! BigDecimal::of((string) $return->output_tax)->isPositive()) {
            throw ValidationException::withMessages(['date' => ['Nothing is due on this return: there is nothing to settle (a credit carries forward).']]);
        }
        $draftFor = function (Money $paid, Account $bank) use ($company, $return, $date, $base): JournalDraft {
            $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1',
                "Withholding tax return {$return->period_start} to {$return->period_end} settled" . ($return->reference ? " ({$return->reference})" : ''), 'tax_settlement', $return->id);
            $draft->add(JournalLineDraft::debit(Account::system('withholding_payable')->getKey(), $paid, null, 'Withholding tax due for the period'));
            $draft->add(JournalLineDraft::credit($bank->getKey(), $paid, null, 'Paid to the tax authority'));

            return $draft;
        };

        return DB::transaction(function () use ($company, $return, $date, $bankAccountId, $userId, $base, $draftFor) {
            // No posting slips in between what is still owed and the settlement (the exclusive period lock, as filing takes).
            DB::select('select pg_advisory_xact_lock(ledger_period_lock_key(?::uuid))', [$company->getKey()]);
            $owed = $this->withholdingOwed($company->getKey(), $return, $date);
            if ($owed['covered'] !== null) {
                throw ValidationException::withMessages(['date' => [$owed['covered']]]);
            }
            $paid = Money::of($owed['paid'], $base);
            $bank = $bankAccountId === null ? null : Account::query()->whereKey($bankAccountId)->whereIn('subtype', ['bank', 'cash', 'mobile_money'])->where('is_active', true)->first();
            if ($bank === null || ($bank->currency !== null && $bank->currency !== $base)) {
                throw ValidationException::withMessages(['bank_account_id' => ["Choose the bank, wallet or cash account the {$paid->toDecimalString()} was paid from, in {$base}."]]);
            }
            $entry = $this->posting->post($draftFor($paid, $bank), $userId);
            DB::table('tax_returns')->where(['company_id' => $return->company_id, 'id' => $return->id])
                ->update(['settlement_entry_id' => $entry->getKey(), 'settled_on' => $date]);

            return ['entry' => ['id' => $entry->getKey(), 'number' => (int) $entry->number], 'paid' => $paid->toDecimalString()];
        });
    }

    /**
     * 172: what a withholding return still owes on a day, and what it would pay. Withholding payable at the end of its
     * period, less every debit to it after the period up to the day (bill and expense lines paying the authority, voids,
     * earlier returns' settlements): money paid after a period pays the oldest debt first. Settlements of returns for
     * later periods are left out, so returns settled out of order each still pay their own. What is paid is the
     * return's due, at most what is still owed, never below zero; `covered` says why nothing is left, when nothing is.
     *
     * @return array{date: string, due: string, held_at_end: string, paid_after: string, still_owed: string, paid: string,
     *     payments: list<array<string, mixed>>, covered: ?string}
     */
    public function withholdingOwed(string $companyId, object $return, string $date): array
    {
        $payable = Account::system('withholding_payable')->getKey();
        $end = (string) $return->period_end;
        $later = DB::table('tax_returns')->where(['company_id' => $companyId, 'kind' => 'withholding'])->where('period_start', '>', $end)
            ->whereNotNull('settlement_entry_id')->pluck('settlement_entry_id')->all();
        $debits = fn () => DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->where(['l.company_id' => $companyId, 'l.account_id' => $payable])->where('l.debit', '>', 0)
            ->where('l.entry_date', '>', $end)->where('l.entry_date', '<=', $date)
            ->where('e.status', '<>', Standing::REPLACED)   // 142: what an edit replaced, and what cancels it, is no payment
            ->whereNotIn('e.id', $later);
        // The whole of it, however many entries; the list below shows the first 500.
        $after = BigDecimal::of((string) $debits()->selectRaw('coalesce(sum(l.debit), 0)::numeric(20,2)::text AS b')->value('b'));
        $rows = $debits()
            ->groupBy('e.id', 'e.number', 'e.entry_date', 'e.memo')
            ->orderBy('e.entry_date')->orderBy('e.number')
            ->select('e.id', 'e.number', 'e.entry_date', 'e.memo')
            ->selectRaw('sum(l.debit)::numeric(20,2)::text AS amount')
            ->limit(500)->get();
        $numbers = EntryNumbers::for($companyId, $rows->pluck('id'));   // the journal number people see, and the record behind it
        $payments = $rows->map(fn ($r) => ['id' => (string) $r->id, 'number' => (int) $r->number, 'display_number' => $numbers[$r->id]['display_number'] ?? null,
            'source' => EntryNumbers::sourceOf($numbers, (string) $r->id), 'date' => substr((string) $r->entry_date, 0, 10), 'memo' => $r->memo,
            'amount' => $r->amount])->values()->all();

        $held = BigDecimal::of($this->balanceOn($companyId, $payable, $end, true));
        $still = $held->minus($after);
        $still = $still->isNegative() ? BigDecimal::zero() : $still;
        $due = BigDecimal::of((string) $return->output_tax);   // withholding: what was withheld in the period, nothing set against it
        $paid = $due->isGreaterThan($still) ? $still : $due;
        $paid = $paid->isNegative() ? BigDecimal::zero() : $paid;
        $two = fn (BigDecimal $v) => (string) $v->toScale(2);
        $named = array_map(fn (array $p) => match (true) {
            ($p['source']['type'] ?? null) === 'tax_settlement' => "an earlier return's settlement (journal " . EntryNumbers::label($p['display_number'], $p['number']) . ')',
            in_array($p['source']['type'] ?? null, ['bill', 'expense', 'vendor_credit', 'payment_made', 'refund'], true) && ($p['source']['number'] ?? null) !== null
                => str_replace('_', ' ', (string) $p['source']['type']) . ' ' . $p['source']['number'],
            default => 'journal ' . EntryNumbers::label($p['display_number'], $p['number']),
        }, $payments);
        $covered = ! $paid->isZero() ? null : ($after->isPositive()
            ? "Already paid: {$two($after)} was paid to the tax authority after this period (" . implode(', ', array_slice($named, 0, 5)) . (count($named) > 5 ? ', …' : '') . '), which covers this return.'
            : 'Already paid: withholding tax payable held nothing to pay at the end of this period (what was withheld in it was already paid to the tax authority), which covers this return.');

        return ['date' => $date, 'due' => $two($due), 'held_at_end' => $two($held), 'paid_after' => $two($after), 'still_owed' => $two($still),
            'paid' => $two($paid), 'payments' => $payments, 'covered' => $covered];
    }

    /**
     * The VAT credit an earlier return carries forward to the period: that of the last VAT return filed before it,
     * unless a return filed for a later period already brought it forward (a credit is used once). A return filed
     * before credits carried forward kept none in its figures: its own credit (input above output) is what it carries.
     *
     * @return array{0: Money, 1: ?array{id: string, period_start: string, period_end: string}}
     */
    private function creditBroughtForward(string $companyId, string $from, string $to, string $base): array
    {
        $previous = DB::table('tax_returns')->where(['company_id' => $companyId, 'kind' => 'vat'])->where('period_end', '<', $from)
            ->orderByDesc('period_end')->first(['id', 'period_start', 'period_end', 'output_tax', 'input_tax', 'figures']);
        if ($previous === null) {
            return [Money::zero($base), null];
        }
        $figures = json_decode((string) $previous->figures, true, 512, JSON_THROW_ON_ERROR);
        $carried = isset($figures['credit_carried_forward'])
            ? Money::of((string) $figures['credit_carried_forward'], $base)
            : Money::of((string) $previous->input_tax, $base)->minus(Money::of((string) $previous->output_tax, $base));
        if ($carried->isZero() || $carried->isNegative()) {
            return [Money::zero($base), null];
        }
        $taken = DB::table('tax_returns')->where(['company_id' => $companyId, 'kind' => 'vat'])->where('period_start', '>', $to)
            ->where('figures->brought_forward_from->id', $previous->id)->exists();
        if ($taken) {
            return [Money::zero($base), null];
        }

        return [$carried, ['id' => $previous->id, 'period_start' => $previous->period_start, 'period_end' => $previous->period_end]];
    }

    /**
     * One side of the VAT return from its documents: by rate (taxable amount and tax, in the base currency) and by
     * document, with the entries they posted. $taxCounts is which lines' tax went to the VAT account.
     *
     * @param array<string, int> $types document type => sign
     * @return array{rates: list<array<string, string>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>}
     */
    private function vatSide(string $companyId, array $types, string $from, string $to, string $taxCounts): array
    {
        $taxCounts = in_array($taxCounts, ["coalesce(r.kind, '') <> 'tot'", "r.kind = 'vat'", "r.kind = 'tot'", 'false'], true) ? $taxCounts : 'false';   // one of the fixed conditions above
        $sign = 'CASE d.type ' . implode(' ', array_map(fn ($t, $s) => "WHEN '{$t}' THEN {$s}", array_keys($types), $types)) . ' END';   // fixed names, not input
        $lines = DB::table('document_lines as dl')
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'dl.company_id')->on('d.id', '=', 'dl.document_id'))
            ->leftJoin('tax_rates as r', 'r.id', '=', 'dl.tax_rate_id')
            ->where('dl.company_id', $companyId)->whereIn('d.type', array_keys($types))->whereIn('d.status', self::POSTED)
            ->where('d.out_of_scope', false)   // 110: out of scope of tax, not on the return
            ->whereBetween('d.issue_date', [$from, $to]);
        if ($types === self::PURCHASES) {
            // A purchase line only: a bill line that repays a loan or records drawings is not a purchase (LineAccounts).
            $lines->leftJoin('accounts as la', fn ($j) => $j->on('la.company_id', '=', 'dl.company_id')->on('la.id', '=', 'dl.account_id'));
            \App\Domain\Purchases\LineAccounts::whereCost($lines, 'la');
        }
        $rates = (clone $lines)->groupBy('r.code', 'r.name', 'r.rate', 'r.kind')->orderBy('r.code')
            ->select('r.code', 'r.name', 'r.rate', 'r.kind')
            ->selectRaw("sum(({$sign}) * round(dl.line_subtotal * d.fx_rate, 2))::numeric(20,2)::text AS taxable")
            ->selectRaw("sum(CASE WHEN {$taxCounts} THEN ({$sign}) * round(dl.line_tax * d.fx_rate, 2) ELSE 0 END)::numeric(20,2)::text AS tax")
            ->get();
        $documents = (clone $lines)->join('contacts as c', 'c.id', '=', 'd.contact_id')
            ->groupBy('d.id', 'd.type', 'd.number', 'd.reference', 'd.issue_date', 'd.due_date', 'd.currency', 'd.fx_rate', 'c.name', 'c.tax_id', 'd.journal_entry_id')
            ->orderBy('d.issue_date')->orderBy('d.number')
            ->select('d.id', 'd.type', 'd.number', 'd.reference', 'd.issue_date', 'd.due_date', 'd.currency', 'd.fx_rate', 'c.name as contact', 'c.tax_id', 'd.journal_entry_id')
            ->selectRaw("sum(({$sign}) * round(dl.line_subtotal * d.fx_rate, 2))::numeric(20,2)::text AS taxable")
            ->selectRaw("sum(CASE WHEN {$taxCounts} THEN ({$sign}) * round(dl.line_tax * d.fx_rate, 2) ELSE 0 END)::numeric(20,2)::text AS tax")
            ->limit(2000)->get();
        // Each document's share of each rate (a rate's amount opens the documents behind it): the same lines, the same
        // sums, cut by document and rate, so a rate's documents add up to the rate.
        $byRate = [];
        foreach ((clone $lines)->groupBy('d.id', 'r.code')->select('d.id', 'r.code')
            ->selectRaw("sum(({$sign}) * round(dl.line_subtotal * d.fx_rate, 2))::numeric(20,2)::text AS taxable")
            ->selectRaw("sum(CASE WHEN {$taxCounts} THEN ({$sign}) * round(dl.line_tax * d.fx_rate, 2) ELSE 0 END)::numeric(20,2)::text AS tax")
            ->get() as $r) {
            $byRate[$r->id][$r->code ?? 'NONE'] = ['taxable' => $r->taxable, 'tax' => $r->tax];
        }
        $sum = fn ($rows, string $col) => $rows->reduce(fn ($t, $r) => $t->plus((string) $r->{$col}), \Brick\Math\BigDecimal::zero())->toScale(2)->__toString();

        return [
            'rates' => $rates->map(fn ($r) => ['code' => $r->code ?? 'NONE', 'name' => $r->name ?? 'No tax rate', 'rate' => $r->rate === null ? null : (string) $r->rate,
                'kind' => $r->kind, 'taxable' => $r->taxable, 'tax' => $r->tax])->values()->all(),
            // Each document with its supplier's reference (the invoice number input VAT is claimed on), due date and
            // currency and rate (the amounts are in the company's currency at the document's own rate).
            'documents' => $documents->map(fn ($d) => ['id' => $d->id, 'type' => $d->type, 'number' => $d->number, 'reference' => $d->reference, 'date' => $d->issue_date,
                'due_date' => $d->due_date, 'currency' => $d->currency, 'exchange_rate' => (string) $d->fx_rate, 'contact' => $d->contact,
                'tax_id' => $d->tax_id, 'taxable' => $d->taxable, 'tax' => $d->tax, 'by_rate' => $byRate[$d->id] ?? []])->values()->all(),
            'taxable' => $sum($rates, 'taxable'), 'tax' => $sum($rates, 'tax'),
            'entries' => $documents->pluck('journal_entry_id')->filter()->values()->all(),
        ];
    }

    /**
     * 164: the purchase lines in the period at a reverse-charge rate, by document and rate: the amount before tax and the
     * VAT the company accounts for, each line's VAT rounded and converted as it was posted (company's currency).
     */
    private function reverseCharge(string $companyId, string $from, string $to): \Illuminate\Support\Collection
    {
        $sign = 'CASE d.type ' . implode(' ', array_map(fn ($t, $s) => "WHEN '{$t}' THEN {$s}", array_keys(self::PURCHASES), self::PURCHASES)) . ' END';   // fixed names, not input

        return DB::table('document_lines as dl')
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'dl.company_id')->on('d.id', '=', 'dl.document_id'))
            ->join('tax_rates as r', 'r.id', '=', 'dl.tax_rate_id')
            ->join('contacts as c', 'c.id', '=', 'd.contact_id')
            ->where('dl.company_id', $companyId)->where('r.reverse_charge', true)
            ->whereIn('d.type', array_keys(self::PURCHASES))->whereIn('d.status', self::POSTED)->where('d.out_of_scope', false)
            ->whereBetween('d.issue_date', [$from, $to])
            ->groupBy('d.id', 'd.type', 'd.number', 'd.reference', 'd.issue_date', 'd.due_date', 'd.currency', 'd.fx_rate', 'c.name', 'c.tax_id', 'd.journal_entry_id', 'r.code', 'r.name', 'r.rate')
            ->orderBy('d.issue_date')->orderBy('d.number')->limit(2000)
            ->select('d.id', 'd.type', 'd.number', 'd.reference', 'd.issue_date', 'd.due_date', 'd.currency', 'd.fx_rate', 'c.name as contact', 'c.tax_id', 'd.journal_entry_id', 'r.code', 'r.name', 'r.rate')
            ->selectRaw("sum(({$sign}) * round(dl.line_subtotal * d.fx_rate, 2))::numeric(20,2)::text AS taxable")
            ->selectRaw("sum(({$sign}) * round(round(dl.line_subtotal * r.rate, 2) * d.fx_rate, 2))::numeric(20,2)::text AS tax")
            ->get();
    }

    /**
     * 164: the sales side with the VAT owed on imported services: one row per reverse-charge rate, and each bill behind it.
     *
     * @param array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>} $side
     * @return array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>}
     */
    private function withReverseCharge(array $side, \Illuminate\Support\Collection $reverse): array
    {
        $rates = [];
        $documents = [];
        foreach ($reverse as $r) {
            $rates[$r->code] ??= ['code' => $r->code, 'name' => "Reverse charge on imported services ({$r->name})", 'rate' => (string) $r->rate, 'kind' => 'vat',
                'reverse_charge' => true, 'taxable' => '0.00', 'tax' => '0.00'];
            $rates[$r->code]['taxable'] = (string) BigDecimal::of($rates[$r->code]['taxable'])->plus((string) $r->taxable)->toScale(2);
            $rates[$r->code]['tax'] = (string) BigDecimal::of($rates[$r->code]['tax'])->plus((string) $r->tax)->toScale(2);
            $documents[$r->id] ??= ['id' => $r->id, 'type' => $r->type, 'number' => $r->number, 'reference' => $r->reference, 'date' => $r->issue_date,
                'due_date' => $r->due_date, 'currency' => $r->currency, 'exchange_rate' => (string) $r->fx_rate, 'contact' => $r->contact, 'tax_id' => $r->tax_id,
                'taxable' => '0.00', 'tax' => '0.00', 'by_rate' => [], 'journal_entry_id' => $r->journal_entry_id];
            $documents[$r->id]['taxable'] = (string) BigDecimal::of($documents[$r->id]['taxable'])->plus((string) $r->taxable)->toScale(2);
            $documents[$r->id]['tax'] = (string) BigDecimal::of($documents[$r->id]['tax'])->plus((string) $r->tax)->toScale(2);
            $documents[$r->id]['by_rate'][$r->code] = ['taxable' => (string) $r->taxable, 'tax' => (string) $r->tax];
        }
        foreach ($documents as $d) {
            if ($d['journal_entry_id'] !== null) {
                $side['entries'][] = $d['journal_entry_id'];
            }
            unset($d['journal_entry_id']);
            $side['documents'][] = $d;
        }
        $side['rates'] = [...$side['rates'], ...array_values($rates)];
        $side['taxable'] = (string) array_reduce($side['rates'], fn ($t, $r) => $t->plus((string) $r['taxable']), BigDecimal::zero())->toScale(2);
        $side['tax'] = (string) array_reduce($side['rates'], fn ($t, $r) => $t->plus((string) $r['tax']), BigDecimal::zero())->toScale(2);

        return $side;
    }

    /**
     * 164: the purchases side with the VAT reclaimed on imported services, on the rows and documents the reverse-charge
     * lines are already in (at no tax, as the supplier charged none).
     *
     * @param array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>} $side
     * @return array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>}
     */
    private function reclaimingReverseCharge(array $side, \Illuminate\Support\Collection $reverse): array
    {
        foreach ($reverse as $r) {
            foreach ($side['rates'] as $i => $rate) {
                if ($rate['code'] === $r->code) {
                    $side['rates'][$i]['tax'] = (string) BigDecimal::of((string) $rate['tax'])->plus((string) $r->tax)->toScale(2);
                    $side['rates'][$i]['reverse_charge'] = true;
                }
            }
            foreach ($side['documents'] as $i => $d) {
                if ($d['id'] === $r->id) {
                    $side['documents'][$i]['tax'] = (string) BigDecimal::of((string) $d['tax'])->plus((string) $r->tax)->toScale(2);
                    $was = $d['by_rate'][$r->code] ?? ['taxable' => '0.00', 'tax' => '0.00'];
                    $side['documents'][$i]['by_rate'][$r->code] = ['taxable' => $was['taxable'], 'tax' => (string) BigDecimal::of((string) $was['tax'])->plus((string) $r->tax)->toScale(2)];
                }
            }
        }
        $side['tax'] = (string) array_reduce($side['rates'], fn ($t, $r) => $t->plus((string) $r['tax']), BigDecimal::zero())->toScale(2);

        return $side;
    }

    /**
     * The lines of manual journals and of bank deposits in the period that carry a tax code (159, 171), in the entries
     * that stand (an edited journal and the entry that cancels it are left out; a reversal names the same rates, so a
     * reversed journal comes to nothing). Amounts in the company's currency.
     */
    private function journalTaxLines(string $companyId, string $from, string $to): \Illuminate\Support\Collection
    {
        return Standing::only(DB::table('journal_lines as l')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'l.company_id')->on('e.id', '=', 'l.journal_entry_id'))
            ->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->join('tax_rates as r', 'r.id', '=', 'l.tax_rate_id')
            ->leftJoin('contacts as c', 'c.id', '=', 'l.contact_id')
            ->where('l.company_id', $companyId)->whereNotNull('l.tax_rate_id')->whereBetween('l.entry_date', [$from, $to]))
            ->orderBy('l.entry_date')->orderBy('e.number')->orderBy('l.line_no')->limit(5000)
            ->get(['l.journal_entry_id', 'e.reference', 'l.entry_date', 'e.currency', 'e.fx_rate', 'a.type', 'a.system_key', 'l.debit', 'l.credit', 'l.tax_line',
                'r.code', 'r.name', 'r.rate', 'r.kind', 'c.name as contact', 'c.tax_id']);
    }

    /**
     * One side of a return with the journals that carry a tax code added to it: each journal as one more row of the
     * documents (type journal; a bank deposit's entry, type deposit, under the deposit's number), and its amounts in the
     * rates. A line is a sale when it is on an income account or is a credit to an account that is neither an expense
     * nor an asset (LineTax::taxAccount); its tax counts when it went to the return's account (VAT payable or turnover
     * tax payable for sales, VAT receivable for purchases), not when it was kept in the cost.
     *
     * @param array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>} $side
     * @return array{rates: list<array<string, mixed>>, documents: list<array<string, mixed>>, taxable: string, tax: string, entries: list<string>}
     */
    private function withJournals(array $side, string $companyId, \Illuminate\Support\Collection $lines, string $which, string $kind): array
    {
        $counts = $which === 'sales' ? ($kind === 'tot' ? 'tot_payable' : 'vat_payable') : 'vat_receivable';
        $entries = [];
        foreach ($lines as $l) {
            $isDebit = (float) $l->debit > 0;
            $sale = $l->tax_line ? in_array($l->system_key, ['vat_payable', 'tot_payable'], true) : ($l->type === 'income' || (! $isDebit && ! in_array($l->type, ['expense', 'asset'], true)));
            if ($sale !== ($which === 'sales') || ($kind === 'tot') !== ($l->kind === 'tot')) {
                continue;
            }
            // Sales count credits up and purchases debits.
            $amount = BigDecimal::of((string) $l->credit)->minus((string) $l->debit);
            $amount = $which === 'sales' ? $amount : $amount->negated();
            $entries[$l->journal_entry_id] ??= ['row' => $l, 'by_rate' => []];
            $r = $entries[$l->journal_entry_id]['by_rate'][$l->code] ?? ['taxable' => BigDecimal::zero(), 'tax' => BigDecimal::zero(), 'rate' => $l];
            if (! $l->tax_line) {
                $r['taxable'] = $r['taxable']->plus($amount);
            } elseif ($l->system_key === $counts) {
                $r['tax'] = $r['tax']->plus($amount);
            }
            $entries[$l->journal_entry_id]['by_rate'][$l->code] = $r;
        }
        if ($entries === []) {
            return $side;
        }
        $numbers = EntryNumbers::for($companyId, array_keys($entries));
        $rates = [];
        foreach ($side['rates'] as $r) {
            $rates[$r['code']] = $r;
        }
        foreach ($entries as $id => $e) {
            $taxable = BigDecimal::zero();
            $tax = BigDecimal::zero();
            $byRate = [];
            foreach ($e['by_rate'] as $code => $r) {
                $taxable = $taxable->plus($r['taxable']);
                $tax = $tax->plus($r['tax']);
                $byRate[$code] = ['taxable' => (string) $r['taxable']->toScale(2), 'tax' => (string) $r['tax']->toScale(2)];
                $was = $rates[$code] ?? ['code' => $code, 'name' => $r['rate']->name, 'rate' => (string) $r['rate']->rate, 'kind' => $r['rate']->kind, 'taxable' => '0.00', 'tax' => '0.00'];
                $was['taxable'] = (string) BigDecimal::of($was['taxable'])->plus($r['taxable'])->toScale(2);
                $was['tax'] = (string) BigDecimal::of($was['tax'])->plus($r['tax'])->toScale(2);
                $rates[$code] = $was;
            }
            $row = $e['row'];
            // A bank deposit's other money (171) is the deposit's row, under its number, and opens the deposit.
            $source = $numbers[$id]['source'] ?? null;
            $deposit = ($source['type'] ?? null) === 'deposit' && $source['id'] !== null;
            $side['documents'][] = ['id' => $deposit ? $source['id'] : $id, 'type' => $deposit ? 'deposit' : 'journal',
                'number' => $deposit ? $source['number'] : ($numbers[$id]['display_number'] ?? null), 'reference' => $row->reference,
                'date' => substr((string) $row->entry_date, 0, 10), 'due_date' => null, 'currency' => trim((string) $row->currency), 'exchange_rate' => (string) $row->fx_rate,
                'contact' => $row->contact, 'tax_id' => $row->tax_id, 'taxable' => (string) $taxable->toScale(2), 'tax' => (string) $tax->toScale(2), 'by_rate' => $byRate];
            $side['entries'][] = $id;
        }
        ksort($rates);
        $side['rates'] = array_values($rates);
        $side['taxable'] = (string) array_reduce($side['rates'], fn ($t, $r) => $t->plus($r['taxable']), BigDecimal::zero())->toScale(2);
        $side['tax'] = (string) array_reduce($side['rates'], fn ($t, $r) => $t->plus($r['tax']), BigDecimal::zero())->toScale(2);

        return $side;
    }

    /**
     * 172: clear tax customers withheld (withholding receivable): used against profit tax (to the account the profit tax
     * is owed on) or written off to an expense. One entry through PostingService, dated by the person, never more than
     * the account holds on that day nor today. The account is the company's own, loaded and checked by the caller
     * (clearsTo).
     *
     * @return array{entry: array{id: string, number: int}, balance: string}
     */
    public function clearReceivable(Company $company, string $how, string $date, string $amount, Account $account, string $note, string $userId): array
    {
        $base = $company->base_currency;
        $receivable = Account::system('withholding_receivable')->getKey();
        $money = Money::of($amount, $base);
        $memo = ($how === 'use' ? 'Tax withheld by customers used against profit tax' : 'Tax withheld by customers written off') . ': ' . $note;
        $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1', mb_substr($memo, 0, 500), 'withholding_cleared');   // self::CLEARED, written out for JournalSourcesTest
        $draft->add(JournalLineDraft::debit($account->getKey(), $money, null, $note));
        $draft->add(JournalLineDraft::credit($receivable, $money, null, $note));

        return DB::transaction(function () use ($company, $receivable, $money, $draft, $date, $base, $userId) {
            // No posting slips in between the balance read and the clearing (the exclusive period lock, as filing takes).
            DB::select('select pg_advisory_xact_lock(ledger_period_lock_key(?::uuid))', [$company->getKey()]);
            $onDay = $this->balanceOn($company->getKey(), $receivable, $date, false);
            $now = $this->balanceOn($company->getKey(), $receivable, '9999-12-31', false);
            $held = BigDecimal::of($onDay)->isLessThan($now) ? $onDay : $now;
            if (Money::of($held, $base)->minus($money)->isNegative()) {
                throw ValidationException::withMessages(['amount' => [BigDecimal::of($held)->isPositive()
                    ? "Tax withheld by customers holds {$held} {$base} on {$date}: clear at most that."
                    : "Tax withheld by customers holds nothing to clear on {$date}."]]);
            }
            $entry = $this->posting->post($draft, $userId);

            return ['entry' => ['id' => $entry->getKey(), 'number' => (int) $entry->number],
                'balance' => $this->balanceOn($company->getKey(), $receivable, '9999-12-31', false)];
        });
    }

    /**
     * 172: undo a clearing of tax customers withheld: the clearing is reversed on the day given (a correction is a
     * reversal), and the tax is back to claim.
     *
     * @return array{id: string, number: int}
     */
    public function undoClearing(object $entry, string $date, string $userId): array
    {
        if ($entry->source_type !== self::CLEARED) {
            throw ValidationException::withMessages(['date' => ['Only a clearing of tax customers withheld is undone here: correct any other entry where it was made.']]);
        }
        if ($entry->status !== 'posted') {
            throw ValidationException::withMessages(['date' => ['This clearing was undone already.']]);
        }
        if ($date < substr((string) $entry->entry_date, 0, 10)) {
            throw ValidationException::withMessages(['date' => ['A clearing is undone on or after its own day (' . substr((string) $entry->entry_date, 0, 10) . ').']]);
        }
        $reversal = $this->posting->reverse((string) $entry->id, new DateTimeImmutable($date), $userId);

        return ['id' => $reversal->getKey(), 'number' => (int) $reversal->number];
    }

    /** 172: whether tax customers withheld may be cleared to this account: the profit tax owed, or an expense. */
    public static function clearsTo(Account $account, string $how, string $base): bool
    {
        if (! $account->is_active || ($account->currency !== null && $account->currency !== $base)) {
            return false;
        }

        return $how === 'use'
            ? $account->type === 'liability' && $account->subtype === 'tax_payable' && ! in_array($account->system_key, self::NOT_PROFIT_TAX, true)
            : $account->type === 'expense';
    }

    /**
     * 172: the accounts the clearing form offers, with the usual one of each (income tax payable, income tax expense).
     *
     * @return array{use: list<array<string, string>>, write_off: list<array<string, string>>, default_use: ?string, default_write_off: ?string}
     */
    public static function clearingAccounts(string $base): array
    {
        $accounts = Account::query()->where('is_active', true)->where(fn ($q) => $q->whereNull('currency')->orWhere('currency', $base))
            ->where(fn ($q) => $q->where('type', 'expense')->orWhere(fn ($l) => $l->where('type', 'liability')->where('subtype', 'tax_payable')))
            ->orderBy('code')->limit(500)->get(['id', 'code', 'name', 'type', 'subtype', 'system_key', 'currency', 'is_active']);
        $pick = fn (string $how) => $accounts->filter(fn (Account $a) => self::clearsTo($a, $how, $base))
            ->map(fn (Account $a) => ['id' => (string) $a->getKey(), 'code' => (string) $a->code, 'name' => (string) $a->name])->values()->all();

        return [
            'use' => $pick('use'), 'write_off' => $pick('write_off'),
            'default_use' => $accounts->firstWhere('system_key', 'income_tax_payable')?->getKey(),
            'default_write_off' => $accounts->firstWhere('system_key', 'income_tax_expense')?->getKey(),
        ];
    }

    /** What an account holds on a day, from the ledger: credit less debit, or debit less credit. Fixed expressions only. */
    private function balanceOn(string $companyId, string $accountId, string $date, bool $credit): string
    {
        return (string) DB::table('journal_lines')->where(['company_id' => $companyId, 'account_id' => $accountId])->where('entry_date', '<=', $date)
            ->selectRaw($credit ? 'coalesce(sum(credit - debit), 0)::numeric(20,2)::text AS b' : 'coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')
            ->value('b');
    }

    /**
     * 172: bill and expense lines on a withholding account, in the company's currency, from the ledger: tax withheld
     * paid to the authority (withholding payable), or tax paid in advance (withholding receivable). The current entry
     * of a posted document only; a void one's entries are other movements, which cancel out.
     *
     * @return array{lines: list<array<string, mixed>>, total: string, entries: list<string>}
     */
    private function withholdingLines(string $companyId, string $accountId, string $from, string $to): array
    {
        $rows = DB::table('journal_lines as l')
            ->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'l.company_id')->on('d.journal_entry_id', '=', 'l.journal_entry_id'))
            ->leftJoin('contacts as c', 'c.id', '=', 'd.contact_id')
            ->where(['l.company_id' => $companyId, 'l.account_id' => $accountId])->whereIn('d.type', ['bill', 'expense'])->whereIn('d.status', self::POSTED)
            ->where('l.debit', '>', 0)->whereBetween('l.entry_date', [$from, $to])
            ->groupBy('d.id', 'd.type', 'd.number', 'd.issue_date', 'd.reference', 'c.name', 'l.journal_entry_id')
            ->orderBy('d.issue_date')->orderBy('d.number')
            ->select('d.id', 'd.type', 'd.number', 'd.issue_date', 'd.reference', 'c.name as contact', 'l.journal_entry_id')
            ->selectRaw('sum(l.debit)::numeric(20,2)::text AS amount')
            ->limit(2000)->get();

        return [
            'lines' => $rows->map(fn ($r) => ['id' => $r->id, 'type' => $r->type, 'number' => $r->number, 'date' => substr((string) $r->issue_date, 0, 10),
                'contact' => $r->contact, 'reference' => $r->reference, 'amount' => $r->amount])->values()->all(),
            'total' => (string) $rows->reduce(fn ($t, $r) => $t->plus((string) $r->amount), BigDecimal::zero())->toScale(2),
            'entries' => $rows->pluck('journal_entry_id')->filter()->unique()->values()->all(),
        ];
    }

    /**
     * 172: what was cleared of tax customers withheld in the period (used against profit tax, written off), and any
     * clearing undone, from the ledger. An amount is what left withholding receivable (an undoing is below zero).
     *
     * @return array{rows: list<array<string, mixed>>, total: string, entries: list<string>}
     */
    private function clearings(string $companyId, string $receivable, string $from, string $to): array
    {
        $rows = DB::table('journal_entries as e')
            ->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'e.company_id')->on('l.journal_entry_id', '=', 'e.id'))
            ->leftJoin('journal_entries as o', fn ($j) => $j->on('o.company_id', '=', 'e.company_id')->on('o.id', '=', 'e.source_id'))
            ->where(['e.company_id' => $companyId, 'l.account_id' => $receivable])->whereBetween('e.entry_date', [$from, $to])
            ->where(fn ($q) => $q->where('e.source_type', self::CLEARED)->orWhere(fn ($r) => $r->where('e.source_type', 'reversal')->where('o.source_type', self::CLEARED)))
            ->groupBy('e.id', 'e.number', 'e.entry_date', 'e.memo', 'e.source_type', 'e.status')
            ->orderBy('e.entry_date')->orderBy('e.number')
            ->select('e.id', 'e.number', 'e.entry_date', 'e.memo', 'e.source_type', 'e.status')
            ->selectRaw('sum(l.credit - l.debit)::numeric(20,2)::text AS amount')
            ->limit(500)->get();
        $numbers = EntryNumbers::for($companyId, $rows->pluck('id'));

        return [
            'rows' => $rows->map(fn ($e) => ['id' => $e->id, 'number' => (int) $e->number, 'display_number' => $numbers[$e->id]['display_number'] ?? null,
                'date' => substr((string) $e->entry_date, 0, 10), 'memo' => $e->memo, 'amount' => $e->amount,
                'undoing' => $e->source_type === 'reversal', 'undone' => $e->source_type === self::CLEARED && $e->status !== 'posted'])->values()->all(),
            'total' => (string) $rows->reduce(fn ($t, $r) => $t->plus((string) $r->amount), BigDecimal::zero())->toScale(2),
            'entries' => $rows->pluck('id')->values()->all(),
        ];
    }

    /**
     * The withholding register: payments to suppliers with tax withheld and expenses with tax withheld from the
     * supplier ('out', the return), or payments from customers who withheld tax and cash sales they withheld from ('in',
     * a credit against profit tax, kept with their certificates). 180: and the bills ('out') or invoices ('in') that carry
     * their withholding, with the credits that give it back, below zero. One list by date; a row's type says which
     * (payment, expense, sales_receipt, bill, invoice, vendor_credit, credit_note), in the company's currency.
     * A document's row says its tax withheld line by line (`taxes`), so the register splits by tax; a payment names
     * no tax, so its row has none.
     *
     * @return array{payments: list<array<string, mixed>>, gross: string, base: string, tax: string, entries: list<string>}
     */
    private function withholdingRegister(string $companyId, string $from, string $to, string $direction): array
    {
        $rows = DB::table('payments as p')->leftJoin('contacts as c', 'c.id', '=', 'p.contact_id')
            ->where(['p.company_id' => $companyId, 'p.direction' => $direction === 'in' ? 'in' : 'out', 'p.status' => 'posted'])->where('p.withholding', '>', 0)
            ->whereBetween('p.payment_date', [$from, $to])->orderBy('p.payment_date')
            ->select('p.id', 'p.payment_date', 'p.reference', 'p.withholding_certificate', 'c.name as contact', 'c.tax_id', 'p.journal_entry_id', 'p.fx_rate')
            ->selectRaw('round((p.amount + p.withholding) * p.fx_rate, 2)::numeric(20,2)::text AS gross')
            ->selectRaw('round(p.withholding * p.fx_rate, 2)::numeric(20,2)::text AS withheld')
            ->limit(2000)->get();
        // What the tax was withheld on: the price before VAT of what was paid (WithholdingBase), in the company's currency.
        $bases = $this->withholdingBase->ofPayments($companyId, $rows->pluck('id')->all());
        foreach ($rows as $r) {
            $r->base = isset($bases[$r->id])
                ? (string) BigDecimal::of($bases[$r->id]['base'])->multipliedBy((string) $r->fx_rate)->toScale(2, Rounding::halfUp())
                : (string) $r->gross;
        }
        // 172: the expenses (out) or cash sales (in) with tax withheld, from the document, in the company's currency.
        // 180: and the bills (out) or invoices (in) that carry it, with their credits, which give it back (below zero).
        $documents = DB::table('documents as d')->leftJoin('contacts as c', 'c.id', '=', 'd.contact_id')
            ->where('d.company_id', $companyId)->whereIn('d.type', $direction === 'in' ? ['sales_receipt', 'invoice', 'credit_note'] : ['expense', 'bill', 'vendor_credit'])
            ->whereIn('d.status', self::POSTED)
            ->where('d.withholding', '>', 0)->whereBetween('d.issue_date', [$from, $to])->orderBy('d.issue_date')->orderBy('d.number')
            ->select('d.id', 'd.type', 'd.number', 'd.issue_date', 'd.reference', 'd.withholding_certificate', 'c.name as contact', 'c.tax_id', 'd.journal_entry_id', 'd.fx_rate')
            ->selectRaw('round(d.total * d.fx_rate, 2)::numeric(20,2)::text AS gross')
            ->selectRaw('round(d.withholding * d.fx_rate, 2)::numeric(20,2)::text AS withheld')
            ->limit(2000)->get();
        $documentBases = $this->withholdingBase->ofDocuments($companyId, $documents->pluck('id')->all());
        foreach ($documents as $d) {
            $d->base = isset($documentBases[$d->id])
                ? (string) BigDecimal::of($documentBases[$d->id]['base'])->multipliedBy((string) $d->fx_rate)->toScale(2, Rounding::halfUp())
                : (string) $d->gross;
            if (in_array($d->type, ['credit_note', 'vendor_credit'], true)) {
                foreach (['gross', 'base', 'withheld'] as $col) {
                    $d->{$col} = (string) BigDecimal::of((string) $d->{$col})->negated()->toScale(2);
                }
            }
        }
        // Each document's tax withheld line by line (179, 180), so a section of the return splits by tax.
        $lines = $documents->isEmpty() ? collect() : DB::table('document_withholdings')->where('company_id', $companyId)
            ->whereIn('document_id', $documents->pluck('id')->all())->orderBy('document_id')->orderBy('line_no')
            ->get(['document_id', 'tax_rate_id', 'name', 'rate', 'base', 'amount'])->groupBy('document_id');
        foreach ($documents as $d) {
            $d->taxes = $this->withheldByTax($d, $lines->get($d->id, collect())->all());
        }
        $all = $rows->concat($documents);
        $sum = fn (string $col) => $all->reduce(fn ($t, $r) => $t->plus((string) $r->{$col}), BigDecimal::zero())->toScale(2)->__toString();
        $list = [
            ...$rows->map(fn ($p) => ['id' => $p->id, 'type' => 'payment', 'number' => null, 'date' => substr((string) $p->payment_date, 0, 10), 'contact' => $p->contact, 'tax_id' => $p->tax_id,
                'reference' => $p->reference, 'certificate' => $p->withholding_certificate, 'gross' => $p->gross, 'base' => $p->base, 'withheld' => $p->withheld])->all(),
            ...$documents->map(fn ($d) => ['id' => $d->id, 'type' => $d->type, 'number' => $d->number, 'date' => substr((string) $d->issue_date, 0, 10), 'contact' => $d->contact, 'tax_id' => $d->tax_id,
                'reference' => $d->reference, 'certificate' => $d->withholding_certificate, 'gross' => $d->gross, 'base' => $d->base, 'withheld' => $d->withheld,
                'taxes' => $d->taxes])->all(),
        ];
        usort($list, fn (array $a, array $b) => [$a['date'], $a['type'] === 'payment' ? 0 : 1, (string) $a['number']] <=> [$b['date'], $b['type'] === 'payment' ? 0 : 1, (string) $b['number']]);

        return [
            'payments' => $list,   // the key filed returns keep; expenses and cash sales are in it too (172)
            'gross' => $sum('gross'), 'base' => $sum('base'), 'tax' => $sum('withheld'),
            'entries' => $all->pluck('journal_entry_id')->filter()->values()->all(),
        ];
    }

    /**
     * A register row's tax withheld line by line, in the company's currency and with the row's sign (a credit gives
     * back, below zero). The lines add up to the row: what rounding at the rate leaves over goes on the last one. A
     * document saved before lines were kept (172) is one line with no tax named.
     *
     * @param  list<object>  $lines  its document_withholdings rows, in order
     * @return list<array{tax_rate_id: ?string, name: string, rate: ?string, base: ?string, withheld: string}>
     */
    private function withheldByTax(object $row, array $lines): array
    {
        $whole = BigDecimal::of((string) $row->withheld);
        if ($lines === []) {
            return [['tax_rate_id' => null, 'name' => DocumentWithholding::PLAIN, 'rate' => null, 'base' => null, 'withheld' => (string) $whole->toScale(2)]];
        }
        $credit = $whole->isNegative();
        $at = function (string $amount) use ($row, $credit): BigDecimal {
            $converted = BigDecimal::of($amount)->multipliedBy((string) $row->fx_rate)->toScale(2, Rounding::halfUp());

            return $credit ? $converted->negated() : $converted;
        };
        $out = [];
        $sum = BigDecimal::zero();
        foreach ($lines as $l) {
            $withheld = $at((string) $l->amount);
            $sum = $sum->plus($withheld);
            $out[] = ['tax_rate_id' => $l->tax_rate_id, 'name' => (string) $l->name, 'rate' => $l->rate === null ? null : (string) $l->rate,
                'base' => $l->base === null ? null : (string) $at((string) $l->base), 'withheld' => $withheld];
        }
        $last = count($out) - 1;
        $out[$last]['withheld'] = $out[$last]['withheld']->plus($whole->minus($sum));

        return array_map(fn (array $t) => [...$t, 'withheld' => (string) $t['withheld']->toScale(2)], $out);
    }
}
