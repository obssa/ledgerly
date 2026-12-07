<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use App\Domain\Tenancy\Models\Company;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Month-end revaluation of foreign-currency balances (IAS 21: monetary items at the closing rate). At a date, each
 * account kept in another currency (137: bank, wallet, cash, loan, deposit and General asset and liability accounts, the
 * only ones that may be), each open foreign-currency invoice, credit note, bill and supplier credit, and
 * each foreign payment not yet applied (a customer's credit on receivables, an advance to a supplier on payables) is
 * valued at that day's rate; the difference from its value in the books is an unrealised exchange gain or loss. The
 * entry is reversed the next day, so documents keep their own rates and every month starts again from them (034).
 *
 * What a document owed on the date: its amount due now, plus what payments dated after the date and credits applied
 * after it took off. (A payment dated before the date but reversed after it is not added back: rare, and the next
 * month's run is right again.)
 */
final class Revaluation
{
    public function __construct(private readonly ExchangeRates $rates, private readonly PostingService $posting)
    {
    }

    /**
     * As a report (the Unrealized gains and losses report): every open foreign item, a difference of nothing too, and a
     * currency with no rate in the week listed with no rate instead of refused.
     *
     * @param array<string, string> $given closing rates entered for the run (base per unit), by currency
     * @return array{as_of: string, rates: array<string, ?string>, lines: list<array<string, mixed>>, net: string}
     */
    public function preview(Company $company, string $asOf, array $given = [], bool $report = false): array
    {
        $base = $company->base_currency;
        $id = $company->getKey();
        $items = [];

        // Every money-like account kept in another currency: banks and wallets, a loan or a deposit in dollars too. A
        // fixed asset or prepayment kept so from before 137 is not money: it stays at what it cost.
        foreach (DB::table('accounts')->where('company_id', $id)->whereIn('type', ['asset', 'liability'])
            ->where(fn ($q) => $q->whereNull('subtype')->orWhereIn('subtype', ForeignAccounts::KINDS))
            ->whereNotNull('currency')->where('currency', '<>', $base)->orderBy('code')->get(['id', 'code', 'name', 'currency']) as $a) {
            $sums = DB::table('journal_lines')->where(['company_id' => $id, 'account_id' => $a->id])->where('entry_date', '<=', $asOf)
                ->selectRaw('coalesce(sum(amount_txn), 0)::numeric(20,2)::text AS txn, coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS base')->first();
            if ($sums->txn === '0.00' && $sums->base === '0.00') {
                continue;
            }
            $items[] = ['kind' => 'account', 'account_id' => $a->id, 'contact_id' => null, 'label' => "{$a->code} {$a->name}", 'document_id' => null,
                'currency' => $a->currency, 'amount' => $sums->txn, 'booked' => $sums->base, 'sign' => 1];
        }

        $receivable = Account::system('accounts_receivable')->getKey();
        $payable = Account::system('accounts_payable')->getKey();
        $sides = ['invoice' => [$receivable, 1], 'credit_note' => [$receivable, -1], 'bill' => [$payable, -1], 'vendor_credit' => [$payable, 1]];
        $docs = DB::table('documents')->where('company_id', $id)->whereIn('type', array_keys($sides))->whereIn('status', ['posted', 'part_paid', 'paid'])
            ->where('currency', '<>', $base)->where('issue_date', '<=', $asOf)->orderBy('issue_date')->orderBy('number')
            ->get(['id', 'type', 'number', 'contact_id', 'currency', 'fx_rate', 'amount_due']);
        $later = $this->takenOffAfter($id, $asOf, $docs->pluck('id')->all());
        foreach ($docs as $d) {
            $due = Money::of((string) $d->amount_due, $d->currency)->plus(Money::of($later[$d->id] ?? '0', $d->currency));
            if ($due->isZero()) {
                continue;
            }
            [$account, $sign] = $sides[$d->type];
            $items[] = ['kind' => $d->type, 'account_id' => $account, 'contact_id' => $d->contact_id, 'label' => $d->number ?? $d->type, 'document_id' => $d->id,
                'currency' => $d->currency, 'amount' => $due->toDecimalString(), 'booked' => $due->convertTo($base, (string) $d->fx_rate)->toDecimalString(), 'sign' => $sign];
        }

        // A foreign payment not yet applied to invoices or bills, nor refunded by the date: a customer's credit is held on
        // receivables (as a credit note is), an advance to a supplier on payables (as a supplier credit is), at the
        // payment's own rate. Its applications count from its own date, as the documents' do (takenOffAfter).
        $payments = DB::table('payments')->where(['company_id' => $id, 'status' => 'posted', 'kind' => 'payment'])->whereNotNull('contact_id')
            ->where('currency', '<>', $base)->where('payment_date', '<=', $asOf)->orderBy('payment_date')
            ->get(['id', 'direction', 'reference', 'contact_id', 'currency', 'fx_rate', 'amount', 'withholding']);
        $applied = $payments->isEmpty() ? collect() : DB::table('payment_allocations')->where('company_id', $id)->whereIn('payment_id', $payments->pluck('id')->all())
            ->groupBy('payment_id')->select('payment_id')->selectRaw('sum(amount)::text AS n')->pluck('n', 'payment_id');
        $refunded = $payments->isEmpty() ? collect() : DB::table('payments')->where(['company_id' => $id, 'status' => 'posted'])->where('payment_date', '<=', $asOf)
            ->whereIn('refunds_payment_id', $payments->pluck('id')->all())->groupBy('refunds_payment_id')
            ->select('refunds_payment_id')->selectRaw('sum(amount)::text AS n')->pluck('n', 'refunds_payment_id');
        foreach ($payments as $p) {
            $left = Money::of((string) $p->amount, $p->currency)->plus(Money::of((string) $p->withholding, $p->currency))
                ->minus(Money::of((string) ($applied[$p->id] ?? '0'), $p->currency))->minus(Money::of((string) ($refunded[$p->id] ?? '0'), $p->currency));
            if ($left->isZero() || $left->isNegative()) {
                continue;
            }
            $in = $p->direction === 'in';
            $items[] = ['kind' => $in ? 'customer_credit' : 'supplier_advance', 'account_id' => $in ? $receivable : $payable, 'contact_id' => $p->contact_id,
                'label' => ($in ? 'Payment received ' : 'Payment made ') . ($p->reference ?? ''), 'document_id' => null, 'payment_id' => $p->id,
                'currency' => $p->currency, 'amount' => $left->toDecimalString(), 'booked' => $left->convertTo($base, (string) $p->fx_rate)->toDecimalString(), 'sign' => $in ? -1 : 1];
        }

        $rates = [];
        foreach (array_unique(array_column($items, 'currency')) as $currency) {
            $found = isset($given[$currency]) ? null : $this->rates->on($id, $currency, $asOf);
            $rate = $given[$currency] ?? ($found['rate'] ?? null);
            if ($rate === null || $rate === '') {
                if ($report) {
                    $rates[$currency] = null;   // listed, not guessed
                    continue;
                }
                throw ValidationException::withMessages(["rates.{$currency}" => ["Enter the {$currency} rate for {$asOf}: there is none in the week before it."]]);
            }
            $rates[$currency] = (string) $rate;
        }

        $net = Money::zero($base);
        $lines = [];
        foreach ($items as $item) {
            if ($rates[$item['currency']] === null) {
                $lines[] = [...array_diff_key($item, ['sign' => 1]), 'rate' => null, 'restated' => null, 'difference' => null];
                continue;
            }
            $restated = Money::of($item['amount'], $item['currency'])->convertTo($base, $rates[$item['currency']]);
            $booked = Money::of($item['booked'], $base);
            // In the ledger's terms (debit minus credit): receivables and bank balances as they are, payables turned.
            $difference = $item['kind'] === 'account' ? $restated->minus($booked) : ($item['sign'] > 0 ? $restated->minus($booked) : $booked->minus($restated));
            if ($difference->isZero() && ! $report) {
                continue;
            }
            $net = $net->plus($difference);
            $lines[] = [...array_diff_key($item, ['sign' => 1]), 'rate' => $rates[$item['currency']], 'restated' => $restated->toDecimalString(),
                'difference' => $difference->toDecimalString()];
        }

        return ['as_of' => $asOf, 'rates' => $rates, 'lines' => $lines, 'net' => $net->toDecimalString()];
    }

    /** Post the revaluation dated $asOf and its reversal the next day, and keep the run (034). */
    public function run(Company $company, string $asOf, array $given, string $userId): array
    {
        return DB::transaction(function () use ($company, $asOf, $given, $userId) {
            if (DB::table('fx_revaluations')->where(['company_id' => $company->getKey(), 'as_of' => $asOf])->exists()) {
                throw ValidationException::withMessages(['as_of' => ["Foreign balances are already revalued at {$asOf}."]]);
            }
            $preview = $this->preview($company, $asOf, $given);
            if ($preview['lines'] === []) {
                throw ValidationException::withMessages(['as_of' => ["Nothing to revalue at {$asOf}: every foreign balance is already at the day's rate, or there is none."]]);
            }
            $base = $company->base_currency;
            $id = (string) Str::uuid7();
            $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($asOf), $base, $base, '1', "Revaluation of foreign balances at {$asOf}", 'revaluation', $id);
            foreach ($preview['lines'] as $l) {
                $d = Money::of($l['difference'], $base);
                $draft->add($d->isNegative()
                    ? JournalLineDraft::credit($l['account_id'], $d->negated(), Money::zero($base), "Revaluation {$l['label']} at {$l['rate']}", $l['contact_id'])
                    : JournalLineDraft::debit($l['account_id'], $d, Money::zero($base), "Revaluation {$l['label']} at {$l['rate']}", $l['contact_id']));
            }
            $net = Money::of($preview['net'], $base);
            if (! $net->isZero()) {
                $fx = Account::system('fx_gain_loss')->getKey();
                $draft->add($net->isNegative()
                    ? JournalLineDraft::debit($fx, $net->negated(), Money::zero($base), 'Unrealised exchange loss')
                    : JournalLineDraft::credit($fx, $net, Money::zero($base), 'Unrealised exchange gain'));
            }
            $entry = $this->posting->post($draft, $userId);
            $reversal = $this->posting->reverse($entry->getKey(), (new DateTimeImmutable($asOf))->modify('+1 day'), $userId);

            DB::table('fx_revaluations')->insert([
                'id' => $id, 'company_id' => $company->getKey(), 'as_of' => $asOf, 'rates' => json_encode((object) $preview['rates'], JSON_THROW_ON_ERROR),
                'lines' => json_encode($preview['lines'], JSON_THROW_ON_ERROR), 'net' => $preview['net'],
                'journal_entry_id' => $entry->getKey(), 'reversal_entry_id' => $reversal->getKey(), 'created_by' => $userId,
            ]);

            return [...$preview, 'id' => $id, 'entry' => ['id' => $entry->getKey(), 'number' => (int) $entry->number],
                'reversal' => ['id' => $reversal->getKey(), 'number' => (int) $reversal->number, 'date' => (new DateTimeImmutable($asOf))->modify('+1 day')->format('Y-m-d')]];
        });
    }

    /**
     * An account kept in another currency whose own balance is nil on the date, with a value left in the company's
     * currency (money taken out at the day's rate leaves what it was booked at behind): that value is cleared to exchange
     * gain or loss, so the account reads nil in both and can be archived. One entry, through the ledger; the caller audits.
     *
     * @return array{entry: array{id: string, number: int}, cleared: string, currency: string}
     */
    public function clearRemainder(Company $company, Account $account, string $date, string $userId): array
    {
        $base = $company->base_currency;
        $foreign = $account->currency !== null && $account->currency !== $base;
        if (! $foreign || ! in_array($account->type, ['asset', 'liability'], true) || ! ForeignAccounts::mayBeForeign($account->subtype)) {
            throw ValidationException::withMessages(['account_id' => ["{$account->code} {$account->name} is not a money account kept in another currency: nothing is left over in {$base}."]]);
        }

        return DB::transaction(function () use ($company, $account, $date, $userId, $base) {
            DB::table('accounts')->where('id', $account->getKey())->lockForUpdate()->first(['id']);   // one clearing at a time
            $sums = DB::table('journal_lines')->where(['company_id' => $company->getKey(), 'account_id' => $account->getKey()])->where('entry_date', '<=', $date)
                ->selectRaw('coalesce(sum(amount_txn), 0)::numeric(20,2)::text AS txn, coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS base')->first();
            if ($sums->txn !== '0.00') {
                throw ValidationException::withMessages(['date' => ["{$account->name} still holds {$account->currency} {$sums->txn} on {$date}: only what is left in {$base} at a nil {$account->currency} balance is cleared."]]);
            }
            $left = Money::of((string) $sums->base, $base);
            if ($left->isZero()) {
                throw ValidationException::withMessages(['date' => ["Nothing is left over in {$base} on {$account->name} on {$date}."]]);
            }
            $fx = Account::system('fx_gain_loss')->getKey();
            // In the ledger's terms: a debit left (the account was worth more in the books) goes out as a loss, a credit as a gain.
            $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $base, '1',
                mb_substr("{$base} left over on {$account->code} {$account->name} at a nil {$account->currency} balance", 0, 255), 'fx_remainder', $account->getKey());
            $size = $left->isNegative() ? $left->negated() : $left;
            $zero = Money::zero($base);
            $draft->add($left->isNegative()
                ? JournalLineDraft::debit($account->getKey(), $size, $zero, "Nil {$account->currency} balance: {$base} left over cleared")
                : JournalLineDraft::credit($account->getKey(), $size, $zero, "Nil {$account->currency} balance: {$base} left over cleared"));
            $draft->add($left->isNegative()
                ? JournalLineDraft::credit($fx, $size, $zero, "Exchange gain left on {$account->code} {$account->name}")
                : JournalLineDraft::debit($fx, $size, $zero, "Exchange loss left on {$account->code} {$account->name}"));
            $entry = $this->posting->post($draft, $userId);

            return ['entry' => ['id' => $entry->getKey(), 'number' => (int) $entry->number], 'cleared' => $left->toDecimalString(), 'currency' => $base];
        });
    }

    /** @param list<string> $ids @return array<string, string> per document, what payments and credits after the date took off */
    private function takenOffAfter(string $company, string $asOf, array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $out = [];
        $add = function (string $doc, string $amount) use (&$out) {
            $out[$doc] = (string) \Brick\Math\BigDecimal::of($out[$doc] ?? '0')->plus($amount);
        };
        foreach (DB::table('payment_allocations as pa')->join('payments as p', 'p.id', '=', 'pa.payment_id')
            ->where(['pa.company_id' => $company, 'p.status' => 'posted'])->where('p.payment_date', '>', $asOf)->whereIn('pa.document_id', $ids)
            ->groupBy('pa.document_id')->select('pa.document_id')->selectRaw('sum(pa.amount)::text AS n')->get() as $r) {
            $add($r->document_id, $r->n);
        }
        foreach (['invoice_id', 'credit_note_id'] as $side) {
            foreach (DB::table('credit_applications')->where('company_id', $company)->whereDate('created_at', '>', $asOf)->whereIn($side, $ids)
                ->groupBy($side)->select($side)->selectRaw('sum(amount)::text AS n')->get() as $r) {
                $add($r->{$side}, $r->n);
            }
            // 124: an application reversed after the date (its supplier credit voided) gave back what it took off.
            foreach (DB::table('credit_application_reversals as r')->join('credit_applications as ca', 'ca.id', '=', 'r.application_id')
                ->where('r.company_id', $company)->whereDate('r.reversed_at', '>', $asOf)->whereIn("ca.{$side}", $ids)
                ->groupBy("ca.{$side}")->select("ca.{$side}")->selectRaw('(-sum(ca.amount))::text AS n')->get() as $r) {
                $add($r->{$side}, $r->n);
            }
        }

        return $out;
    }
}
