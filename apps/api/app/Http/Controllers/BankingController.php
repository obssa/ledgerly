<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\RecordHistory;
use App\Domain\Banking\Models\Transfer;
use App\Domain\Banking\Transfers;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Transfers between the company's own bank, wallet and cash accounts (148): the list, one transfer with its versions and
 * history, and making, editing and voiding one. Seeing them is banking.view; making one is banking.transfer; changing a
 * posted one (an edit or a void) is transactions.edit. Deposits are BankDepositController's (131).
 */
final class BankingController extends Controller
{
    use Concerns\ConfirmsEdits;

    public function __construct(private readonly CurrentCompany $current, private readonly Transfers $transfers)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.view');
        $q = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'account_id' => ['nullable', 'uuid'],                 // the account it left or the account it reached
            'status' => ['nullable', 'in:posted,voided'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1', 'max:10000'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $search = isset($q['search']) ? mb_strtolower(trim($q['search'])) : '';
        // "TRF-12" and "12" both find transfer 12; anything else is looked for in the memo.
        $digits = str_starts_with($search, 'trf-') ? substr($search, 4) : $search;
        $like = '%' . addcslashes($search, '%_\\') . '%';
        $rows = DB::table('transfers as t')->where('t.company_id', $this->current->id())
            ->join('accounts as fa', 'fa.id', '=', 't.from_account_id')
            ->join('accounts as ta', 'ta.id', '=', 't.to_account_id')
            ->where('t.status', '<>', 'replaced')   // an edited transfer is listed as it stands
            ->when(isset($q['from']), fn ($w) => $w->where('t.transfer_date', '>=', $q['from']))
            ->when(isset($q['to']), fn ($w) => $w->where('t.transfer_date', '<=', $q['to']))
            ->when(isset($q['account_id']), fn ($w) => $w->where(fn ($s) => $s->where('t.from_account_id', $q['account_id'])->orWhere('t.to_account_id', $q['account_id'])))
            ->when(isset($q['status']), fn ($w) => $w->where('t.status', $q['status']))
            ->when($search !== '', fn ($w) => $w->where(fn ($s) => $digits !== '' && ctype_digit($digits) && strlen($digits) <= 9
                ? $s->where('t.number', (int) $digits)->orWhere('t.memo', 'ilike', $like)
                : $s->where('t.memo', 'ilike', $like)->orWhere('fa.name', 'ilike', $like)->orWhere('ta.name', 'ilike', $like)))
            ->orderByDesc('t.transfer_date')->orderByDesc('t.number')->offset(($page - 1) * 50)->limit(51)
            ->get(['t.id', 't.number', 't.version', 't.transfer_date', 't.status', 't.memo', 't.amount', 't.currency', 't.amount_received',
                't.received_currency', 't.fee', 't.from_account_id', 'fa.code as from_code', 'fa.name as from_name',
                't.to_account_id', 'ta.code as to_code', 'ta.name as to_name']);

        return response()->json([
            'data' => $rows->take(50)->map(fn ($r) => ['id' => $r->id, 'number' => 'TRF-' . $r->number, 'version' => (int) $r->version,
                'date' => (string) $r->transfer_date, 'status' => $r->status,
                'memo' => $this->memo($r->memo, $r->from_name, $r->to_name),
                'from_account' => ['id' => $r->from_account_id, 'code' => $r->from_code, 'name' => $r->from_name],
                'to_account' => ['id' => $r->to_account_id, 'code' => $r->to_code, 'name' => $r->to_name],
                'amount' => (string) $r->amount, 'currency' => trim((string) $r->currency),
                'amount_received' => (string) $r->amount_received, 'received_currency' => trim((string) $r->received_currency),
                'fee' => (string) $r->fee])->values(),
            'page' => $page,
            'more' => $rows->count() > 50,
            'can' => ['create' => (bool) $this->current->membership()?->can('banking.transfer')],
        ]);
    }

    public function show(string $transfer): JsonResponse
    {
        $this->authorizeCompany('banking.view');

        return response()->json($this->present($this->find($transfer)));
    }

    /** Who made the transfer and when, every edit with what it changed and why, and the void. */
    public function history(string $transfer, RecordHistory $history): JsonResponse
    {
        $this->authorizeCompany('banking.view');

        return response()->json($history->transfer($this->find($transfer)));
    }

    /** Makes a transfer. The form's own endpoint, and the one a transfer saved as a draft is posted through (138). */
    public function transfer(Request $request): JsonResponse
    {
        $this->authorizeCompany('banking.transfer');
        $data = $request->validate($this->transfers->rules());
        $transfer = $this->transfers->save($data, $request->user()->getKey(), $this->current->membership());

        return response()->json($this->present($transfer), 201);
    }

    /**
     * An edit: the transfer as it stood is kept, each of its entries is replaced in place under its own number, and the
     * corrected transfer is its next version, under the same TRF number. lock_version is the version the editor read.
     */
    public function update(Request $request, string $transfer): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $replaces = $this->find($transfer);
        $data = $request->validate([...$this->transfers->rules(),
            'reason' => ['required', 'string', 'min:3', 'max:500'], 'lock_version' => ['required', 'integer', 'min:1']]);
        $edited = $this->transfers->save($data, $request->user()->getKey(), $this->current->membership(), $replaces, trim($data['reason']), (int) $data['lock_version'],
            $this->acknowledged($request));

        return response()->json($this->present($edited));
    }

    /** A void: the transfer's entries are reversed on its own date, where everyone sees them. */
    public function void(Request $request, string $transfer): JsonResponse
    {
        $this->authorizeCompany('transactions.edit');
        $found = $this->find($transfer);
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);

        return response()->json($this->present($this->transfers->void($found, trim($data['reason']), $request->user()->getKey(), $this->current->membership(),
            $this->acknowledged($request))));
    }

    /** One of the company's transfers, loaded through the company-scoped model after the permission check (CLAUDE.md rules 2 and 4). */
    private function find(string $id): Transfer
    {
        return Str::isUuid($id) ? Transfer::query()->findOrFail($id) : abort(404);
    }

    /** The memo as given; the one written for a transfer entered without a memo ("Transfer from A to B") is none. */
    private function memo(?string $memo, ?string $from, ?string $to): ?string
    {
        return $memo === null || $memo === '' || $memo === "Transfer from {$from} to {$to}" ? null : $memo;
    }

    /** @return array<string, mixed> */
    private function present(Transfer $t): array
    {
        $companyId = (string) $t->company_id;
        $accounts = DB::table('accounts')->where('company_id', $companyId)->whereIn('id', [$t->from_account_id, $t->to_account_id])
            ->get(['id', 'code', 'name', 'subtype', 'currency'])->keyBy('id');
        $account = fn (string $id, string $currency) => ['id' => $id, 'code' => $accounts[$id]->code ?? null, 'name' => $accounts[$id]->name ?? null,
            'kind' => $accounts[$id]->subtype ?? null, 'currency' => $currency];
        $entries = DB::table('journal_entries')->where('company_id', $companyId)->whereIn('id', $this->transfers->entryIds($t))
            ->get(['id', 'number', 'status'])->keyBy('id');
        $entry = fn (?string $id) => $id === null || ! isset($entries[$id]) ? null : ['id' => $id, 'number' => (int) $entries[$id]->number];
        $users = DB::table('users')->whereIn('id', array_values(array_filter([$t->created_by, $t->voided_by])))->pluck('name', 'id');
        // What reversed its entries, when it was voided.
        $reversals = $t->status !== 'voided' ? collect() : DB::table('journal_entries')->where(['company_id' => $companyId, 'source_type' => 'reversal'])
            ->whereIn('source_id', $this->transfers->entryIds($t))->where('status', 'posted')->orderBy('number')->get(['id', 'number']);

        // Every version under this number, oldest first: each edit says who made it, when and why. A number is one
        // transfer's: its versions share it, and no other transfer takes it (148).
        $chain = Transfer::query()->where('number', $t->number)->orderBy('version')
            ->get(['id', 'version', 'status', 'created_at', 'created_by', 'edit_reason', 'replaces_id']);
        $chainUsers = DB::table('users')->whereIn('id', $chain->pluck('created_by')->filter()->all())->pluck('name', 'id');
        $replacedBy = $chain->firstWhere('replaces_id', $t->getKey());
        $standing = $chain->last();
        $m = $this->current->membership();
        // Closed books, a reconciliation and a statement match are not refusals (150): edit_warnings says them, and a
        // member who may not go ahead (closed books, not an owner or admin) is told who can in the pop-up.
        $blocked = $this->transfers->blockedReason($t);
        $fromCurrency = trim((string) $t->currency);
        $toCurrency = trim((string) $t->received_currency);

        return [
            'id' => $t->getKey(), 'number' => $t->label(), 'version' => $t->version, 'lock_version' => $t->version, 'status' => $t->status,
            'date' => (string) $t->transfer_date,
            'from_account' => $account((string) $t->from_account_id, $fromCurrency), 'to_account' => $account((string) $t->to_account_id, $toCurrency),
            'amount' => (string) $t->amount, 'currency' => $fromCurrency,
            'amount_received' => (string) $t->amount_received, 'received_currency' => $toCurrency,
            'fx_rate' => Transfers::rate($t->fx_rate), 'fx_rate_to' => Transfers::rate($t->fx_rate_to), 'fee' => (string) $t->fee,
            'memo' => $this->memo($t->memo, $accounts[$t->from_account_id]->name ?? null, $accounts[$t->to_account_id]->name ?? null),
            'base_currency' => $this->current->get()->base_currency,
            // Its entry; between two foreign currencies the entry in, and out_entry the entry out.
            'journal_entry' => $entry((string) $t->journal_entry_id),
            'out_entry' => $entry($t->out_entry_id === null ? null : (string) $t->out_entry_id),
            'entries' => array_values(array_filter(array_map($entry, $this->transfers->entryIds($t)))),
            'reversal_entries' => $reversals->map(fn ($r) => ['id' => $r->id, 'number' => (int) $r->number])->values(),
            'created_by' => $users[$t->created_by] ?? null, 'created_at' => RecordHistory::iso($t->created_at),
            'voided' => $t->status === 'voided' ? ['at' => RecordHistory::iso($t->voided_at), 'by' => $users[$t->voided_by] ?? null, 'reason' => $t->void_reason] : null,
            'edit_reason' => $t->edit_reason,
            'replaced_by' => $replacedBy === null ? null : ['id' => $replacedBy->id, 'version' => $replacedBy->version],
            'standing' => $standing === null || $standing->id === $t->getKey() ? null : ['id' => $standing->id, 'version' => $standing->version],
            'versions' => $chain->map(fn ($v) => ['id' => $v->id, 'version' => $v->version, 'status' => $v->status, 'at' => RecordHistory::iso($v->created_at),
                'by' => $chainUsers[$v->created_by] ?? null, 'reason' => $v->edit_reason])->values(),
            // Why it cannot be edited or voided now, in words; null when it can.
            'correct_blocked' => $blocked,
            // 150: what an edit or a void asks the person to confirm first (reconciled, matched, closed books).
            'edit_warnings' => $this->transfers->editWarnings($t, $m),
            'can' => ['correct' => $blocked === null && (bool) $m?->can('transactions.edit'), 'void' => $blocked === null && (bool) $m?->can('transactions.edit')],
        ];
    }
}
