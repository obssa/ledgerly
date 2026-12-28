<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Applies credit left on a posted credit note to an open invoice of the same customer and currency, or credit left on a
 * posted supplier credit to an open bill of the same supplier and currency (017, 022): one credit application, which
 * lowers both amounts due. The credit note's page, the supplier credit's page and "Credits available" on the pay
 * screens all come here. The database checks every rule again as the row is added.
 *
 * In another currency the credit and the document may stand at two rates: the application then books the exchange
 * difference (169), as a payment applied later does, so the ledger and the open items keep agreeing. Each side keeps
 * what it moved in the company's currency (175): the side the application leaves with nothing due (or no credit left)
 * moves what the ledger still holds for it, so a credit used across several documents, or a document settled by several
 * credits, clears to the cent (SettledBase); the cent of rounding is part of the exchange difference.
 */
final class ApplyCredit
{
    /** What each kind of credit settles, and the words for it. */
    private const KINDS = [
        'credit_note' => ['settles' => 'invoice', 'key' => 'invoice', 'who' => 'customer', 'none' => 'This credit note has no credit left to apply.'],
        'vendor_credit' => ['settles' => 'bill', 'key' => 'bill', 'who' => 'supplier', 'none' => 'This supplier credit has no credit left to apply.'],
    ];

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit, private readonly ExchangeDifference $exchange)
    {
    }

    /**
     * The exchange difference of applying $amount of a credit (a credit note, a supplier credit) to a document (an
     * invoice, a bill) of the same currency at another rate. Each sits on the control account at its own rate: the
     * amount moves from the one to the other and the gap goes to exchange gain or loss (ExchangeDifference). Posted for
     * the application $applicationId (source credit_application) on the day it is applied; null in the company's
     * currency, or when both sides move the same amount in it, which is when 169 and 175 ask for none. $creditBase and
     * $owedBase: what each side moves, as bases() gives them and the application keeps them (none: the amount at its rate).
     */
    public function difference(Document $credit, Document $target, Money $amount, string $applicationId, string $on, ?string $userId,
        ?Money $creditBase = null, ?Money $owedBase = null): ?JournalEntry
    {
        $receivable = $credit->type === 'credit_note';

        return $this->exchange->post($receivable ? 'receivable' : 'payable', (string) $credit->contact_id, (string) $credit->currency, [[
            'amount' => $amount, 'credit_rate' => (string) $credit->fx_rate, 'owed_rate' => (string) $target->fx_rate,
            'credit_base' => $creditBase, 'owed_base' => $owedBase,
            'credit_label' => ($receivable ? 'Credit note ' : 'Supplier credit ') . "{$credit->number} applied",
            'owed_label' => ($receivable ? 'Invoice ' : 'Bill ') . "{$target->number} settled",
        ]], $on, (string) $credit->fx_rate, "Exchange difference on applying {$credit->number} to {$target->number}", 'credit_application', $applicationId, $userId);
    }

    /**
     * What applying $amount of $credit to $owed moves on each side in the company's currency (175), both locked and as
     * they stand before it: the side it leaves with nothing due moves what the ledger still holds for it, the other the
     * amount at its rate (SettledBase).
     *
     * @return array{credit: Money, owed: Money}
     */
    public static function bases(Document $credit, Document $owed, Money $amount, string $base): array
    {
        return ['credit' => SettledBase::part($credit, $amount, $base), 'owed' => SettledBase::part($owed, $amount, $base)];
    }

    /**
     * What applying $amount moves on the control account, in the company's currency: its value at the credit's rate
     * less its value at the document's (or what each side kept, 175). On a credit note more than zero is an exchange
     * gain; on a supplier credit, a loss.
     */
    public static function gap(string $base, Money $amount, string $creditRate, string $owedRate, ?Money $creditBase = null, ?Money $owedBase = null): Money
    {
        $at = fn (string $rate): Money => $amount->convertTo($base, $rate)->roundToCurrency();

        return ($creditBase ?? $at($creditRate))->minus($owedBase ?? $at($owedRate));
    }

    /**
     * @param string $field the request field the target's id came in (errors are keyed by it)
     * @param ?string $date the day it is applied (today when not given); never before either document's date
     * @return array{id: string, credit: Document, target: Document, amount: string, applied_on: string}
     */
    public function handle(Document $credit, string $targetId, string $amount, string $userId, string $field, ?string $date = null): array
    {
        $kind = self::KINDS[$credit->type];

        return DB::transaction(function () use ($credit, $targetId, $amount, $userId, $field, $date, $kind) {
            // The id from the request is loaded through the company-scoped model (CLAUDE.md rule 4).
            $target = Document::query()->where('type', $kind['settles'])->find($targetId)
                ?? throw ValidationException::withMessages([$field => ["Not " . ($kind['settles'] === 'invoice' ? 'an invoice' : 'a bill') . ' of this company.']]);
            $docs = Document::query()->whereIn('id', [$credit->getKey(), $target->getKey()])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $cn = $docs[$credit->getKey()];
            $doc = $docs[$target->getKey()];
            $money = Money::of($amount, $cn->currency);

            if (! in_array($cn->status, ['posted', 'part_paid'], true)) {
                throw ValidationException::withMessages(['amount' => [$kind['none']]]);
            }
            if ($doc->contact_id !== $cn->contact_id || $doc->currency !== $cn->currency || ! in_array($doc->status, ['posted', 'part_paid'], true)) {
                throw ValidationException::withMessages([$field => ["Choose an open {$kind['settles']} of the same {$kind['who']}, in the same currency."]]);
            }
            // One live application per credit and document (141): more of the same credit on it is applied by un-applying first.
            $already = DB::table('credit_applications')->where(['company_id' => $this->current->id(), 'credit_note_id' => $cn->getKey(), 'invoice_id' => $doc->getKey()])
                ->whereNull('reversed_at')->value('amount');
            if ($already !== null) {
                throw ValidationException::withMessages([$field => ["{$cn->number} already settles {$already} of {$doc->number}: un-apply that first, then apply the whole amount."]]);
            }
            if (Money::of((string) $cn->amount_due, $cn->currency)->minus($money)->isNegative() || Money::of((string) $doc->amount_due, $cn->currency)->minus($money)->isNegative()) {
                throw ValidationException::withMessages(['amount' => [$kind['settles'] === 'invoice'
                    ? "At most {$cn->amount_due} of credit is left, and {$doc->number} owes {$doc->amount_due}."
                    : "At most {$cn->amount_due} of credit is left, and {$doc->number} has {$doc->amount_due} to pay."]]);
            }

            $id = (string) Str::uuid7();
            // 139: applied on the day given (today), never before either document's date.
            $on = ApplicationDates::latest($date ?? $this->current->today(), $cn->issue_date?->format('Y-m-d'), $doc->issue_date?->format('Y-m-d'));
            // 169: across two rates, the difference is posted first and the application names it; 175: with what each side
            // moved, the cent the last part of a document or a credit clears included.
            $bases = self::bases($cn, $doc, $money, (string) $this->current->get()->base_currency);
            $fx = $this->difference($cn, $doc, $money, $id, $on, $userId, $bases['credit'], $bases['owed']);
            DB::table('credit_applications')->insert([
                'id' => $id, 'company_id' => $this->current->id(), 'credit_note_id' => $cn->getKey(),
                'invoice_id' => $doc->getKey(), 'amount' => $money->toDecimalString(), 'created_by' => $userId, 'applied_on' => $on,
                'fx_entry_id' => $fx?->getKey(), 'owed_base' => $bases['owed']->toDecimalString(), 'credit_base' => $bases['credit']->toDecimalString(),
            ]);
            $this->audit->record($this->current->id(), 'credit_applied', $cn->type, $cn->getKey(), null,
                [$kind['key'] => $doc->number, 'amount' => $money->toDecimalString(), ...($fx === null ? [] : ['exchange_difference_entry' => $fx->number])], userId: $userId);

            return ['id' => $id, 'credit' => $cn->fresh(), 'target' => $doc->fresh(), 'amount' => $money->toDecimalString(), 'applied_on' => $on];
        });
    }
}
