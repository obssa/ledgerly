<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Undoes one settlement, whatever made it, and nothing else:
 *   payment_allocation   one allocation of a payment: the row is removed (006 gives the document its amount back, 139
 *                        logs it on the day), and the payment keeps the amount as not applied;
 *   credit_application   one application of a credit note or a supplier credit: a reversal row (124, 141), both amounts
 *                        due go back up, and the same pair can be applied again;
 *   item_application     one application of a journal's open item (141): marked un-applied, both sides get theirs back.
 * On the day given (today when not), never before the day it was applied and never inside closed books.
 *
 * The ledger moves only where applying moved it: in another currency at another rate. An exchange difference posted
 * with the application is reversed through the PostingService on the un-apply date. A payment's allocation carries its
 * difference inside the payment's own entry (or in an entry shared with other allocations), so the opposite entry is
 * posted instead (ExchangeDifference), tagged to the payment so that reversing the payment later takes it too. The
 * document gets back exactly what the part took off it (175: what it kept; one made before, the part at its rate), so
 * the cent the last part cleared comes back with it.
 *
 * Every id from the request is read within the company (CLAUDE.md rule 4).
 */
final class UnapplySettlement
{
    public const KINDS = ['payment_allocation', 'credit_application', 'item_application'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly PostingService $posting,
        private readonly ExchangeDifference $difference,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * Which side a settlement is on and whether journals on both ends make it up (for the permission), or null when the
     * company has no such live settlement.
     *
     * @return ?array{side: string, journals_only: bool}
     */
    public function describe(string $kind, string $id): ?array
    {
        $companyId = $this->current->id();
        if ($kind === 'payment_allocation') {
            $direction = DB::table('payment_allocations as a')->join('payments as p', 'p.id', '=', 'a.payment_id')
                ->where(['a.company_id' => $companyId, 'a.id' => $id, 'p.company_id' => $companyId, 'p.kind' => 'payment'])->value('p.direction');

            return $direction === null ? null : ['side' => $direction === 'in' ? 'receivable' : 'payable', 'journals_only' => false];
        }
        if ($kind === 'credit_application') {
            $type = DB::table('credit_applications as ca')->join('documents as c', 'c.id', '=', 'ca.credit_note_id')
                ->where(['ca.company_id' => $companyId, 'ca.id' => $id, 'c.company_id' => $companyId])->whereNull('ca.reversed_at')->value('c.type');

            return $type === null ? null : ['side' => $type === 'credit_note' ? 'receivable' : 'payable', 'journals_only' => false];
        }
        $app = DB::table('open_item_applications')->where(['company_id' => $companyId, 'id' => $id])->whereNull('reversed_at')->first();
        if ($app === null) {
            return null;
        }
        $side = DB::table('journal_open_items')->where('company_id', $companyId)->where('id', $app->credit_item_id ?? $app->owed_item_id)->value('side');

        return $side === null ? null : ['side' => (string) $side, 'journals_only' => $app->credit_item_id !== null && $app->owed_item_id !== null];
    }

    /**
     * @param ?string $date the day it is un-applied: today when not given
     * @param bool $withPayment the payment itself is being reversed (ReversePayment): its own reversal takes back what its entry booked
     * @return array{kind: string, id: string, credit: string, target: string, amount: string, currency: string, date: string}
     */
    public function handle(string $kind, string $id, ?string $date, string $userId, bool $withPayment = false): array
    {
        return DB::transaction(function () use ($kind, $id, $date, $userId, $withPayment) {
            $date ??= $this->current->today();

            return match ($kind) {
                'payment_allocation' => $this->paymentAllocation($id, $date, $userId),
                'credit_application' => $this->creditApplication($id, $date, $userId),
                'item_application' => $this->itemApplication($id, $date, $userId, $withPayment),
            };
        });
    }

    /** @return array<string, string> */
    private function paymentAllocation(string $id, string $date, string $userId): array
    {
        $companyId = $this->current->id();
        $row = DB::table('payment_allocations')->where(['company_id' => $companyId, 'id' => $id])->first() ?? $this->gone();
        $payment = Payment::query()->lockForUpdate()->find($row->payment_id) ?? $this->gone();
        $doc = Document::query()->lockForUpdate()->find($row->document_id) ?? $this->gone();
        // Read again under the locks: a request sent twice finds nothing the second time.
        $row = DB::table('payment_allocations')->where(['company_id' => $companyId, 'id' => $id])->first() ?? $this->gone();
        if ($payment->kind !== 'payment') {
            throw ValidationException::withMessages(['id' => ['A refund is reversed on its own page, not un-applied.']]);
        }
        if ($payment->status !== 'posted') {
            throw ValidationException::withMessages(['id' => ['This payment is reversed: it settles nothing.']]);
        }
        $this->assertDate($date, substr((string) $row->applied_on, 0, 10));

        $in = $payment->direction === 'in';
        $currency = (string) $payment->currency;
        $amount = Money::of((string) $row->amount, $currency);
        $label = ApplyOpenItems::paymentLabel($payment->reference, $payment->payment_date->format('Y-m-d'));
        // The payment's entry (or the entry posted when it was applied later) took this amount off the document, at the
        // document's rate or as kept (175): un-applied, the document gets exactly that back and the amount is the payment's
        // own again, at the payment's rate.
        $fx = $this->difference->post($in ? 'receivable' : 'payable', (string) $payment->contact_id, $currency, [[
            'amount' => $amount, 'credit_rate' => (string) $payment->fx_rate, 'owed_rate' => (string) $doc->fx_rate,
            'owed_base' => $row->base_amount === null ? null : Money::of((string) $row->base_amount, (string) $this->current->get()->base_currency),
            'credit_label' => $in ? 'Customer credit, not applied again' : 'Advance, not applied again',
            'owed_label' => ($in ? 'Invoice' : 'Bill') . " {$doc->number} owes again",
        ]], $date, (string) $payment->fx_rate, 'Exchange difference on un-applying a payment', 'payment_allocation', (string) $payment->getKey(), $userId, undo: true);

        ApplicationDates::removedOn($date, fn () => DB::table('payment_allocations')->where(['company_id' => $companyId, 'id' => $id])->delete());

        $this->audit->record($companyId, 'unapplied', 'payment', $payment->getKey(), ['allocations' => [[($in ? 'invoice' : 'bill') => $doc->number, 'amount' => $amount->toDecimalString()]]], [
            ($in ? 'invoice' : 'bill') => $doc->number, 'amount' => $amount->toDecimalString(), 'currency' => $currency, 'date' => $date,
            ...($fx === null ? [] : ['exchange_difference_entry' => $fx->number]),
        ], userId: $userId);

        return ['kind' => 'payment_allocation', 'id' => $id, 'credit' => $label, 'target' => (string) $doc->number, 'amount' => $amount->toDecimalString(), 'currency' => $currency, 'date' => $date];
    }

    /** @return array<string, string> */
    private function creditApplication(string $id, string $date, string $userId): array
    {
        $companyId = $this->current->id();
        $row = DB::table('credit_applications')->where(['company_id' => $companyId, 'id' => $id])->first() ?? $this->gone();
        $docs = Document::query()->whereIn('id', [$row->credit_note_id, $row->invoice_id])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        $credit = $docs[$row->credit_note_id] ?? $this->gone();
        $doc = $docs[$row->invoice_id] ?? $this->gone();
        $row = DB::table('credit_applications')->where(['company_id' => $companyId, 'id' => $id])->first();
        if ($row->reversed_at !== null) {
            throw ValidationException::withMessages(['id' => ['This application is already un-applied.']]);
        }
        if (! $credit->isPosted() || ! $doc->isPosted()) {
            throw ValidationException::withMessages(['id' => ["{$credit->label()} and {$doc->label()} must both be posted to un-apply one from the other."]]);
        }
        $this->assertDate($date, substr((string) $row->applied_on, 0, 10));

        // 169: the exchange difference it booked goes back with it, never dated before that entry.
        $reversal = $this->reverseDifference($row->fx_entry_id, $date, $userId);
        ApplicationDates::removedOn($date, fn () => DB::table('credit_application_reversals')->insert([
            'id' => (string) Str::uuid7(), 'company_id' => $companyId, 'application_id' => $id, 'reversed_by' => $userId,
            'fx_reversal_entry_id' => $reversal?->getKey(),
        ]));
        // Named as the bill's or invoice's history reads it (RecordHistory), like a credit un-applied by its void (124).
        $this->audit->record($companyId, 'credit_unapplied', $credit->type, $credit->getKey(), null,
            [($doc->type === 'bill' ? 'bill' : 'invoice') => $doc->number, 'amount' => (string) $row->amount, 'date' => $date,
                ...($reversal === null ? [] : ['exchange_difference_entry' => $reversal->number])], userId: $userId);

        return ['kind' => 'credit_application', 'id' => $id, 'credit' => (string) $credit->number, 'target' => (string) $doc->number, 'amount' => (string) $row->amount,
            'currency' => (string) $credit->currency, 'date' => $date];
    }

    /**
     * Reverses the exchange difference a credit application booked (169), on the given date or on the entry's own when that
     * is later (a difference posted afterwards from the check report is dated the first open day). Null when it booked none.
     */
    public function reverseDifference(?string $entryId, string $date, string $userId): ?JournalEntry
    {
        if ($entryId === null) {
            return null;
        }
        $own = substr((string) JournalEntry::query()->whereKey($entryId)->value('entry_date'), 0, 10);

        return $this->posting->reverse($entryId, new DateTimeImmutable(max($own, substr($date, 0, 10))), $userId);
    }

    /** @return array<string, string> */
    private function itemApplication(string $id, string $date, string $userId, bool $withPayment): array
    {
        $companyId = $this->current->id();
        $row = DB::table('open_item_applications')->where(['company_id' => $companyId, 'id' => $id])->lockForUpdate()->first() ?? $this->gone();
        if ($row->reversed_at !== null) {
            throw ValidationException::withMessages(['id' => ['This application is already un-applied.']]);
        }
        $this->assertDate($date, substr((string) $row->applied_on, 0, 10));

        $credit = $this->party($row->credit_item_id, $row->payment_id, $row->credit_document_id);
        $target = $this->party($row->owed_item_id, null, $row->document_id);
        $currency = $credit['currency'];
        $amount = Money::of((string) $row->amount, $currency);

        $reversal = null;
        $mirror = null;
        if ($row->fx_entry_id !== null) {
            $reversal = $this->posting->reverse((string) $row->fx_entry_id, new DateTimeImmutable($date), $userId);
        } elseif ($row->payment_id !== null && ! $withPayment) {
            // Paid as the payment was recorded: its own entry booked the item at the item's rate (see paymentAllocation).
            $in = $credit['side'] === 'receivable';
            $mirror = $this->difference->post($credit['side'], $credit['contact_id'], $currency, [[
                'amount' => $amount, 'credit_rate' => $credit['rate'], 'owed_rate' => $target['rate'],
                'credit_label' => $in ? 'Customer credit, not applied again' : 'Advance, not applied again', 'owed_label' => "Journal {$target['number']} owes again",
            ]], $date, $credit['rate'], 'Exchange difference on un-applying a payment', 'payment_allocation', (string) $row->payment_id, $userId, undo: true);
        }

        DB::table('open_item_applications')->where(['company_id' => $companyId, 'id' => $id])
            ->update(['reversed_on' => $date, 'reversed_by' => $userId, ...($reversal === null ? [] : ['fx_reversal_entry_id' => $reversal->getKey()])]);

        $entry = $reversal ?? $mirror;
        $this->audit->record($companyId, 'unapplied', $credit['subject'], $credit['subject_id'], ['applied_on' => substr((string) $row->applied_on, 0, 10)], [
            'credit' => $credit['number'], 'from' => $target['number'], 'from_kind' => $target['type'], 'amount' => $amount->toDecimalString(), 'currency' => $currency, 'date' => $date,
            ...($entry === null ? [] : ['exchange_difference_entry' => $entry->number]),
        ], userId: $userId);

        return ['kind' => 'item_application', 'id' => $id, 'credit' => $credit['number'], 'target' => $target['number'], 'amount' => $amount->toDecimalString(), 'currency' => $currency, 'date' => $date];
    }

    /**
     * One end of an item application, by whichever id it carries.
     *
     * @return array{type: string, side: ?string, contact_id: string, currency: string, rate: string, number: string, subject: string, subject_id: string}
     */
    private function party(?string $itemId, ?string $paymentId, ?string $documentId): array
    {
        $companyId = $this->current->id();
        if ($itemId !== null) {
            $i = DB::table('journal_open_items as i')
                ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'i.company_id')->on('e.id', '=', 'i.journal_entry_id'))
                ->where(['i.company_id' => $companyId, 'i.id' => $itemId])->first(['i.journal_entry_id', 'i.side', 'i.contact_id', 'i.currency', 'i.fx_rate', 'e.number']) ?? $this->gone();

            return ['type' => 'journal', 'side' => (string) $i->side, 'contact_id' => (string) $i->contact_id, 'currency' => trim((string) $i->currency), 'rate' => (string) $i->fx_rate,
                'number' => EntryNumbers::labelOf($companyId, (string) $i->journal_entry_id, $i->number), 'subject' => 'journal_entry', 'subject_id' => (string) $i->journal_entry_id];
        }
        if ($paymentId !== null) {
            $p = Payment::query()->find($paymentId) ?? $this->gone();

            return ['type' => $p->direction === 'in' ? 'payment_received' : 'payment_made', 'side' => $p->direction === 'in' ? 'receivable' : 'payable', 'contact_id' => (string) $p->contact_id,
                'currency' => (string) $p->currency, 'rate' => (string) $p->fx_rate, 'number' => ApplyOpenItems::paymentLabel($p->reference, $p->payment_date->format('Y-m-d')),
                'subject' => 'payment', 'subject_id' => (string) $p->getKey()];
        }
        $d = Document::query()->find($documentId) ?? $this->gone();

        return ['type' => (string) $d->type, 'side' => in_array($d->type, ['invoice', 'credit_note'], true) ? 'receivable' : 'payable', 'contact_id' => (string) $d->contact_id,
            'currency' => (string) $d->currency, 'rate' => (string) $d->fx_rate, 'number' => (string) $d->label(), 'subject' => (string) $d->type, 'subject_id' => (string) $d->getKey()];
    }

    /** Not before the day it was applied, and not inside closed books. */
    private function assertDate(string $date, string $appliedOn): void
    {
        if ($date < $appliedOn) {
            throw ValidationException::withMessages(['date' => ["It was applied on {$appliedOn}: un-apply it on or after that day."]]);
        }
        $closedUntil = DB::table('companies')->where('id', $this->current->id())->value('books_closed_until');
        if ($closedUntil !== null && $date <= substr((string) $closedUntil, 0, 10)) {
            throw ValidationException::withMessages(['date' => ['Books are closed until ' . substr((string) $closedUntil, 0, 10) . ': choose a later date.']]);
        }
    }

    private function gone(): never
    {
        throw new \Symfony\Component\HttpKernel\Exception\NotFoundHttpException();
    }
}
