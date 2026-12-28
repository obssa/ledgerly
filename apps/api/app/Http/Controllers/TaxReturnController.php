<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\TaxPreCheck;
use App\Domain\Audit\AuditLogger;
use App\Domain\Tax\TaxAuditFile;
use App\Domain\Tax\TaxCalendar;
use App\Domain\Tax\TaxReturns;
use App\Domain\Tenancy\Support\CurrentCompany;
use DateTimeImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 7: VAT and withholding returns. The worksheet of any period, built from the ledger (tax.view); filing a
 * return for a period that has ended, which keeps its figures and locks the period for that tax (tax.file); and
 * settling it, which posts the payment to the tax authority (tax.file).
 */
final class TaxReturnController extends Controller
{
    public function __construct(private readonly CurrentCompany $current, private readonly TaxReturns $returns, private readonly AuditLogger $audit)
    {
    }

    /** The filing calendar: the past year's periods and the current one, each with its due date and where it stands. */
    public function calendar(TaxCalendar $calendar): JsonResponse
    {
        $this->authorizeCompany('tax.view');

        return response()->json([...$calendar->for($this->current->get(), $this->current->today()), 'today' => $this->current->today()]);
    }

    /** The tax audit file of a period (last month by default): its documents or its ledger lines, as CSV. */
    public function auditFile(Request $request, TaxAuditFile $file): JsonResponse
    {
        $this->authorizeCompany('tax.view');
        [, $from, $to] = $this->period($request, false);
        $part = $request->validate(['part' => ['nullable', Rule::in(['documents', 'ledger'])]])['part'] ?? 'ledger';
        $result = $part === 'documents' ? $file->documents($this->current->id(), $from, $to) : $file->ledger($this->current->id(), $from, $to);
        $this->audit->record($this->current->id(), 'tax_audit_file_exported', 'company', $this->current->id(), null,
            ['part' => $part, 'from' => $from, 'to' => $to, 'rows' => $result['rows']], userId: $request->user()->getKey());

        return response()->json(['filename' => "{$part}-{$from}-to-{$to}.csv", ...$result]);
    }

    /** The worksheet of a period: last month by default. */
    public function worksheet(Request $request, TaxPreCheck $precheck): JsonResponse
    {
        $this->authorizeCompany('tax.view');
        [$kind, $from, $to] = $this->period($request, false);

        return response()->json([
            ...$this->returns->worksheet($this->current->get(), $kind, $from, $to),
            'filed' => $this->filedOver($kind, $from, $to),
            'can' => ['file' => (bool) $this->current->membership()?->can('tax.file') && $to < $this->current->today(),
                // 172: clearing tax customers withheld, from a withholding worksheet, whatever the period.
                'clear' => $kind === 'withholding' && (bool) $this->current->membership()?->can('tax.file')],
            // 172: the accounts the clearing offers (the profit tax owed, an expense), for whoever may clear.
            'clearing_accounts' => $kind === 'withholding' && (bool) $this->current->membership()?->can('tax.file')
                ? TaxReturns::clearingAccounts($this->current->get()->base_currency) : null,
            // The assistant's look over the period before filing (step 8): only while it is offered to this person.
            'pre_check' => AssistantSetting::offered($this->current->membership(), $this->current->get())
                ? ['findings' => $precheck->for($this->current->get(), $kind, $from, $to), 'adviser' => TaxPreCheck::adviserNote()] : null,
        ]);
    }

    public function index(): JsonResponse
    {
        $this->authorizeCompany('tax.view');
        $rows = DB::table('tax_returns as r')->leftJoin('users as u', 'u.id', '=', 'r.filed_by')->where('r.company_id', $this->current->id())
            ->orderByDesc('r.period_end')->limit(200)
            ->select(['r.id', 'r.kind', 'r.period_start', 'r.period_end', 'r.filed_on', 'r.reference', 'r.output_tax', 'r.input_tax', 'r.net', 'u.name as filed_by', 'r.settled_on'])
            ->selectRaw("r.figures->>'due' AS due")   // what was due after any VAT credit brought forward (null on returns filed before it)
            ->get();

        return response()->json([
            'data' => $rows->map(fn ($r) => $this->row($r))->values(),
            'can' => ['file' => (bool) $this->current->membership()?->can('tax.file')],
        ]);
    }

    public function show(string $taxReturn): JsonResponse
    {
        $this->authorizeCompany('tax.view');
        $r = $this->load($taxReturn);
        $entry = $r->settlement_entry_id ? DB::table('journal_entries')->where(['company_id' => $this->current->id(), 'id' => $r->settlement_entry_id])->value('number') : null;
        $canSettle = $r->settlement_entry_id === null && \Brick\Math\BigDecimal::of((string) $r->output_tax)->isPositive() && (bool) $this->current->membership()?->can('tax.file');

        return response()->json([
            ...$this->row($r), 'filed_by' => DB::table('users')->where('id', $r->filed_by)->value('name'),
            'figures' => json_decode((string) $r->figures, true, 512, JSON_THROW_ON_ERROR),
            'settlement' => $r->settlement_entry_id ? ['id' => $r->settlement_entry_id, 'number' => (int) $entry, 'date' => $r->settled_on] : null,
            'can' => ['settle' => $canSettle],
            // 172: what settling today would pay, and what already counts (a withholding return pays only what is left).
            'settle_preview' => $canSettle ? $this->preview($r, $this->current->today()) : null,
        ]);
    }

    /**
     * 172: what settling the return on a date would pay, before it is saved. A withholding return: what is still owed
     * on that day (TaxReturns::withholdingOwed) and the payments to the authority after the period that already count.
     * VAT and turnover tax: what the return says is due.
     */
    public function settlePreview(Request $request, string $taxReturn): JsonResponse
    {
        $this->authorizeCompany('tax.file');
        $r = $this->load($taxReturn);
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'after:' . $r->period_end, 'before_or_equal:' . $this->current->today()],
        ], ['date.after' => "A return is settled after its period ({$r->period_end})."]);
        if ($r->settlement_entry_id !== null) {
            throw ValidationException::withMessages(['date' => ["This return was settled on {$r->settled_on}."]]);
        }

        return response()->json($this->preview($r, $data['date']));
    }

    /** File a return: the figures are built from the ledger now and kept as they are. */
    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('tax.file');
        [$kind, $from, $to] = $this->period($request, true);
        $today = $this->current->today();
        $data = $request->validate([
            'filed_on' => ['required', 'date_format:Y-m-d', 'after:' . $to, 'before_or_equal:' . $today],
            'reference' => ['nullable', 'string', 'max:100'],
        ], ['filed_on.after' => 'A return is filed after its period ends.']);
        if ($to >= $today) {
            throw ValidationException::withMessages(['period_end' => ['The period has not ended yet: file it after ' . $to . '.']]);
        }
        $id = $this->returns->file($this->current->get(), $kind, $from, $to, $data['filed_on'], $data['reference'] ?? null, $request->user()->getKey());
        $r = $this->load($id);
        $this->audit->record($this->current->id(), 'tax_return_filed', 'tax_return', $id, null,
            ['kind' => $kind, 'period_start' => $from, 'period_end' => $to, 'output_tax' => (string) $r->output_tax, 'input_tax' => (string) $r->input_tax,
                'net' => (string) $r->net, 'reference' => $r->reference], userId: $request->user()->getKey());

        return $this->show($id)->setStatusCode(201);
    }

    /** Settle a filed return: VAT payable against VAT receivable and the bank (or withholding payable against the bank). */
    public function settle(Request $request, string $taxReturn): JsonResponse
    {
        $this->authorizeCompany('tax.file');
        $r = $this->load($taxReturn);
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'after:' . $r->period_end, 'before_or_equal:' . $this->current->today()],
            'bank_account_id' => ['nullable', 'uuid'],
        ], ['date.after' => "A return is settled after its period ({$r->period_end})."]);
        if ($r->settlement_entry_id !== null) {
            throw ValidationException::withMessages(['date' => ["This return was settled on {$r->settled_on}."]]);
        }
        $result = $this->returns->settle($this->current->get(), $r, $data['date'], $data['bank_account_id'] ?? null, $request->user()->getKey());
        $this->audit->record($this->current->id(), 'tax_return_settled', 'tax_return', $r->id, null,
            ['date' => $data['date'], 'paid' => $result['paid'], 'entry' => $result['entry']['number']], userId: $request->user()->getKey());

        return $this->show($r->id);
    }

    /**
     * 172: clear tax customers withheld (withholding receivable): used against profit tax, to the account the profit
     * tax is owed on, or written off to an expense. Up to what the account holds; one entry, audited.
     */
    public function clear(Request $request): JsonResponse
    {
        $this->authorizeCompany('tax.file');
        $data = $request->validate([
            'how' => ['required', Rule::in(['use', 'write_off'])],
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'amount' => ['required', 'decimal:0,2', 'gt:0'],
            'account_id' => ['required', 'uuid'],
            'note' => ['required', 'string', 'min:3', 'max:300'],
        ], ['note.required' => 'Say why: the note is kept with the entry.', 'date.before_or_equal' => 'A clearing is dated today or before.']);
        $base = $this->current->get()->base_currency;
        // Through the company-scoped model (CLAUDE.md rule 4): another company's account is not found.
        $account = \App\Domain\Ledger\Models\Account::query()->find($data['account_id']);
        if ($account === null || ! TaxReturns::clearsTo($account, $data['how'], $base)) {
            throw ValidationException::withMessages(['account_id' => [$data['how'] === 'use'
                ? "Choose the account the profit tax is owed on (Income tax payable), kept in {$base}."
                : "Choose an expense account kept in {$base}."]]);
        }
        $result = $this->returns->clearReceivable($this->current->get(), $data['how'], $data['date'], $data['amount'], $account, trim($data['note']), $request->user()->getKey());
        $this->audit->record($this->current->id(), 'withholding_receivable_cleared', 'journal_entry', $result['entry']['id'], null,
            ['how' => $data['how'], 'date' => $data['date'], 'amount' => $data['amount'], 'account' => "{$account->code} {$account->name}",
                'entry' => $result['entry']['number'], 'balance_after' => $result['balance']], trim($data['note']), $request->user()->getKey());

        return response()->json($result, 201);
    }

    /** 172: undo a clearing of tax customers withheld: reversed on the day given, with a reason, audited. */
    public function undoClear(Request $request, \App\Domain\Ledger\Models\JournalEntry $entry): JsonResponse
    {
        $this->authorizeCompany('tax.file');
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
            'reason' => ['required', 'string', 'min:3', 'max:300'],
        ]);
        $reversal = $this->returns->undoClearing($entry, $data['date'], $request->user()->getKey());
        $this->audit->record($this->current->id(), 'withholding_clearing_undone', 'journal_entry', $entry->getKey(), null,
            ['date' => $data['date'], 'reversal_entry_id' => $reversal['id'], 'reversal' => $reversal['number']], trim($data['reason']), $request->user()->getKey());

        return response()->json(['reversal' => $reversal]);
    }

    /** @return array{0: string, 1: string, 2: string} kind, from, to (to defaults to the end of last month) */
    private function period(Request $request, bool $required): array
    {
        $q = $request->validate([
            'kind' => [$required ? 'required' : 'nullable', Rule::in(TaxReturns::KINDS)],
            'period_start' => [$required ? 'required' : 'nullable', 'date_format:Y-m-d'],
            'period_end' => [$required ? 'required' : 'nullable', 'date_format:Y-m-d', 'after_or_equal:period_start'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $lastMonth = (new DateTimeImmutable($this->current->today()))->modify('first day of last month');
        $from = $q['period_start'] ?? $q['from'] ?? $lastMonth->format('Y-m-d');
        $to = $q['period_end'] ?? $q['to'] ?? $lastMonth->modify('last day of this month')->format('Y-m-d');
        if ($to < $from || (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days > 366) {
            throw ValidationException::withMessages(['period_end' => ['A return covers up to a year, ending on or after it starts.']]);
        }

        return [$q['kind'] ?? 'vat', $from, $to];
    }

    /** @return list<array<string, string>> filed returns of the kind that cover part of the period */
    private function filedOver(string $kind, string $from, string $to): array
    {
        return DB::table('tax_returns')->where(['company_id' => $this->current->id(), 'kind' => $kind])
            ->where('period_start', '<=', $to)->where('period_end', '>=', $from)->orderBy('period_start')
            ->get(['id', 'period_start', 'period_end', 'filed_on'])->map(fn ($r) => (array) $r)->values()->all();
    }

    /** @return array<string, mixed> */
    private function row(object $r): array
    {
        // What was due: the net less any VAT credit brought forward; a return filed before credits carried forward did not
        // keep it, and owed its net (or nothing, on a credit).
        $due = property_exists($r, 'due') ? $r->due : (json_decode((string) ($r->figures ?? '{}'), true)['due'] ?? null);
        $due ??= \Brick\Math\BigDecimal::of((string) $r->net)->isNegative() ? '0.00' : (string) $r->net;

        return ['id' => $r->id, 'kind' => $r->kind, 'period_start' => $r->period_start, 'period_end' => $r->period_end, 'filed_on' => $r->filed_on,
            'reference' => $r->reference, 'output_tax' => (string) $r->output_tax, 'input_tax' => (string) $r->input_tax, 'net' => (string) $r->net,
            'due' => (string) $due, 'filed_by' => $r->filed_by, 'settled_on' => $r->settled_on];
    }

    /** @return array<string, mixed> */
    private function preview(object $r, string $date): array
    {
        if ($r->kind === 'withholding') {
            return $this->returns->withholdingOwed($this->current->id(), $r, $date);
        }
        $due = (string) $this->row($r)['due'];

        return ['date' => $date, 'due' => $due, 'held_at_end' => null, 'paid_after' => '0.00', 'still_owed' => $due, 'paid' => $due, 'payments' => [], 'covered' => null];
    }

    /** The return, if it is this company's; another company's is not found. */
    private function load(string $id): object
    {
        $r = DB::table('tax_returns')->where(['company_id' => $this->current->id(), 'id' => $id])->first();
        if ($r === null) {
            abort(404);
        }

        return $r;
    }
}
