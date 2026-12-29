<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Models\Account;
use App\Domain\Tax\TaxCalculator;
use App\Domain\Tax\VatRegistration;
use App\Domain\Tenancy\Models\Company;
use Brick\Math\BigDecimal;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A tax code on a line that no document carries: a manual journal's line (159) and a bank deposit's other money (171). One
 * place works out the tax and the line it goes on, for both.
 *
 * The line names a rate. Its amount is then before tax (on a deposit whose amounts include the tax, the amount typed is
 * split first, as a document's line is: TaxCalculator::line), and one more line, right after it, is the tax: on the same
 * side, on the rate's tax account (taxAccount()), with the line's name and dimensions. Both name the rate, the second
 * marked as the tax (JournalLineDraft::withTaxRate), so the VAT return counts the taxable amount and the tax by rate as it
 * counts an invoice's or a bill's. A rate of zero adds no line: the line still names it, so the return counts the amount.
 */
final class LineTax
{
    /** The accounts that hold tax: a line on one is a tax line, never a line a tax code goes on. */
    public const TAX_KEYS = ['vat_payable', 'vat_receivable', 'tot_payable', 'withholding_payable', 'withholding_receivable'];

    /**
     * The rates the lines name, of this company or of its country (a rate with no company), by id. Any other id is not
     * found, and refusal() says so.
     *
     * @param list<array<string, mixed>> $lines
     */
    public static function rates(Company $company, array $lines): Collection
    {
        $ids = array_values(array_unique(array_filter(array_map(fn ($l) => is_array($l) && is_string($l['tax_rate_id'] ?? null) && Str::isUuid($l['tax_rate_id']) ? $l['tax_rate_id'] : null, $lines))));

        return $ids === [] ? collect() : DB::table('tax_rates')->whereIn('id', $ids)->where(self::ofCompany($company))
            ->get(['id', 'code', 'name', 'kind', 'rate', 'effective_from', 'effective_to', 'reverse_charge'])->keyBy('id');
    }

    /**
     * 176: the rates a company's lines may name, as a query condition: its own, or one of its country's (a rate with no
     * company). Row-level security already hides another company's; this also leaves out another country's, as the
     * database does. Values are bound, never SQL.
     */
    public static function ofCompany(Company $company): \Closure
    {
        return fn ($q) => $q->where('company_id', $company->getKey())
            ->orWhere(fn ($q) => $q->whereNull('company_id')->where('country_code', $company->country_code));
    }

    /**
     * Why a line on $account cannot name $rate on $date, in words for the line; null when it can. $where: what the line
     * is on ("journal", "deposit"). $kinds: the kinds of rate it takes, every kind but withholding when null.
     *
     * @param list<string>|null $kinds
     */
    public static function refusal(?object $rate, ?Account $account, string $date, string $where, ?array $kinds = null): ?string
    {
        if ($rate === null || $rate->kind === 'withholding') {
            return "Choose a tax rate of this company. Withholding is recorded on payments, not on {$where}s.";
        }
        if ($rate->reverse_charge) {   // 164: the database refuses it too
            return "{$rate->code} is a reverse-charge rate: it is accounted for from the bill of the service bought, not on a {$where}.";
        }
        if ($kinds !== null && ! in_array($rate->kind, $kinds, true)) {
            return "{$rate->code} is not VAT or turnover tax: a {$where} line takes a VAT or turnover tax rate.";
        }
        if ((string) $rate->effective_from > $date || ($rate->effective_to !== null && (string) $rate->effective_to <= $date)) {
            return "{$rate->code} is not in effect on {$date}: choose the rate of that day.";
        }
        if ($account !== null && in_array($account->system_key, self::TAX_KEYS, true)) {
            return "Put the tax code on the amount before tax, not on {$account->code} {$account->name}: the tax line is added for you.";
        }

        return null;
    }

    /**
     * An amount at a rate, split into what it is before tax and its tax, in hundredths and of the amount's sign. Before
     * tax: the amount, and its tax at the rate. Including tax: the amount over (1 + rate), and the rest. Each is rounded
     * once, half up, to the cent, as a document's line is (TaxCalculator::line; lib/decimal.ts lineAmounts on the web).
     *
     * @return array{0: BigDecimal, 1: BigDecimal} [before tax, tax]
     */
    public static function split(string $amount, string $rate, bool $inclusive, string $currency): array
    {
        $value = BigDecimal::of($amount)->toScale(2, Rounding::halfUp());
        $negative = $value->isNegative();
        $line = (new TaxCalculator())->line(Money::of($value->abs(), $currency), '1', '0', $rate, $inclusive);
        [$net, $tax] = [$line->subtotal->amount->toScale(2), $line->tax->amount->toScale(2)];

        return $negative ? [$net->negated(), $tax->negated()] : [$net, $tax];
    }

    /**
     * The lines with each tax line added right after the line whose tax it is, and their dimensions and due dates moved
     * along. Lines as a journal holds them: account_id, debit or credit (a decimal string above zero), description,
     * contact_id, tax_rate_id. $inclusive (a deposit's amounts that include tax): a line's own amount becomes what it is
     * before tax. The tax line takes the line's name and dimensions.
     *
     * @param list<array<string, mixed>> $lines
     * @param Collection<string, Account>|array<string, Account> $accounts the lines' accounts, by id
     * @param Collection<string, object> $rates from rates()
     * @param list<array<string, string>> $dimensions
     * @param array<int, string> $due
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, string>>, 2: array<int, string>}
     *
     * @throws ValidationException when the company has no active account for a rate's tax
     */
    public static function withTaxLines(Company $company, string $date, string $currency, array $lines, $accounts, Collection $rates, array $dimensions, array $due, bool $inclusive = false): array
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
            if (empty($line['tax_rate_id'])) {
                $out[] = $line;
                $dims[] = $dimensions[$i] ?? [];
                if (isset($due[$i])) {
                    $dues[count($out) - 1] = $due[$i];
                }
                continue;
            }
            $rate = $rates[$line['tax_rate_id']];
            $isDebit = ! Money::of($line['debit'] ?? '0', $currency)->isZero();
            [$net, $tax] = self::split((string) ($isDebit ? $line['debit'] : $line['credit']), (string) $rate->rate, $inclusive, $currency);
            $out[] = $inclusive ? [...$line, 'debit' => $isDebit ? (string) $net : null, 'credit' => $isDebit ? null : (string) $net] : $line;
            $dims[] = $dimensions[$i] ?? [];
            if (isset($due[$i])) {
                $dues[count($out) - 1] = $due[$i];
            }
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
            $dims[] = $dimensions[$i] ?? [];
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
}
