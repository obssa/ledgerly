<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Actions\AllocatePayment;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Uses a credit a customer or supplier holds against what is owed: one credit, spread over one or more targets, in one
 * transaction.
 *
 * The credit is a payment with a part not applied, a credit note or supplier credit with credit left, or a journal's
 * credit item (140). A target is an invoice or a bill, or a journal's owed item. Each pair goes to the mechanism that
 * keeps it:
 *   a payment to a document            a payment allocation (AllocatePayment, 006);
 *   a credit note or supplier credit
 *     to a document                    a credit application (ApplyCredit, 017);
 *   anything with a journal's item     an open item application (141), written here.
 * The database checks every rule again as each row is added (same name, side and currency, both open, never more than
 * either has open, never before either date, never inside closed books) and moves the amounts.
 *
 * Applying moves nothing in the ledger in the company's currency. In another currency, when the two sides carry
 * different rates, one entry moves the amount from the one rate to the other and books the gap (ExchangeDifference).
 * A document on one side keeps what the application moved on it (175): the application that leaves it with nothing
 * due moves what the ledger still holds for it (SettledBase), so it clears to the cent, at one rate too.
 *
 * Every id from the request is loaded within the company (CLAUDE.md rule 4): documents and payments through their
 * company-scoped models, a journal's item with the company bound.
 */
final class ApplyOpenItems
{
    public const CREDIT_TYPES = ['payment_received', 'payment_made', 'credit_note', 'vendor_credit', 'journal'];

    public const TARGET_TYPES = ['invoice', 'bill', 'journal'];

    public function __construct(
        private readonly CurrentCompany $current,
        private readonly AllocatePayment $allocate,
        private readonly ApplyCredit $applyCredit,
        private readonly ExchangeDifference $difference,
        private readonly AuditLogger $audit,
    ) {
    }

    /**
     * The credit named, as it stands: its side, whose it is, its currency, rate and date, and what it has left.
     * Null when the company has no such credit.
     *
     * @return ?array{type: string, id: string, side: string, contact_id: string, currency: string, rate: string, date: string, number: string,
     *               open: string, standing: bool, subject: string, subject_id: string}
     */
    public function credit(string $type, string $id): ?array
    {
        if ($type === 'journal') {
            $item = $this->item($id);

            return $item === null || $item['direction'] !== 'credit' ? null : $item;
        }
        if (in_array($type, ['payment_received', 'payment_made'], true)) {
            $p = Payment::query()->where(['kind' => 'payment', 'direction' => $type === 'payment_received' ? 'in' : 'out'])->whereNotNull('contact_id')->find($id);

            return $p === null ? null : [
                'type' => $type, 'id' => (string) $p->getKey(), 'side' => $p->direction === 'in' ? 'receivable' : 'payable', 'contact_id' => (string) $p->contact_id,
                'currency' => (string) $p->currency, 'rate' => (string) $p->fx_rate, 'date' => $p->payment_date->format('Y-m-d'),
                'number' => self::paymentLabel($p->reference, $p->payment_date->format('Y-m-d')), 'open' => $p->unallocated(), 'standing' => $p->status === 'posted',
                'subject' => 'payment', 'subject_id' => (string) $p->getKey(),
            ];
        }
        $d = Document::query()->where('type', $type)->whereIn('type', ['credit_note', 'vendor_credit'])->find($id);

        return $d === null ? null : [
            'type' => $type, 'id' => (string) $d->getKey(), 'side' => $type === 'credit_note' ? 'receivable' : 'payable', 'contact_id' => (string) $d->contact_id,
            'currency' => (string) $d->currency, 'rate' => (string) $d->fx_rate, 'date' => $d->issue_date->format('Y-m-d'), 'number' => (string) $d->label(),
            'open' => (string) $d->amount_due, 'standing' => in_array($d->status, ['posted', 'part_paid'], true),
            'subject' => $type, 'subject_id' => (string) $d->getKey(),
        ];
    }

    /** What a payment is called where it has no reference of its own. */
    public static function paymentLabel(?string $reference, string $date): string
    {
        return $reference !== null && $reference !== '' ? $reference : "Payment of {$date}";
    }

    /**
     * A journal's open item of the company, as it stands.
     *
     * @return ?array<string, mixed>
     */
    public function item(string $id): ?array
    {
        $companyId = $this->current->id();
        $i = DB::table('journal_open_items as i')
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'i.company_id')->on('e.id', '=', 'i.journal_entry_id'))
            ->where(['i.company_id' => $companyId, 'i.id' => $id])
            ->first(['i.id', 'i.journal_entry_id', 'i.side', 'i.direction', 'i.contact_id', 'i.currency', 'i.fx_rate', 'i.amount_open', 'i.item_date', 'i.status', 'e.number']);

        return $i === null ? null : [
            'type' => 'journal', 'id' => (string) $i->id, 'side' => (string) $i->side, 'direction' => (string) $i->direction, 'contact_id' => (string) $i->contact_id,
            'currency' => trim((string) $i->currency), 'rate' => (string) $i->fx_rate, 'date' => substr((string) $i->item_date, 0, 10),
            'number' => EntryNumbers::labelOf($companyId, (string) $i->journal_entry_id, $i->number), 'open' => (string) $i->amount_open, 'standing' => $i->status === 'open',
            'subject' => 'journal_entry', 'subject_id' => (string) $i->journal_entry_id,
        ];
    }

    /**
     * @param array{type: string, id: string} $credit
     * @param list<array{type: string, id: string, amount: string}> $targets
     * @param ?string $date the day it is applied: today when not given, and never before the credit's date or a target's
     * @return array{credit: array<string, mixed>, applied: list<array{kind: string, id: ?string, target: string, amount: string}>}
     */
    public function handle(array $credit, array $targets, ?string $date, string $userId): array
    {
        return DB::transaction(function () use ($credit, $targets, $date, $userId) {
            $date ??= $this->current->today();
            $source = $this->credit($credit['type'], $credit['id'])
                ?? throw ValidationException::withMessages(['credit.id' => ['Not a credit of this company.']]);
            $this->assertOpenBooks($date);

            $owed = OpenItems::SIDES[$source['side']]['owed'];
            $who = JournalItems::WORDS[$source['side']];
            $documents = [];
            $items = [];
            $seen = [];
            foreach (array_values($targets) as $i => $t) {
                if (isset($seen["{$t['type']}:{$t['id']}"])) {
                    throw ValidationException::withMessages(["targets.{$i}.id" => ['Each invoice, bill or journal appears once.']]);
                }
                $seen["{$t['type']}:{$t['id']}"] = true;
                if ($t['type'] === 'journal') {
                    $items[$i] = $t;
                } elseif ($t['type'] === $owed) {
                    $documents[$i] = $t;
                } else {
                    throw ValidationException::withMessages(["targets.{$i}.type" => ["A {$who}'s credit settles " . ($owed === 'invoice' ? 'invoices' : 'bills') . ' and amounts owed by journal.']]);
                }
            }

            $applied = [];
            if ($source['type'] === 'journal') {
                $applied = $this->withItems($source, $documents + $items, $date, $userId);
            } else {
                if ($documents !== []) {
                    $applied = in_array($source['type'], ['payment_received', 'payment_made'], true)
                        ? $this->allocatePayment($source, $documents, $date, $userId)
                        : $this->applyCredit($source, $documents, $date, $userId);
                }
                if ($items !== []) {
                    $applied = [...$applied, ...$this->withItems($this->credit($source['type'], $source['id']), $items, $date, $userId)];
                }
            }

            return ['credit' => $this->credit($source['type'], $source['id']), 'applied' => $applied];
        });
    }

    /**
     * A payment pays owed items of journals as it is recorded (ReceivePayment, PayBills): one application each, dated like
     * its allocations. The exchange difference is inside the payment's own entry, which booked each at the item's rate.
     *
     * @param list<array{item: array<string, mixed>, amount: Money}> $rows as itemsToPay() returned them
     */
    public function payItems(string $paymentId, string $paymentDate, array $rows, string $userId): void
    {
        foreach ($rows as $r) {
            DB::table('open_item_applications')->insert([
                'id' => (string) Str::uuid7(), 'company_id' => $this->current->id(), 'payment_id' => $paymentId, 'owed_item_id' => $r['item']['id'],
                'amount' => $r['amount']->toDecimalString(), 'applied_on' => ApplicationDates::latest($paymentDate, $r['item']['date']), 'created_by' => $userId,
            ]);
        }
    }

    /**
     * The owed items a payment being recorded is to pay: each locked and checked to be this customer's or supplier's
     * open item in the payment's currency, with no more paid than it still owes. Errors are keyed items.N.
     *
     * @param list<array{item_id: string, amount: string}> $requested
     * @return list<array{item: array<string, mixed>, amount: Money, rate: string}>
     */
    public function itemsToPay(array $requested, string $side, string $contactId, string $currency): array
    {
        if ($requested === []) {
            return [];
        }
        $this->lockItems(array_column($requested, 'item_id'));
        $who = JournalItems::WORDS[$side];
        $out = [];
        $errors = [];
        foreach (array_values($requested) as $i => $r) {
            $item = $this->item($r['item_id']);
            $amount = Money::of($r['amount'], $currency);
            if ($item === null || $item['direction'] !== 'owed' || $item['side'] !== $side || $item['contact_id'] !== $contactId) {
                $errors["items.{$i}.item_id"] = ["Not an amount this {$who} owes by journal."];
            } elseif (! $item['standing'] || $item['currency'] !== $currency) {
                $errors["items.{$i}.item_id"] = ["Journal {$item['number']} is not open in {$currency}."];
            } elseif (Money::of($item['open'], $currency)->minus($amount)->isNegative()) {
                $errors["items.{$i}.amount"] = ["Only {$item['open']} is still owed on journal {$item['number']}."];
            } else {
                $out[] = ['item' => $item, 'amount' => $amount, 'rate' => $item['rate']];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $out;
    }

    /** Nothing is applied inside closed books. The database refuses it too for a journal's items (141). */
    public function assertOpenBooks(string $date): void
    {
        $closedUntil = DB::table('companies')->where('id', $this->current->id())->value('books_closed_until');
        if ($closedUntil !== null && $date <= substr((string) $closedUntil, 0, 10)) {
            throw ValidationException::withMessages(['date' => ['Books are closed until ' . substr((string) $closedUntil, 0, 10) . ': choose a later date.']]);
        }
    }

    /**
     * @param array<string, mixed> $source
     * @param array<int, array{type: string, id: string, amount: string}> $targets
     * @return list<array{kind: string, id: ?string, target: string, amount: string}>
     */
    private function allocatePayment(array $source, array $targets, string $date, string $userId): array
    {
        $payment = Payment::query()->findOrFail($source['id']);
        try {
            $this->allocate->handle($payment, array_map(fn (array $t) => ['document_id' => $t['id'], 'amount' => $t['amount']], array_values($targets)), $userId, $date);
        } catch (ValidationException $e) {
            throw ValidationException::withMessages(self::rekey($e->errors(), array_keys($targets)));
        }
        $made = DB::table('payment_allocations as a')->join('documents as d', 'd.id', '=', 'a.document_id')
            ->where(['a.company_id' => $this->current->id(), 'a.payment_id' => $payment->getKey()])->whereIn('a.document_id', array_column($targets, 'id'))
            ->get(['a.id', 'a.document_id', 'd.number'])->keyBy('document_id');

        return array_values(array_map(fn (array $t) => ['kind' => 'payment_allocation', 'id' => isset($made[$t['id']]) ? (string) $made[$t['id']]->id : null,
            'target' => (string) ($made[$t['id']]->number ?? ''), 'amount' => $t['amount']], $targets));
    }

    /**
     * @param array<string, mixed> $source
     * @param array<int, array{type: string, id: string, amount: string}> $targets
     * @return list<array{kind: string, id: ?string, target: string, amount: string}>
     */
    private function applyCredit(array $source, array $targets, string $date, string $userId): array
    {
        $credit = Document::query()->findOrFail($source['id']);
        $out = [];
        foreach ($targets as $i => $t) {
            try {
                $made = $this->applyCredit->handle($credit, $t['id'], $t['amount'], $userId, 'id', $date);
            } catch (ValidationException $e) {
                $errors = [];
                foreach ($e->errors() as $key => $messages) {
                    $errors["targets.{$i}.{$key}"] = $messages;
                }
                throw ValidationException::withMessages($errors);
            }
            $out[] = ['kind' => 'credit_application', 'id' => $made['id'], 'target' => (string) $made['target']->number, 'amount' => $made['amount']];
        }

        return $out;
    }

    /**
     * The applications a journal's item takes part in (141): a credit item to documents and owed items, or a payment or
     * a credit to owed items.
     *
     * @param array<string, mixed> $source
     * @param array<int, array{type: string, id: string, amount: string}> $targets
     * @return list<array{kind: string, id: ?string, target: string, amount: string}>
     */
    private function withItems(array $source, array $targets, string $date, string $userId): array
    {
        $companyId = $this->current->id();
        $currency = $source['currency'];
        $who = JournalItems::WORDS[$source['side']];
        $owed = OpenItems::SIDES[$source['side']]['owed'];

        // Locked in the order the database locks them: documents by id, then items by id, then the payment.
        $documentIds = [...array_column(array_filter($targets, fn (array $t) => $t['type'] !== 'journal'), 'id'),
            ...(in_array($source['type'], ['credit_note', 'vendor_credit'], true) ? [$source['id']] : [])];
        $documents = $documentIds === [] ? collect() : Document::query()->whereIn('id', $documentIds)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        $this->lockItems([...array_column(array_filter($targets, fn (array $t) => $t['type'] === 'journal'), 'id'), ...($source['type'] === 'journal' ? [$source['id']] : [])]);
        if (in_array($source['type'], ['payment_received', 'payment_made'], true)) {
            Payment::query()->lockForUpdate()->find($source['id']);
        }
        $source = $this->credit($source['type'], $source['id']) ?? $source;   // read again, now that it is locked
        if (! $source['standing']) {
            throw ValidationException::withMessages(['credit.id' => ["{$source['number']} has no credit left to apply."]]);
        }

        $rows = [];
        $errors = [];
        $total = Money::zero($currency);
        foreach ($targets as $i => $t) {
            if ($t['type'] === 'journal') {
                $item = $this->item($t['id']);
                $target = $item === null || $item['direction'] !== 'owed' || $item['side'] !== $source['side'] ? null : $item;
                $word = "an amount this {$who} owes by journal";
                $label = $target === null ? '' : "journal {$target['number']}";
            } else {
                $d = $documents[$t['id']] ?? null;
                $target = $d === null || $d->type !== $owed ? null : [
                    'type' => $owed, 'id' => (string) $d->getKey(), 'contact_id' => (string) $d->contact_id, 'currency' => (string) $d->currency, 'rate' => (string) $d->fx_rate,
                    'date' => $d->issue_date->format('Y-m-d'), 'number' => (string) $d->label(), 'open' => (string) $d->amount_due, 'standing' => in_array($d->status, ['posted', 'part_paid'], true),
                ];
                $word = $owed === 'invoice' ? "an open invoice of this {$who}" : "an open bill of this {$who}";
                $label = $target === null ? '' : $target['number'];
            }
            if ($target === null || $target['contact_id'] !== $source['contact_id'] || ($t['type'] === 'journal' && $t['id'] === $source['id'] && $source['type'] === 'journal')) {
                $errors["targets.{$i}.id"] = ["Not {$word}."];
            } elseif (! $target['standing'] || $target['currency'] !== $currency) {
                $errors["targets.{$i}.id"] = [ucfirst($label) . " is not open in {$currency}."];
            } elseif (Money::of($target['open'], $currency)->minus(Money::of($t['amount'], $currency))->isNegative()) {
                $errors["targets.{$i}.amount"] = ["Only {$target['open']} is still owed on {$label}."];
            } else {
                $amount = Money::of($t['amount'], $currency);
                $rows[] = ['target' => $target, 'amount' => $amount, 'label' => $label];
                $total = $total->plus($amount);
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
        if (Money::of($source['open'], $currency)->minus($total)->isNegative()) {
            throw ValidationException::withMessages(['targets' => ["Only {$source['open']} of {$source['number']} is not applied yet."]]);
        }

        // 175: a document on one side (the invoice or bill a journal's credit settles, or the credit note or supplier credit
        // used on journals' owed items) moves its part at its rate, or, left with nothing due, what the ledger still holds.
        $base = (string) $this->current->get()->base_currency;
        $creditDocument = in_array($source['type'], ['credit_note', 'vendor_credit'], true) ? ($documents[$source['id']] ?? null) : null;
        $creditDue = $creditDocument === null ? null : Money::of($source['open'], $currency);   // what it has left before each row
        $out = [];
        foreach ($rows as $r) {
            $target = $r['target'];
            $id = (string) Str::uuid7();
            $on = ApplicationDates::latest($date, $source['date'], $target['date']);
            $owedDocument = $target['type'] === 'journal' ? null : ($documents[$target['id']] ?? null);
            $documentBase = match (true) {
                $owedDocument !== null => SettledBase::part($owedDocument, $r['amount'], $base, Money::of($target['open'], $currency)),
                $creditDocument !== null => SettledBase::part($creditDocument, $r['amount'], $base, $creditDue),
                default => null,
            };
            $creditDue = $creditDue?->minus($r['amount']);
            $fx = $this->difference->post($source['side'], $source['contact_id'], $currency, [[
                'amount' => $r['amount'], 'credit_rate' => $source['rate'], 'owed_rate' => $target['rate'],
                'credit_base' => $creditDocument !== null ? $documentBase : null, 'owed_base' => $owedDocument !== null ? $documentBase : null,
                'credit_label' => "Credit {$source['number']} used", 'owed_label' => ucfirst($r['label']) . ' settled',
            ]], $on, $source['rate'], 'Exchange difference on applying a credit', 'open_item_application', $id, $userId);

            DB::table('open_item_applications')->insert([
                'id' => $id, 'company_id' => $companyId,
                'credit_item_id' => $source['type'] === 'journal' ? $source['id'] : null,
                'payment_id' => in_array($source['type'], ['payment_received', 'payment_made'], true) ? $source['id'] : null,
                'credit_document_id' => in_array($source['type'], ['credit_note', 'vendor_credit'], true) ? $source['id'] : null,
                'document_id' => $target['type'] === 'journal' ? null : $target['id'],
                'owed_item_id' => $target['type'] === 'journal' ? $target['id'] : null,
                'amount' => $r['amount']->toDecimalString(), 'applied_on' => $on, 'fx_entry_id' => $fx?->getKey(), 'created_by' => $userId,
                'base_amount' => $documentBase?->toDecimalString(),   // 175
            ]);
            // On the credit's own record, naming both sides and the amount.
            $this->audit->record($companyId, 'applied', $source['subject'], $source['subject_id'], null, [
                'credit' => $source['number'], 'to' => $target['number'], 'to_kind' => $target['type'], 'amount' => $r['amount']->toDecimalString(),
                'currency' => $currency, 'date' => $on, ...($fx === null ? [] : ['exchange_difference_entry' => $fx->number]),
            ], userId: $userId);
            $out[] = ['kind' => 'item_application', 'id' => $id, 'target' => $target['number'], 'amount' => $r['amount']->toDecimalString()];
        }

        return $out;
    }

    /** @param list<string> $ids */
    private function lockItems(array $ids): void
    {
        if ($ids !== []) {
            DB::table('journal_open_items')->where('company_id', $this->current->id())->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get(['id']);
        }
    }

    /**
     * AllocatePayment keys its errors allocations.N.(invoice_id|bill_id|amount), N counting the documents alone: the same
     * errors under the request's own targets.N.
     *
     * @param array<string, list<string>> $errors
     * @param list<int> $positions the request's index of each document, in order
     * @return array<string, list<string>>
     */
    private static function rekey(array $errors, array $positions): array
    {
        $out = [];
        foreach ($errors as $key => $messages) {
            if (preg_match('/^allocations\.(\d+)\.(\w+)$/', $key, $m) === 1) {
                $out['targets.' . ($positions[(int) $m[1]] ?? $m[1]) . '.' . ($m[2] === 'amount' ? 'amount' : 'id')] = $messages;
            } else {
                $out[$key === 'allocations' ? 'targets' : $key] = $messages;
            }
        }

        return $out;
    }
}
