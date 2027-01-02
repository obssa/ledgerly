<?php

declare(strict_types=1);

namespace App\Domain\Search;

use App\Domain\Banking\Models\BankDeposit;
use App\Domain\Banking\Models\Transfer;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Membership;
use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * A record found by its number (step 13): the one matching behind the assistant's "open invoice INV-0012" and behind
 * Ctrl+K (GET search/documents), so both find the same records.
 *
 * A number matches as a whole, capitals or not, never in part: "INV-2026" is not INV-2026-0012, and nothing typed is
 * a wildcard. When only a figure is typed ("12", "0045"), a number whose last run of digits is that figure matches too,
 * so 12 is INV-2026-0012 and not INV-2026-0112, and a deposit or transfer is found by its own number (DEP-12, TRF-12).
 *
 * A record has two numbers, and either finds it: ours (the number the company gave it) and theirs, which someone else
 * wrote on it: the supplier's invoice number on a bill, the receipt's number on an expense, the customer's order number
 * on an invoice, quote or order, the bank's slip number on a deposit, the cheque number on a payment. Their number is
 * matched as a whole only, never by its figure: two suppliers may both have an invoice 12.
 *
 * Only the kinds the person's role may open are read, each with the permission its own list asks for, and only this
 * company's: the models' company scope, and row-level security behind it. Every value is bound; the patterns are made
 * of what was typed alone, after the route checked it (RULE). It reads only and writes nothing.
 */
final class FindByNumber
{
    /** The most records one answer names. A number is unique within its kind, so more than a few is rare. */
    public const LIMIT = 10;

    /** A number as the app writes them (INV-2026-0012) or as people say them (12): no spaces, no wildcards. */
    public const RULE = ['required', 'string', 'max:40', 'regex:/^[A-Za-z0-9][A-Za-z0-9\/_.-]*$/'];

    /** Every kind of document that has a page of its own, and the permission that page asks for. */
    public const DOCUMENTS = [
        'invoice' => 'invoices.view', 'credit_note' => 'invoices.view', 'quote' => 'invoices.view',
        'sales_order' => 'invoices.view', 'sales_receipt' => 'invoices.view',
        'bill' => 'bills.view', 'vendor_credit' => 'bills.view', 'purchase_order' => 'bills.view',
        'expense' => 'expenses.view',
    ];

    /**
     * The other records with a number and a page of their own, and the permission their list asks for: a payment and a
     * refund by their reference or cheque number, a deposit by its own number or its slip's, a transfer by its own
     * number, a manual journal by its journal number, a purchase requisition by its number.
     */
    public const OTHERS = [
        'payment_received' => 'payments.view', 'payment_made' => 'payments.view', 'refund' => 'payments.view',
        'deposit' => 'banking.view', 'transfer' => 'banking.view',
        'journal' => 'accounting.view',
        'requisition' => 'bills.request',
    ];

    /**
     * The kinds of $kinds (kind => permission) the member may open.
     *
     * @param  array<string, string>  $kinds
     * @return list<string>
     */
    public static function kindsFor(Membership $membership, array $kinds): array
    {
        return array_keys(array_filter($kinds, static fn (string $permission): bool => $membership->can($permission)));
    }

    /** Adds to $w, OR'ed with what it holds already: $column, a fixed column, holds the number typed (see the class). */
    public static function orNumber(Builder|EloquentBuilder $w, string $column, string $typed): void
    {
        $w->orWhere($column, 'ilike', ListSearch::literal($typed));
        $figure = self::figure($typed);
        if ($figure !== null) {
            $w->orWhere($column, '~', $figure);
        }
    }

    /**
     * Only a figure was typed ("12", "0012"): the pattern of a number whose last run of digits is that figure, leading
     * zeros aside. Made of the typed digits alone, and sent as a bound value. Null for anything else.
     */
    public static function figure(string $typed): ?string
    {
        if (! ctype_digit($typed)) {
            return null;
        }
        $figure = ltrim($typed, '0');

        return '(^|[^0-9])0*' . ($figure === '' ? '0' : $figure) . '$';
    }

    /**
     * The documents of these kinds (of DOCUMENTS) that carry the number, newest first, at most $limit: by their own
     * number, or by their number on it (`reference`: the supplier's invoice number, a receipt's, the customer's order
     * number), the whole of it.
     *
     * @param  list<string>  $kinds
     * @return Collection<int, Document>
     */
    public static function documents(array $kinds, string $typed, int $limit): Collection
    {
        if ($kinds === []) {
            return new Collection();
        }

        return Document::query()
            ->whereIn('type', $kinds)
            ->where(function ($w) use ($typed): void {
                self::orNumber($w, 'number', $typed);
                $w->orWhere('reference', 'ilike', ListSearch::literal($typed));
            })
            ->with('contact:id,name')
            ->orderByDesc('issue_date')->orderBy('id')
            ->limit($limit)
            ->get(['id', 'type', 'number', 'reference', 'issue_date', 'status', 'contact_id']);
    }

    /**
     * Everything numbered so that the member may open (Ctrl+K): documents, payments and refunds, deposits, transfers,
     * manual journals and purchase requisitions, newest first, at most LIMIT, and whether there were more. `reference`
     * is their number on the record: a document's, a payment's cheque number, a deposit's slip number.
     *
     * @return array{data: list<array{kind: string, id: string, number: ?string, reference: ?string, date: ?string, status: string, name: ?string}>, more: bool}
     */
    public static function anything(Membership $membership, string $typed): array
    {
        $kinds = self::kindsFor($membership, self::DOCUMENTS + self::OTHERS);
        $take = self::LIMIT + 1;
        $rows = [];

        foreach (self::documents(array_values(array_intersect($kinds, array_keys(self::DOCUMENTS))), $typed, $take) as $d) {
            $rows[] = self::row($d->type, (string) $d->getKey(), $d->number, $d->reference, $d->issue_date?->format('Y-m-d'),
                (string) $d->status, $d->contact?->name);
        }
        foreach (self::payments($kinds, $typed, $take) as $p) {
            $kind = $p->kind === 'refund' ? 'refund' : ($p->direction === 'in' ? 'payment_received' : 'payment_made');
            $rows[] = self::row($kind, (string) $p->getKey(), $p->reference, $p->cheque_number, $p->payment_date?->format('Y-m-d'), (string) $p->status, $p->contact?->name);
        }
        array_push($rows, ...self::banked($kinds, $typed, $take));
        array_push($rows, ...self::requisitions($membership, $kinds, $typed, $take));
        if (in_array('journal', $kinds, true)) {
            $journals = JournalEntry::query()->standing()->where('source_type', 'manual')->whereNotNull('reference')
                ->where(fn ($w) => self::orNumber($w, 'reference', $typed))
                ->orderByDesc('entry_date')->orderByDesc('number')->limit($take)->get(['id', 'reference', 'entry_date', 'status', 'memo']);
            foreach ($journals as $e) {
                $rows[] = self::row('journal', (string) $e->getKey(), $e->reference, null, $e->entry_date?->format('Y-m-d'), (string) $e->status,
                    $e->memo === null ? null : mb_strimwidth((string) $e->memo, 0, 80, '…'));
            }
        }

        // Newest first across the kinds; within a day, in the order the kinds were read (PHP's sort keeps it).
        usort($rows, static fn (array $a, array $b): int => strcmp((string) $b['date'], (string) $a['date']));

        return ['data' => array_slice($rows, 0, self::LIMIT), 'more' => count($rows) > self::LIMIT];
    }

    /**
     * Payments received and made, and refunds, of the kinds asked, by their reference, or by the cheque's number (the
     * whole of it).
     *
     * @param  list<string>  $kinds
     * @return Collection<int, Payment>
     */
    private static function payments(array $kinds, string $typed, int $limit): Collection
    {
        $directions = array_keys(array_filter(['in' => in_array('payment_received', $kinds, true), 'out' => in_array('payment_made', $kinds, true)]));
        $refunds = in_array('refund', $kinds, true);
        if ($directions === [] && ! $refunds) {
            return new Collection();
        }

        return Payment::query()
            ->where(function ($w) use ($directions, $refunds): void {
                if ($directions !== []) {
                    $w->orWhere(fn ($p) => $p->where('kind', 'payment')->whereIn('direction', $directions));
                }
                if ($refunds) {
                    $w->orWhere('kind', 'refund');
                }
            })
            ->where(function ($w) use ($typed): void {
                self::orNumber($w, 'reference', $typed);
                $w->orWhere('cheque_number', 'ilike', ListSearch::literal($typed));
            })
            ->with('contact:id,name')
            ->orderByDesc('payment_date')->orderByDesc('created_at')
            ->limit($limit)
            ->get(['id', 'direction', 'kind', 'reference', 'cheque_number', 'payment_date', 'status', 'contact_id']);
    }

    /**
     * Deposits and transfers by their own number (DEP-12, TRF-12, or 12), and a deposit also by the number of its slip
     * (the whole of it), as each stands now: the version an edit replaced is left out, as on their lists.
     *
     * @param  list<string>  $kinds
     * @return list<array{kind: string, id: string, number: ?string, reference: ?string, date: ?string, status: string, name: ?string}>
     */
    private static function banked(array $kinds, string $typed, int $limit): array
    {
        $deposit = in_array('deposit', $kinds, true) ? ListSearch::numbered($typed, 'DEP-') : null;
        $transfer = in_array('transfer', $kinds, true) ? ListSearch::numbered($typed, 'TRF-') : null;
        $deposits = ! in_array('deposit', $kinds, true) ? new Collection() : BankDeposit::query()
            ->where(function ($w) use ($deposit, $typed): void {
                $w->where('slip_number', 'ilike', ListSearch::literal($typed));
                if ($deposit !== null) {
                    $w->orWhere('number', $deposit);
                }
            })
            ->where('status', '<>', 'replaced')
            ->orderByDesc('deposit_date')->limit($limit)->get(['id', 'number', 'slip_number', 'deposit_date', 'status', 'bank_account_id']);
        $transfers = $transfer === null ? new Collection() : Transfer::query()->where('number', $transfer)->where('status', '<>', 'replaced')
            ->orderByDesc('transfer_date')->limit($limit)->get(['id', 'number', 'transfer_date', 'status', 'from_account_id', 'to_account_id']);

        $accountIds = [...$deposits->pluck('bank_account_id'), ...$transfers->pluck('from_account_id'), ...$transfers->pluck('to_account_id')];
        $names = $accountIds === [] ? collect() : Account::query()->whereIn('id', array_values(array_unique(array_map('strval', $accountIds))))->pluck('name', 'id');
        $rows = [];
        foreach ($deposits as $d) {
            $rows[] = self::row('deposit', (string) $d->getKey(), $d->number === null ? null : 'DEP-' . $d->number, $d->slip_number, (string) $d->deposit_date, (string) $d->status,
                $names[$d->bank_account_id] ?? null);
        }
        foreach ($transfers as $t) {
            $rows[] = self::row('transfer', (string) $t->getKey(), $t->label(), null, (string) $t->transfer_date, (string) $t->status,
                ($names[$t->from_account_id] ?? '?') . ' to ' . ($names[$t->to_account_id] ?? '?'));
        }

        return $rows;
    }

    /**
     * Purchase requisitions by their number, to whom their list shows them (PurchaseRequisitionController): all of them
     * to someone who approves or orders, else one's own, and a draft only to the person writing it. Named with the
     * supplier asked for, else what is wanted.
     *
     * @param  list<string>  $kinds
     * @return list<array{kind: string, id: string, number: ?string, reference: ?string, date: ?string, status: string, name: ?string}>
     */
    private static function requisitions(Membership $membership, array $kinds, string $typed, int $limit): array
    {
        if (! in_array('requisition', $kinds, true)) {
            return [];
        }
        $all = $membership->can('bills.approve') || $membership->can('bills.create');
        $me = (string) $membership->user_id;

        return DB::table('purchase_requisitions as r')
            ->leftJoin('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'r.company_id')->on('c.id', '=', 'r.contact_id'))
            ->where('r.company_id', (string) $membership->company_id)
            ->when(! $all, fn ($q) => $q->where('r.requested_by', $me))
            ->where(fn ($q) => $q->where('r.status', '<>', 'draft')->orWhere('r.requested_by', $me))
            ->where(fn ($w) => self::orNumber($w, 'r.number', $typed))
            ->orderByDesc('r.created_at')->orderBy('r.id')->limit($limit)
            ->get(['r.id', 'r.number', 'r.status', 'r.created_at', 'r.reason', 'c.name as supplier'])
            ->map(fn (object $r): array => self::row('requisition', (string) $r->id, $r->number, null, substr((string) $r->created_at, 0, 10), (string) $r->status,
                $r->supplier ?? ($r->reason === null ? null : mb_strimwidth((string) $r->reason, 0, 80, '…'))))
            ->all();
    }

    /** @return array{kind: string, id: string, number: ?string, reference: ?string, date: ?string, status: string, name: ?string} */
    private static function row(string $kind, string $id, ?string $number, ?string $reference, ?string $date, string $status, ?string $name): array
    {
        return ['kind' => $kind, 'id' => $id, 'number' => $number, 'reference' => $reference, 'date' => $date, 'status' => $status, 'name' => $name];
    }
}
