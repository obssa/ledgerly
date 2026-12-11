<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Sales\Models\Contact;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * What narrows the general ledger, so that an amount on any report opens exactly the lines it is made of: the accounts
 * (one, one with its sub-accounts, a list, or a kind of account), a customer or supplier, a tag, the kind of entry, a
 * location, class or project (or the lines with none), and the entries a statement leaves out (year-end closing,
 * revaluations of fixed assets, the opening position) or keeps (only the entries that moved cash).
 *
 * Every choice is a validated id, loaded through the company, or a key of a fixed list in this class. The SQL is the
 * query builder with bound values and fixed column names; nothing from the request is ever SQL (CLAUDE.md rule 1).
 */
final class LedgerFilter
{
    /** The kinds of entry a ledger can be narrowed to (journal_entries.source_type). */
    public const SOURCES = ['manual', 'reversal', 'opening', 'closing', 'adjustment', 'transfer', 'payment', 'payment_allocation',
        'invoice', 'credit_note', 'bill', 'vendor_credit', 'expense', 'sales_receipt', 'deposit', 'stock_adjustment', 'bank_transaction',
        'cash_count', 'bounced_cheque', 'expense_claim', 'goods_receipt', 'delivery_note', 'depreciation', 'asset_disposal',
        'asset_revaluation', 'asset_impairment', 'lease', 'lease_payment', 'tax_settlement', 'revaluation'];

    /** What the statements leave out of their movements; the ledger leaves the same out when asked. */
    public const LEAVE_OUT = ['closing', 'revaluation', 'opening'];

    /** A kind of account: a type, or a section of the profit and loss. */
    public const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense', 'cost_of_sales', 'other_expenses', 'income_and_expenses'];

    /** Accounts in one list (a line of the cash flow statement). */
    public const MAX_ACCOUNTS = 200;

    /** "The lines with none" of a customer or supplier, location, class or project. */
    public const NONE = 'none';

    private const CASH = ['cash', 'bank', 'mobile_money'];

    /**
     * @param  ?list<string>  $accountIds  the accounts asked for, null for every account
     * @param  array<string, string>  $dimensions  location_id, class_id, project_id => an id, or 'none'
     * @param  list<string>  $leaveOut
     */
    public function __construct(
        public ?array $accountIds = null,
        public ?string $accountType = null,
        public ?string $contactId = null,
        public ?string $tagId = null,
        public ?string $source = null,
        public array $dimensions = [],
        public array $leaveOut = [],
        public bool $movedCash = false,
    ) {
    }

    /** The rules of the filter's fields, for the request that carries them. @return array<string, list<mixed>> */
    public static function rules(): array
    {
        $idOrNone = ['nullable', 'string', 'regex:/^(none|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/'];

        return [
            'account_id' => ['nullable', 'uuid'],
            'account_code' => ['nullable', 'string', 'max:20', 'regex:/^[A-Za-z0-9._-]+$/'],
            // Several accounts by their codes, comma-separated: "1000,1010,1020".
            'account_codes' => ['nullable', 'string', 'max:4000', 'regex:/^[A-Za-z0-9._-]+(,[A-Za-z0-9._-]+)*$/'],
            'account_type' => ['nullable', Rule::in(self::ACCOUNT_TYPES)],
            // With the account's sub-accounts (a parent's total on the trial balance or balance sheet).
            'subs' => ['nullable', 'in:1'],
            'contact_id' => $idOrNone,
            'tag_id' => ['nullable', 'uuid'],
            'source' => ['nullable', Rule::in(self::SOURCES)],
            'location_id' => $idOrNone,
            'class_id' => $idOrNone,
            'project_id' => $idOrNone,
            // What to leave out, comma-separated, each one of LEAVE_OUT: "closing,opening".
            'leave_out' => ['nullable', 'string', 'max:60', 'regex:/^[a-z]+(,[a-z]+)*$/'],
            'moved_cash' => ['nullable', 'in:1'],
        ];
    }

    /**
     * The filter of a request, every id checked against the company (the models are company-scoped, and row-level
     * security holds under them): an id of another company is refused as "not of this company", never read.
     *
     * @param  array<string, mixed>  $q  the validated fields (rules())
     */
    public static function from(array $q, string $companyId, ReportService $reports): self
    {
        $given = array_filter([$q['account_id'] ?? null, $q['account_code'] ?? null, $q['account_codes'] ?? null], fn ($v) => $v !== null && $v !== '');
        if (count($given) > 1) {
            throw ValidationException::withMessages(['account_id' => ['Choose the account by its id, its code or a list of codes: one of them.']]);
        }

        $accountIds = null;
        if (! empty($q['account_id'])) {
            if (! Account::query()->whereKey($q['account_id'])->exists()) {
                throw ValidationException::withMessages(['account_id' => ['Choose an account of this company.']]);
            }
            $accountIds = [(string) $q['account_id']];
        } elseif (! empty($q['account_code'])) {
            $id = Account::query()->where('code', $q['account_code'])->value('id');
            if ($id === null) {
                throw ValidationException::withMessages(['account_code' => ['Choose an account of this company.']]);
            }
            $accountIds = [(string) $id];
        } elseif (! empty($q['account_codes'])) {
            $codes = array_values(array_unique(explode(',', (string) $q['account_codes'])));
            if (count($codes) > self::MAX_ACCOUNTS) {
                throw ValidationException::withMessages(['account_codes' => ['More than ' . self::MAX_ACCOUNTS . ' accounts: choose fewer.']]);
            }
            $found = Account::query()->whereIn('code', $codes)->pluck('id')->map(fn ($id) => (string) $id)->all();
            if (count($found) !== count($codes)) {
                throw ValidationException::withMessages(['account_codes' => ['Choose accounts of this company.']]);
            }
            $accountIds = $found;
        }
        // One account with its sub-accounts, each under its own heading.
        if ($accountIds !== null && count($accountIds) === 1 && ! empty($q['subs'])) {
            $accountIds = $reports->withSubAccounts($companyId, $accountIds[0]);
        }

        $contactId = null;
        if (! empty($q['contact_id'])) {
            $contactId = (string) $q['contact_id'];
            if ($contactId !== self::NONE && ! Contact::query()->whereKey($contactId)->exists()) {
                throw ValidationException::withMessages(['contact_id' => ['Choose a customer or supplier of this company.']]);
            }
        }

        $tagId = null;
        if (! empty($q['tag_id'])) {
            if (! DB::table('tags')->where(['company_id' => $companyId, 'id' => $q['tag_id']])->exists()) {
                throw ValidationException::withMessages(['tag_id' => ['Choose a tag of this company.']]);
            }
            $tagId = (string) $q['tag_id'];
        }

        $dimensions = [];
        foreach (Dimension::COLUMNS as $kind => $column) {
            if (! empty($q[$column])) {
                if ($q[$column] !== self::NONE && ! Dimension::query()->where(['id' => $q[$column], 'kind' => $kind])->exists()) {
                    throw ValidationException::withMessages([$column => ["Choose a {$kind} of this company."]]);
                }
                $dimensions[$column] = (string) $q[$column];
            }
        }

        $leaveOut = [];
        if (! empty($q['leave_out'])) {
            $leaveOut = array_values(array_unique(explode(',', (string) $q['leave_out'])));
            if (array_diff($leaveOut, self::LEAVE_OUT) !== []) {
                throw ValidationException::withMessages(['leave_out' => ['Leave out closing, revaluation or opening.']]);
            }
        }

        return new self($accountIds, $q['account_type'] ?? null, $contactId, $tagId, $q['source'] ?? null, $dimensions, $leaveOut, ! empty($q['moved_cash']));
    }

    /**
     * Narrows a query over journal_lines under the alias `l` (and nothing else: each condition brings its own
     * sub-query, so the same filter serves the balance brought forward and the lines).
     */
    public function apply(Builder $q, string $companyId): Builder
    {
        $q->where('l.company_id', $companyId);
        if ($this->accountIds !== null) {
            $q->whereIn('l.account_id', $this->accountIds);
        }
        if ($this->accountType !== null) {
            $q->whereIn('l.account_id', $this->accountsOfType($companyId, $this->accountType));
        }
        foreach (Dimension::COLUMNS as $column) {   // fixed column names; the ids are bound
            if (isset($this->dimensions[$column])) {
                $this->dimensions[$column] === self::NONE ? $q->whereNull("l.{$column}") : $q->where("l.{$column}", $this->dimensions[$column]);
            }
        }
        // The line's own customer or supplier, as the reports by customer or supplier count it.
        if ($this->contactId !== null) {
            $this->contactId === self::NONE ? $q->whereNull('l.contact_id') : $q->where('l.contact_id', $this->contactId);
        }
        if ($this->tagId !== null) {
            // As the profit by tag counts: the entries the tag is on (a tagged document's own, a tagged entry), and the
            // entries that reverse them.
            $tagId = $this->tagId;
            $tagged = fn (string $column) => DB::table('transaction_tags')->where(['company_id' => $companyId, 'tag_id' => $tagId])->whereNotNull($column)->select($column);
            $entries = fn () => DB::table('journal_entries as te')->where('te.company_id', $companyId)
                ->where(fn ($w) => $w->whereIn('te.source_id', $tagged('document_id'))->orWhereIn('te.id', $tagged('journal_entry_id')))->select('te.id');
            $q->where(fn ($w) => $w->whereIn('l.journal_entry_id', $entries())
                ->orWhereIn('l.journal_entry_id', DB::table('journal_entries as tr')->where(['tr.company_id' => $companyId, 'tr.source_type' => 'reversal'])
                    ->whereIn('tr.source_id', $entries())->select('tr.id')));
        }
        if ($this->source !== null) {
            $source = $this->source;
            $q->whereExists(fn ($s) => self::entryOf($s)->where('xe.source_type', $source));
        }
        if (in_array('closing', $this->leaveOut, true)) {
            // The year-end closing entries and the entries that reverse them.
            $q->whereNotExists(fn ($s) => self::entryOf($s)->where(fn ($w) => $w->where('xe.source_type', 'closing')
                ->orWhere(fn ($r) => $r->where('xe.source_type', 'reversal')->whereExists(fn ($c) => $c->from('journal_entries as xc')
                    ->whereColumn('xc.company_id', 'xe.company_id')->whereColumn('xc.id', 'xe.source_id')->where('xc.source_type', 'closing')))));
        }
        if (in_array('revaluation', $this->leaveOut, true)) {
            $q->whereNotExists(fn ($s) => self::entryOf($s)->where('xe.source_type', 'asset_revaluation'));
        }
        if (in_array('opening', $this->leaveOut, true)) {
            // The entries that set up the books' opening position, as the statements know them (FinancialStatements).
            $q->whereNotExists(fn ($s) => self::entryOf($s)->where(fn ($w) => $w->where('xe.source_type', 'opening')
                ->orWhere(fn ($x) => $x->where('xe.source_type', '<>', 'manual')->whereExists(fn ($y) => $y->from('journal_lines as xo')
                    ->join('accounts as xoa', 'xoa.id', '=', 'xo.account_id')
                    ->whereColumn('xo.company_id', 'xe.company_id')->whereColumn('xo.journal_entry_id', 'xe.id')
                    ->where('xoa.system_key', 'opening_balance_equity')))));
        }
        if ($this->movedCash) {
            // Only the entries with a line on a cash, bank or mobile-money account (the direct cash flow's entries).
            $q->whereExists(fn ($s) => $s->from('journal_lines as xm')->join('accounts as xma', 'xma.id', '=', 'xm.account_id')
                ->whereColumn('xm.company_id', 'l.company_id')->whereColumn('xm.journal_entry_id', 'l.journal_entry_id')
                ->where('xma.type', 'asset')->whereIn('xma.subtype', self::CASH));
        }

        return $q;
    }

    /** Whether anything but the accounts narrows the ledger (the balances then count only the lines that match). */
    public function narrows(): bool
    {
        return $this->contactId !== null || $this->tagId !== null || $this->source !== null || $this->dimensions !== [] || $this->leaveOut !== [] || $this->movedCash;
    }

    /** The entry of line `l`, as `xe`, for an EXISTS. */
    private static function entryOf(Builder $s): Builder
    {
        return $s->from('journal_entries as xe')->whereColumn('xe.company_id', 'l.company_id')->whereColumn('xe.id', 'l.journal_entry_id');
    }

    /** The company's accounts of a kind, as a sub-query of ids. Fixed conditions, picked by a key of ACCOUNT_TYPES. */
    private function accountsOfType(string $companyId, string $type): Builder
    {
        $a = DB::table('accounts as fa')->where('fa.company_id', $companyId)->select('fa.id');

        return match ($type) {
            'cost_of_sales' => $a->where('fa.type', 'expense')->where('fa.subtype', 'cogs'),
            'other_expenses' => $a->where('fa.type', 'expense')->where(fn ($w) => $w->whereNull('fa.subtype')->orWhere('fa.subtype', '<>', 'cogs')),
            'income_and_expenses' => $a->whereIn('fa.type', ['income', 'expense']),
            'asset', 'liability', 'equity', 'income', 'expense' => $a->where('fa.type', $type),
            default => throw new \InvalidArgumentException('account_type'),
        };
    }
}
