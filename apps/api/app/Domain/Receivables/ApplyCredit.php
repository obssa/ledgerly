<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Audit\AuditLogger;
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
 */
final class ApplyCredit
{
    /** What each kind of credit settles, and the words for it. */
    private const KINDS = [
        'credit_note' => ['settles' => 'invoice', 'key' => 'invoice', 'who' => 'customer', 'none' => 'This credit note has no credit left to apply.'],
        'vendor_credit' => ['settles' => 'bill', 'key' => 'bill', 'who' => 'supplier', 'none' => 'This supplier credit has no credit left to apply.'],
    ];

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit)
    {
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
            DB::table('credit_applications')->insert([
                'id' => $id, 'company_id' => $this->current->id(), 'credit_note_id' => $cn->getKey(),
                'invoice_id' => $doc->getKey(), 'amount' => $money->toDecimalString(), 'created_by' => $userId, 'applied_on' => $on,
            ]);
            $this->audit->record($this->current->id(), 'credit_applied', $cn->type, $cn->getKey(), null,
                [$kind['key'] => $doc->number, 'amount' => $money->toDecimalString()], userId: $userId);

            return ['id' => $id, 'credit' => $cn->fresh(), 'target' => $doc->fresh(), 'amount' => $money->toDecimalString(), 'applied_on' => $on];
        });
    }
}
