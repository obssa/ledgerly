<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

use App\Domain\Purchases\LineAccounts;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/**
 * A bill or expense line on an account that is not a plain cost (25 Dec 2026, LineAccounts): says what the line does to
 * that account, so a bill that clears Accrued expenses is seen not to count the cost twice; and warns when a line takes
 * a liability past what is owed on it (more billed than was accrued). The line's amount comes as its debit.
 */
final class SettlementLine implements Check
{
    public function key(): string
    {
        return 'settlement_line';
    }

    public function run(CheckInput $in): array
    {
        if (! in_array($in->form, ['bill', 'expense'], true)) {
            return [];
        }
        $found = [];
        $amounts = [];
        foreach ($in->lines() as $l) {
            $a = $l['account'];
            if ($a === null || $l['item_id'] !== null || ($a->type === 'expense') || ($a->type === 'asset' && LineAccounts::kind($a) === LineAccounts::COST)) {
                continue;
            }
            $id = (string) $a->getKey();
            $amounts[$id] = ['account' => $a, 'amount' => BigDecimal::of($amounts[$id]['amount'] ?? '0')->plus($l['debit'] ?? '0')];
        }
        foreach ($amounts as $id => ['account' => $a, 'amount' => $amount]) {
            $name = "{$a->code} {$a->name}";
            if ($a->type === 'liability') {
                $owed = $this->balance($in, $id);
                $found[] = [
                    'message' => "This reduces {$name}, now " . self::money($owed) . ' owed. It is not counted as a cost again.',
                    'reason' => $a->subtype === 'accrual'
                        ? 'A bill line on an accrual clears what was accrued: the cost was recorded when it was accrued.'
                        : 'A bill line on a liability pays part of it off, as a loan repayment does: it is not a purchase.',
                ];
                $over = $amount->minus($owed);
                if ($over->isPositive()) {
                    $found[] = [
                        'message' => self::money($over) . ($a->subtype === 'accrual' ? ' more than was accrued' : ' more than is owed') . " on {$name}.",
                        'reason' => "The lines on it come to " . self::money($amount) . ', and ' . self::money($owed) . ' is owed on it now. Put the difference on a cost account, or check the amount.',
                    ];
                }
            } else {
                $found[] = [
                    'message' => match ($a->type) {
                        'equity' => "This goes to {$name}: recorded as " . ($a->subtype === 'drawings' ? 'drawings' : 'a change in equity') . ', not as a cost.',
                        'income' => "This reduces {$name}: the supplier gives back part of your income. It is not a cost.",
                        default => "This adds to {$name}: it is not a cost.",
                    },
                    'reason' => 'Only lines on cost accounts are purchases on the VAT return, in withholding and in the purchases report.',
                ];
            }
        }

        return $found;
    }

    /** What is owed on a liability now, from the posted entries (company-scoped: row-level security and the company id). */
    private function balance(CheckInput $in, string $accountId): BigDecimal
    {
        $q = DB::table('journal_lines')->where(['company_id' => $in->company->getKey(), 'account_id' => $accountId]);
        if ($in->documentId !== null) {
            // A posted bill being edited: what it took off already is put back, so the warning reads its new lines.
            $q->whereNotIn('journal_entry_id', DB::table('documents')->where(['company_id' => $in->company->getKey(), 'id' => $in->documentId])
                ->whereNotNull('journal_entry_id')->select('journal_entry_id'));
        }

        return BigDecimal::of((string) ($q->selectRaw('coalesce(sum(credit - debit), 0)::numeric(20,2)::text AS b')->value('b') ?? '0'));
    }

    /** "25,000.00": grouped from the decimal string, never through a float. */
    private static function money(BigDecimal $m): string
    {
        [$whole, $cents] = explode(".", (string) $m->abs()->toScale(2));

        return ($m->isNegative() ? "-" : "") . strrev(implode(",", str_split(strrev($whole), 3))) . "." . $cents;
    }
}
