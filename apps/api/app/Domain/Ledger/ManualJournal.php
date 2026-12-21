<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Receivables\JournalItems;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tax\VatRegistration;
use App\Domain\Tenancy\Models\Company;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * A manual journal checked and drafted the same way whether it posts at once or after approval: balanced lines on the
 * company's own active accounts, never on accounts kept by documents (032), with active dimensions and names.
 *
 * Accounts receivable and accounts payable are the exception (140): a line on one names an active customer (receivable)
 * or supplier (payable) and becomes an open item on that name's account, with a due date when one is given. It does not
 * settle an invoice or a bill by itself. Sub-accounts under them, and every other kept account, stay closed.
 *
 * A journal is in the company's currency or in one of its other currencies at a rate (base units for one unit). In
 * another currency its lines are typed in that currency and balance in it; each line's value in the company's currency
 * is its amount at the rate, rounded to cents, and a cent left over by rounding goes on the largest line of the lighter
 * side, so the books balance too. Its accounts are in the company's currency or the journal's.
 *
 * A line may name a tax rate (159): its amount is then the amount before tax, and the journal gets one more line for the
 * tax, right after it, on the rate's tax account (taxAccount()). The tax counts in the balance like any line, so a
 * journal of 100 to sales at 15% balances with 115 to the bank.
 */
final class ManualJournal
{
    /** Kinds and system accounts a manual journal leaves alone (032 checks the same in the database). */
    public const KEPT_KINDS = ['receivable', 'payable', 'inventory'];

    public const KEPT_KEYS = ['inventory', 'grni', 'undeposited_funds', 'retained_earnings'];

    /** The two control accounts a line may be on when it names a customer or a supplier (140), and the side each keeps. */
    public const CONTROL_KEYS = JournalItems::CONTROL;

    /** The accounts that hold tax: a line on one is a tax line, never a line a tax code goes on. */
    public const TAX_KEYS = ['vat_payable', 'vat_receivable', 'tot_payable', 'withholding_payable', 'withholding_receivable'];

    /** @return array<string, list<string>> validation rules for a journal's date, memo and lines */
    public static function rules(string $today): array
    {
        return [
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $today],
            'memo' => ['required', 'string', 'min:3', 'max:4000'],
            'reference' => ['nullable', 'string', 'max:40'],
            'currency' => ['nullable', 'string', 'size:3', 'regex:/^[A-Z]{3}$/'],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0', 'max:1000000'],
            'lines' => ['required', 'array', 'min:2', 'max:500'],
            'lines.*.account_id' => ['required', 'uuid'],
            'lines.*.debit' => ['nullable', 'decimal:0,2', 'min:0'],
            'lines.*.credit' => ['nullable', 'decimal:0,2', 'min:0'],
            'lines.*.description' => ['nullable', 'string', 'max:255'],
            'lines.*.contact_id' => ['nullable', 'uuid'],
            // Only on a line on accounts receivable or payable: the day its open item falls due.
            'lines.*.due_date' => ['nullable', 'date_format:Y-m-d'],
            'lines.*.location_id' => ['nullable', 'uuid'],
            'lines.*.class_id' => ['nullable', 'uuid'],
            'lines.*.project_id' => ['nullable', 'uuid'],
            // 159: the tax rate of the line's amount before tax; the tax line is added from it.
            'lines.*.tax_rate_id' => ['nullable', 'uuid'],
        ];
    }

    /**
     * The draft of the journal, every line checked (accounts, names and dimensions loaded through the company scope).
     * $currency and $fxRate as already settled by the caller (rate()); the company's currency at 1 when left out.
     *
     * @param list<array<string, mixed>> $lines
     *
     * @throws ValidationException naming the lines that are wrong
     */
    public static function draft(Company $company, string $date, string $memo, array $lines, ?string $sourceId = null, string $sourceType = 'manual',
        ?string $currency = null, ?string $fxRate = null, ?string $reference = null): JournalDraft
    {
        $base = $company->base_currency;
        $currency ??= $base;
        $rate = $currency === $base ? '1' : (string) ($fxRate ?? '1');
        $lines = array_values($lines);
        $accounts = Account::query()->whereIn('id', array_unique(array_column($lines, 'account_id')))->get()->keyBy('id');
        $contactIds = array_values(array_unique(array_filter(array_column($lines, 'contact_id'))));
        $contacts = $contactIds === [] ? collect() : Contact::query()->whereIn('id', $contactIds)->get(['id', 'name', 'is_active', 'is_customer', 'is_vendor'])->keyBy('id');
        $rateIds = array_values(array_unique(array_filter(array_map(fn ($l) => is_string($l['tax_rate_id'] ?? null) ? $l['tax_rate_id'] : null, $lines))));
        $rates = $rateIds === [] ? collect() : DB::table('tax_rates')->whereIn('id', $rateIds)
            ->where(fn ($q) => $q->whereNull('company_id')->orWhere('company_id', $company->getKey()))
            ->get(['id', 'code', 'name', 'kind', 'rate', 'effective_from', 'effective_to', 'reverse_charge'])->keyBy('id');
        $due = [];
        $errors = [];
        foreach ($lines as $i => $line) {
            $account = $accounts[$line['account_id'] ?? ''] ?? null;
            $debit = Money::of($line['debit'] ?? '0', $currency);
            $credit = Money::of($line['credit'] ?? '0', $currency);
            $kept = $account?->currency ?? $base;
            $side = $account !== null ? (self::CONTROL_KEYS[$account->system_key] ?? null) : null;
            if ($account === null || ! $account->is_active) {
                $errors["lines.{$i}.account_id"] = ['Choose an active account of this company.'];
            } elseif ($side !== null) {
                // 140: the line is an open item of one customer or supplier, so it names one (checked with the name below).
            } elseif (in_array($account->subtype, self::KEPT_KINDS, true) || in_array($account->system_key, self::KEPT_KEYS, true)) {
                $errors["lines.{$i}.account_id"] = ["{$account->code} {$account->name} is kept by its documents: use a credit note, a stock adjustment or a deposit instead."];
            } elseif ($kept !== $base && $kept !== $currency) {
                $errors["lines.{$i}.account_id"] = [$currency === $base
                    ? "{$account->code} {$account->name} is kept in {$kept}: make the journal in {$kept}."
                    : "{$account->code} {$account->name} is kept in {$kept}: a journal in {$currency} uses accounts in {$currency} or {$base}."];
            }
            if ($debit->isZero() === $credit->isZero()) {
                $errors["lines.{$i}.debit"] = ['A line is a debit or a credit, above zero.'];
            }
            unset($lines[$i]['tax_line']);   // only this class marks the line that is the tax
            if (! empty($line['tax_rate_id'])) {
                $taxRate = $rates[$line['tax_rate_id']] ?? null;
                if ($taxRate === null || $taxRate->kind === 'withholding') {
                    $errors["lines.{$i}.tax_rate_id"] = ['Choose a tax rate of this company. Withholding is recorded on payments, not on journals.'];
                } elseif ($taxRate->reverse_charge) {   // 164: the database refuses it too
                    $errors["lines.{$i}.tax_rate_id"] = ["{$taxRate->code} is a reverse-charge rate: it is accounted for from the bill of the service bought, not on a journal."];
                } elseif ((string) $taxRate->effective_from > $date || ($taxRate->effective_to !== null && (string) $taxRate->effective_to <= $date)) {
                    $errors["lines.{$i}.tax_rate_id"] = ["{$taxRate->code} is not in effect on {$date}: choose the rate of that day."];
                } elseif ($account !== null && in_array($account->system_key, self::TAX_KEYS, true)) {
                    $errors["lines.{$i}.tax_rate_id"] = ["Put the tax code on the amount before tax, not on {$account->code} {$account->name}: the tax line is added for you."];
                } elseif ($side !== null) {
                    $errors["lines.{$i}.tax_rate_id"] = ["A line on {$account->code} {$account->name} carries no tax code: put it on the income or expense line."];
                }
            }
            $contact = ! empty($line['contact_id']) ? ($contacts[$line['contact_id']] ?? null) : null;
            if (! empty($line['contact_id']) && ($contact === null || ! $contact->is_active)) {
                $errors["lines.{$i}.contact_id"] = ['Choose an active customer or supplier of this company.'];
            } elseif ($side !== null && $account->is_active) {
                $word = JournalItems::WORDS[$side];
                if ($contact === null) {
                    $errors["lines.{$i}.contact_id"] = ["Choose the {$word} this line is for: a line on {$account->code} {$account->name} goes on one {$word}'s account."];
                } elseif (! ($side === 'receivable' ? $contact->is_customer : $contact->is_vendor)) {
                    $errors["lines.{$i}.contact_id"] = ["{$contact->name} is not a {$word}: a line on {$account->code} {$account->name} names a {$word}."];
                } elseif (! empty($line['due_date'])) {
                    if ((string) $line['due_date'] < $date) {
                        $errors["lines.{$i}.due_date"] = ["The due date is on or after the journal's date ({$date})."];
                    }
                    $due[$i] = (string) $line['due_date'];
                }
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
        $dimensions = self::activeDimensions($lines);
        [$lines, $dimensions, $due] = self::withTaxLines($company, $date, $currency, $lines, $accounts, $rates, $dimensions, $due);
        $taxed = count(array_filter($lines, fn ($l) => ! empty($l['tax_line']))) > 0;

        // Each line's value in the company's currency, and what it is in the journal's.
        $txn = [];
        $values = [];
        foreach ($lines as $i => $line) {
            $amount = BigDecimal::of((string) (! Money::of($line['debit'] ?? '0', $currency)->isZero() ? $line['debit'] : $line['credit']));
            $txn[$i] = $amount->toScale(2, Rounding::halfUp());
            $values[$i] = $amount->multipliedBy($rate)->toScale(2, Rounding::halfUp());
        }
        $isDebit = fn (int $i) => ! Money::of($lines[$i]['debit'] ?? '0', $currency)->isZero();
        $sum = fn (bool $debits, array $of) => array_reduce(array_keys($lines), fn (BigDecimal $t, int $i) => $isDebit($i) === $debits ? $t->plus($of[$i]) : $t, BigDecimal::zero());
        if (! $sum(true, $txn)->isEqualTo($sum(false, $txn))) {
            $what = $currency === $base ? '' : " {$currency}";
            $difference = $sum(true, $txn)->minus($sum(false, $txn))->abs();
            throw ValidationException::withMessages(['lines' => ["Debits ({$sum(true, $txn)}{$what}) and credits ({$sum(false, $txn)}{$what}) must be equal"
                . ($taxed ? ', the tax lines included' : '') . ": they differ by {$difference}{$what}."]]);
        }
        $gap = $sum(true, $values)->minus($sum(false, $values));
        if (! $gap->isZero()) {
            // Rounding at the rate left a cent or two: the largest line of the lighter side takes it.
            $lighter = $gap->isNegative();
            $largest = null;
            foreach (array_keys($lines) as $i) {
                if ($isDebit($i) === $lighter && ($largest === null || $values[$i]->isGreaterThan($values[$largest]))) {
                    $largest = $i;
                }
            }
            $values[$largest] = $values[$largest]->plus($gap->abs());
        }

        $draft = new JournalDraft($company->getKey(), new DateTimeImmutable($date), $base, $currency, $rate, $memo, $sourceType, $sourceId,
            $reference !== null && trim($reference) !== '' ? trim($reference) : null);
        foreach ($lines as $i => $line) {
            $value = Money::of($values[$i], $base);
            $inTxn = Money::of($txn[$i], $currency);
            $contactId = ! empty($line['contact_id']) ? (string) $line['contact_id'] : null;
            // A due date belongs to an open item only: on any other line it is left out.
            $draft->add(($isDebit($i)
                ? JournalLineDraft::debit($line['account_id'], $value, $inTxn, $line['description'] ?? null, $contactId, $dimensions[$i])
                : JournalLineDraft::credit($line['account_id'], $value, $inTxn, $line['description'] ?? null, $contactId, $dimensions[$i]))->withDueDate($due[$i] ?? null)
                ->withTaxRate(! empty($line['tax_rate_id']) ? (string) $line['tax_rate_id'] : null, ! empty($line['tax_line'])));
        }

        return $draft;
    }

    /**
     * The lines with each tax line added right after the line whose tax it is (159), and their dimensions and due dates
     * moved along. The tax is the line's amount at the rate, rounded to cents, on the same side; it takes the line's
     * name and dimensions. A rate of zero adds no line: the line still names it, so the return counts the amount.
     *
     * @param list<array<string, mixed>> $lines
     * @param list<array<string, string>> $dimensions
     * @param array<int, string> $due
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, string>>, 2: array<int, string>}
     */
    private static function withTaxLines(Company $company, string $date, string $currency, array $lines, $accounts, $rates, array $dimensions, array $due): array
    {
        if ($rates->isEmpty()) {
            return [$lines, $dimensions, $due];
        }
        $taxAccounts = Account::query()->whereIn('system_key', ['vat_payable', 'vat_receivable', 'tot_payable'])->where('is_active', true)->pluck('id', 'system_key');
        $reclaims = VatRegistration::on($company, $date);
        $out = [];
        $dims = [];
        $dues = [];
        $errors = [];
        foreach ($lines as $i => $line) {
            $out[] = $line;
            $dims[] = $dimensions[$i];
            if (isset($due[$i])) {
                $dues[count($out) - 1] = $due[$i];
            }
            if (empty($line['tax_rate_id'])) {
                continue;
            }
            $rate = $rates[$line['tax_rate_id']];
            $isDebit = ! Money::of($line['debit'] ?? '0', $currency)->isZero();
            $amount = BigDecimal::of((string) ($isDebit ? $line['debit'] : $line['credit']));
            $tax = $amount->multipliedBy((string) $rate->rate)->toScale(2, Rounding::halfUp());
            if ($tax->isZero()) {
                continue;
            }
            $key = self::taxAccount($accounts[$line['account_id']], $rate->kind, $isDebit, $reclaims);
            $accountId = $key === null ? $line['account_id'] : ($taxAccounts[$key] ?? null);
            if ($accountId === null) {
                $errors["lines.{$i}.tax_rate_id"] = ["This company has no active {$key} account for {$rate->code}: add it in the chart of accounts first."];
                continue;
            }
            $out[] = [
                'account_id' => $accountId, 'debit' => $isDebit ? (string) $tax : null, 'credit' => $isDebit ? null : (string) $tax,
                'description' => $rate->name . (! empty($line['description']) ? ' on ' . mb_substr((string) $line['description'], 0, 200) : ''),
                'contact_id' => $line['contact_id'] ?? null, 'tax_rate_id' => $line['tax_rate_id'], 'tax_line' => true,
            ];
            $dims[] = $dimensions[$i];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return [$out, $dims, $dues];
    }

    /**
     * Where a line's tax goes, as documents post theirs: on a sale (an income account, or a credit to any other account
     * that is not an expense or an asset) to the tax payable (turnover tax payable for a turnover tax rate); on a
     * purchase, VAT is reclaimed to VAT receivable by a company registered for VAT on the day, and otherwise it is part
     * of the cost, on the line's own account (null).
     */
    public static function taxAccount(Account $account, string $kind, bool $isDebit, bool $reclaims): ?string
    {
        $sale = $account->type === 'income' || (! $isDebit && ! in_array($account->type, ['expense', 'asset'], true));
        if ($sale) {
            return $kind === 'tot' ? 'tot_payable' : 'vat_payable';
        }

        return $kind === 'vat' && $reclaims ? 'vat_receivable' : null;
    }

    /**
     * The currency and rate a journal is entered at: the company's at 1, or another of its currencies at the rate given,
     * else the company's rate for the date (as documents take theirs).
     *
     * @return array{0: string, 1: string}
     */
    public static function rate(Company $company, string $date, ?string $currency, ?string $given): array
    {
        $currency = $currency === null || $currency === '' ? $company->base_currency : $currency;

        return [$currency, app(ExchangeRates::class)->forDocument($company, $currency, $date, $given)];
    }

    /** The approval limit for manual journals (base currency), or null when the company has none. */
    public static function approvalLimit(Company $company): ?Money
    {
        $limit = $company->settings['approval']['journal_above'] ?? null;

        return $limit === null || $limit === '' ? null : Money::of((string) $limit, $company->base_currency);
    }

    /** @param list<array<string, mixed>> $lines @return list<array<string, string>> each line's active location, class and project */
    public static function activeDimensions(array $lines): array
    {
        $ids = [];
        foreach ($lines as $line) {
            foreach (Dimension::COLUMNS as $column) {
                if (! empty($line[$column])) {
                    $ids[] = $line[$column];
                }
            }
        }
        $found = Dimension::query()->whereIn('id', array_unique($ids))->where('is_active', true)->get(['id', 'kind'])->keyBy('id');
        $out = [];
        $errors = [];
        foreach ($lines as $i => $line) {
            $out[$i] = [];
            foreach (Dimension::COLUMNS as $kind => $column) {
                if (empty($line[$column])) {
                    continue;
                }
                if (($found[$line[$column]]->kind ?? null) !== $kind) {
                    $errors["lines.{$i}.{$column}"] = ["Not an active {$kind} of this company."];
                } else {
                    $out[$i][$column] = $line[$column];
                }
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }
}
