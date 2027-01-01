<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Banking\Models\PaymentMethod;
use App\Domain\Ledger\EntryReference;
use App\Domain\Ledger\JournalSources;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Sales\Models\Contact;
use App\Http\Controllers\PaymentReceivedController;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * One filter for the ledger reports (step 11): the general ledger, the journal report, the transaction list, the invoice
 * and bill lists, open invoices, unpaid bills, and payments received and made. Grown from the general ledger's own
 * filter, so an amount on any report still opens exactly the lines it is made of.
 *
 *   Number           the transaction's number, ours or theirs. Ours, as the No. column shows it: an invoice's, bill's,
 *                    credit's, cash sale's or expense's number, an order's (the deposits taken against it), a payment's
 *                    reference, a journal's number or reference, DEP- and a deposit's number, TRF- and a transfer's,
 *                    JE- and an entry's (EntryNumbers). Theirs, as someone else wrote it on the record: the supplier's
 *                    invoice number, a receipt's, the customer's order number, a cheque's number, a deposit slip's.
 *                    The whole number, in any case; the entries that reverse it come with it.
 *   Their reference  the supplier's or customer's own number on the document (a payment: on what it paid), anywhere in it.
 *   Account          one or several, each with its sub-accounts when asked; or a kind of account.
 *   Name             customers and suppliers, several, or "none": matched the way the Name column is worked out (the
 *                    line's own name, else its document's or payment's).
 *   Type             the kinds of entry (JournalSources), several.
 *   Words            the memo and the line descriptions, anywhere in them.
 *   Amount           from and to, in the company's currency, as the Amount column shows it.
 *   Also             currency, payment method (one of the company's, 173), location, class, project (each one, or
 *                    "none"), tag, entered by.
 *
 * What an amount's drill-down sets is kept as it was: the account by id or code or a list of codes, the line's own
 * customer or supplier (as the reports by customer or supplier count it), and what a statement leaves out or keeps.
 *
 * Every choice is a validated id loaded through the company, a key of a fixed list here, or a value bound as it is:
 * typed words are bound with their LIKE wildcards escaped. The SQL is the query builder over fixed column names and
 * aliases; the few fixed expressions (lower(), a sum, an amount at its rate) are written here, never taken from a
 * request (CLAUDE.md rule 1).
 */
final class ReportFilter
{
    /** What the statements leave out of their movements; the ledger leaves the same out when asked. */
    public const LEAVE_OUT = ['closing', 'revaluation', 'opening'];

    /** A kind of account: a type, or a section of the profit and loss. */
    public const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense', 'cost_of_sales', 'other_expenses', 'income_and_expenses'];

    /** Accounts in one list (a line of the cash flow statement, or the Filter's Account). */
    public const MAX_ACCOUNTS = 200;

    /** Customers and suppliers in one list (the Filter's Name). */
    public const MAX_NAMES = 200;

    /** "The lines with none" of a customer or supplier, location, class or project. */
    public const NONE = 'none';

    /**
     * The kinds a filter takes as `payment_method`, as an older link names a method. The Filter itself names one of the
     * company's methods, `payment_method_id` (173): its own ones too.
     */
    public const PAYMENT_METHODS = PaymentReceivedController::METHODS;

    private const CASH = ['cash', 'bank', 'mobile_money'];

    /** The Filter bar of a ledger report (general ledger, journal, transaction list): the request's own field names. */
    private const LEDGER = ['number', 'ref', 'account_ids', 'subs', 'account_type', 'names', 'source', 'words', 'amount_min', 'amount_max',
        'currency', 'payment_method', 'payment_method_id', 'location_id', 'class_id', 'project_id', 'tag_id', 'created_by'];

    /** The Filter bar of a list of invoices or bills. */
    private const DOCUMENTS = ['number', 'ref', 'account_ids', 'subs', 'names', 'words', 'amount_min', 'amount_max', 'currency',
        'location_id', 'class_id', 'project_id', 'tag_id', 'created_by'];

    /** The Filter bar of a list of payments (a payment carries no memo, location, class, project or tag). */
    private const PAYMENTS = ['number', 'ref', 'account_ids', 'subs', 'names', 'amount_min', 'amount_max', 'currency', 'payment_method',
        'payment_method_id', 'created_by'];

    /** What an amount's drill-down narrows the general ledger by, besides the Filter bar's own. */
    private const DRILL = ['account_id', 'account_code', 'account_codes', 'contact_id', 'leave_out', 'moved_cash'];

    /**
     * Step 12. The financial statements (trial balance, balance sheet, profit and loss, cash flow, changes in equity):
     * which accounts are shown (a kind, a range of codes) and which lines are counted (their type, location, class,
     * project). A statement is never cut down to one document: Find a number opens the general ledger on it.
     */
    private const STATEMENTS = ['account_type', 'account_from', 'account_to', 'source', 'location_id', 'class_id', 'project_id'];

    /** The ageing: whose open items (in the API, so the file is the list on the screen), their number, their reference, currency. */
    private const AGEING = ['number', 'ref', 'names', 'currency', 'location_id', 'class_id'];

    /** A customer's or supplier's statement, a bank register, the exchange gains: the lines by their number, type, words, amount. */
    private const REGISTER = ['number', 'source', 'words', 'amount_min', 'amount_max'];

    /** Sales and purchases analysis: whose, which item, whose sale; a document by its number. */
    private const SALES = ['number', 'names', 'item_id', 'salesperson_id', 'location_id', 'class_id'];

    private const PURCHASES = ['number', 'names', 'item_id', 'location_id', 'class_id'];

    /** The stock reports: one item, one warehouse. */
    private const STOCK = ['item_id', 'warehouse_id'];

    /** Profit by tag, by location, class or project: the accounts, the other dimensions, a tag. */
    private const ANALYSIS = ['account_ids', 'subs', 'location_id', 'class_id', 'project_id', 'tag_id'];

    /** The custom report's own kind of account (it had one before the Filter bar). */
    private const KIND = ['account_type'];

    /** Budget vs actuals: the accounts and a tag (its location, class or project is the budget's own choice). */
    private const BUDGET = ['account_ids', 'subs', 'tag_id'];

    /** The audit log and the changes report: words anywhere in a record of it. */
    private const WORDS = ['words'];

    /**
     * The filters each report takes, by the API's name of the report: the web's registry (lib/reportFilters.ts) offers
     * the same, and its test reads this list. A filter of another report is refused, never ignored.
     */
    public const TAKES = [
        'general-ledger' => [...self::LEDGER, ...self::DRILL],
        'journal' => self::LEDGER,
        'transactions' => self::LEDGER,
        'invoices' => self::DOCUMENTS,
        'open_invoices' => self::DOCUMENTS,
        'bills' => self::DOCUMENTS,
        'unpaid_bills' => self::DOCUMENTS,
        'payments_received' => self::PAYMENTS,
        'payments_made' => self::PAYMENTS,
        'trial-balance' => self::STATEMENTS,
        'balance-sheet' => self::STATEMENTS,
        'profit-and-loss' => self::STATEMENTS,
        'cash-flow' => self::STATEMENTS,
        'changes-in-equity' => self::STATEMENTS,
        'ar-ageing' => self::AGEING,
        'ap-ageing' => self::AGEING,
        'customer-statement' => self::REGISTER,
        'supplier-statement' => self::REGISTER,
        'bank-register' => self::REGISTER,
        'realized-gains' => self::REGISTER,
        'sales' => self::SALES,
        'purchases' => self::PURCHASES,
        'stock-movement' => self::STOCK,
        'stock-ageing' => self::STOCK,
        'inventory-valuation' => self::STOCK,
        'by-tag' => self::ANALYSIS,
        'profit-by-dimension' => self::ANALYSIS,
        'custom' => [...self::ANALYSIS, ...self::KIND],
        'budget-vs-actuals' => self::BUDGET,
        'audit-log' => self::WORDS,
        'changes' => self::WORDS,
    ];

    /**
     * The reports whose location, class and Name take an id only, never "none": the statements and the ageing filter
     * through the documents and their lines (DimensionFilter), the analysis by document; every document has its name.
     */
    public const NO_NONE = ['trial-balance', 'balance-sheet', 'profit-and-loss', 'cash-flow', 'changes-in-equity', 'ar-ageing', 'ap-ageing', 'sales', 'purchases'];

    /** Every field of any filter. */
    public const FIELDS = [...self::LEDGER, ...self::DRILL, 'account_from', 'account_to', 'item_id', 'warehouse_id', 'salesperson_id'];

    /**
     * @param  ?list<string>  $accountIds  the accounts asked for, null for every account
     * @param  list<string>  $sources  kinds of entry (JournalSources::filters())
     * @param  array<string, string>  $dimensions  location_id, class_id, project_id => an id, or 'none'
     * @param  list<string>  $leaveOut
     * @param  ?list<string>  $names  customers and suppliers by id, and NONE for "no name"
     */
    public function __construct(
        public ?array $accountIds = null,
        public ?string $accountType = null,
        public ?string $contactId = null,
        public ?string $tagId = null,
        public array $sources = [],
        public array $dimensions = [],
        public array $leaveOut = [],
        public bool $movedCash = false,
        public ?array $names = null,
        public ?string $number = null,
        public ?string $reference = null,
        public ?string $words = null,
        public ?string $amountMin = null,
        public ?string $amountMax = null,
        public ?string $currency = null,
        public ?string $paymentMethod = null,
        public ?string $createdBy = null,
        public ?string $accountFrom = null,
        public ?string $accountTo = null,
        public ?string $itemId = null,
        public ?string $warehouseId = null,
        public ?string $salespersonId = null,
        // 173: one of the company's methods by id; a built-in one's kind as well, which the rows from before 173 carry alone.
        public ?string $paymentMethodId = null,
        public ?string $paymentMethodBuiltInKind = null,
    ) {
    }

    /** The rules of the filter's fields, for the request that carries them. @return array<string, list<mixed>> */
    public static function rules(): array
    {
        $id = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
        $idOrNone = ['nullable', 'string', "regex:/^(none|{$id})$/"];
        $amount = ['nullable', 'string', 'regex:/^\d{1,15}(\.\d{1,2})?$/'];

        return [
            'number' => ['nullable', 'string', 'max:100'],
            'ref' => ['nullable', 'string', 'max:100'],
            'account_id' => ['nullable', 'uuid'],
            'account_code' => ['nullable', 'string', 'max:20', 'regex:/^[A-Za-z0-9._-]+$/'],
            // Several accounts by their codes, comma-separated: "1000,1010,1020"; or by their ids.
            'account_codes' => ['nullable', 'string', 'max:4000', 'regex:/^[A-Za-z0-9._-]+(,[A-Za-z0-9._-]+)*$/'],
            'account_ids' => ['nullable', 'string', 'max:8000', "regex:/^{$id}(,{$id})*$/"],
            'account_type' => ['nullable', Rule::in(self::ACCOUNT_TYPES)],
            // With the accounts' sub-accounts (a parent's total on the trial balance or balance sheet).
            'subs' => ['nullable', 'in:1'],
            // Customers and suppliers, comma-separated ids, and "none" for no name.
            'names' => ['nullable', 'string', 'max:8000', "regex:/^(none|{$id})(,(none|{$id}))*$/"],
            'contact_id' => $idOrNone,
            'tag_id' => ['nullable', 'uuid'],
            // The kinds of entry, comma-separated: every kind the ledger writes, and payments received, made and refunds apart.
            'source' => ['nullable', 'string', 'max:2000', 'regex:/^[a-z_]+(,[a-z_]+)*$/'],
            'words' => ['nullable', 'string', 'max:100'],
            'amount_min' => $amount,
            'amount_max' => $amount,
            'currency' => ['nullable', 'string', 'regex:/^[A-Z]{3}$/'],
            'payment_method' => ['nullable', Rule::in(self::PAYMENT_METHODS)],
            'payment_method_id' => ['nullable', 'uuid'],
            'location_id' => $idOrNone,
            'class_id' => $idOrNone,
            'project_id' => $idOrNone,
            'created_by' => ['nullable', 'uuid'],
            // What to leave out, comma-separated, each one of LEAVE_OUT: "closing,opening".
            'leave_out' => ['nullable', 'string', 'max:60', 'regex:/^[a-z]+(,[a-z]+)*$/'],
            'moved_cash' => ['nullable', 'in:1'],
            // Step 12: a range of account codes (either end may be left open), one item, warehouse or salesperson.
            'account_from' => ['nullable', 'string', 'max:20', 'regex:/^[A-Za-z0-9._-]+$/'],
            'account_to' => ['nullable', 'string', 'max:20', 'regex:/^[A-Za-z0-9._-]+$/'],
            'item_id' => ['nullable', 'uuid'],
            'warehouse_id' => ['nullable', 'uuid'],
            'salesperson_id' => ['nullable', 'uuid'],
        ];
    }

    /**
     * The rules of the filters a report takes. A report of NO_NONE takes a location, class, project or name by its id
     * only: "none" is refused there, as any other value that is not an id.
     *
     * @return array<string, list<mixed>>
     */
    public static function rulesFor(string $report): array
    {
        $rules = array_intersect_key(self::rules(), array_flip(self::TAKES[$report]));
        if (in_array($report, self::NO_NONE, true)) {
            $id = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
            foreach (['location_id', 'class_id', 'project_id'] as $column) {
                if (isset($rules[$column])) {
                    $rules[$column] = ['nullable', 'uuid'];
                }
            }
            if (isset($rules['names'])) {
                $rules['names'] = ['nullable', 'string', 'max:8000', "regex:/^{$id}(,{$id})*$/"];
            }
        }

        return $rules;
    }

    /**
     * Refuses a filter the report does not take ("an unknown field"), so a list is never shown as if filtered when it
     * is not. Only the filter's own fields are looked at; anything else in the request is the report's business.
     *
     * @param  array<string, mixed>  $given  the request's query
     */
    public static function refuseOthers(array $given, string $report): void
    {
        $takes = self::TAKES[$report];
        foreach (self::FIELDS as $field) {
            if (! in_array($field, $takes, true) && isset($given[$field]) && $given[$field] !== '') {
                throw ValidationException::withMessages([$field => ['This report is not filtered by that: choose a filter it offers.']]);
            }
        }
    }

    /**
     * The filter of a request, every id checked against the company (the models are company-scoped, and row-level
     * security holds under them): an id of another company is refused as "not of this company", never read.
     *
     * @param  array<string, mixed>  $q  the validated fields (rules())
     */
    public static function from(array $q, string $companyId, ReportService $reports): self
    {
        $given = array_filter([$q['account_id'] ?? null, $q['account_code'] ?? null, $q['account_codes'] ?? null, $q['account_ids'] ?? null],
            fn ($v) => $v !== null && $v !== '');
        if (count($given) > 1) {
            throw ValidationException::withMessages(['account_id' => ['Choose the account by its id, its code, or a list of ids or codes: one of them.']]);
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
        } elseif (! empty($q['account_ids'])) {
            $ids = array_values(array_unique(array_map('strtolower', explode(',', (string) $q['account_ids']))));
            if (count($ids) > self::MAX_ACCOUNTS) {
                throw ValidationException::withMessages(['account_ids' => ['More than ' . self::MAX_ACCOUNTS . ' accounts: choose fewer.']]);
            }
            $found = Account::query()->whereIn('id', $ids)->pluck('id')->map(fn ($id) => (string) $id)->all();
            if (count($found) !== count($ids)) {
                throw ValidationException::withMessages(['account_ids' => ['Choose accounts of this company.']]);
            }
            $accountIds = $found;
        }
        // Each account with its sub-accounts, each under its own heading.
        if ($accountIds !== null && ! empty($q['subs'])) {
            $accountIds = array_values(array_unique(array_merge(...array_map(fn (string $id) => $reports->withSubAccounts($companyId, $id), $accountIds))));
        }

        $contactId = null;
        if (! empty($q['contact_id'])) {
            $contactId = (string) $q['contact_id'];
            if ($contactId !== self::NONE && ! Contact::query()->whereKey($contactId)->exists()) {
                throw ValidationException::withMessages(['contact_id' => ['Choose a customer or supplier of this company.']]);
            }
        }

        $names = null;
        if (! empty($q['names'])) {
            $names = array_values(array_unique(array_map('strtolower', explode(',', (string) $q['names']))));
            if (count($names) > self::MAX_NAMES) {
                throw ValidationException::withMessages(['names' => ['More than ' . self::MAX_NAMES . ' names: choose fewer.']]);
            }
            $ids = array_values(array_diff($names, [self::NONE]));
            if ($ids !== [] && Contact::query()->whereIn('id', $ids)->count() !== count($ids)) {
                throw ValidationException::withMessages(['names' => ['Choose customers or suppliers of this company.']]);
            }
        }

        $tagId = null;
        if (! empty($q['tag_id'])) {
            if (! DB::table('tags')->where(['company_id' => $companyId, 'id' => $q['tag_id']])->exists()) {
                throw ValidationException::withMessages(['tag_id' => ['Choose a tag of this company.']]);
            }
            $tagId = (string) $q['tag_id'];
        }

        $sources = [];
        if (! empty($q['source'])) {
            $sources = array_values(array_unique(explode(',', (string) $q['source'])));
            if (array_diff($sources, JournalSources::filters()) !== []) {
                throw ValidationException::withMessages(['source' => ['Choose transaction types from the list.']]);
            }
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

        $min = self::text($q['amount_min'] ?? null);
        $max = self::text($q['amount_max'] ?? null);
        if ($min !== null && $max !== null && bccomp($min, $max, 2) > 0) {
            throw ValidationException::withMessages(['amount_max' => ['The amount "to" is below the amount "from": swap them.']]);
        }

        $createdBy = null;
        if (! empty($q['created_by'])) {
            // Someone who works or worked in this company (memberships are the company's own rows).
            if (! DB::table('memberships')->where(['company_id' => $companyId, 'user_id' => $q['created_by']])->exists()) {
                throw ValidationException::withMessages(['created_by' => ['Choose a person of this company.']]);
            }
            $createdBy = (string) $q['created_by'];
        }

        // A range of account codes, as the chart sorts them: "from" after "to" is the two typed the wrong way round.
        $accountFrom = self::text($q['account_from'] ?? null);
        $accountTo = self::text($q['account_to'] ?? null);
        if ($accountFrom !== null && $accountTo !== null && strcmp($accountFrom, $accountTo) > 0) {
            throw ValidationException::withMessages(['account_to' => ['The last account code comes before the first: swap them.']]);
        }

        $itemId = null;
        if (! empty($q['item_id'])) {
            if (! \App\Domain\Inventory\Models\Item::query()->whereKey($q['item_id'])->exists()) {
                throw ValidationException::withMessages(['item_id' => ['Choose an item of this company.']]);
            }
            $itemId = strtolower((string) $q['item_id']);
        }
        $warehouseId = null;
        if (! empty($q['warehouse_id'])) {
            if (! \App\Domain\Inventory\Models\Warehouse::query()->whereKey($q['warehouse_id'])->exists()) {
                throw ValidationException::withMessages(['warehouse_id' => ['Choose a warehouse of this company.']]);
            }
            $warehouseId = strtolower((string) $q['warehouse_id']);
        }
        $salespersonId = null;
        if (! empty($q['salesperson_id'])) {
            // A salesperson is someone who works or worked in this company.
            if (! DB::table('memberships')->where(['company_id' => $companyId, 'user_id' => $q['salesperson_id']])->exists()) {
                throw ValidationException::withMessages(['salesperson_id' => ['Choose a person of this company.']]);
            }
            $salespersonId = strtolower((string) $q['salesperson_id']);
        }

        $methodId = null;
        $methodKind = null;
        if (! empty($q['payment_method_id'])) {
            // One of the company's methods, loaded through the company (CLAUDE.md rule 4), switched off or not: its rows stay.
            $method = PaymentMethod::query()->find($q['payment_method_id'])
                ?? throw ValidationException::withMessages(['payment_method_id' => ['Choose one of this company\'s payment methods.']]);
            $methodId = strtolower((string) $method->getKey());
            $methodKind = $method->built_in ? $method->works_like : null;
        }

        return new self($accountIds, $q['account_type'] ?? null, $contactId, $tagId, $sources, $dimensions, $leaveOut, ! empty($q['moved_cash']),
            $names, self::text($q['number'] ?? null), self::text($q['ref'] ?? null), self::text($q['words'] ?? null), $min, $max,
            $q['currency'] ?? null, $q['payment_method'] ?? null, $createdBy, $accountFrom, $accountTo, $itemId, $warehouseId, $salespersonId,
            $methodId, $methodKind);
    }

    /**
     * The filter of a report's request: a filter the report does not take refused, its rules applied, its ids loaded
     * through the company. The request's other fields are the report's own business.
     */
    public static function of(\Illuminate\Http\Request $request, string $report, string $companyId): self
    {
        self::refuseOthers($request->query(), $report);
        $q = $request->validate(self::rulesFor($report));

        return self::from($q, $companyId, app(ReportService::class));
    }

    /** A typed value, trimmed; null when nothing is left. */
    private static function text(mixed $v): ?string
    {
        $t = trim((string) ($v ?? ''));

        return $t === '' ? null : $t;
    }

    /** A LIKE pattern for typed words: anywhere in the text, and a typed % _ or \ taken as itself (the default escape). */
    public static function contains(string $typed): string
    {
        return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $typed) . '%';
    }

    /** Whether anything but the accounts narrows the ledger (the balances then count only the lines that match). */
    public function narrows(): bool
    {
        return $this->contactId !== null || $this->tagId !== null || $this->sources !== [] || $this->dimensions !== [] || $this->leaveOut !== []
            || $this->movedCash || $this->names !== null || $this->number !== null || $this->reference !== null || $this->words !== null
            || $this->amountMin !== null || $this->amountMax !== null || $this->currency !== null || $this->narrowsByMethod() || $this->createdBy !== null
            || $this->itemId !== null || $this->warehouseId !== null || $this->salespersonId !== null;
    }

    /** Whether anything narrows at all, the accounts included. */
    public function any(): bool
    {
        return $this->narrowsAccounts() || $this->narrows();
    }

    /** Whether the accounts are narrowed: some of them, a kind, a range of codes. */
    public function narrowsAccounts(): bool
    {
        return $this->accountIds !== null || $this->accountType !== null || $this->accountFrom !== null || $this->accountTo !== null;
    }

    // Step 12: the financial statements, the registers and the lists of open items.

    /**
     * Whether a statement shows an account (a row of the trial balance, balance sheet, profit and loss, cash flow or
     * changes in equity): one of the accounts asked for, of the kind asked for, within the range of codes. The account
     * is a row of its own query: `type`, `subtype` and `code`, and `id` or `account_id`.
     */
    public function accountMatches(object $a): bool
    {
        $id = (string) ($a->account_id ?? $a->id ?? '');
        if ($this->accountIds !== null && ! in_array(strtolower($id), array_map('strtolower', $this->accountIds), true)) {
            return false;
        }
        if ($this->accountType !== null && ! self::ofType((string) $a->type, $a->subtype ?? null, $this->accountType)) {
            return false;
        }
        $code = (string) ($a->code ?? '');
        if ($this->accountFrom !== null && strcmp($code, $this->accountFrom) < 0) {
            return false;
        }

        return $this->accountTo === null || strcmp($code, $this->accountTo) <= 0;
    }

    /** Whether an account of a type and subtype is of a kind (ACCOUNT_TYPES), as accountsOfType picks them. */
    private static function ofType(string $type, ?string $subtype, string $kind): bool
    {
        return match ($kind) {
            'cost_of_sales' => $type === 'expense' && $subtype === 'cogs',
            'other_expenses' => $type === 'expense' && $subtype !== 'cogs',
            'income_and_expenses' => in_array($type, ['income', 'expense'], true),
            default => $type === $kind,
        };
    }

    /**
     * What a statement's lines are narrowed by, as DimensionFilter takes it: a location, a class, a project (ids), and
     * the kinds of entry. Statements take ids only (NO_NONE).
     *
     * @return array{class_id?: string, location_id?: string, project_id?: string, sources?: list<string>}
     */
    public function statementDims(): array
    {
        $out = [];
        foreach (['class_id', 'location_id', 'project_id'] as $column) {
            if (isset($this->dimensions[$column]) && $this->dimensions[$column] !== self::NONE) {
                $out[$column] = $this->dimensions[$column];
            }
        }

        return $this->sources === [] ? $out : [...$out, 'sources' => $this->sources];
    }

    /** Whether a statement counts only some of its lines (the "may not balance" note): a type, location, class or project. */
    public function narrowsLines(): bool
    {
        return $this->statementDims() !== [];
    }

    /**
     * The ids of the lines of a register (a statement, a bank account, the exchange gains) that match the filter's
     * number, type and words, as a sub-query over the lines the register reads, under the alias `l`: the register keeps
     * every line for its running balance and shows only these. Null when nothing narrows them that way.
     */
    public function lineIds(Builder $lines, string $companyId): ?Builder
    {
        if ($this->number === null && $this->sources === [] && $this->words === null) {
            return null;
        }
        $only = new self(sources: $this->sources, number: $this->number, words: $this->words);

        return $only->apply($lines->select('l.id'), $companyId);
    }

    /** Whether an amount (a line's debit or credit, a gain or a loss: its size) is within the Amount from and to. */
    public function amountMatches(string $amount): bool
    {
        $size = ltrim(trim($amount), '-');
        if ($this->amountMin !== null && bccomp($size, $this->amountMin, 2) < 0) {
            return false;
        }

        return $this->amountMax === null || bccomp($size, $this->amountMax, 2) <= 0;
    }

    /** Whether an amount narrows (the registers check it on each line as shown). */
    public function narrowsAmount(): bool
    {
        return $this->amountMin !== null || $this->amountMax !== null;
    }

    /**
     * Whether an open item of the ageing (OpenItems) is in the filter: its customer or supplier, its number (ours or
     * theirs, whole, any case), their reference (anywhere in it), its currency.
     *
     * @param  array<string, mixed>  $item
     */
    public function itemMatches(array $item): bool
    {
        if ($this->names !== null && ! in_array(strtolower((string) ($item['contact_id'] ?? '')), $this->names, true)) {
            return false;
        }
        if ($this->number !== null && ! in_array(mb_strtolower($this->number),
            [mb_strtolower((string) ($item['number'] ?? '')), mb_strtolower((string) ($item['reference'] ?? ''))], true)) {
            return false;
        }
        if ($this->reference !== null && ! str_contains(mb_strtolower((string) ($item['reference'] ?? '')), mb_strtolower($this->reference))) {
            return false;
        }

        return $this->currency === null || ($item['currency'] ?? null) === $this->currency;
    }

    /** Whether the ageing is narrowed to some of a party's open items (its totals are then what those items owe). */
    public function narrowsItems(): bool
    {
        return $this->number !== null || $this->reference !== null || $this->currency !== null;
    }

    // The general ledger: lines.

    /**
     * Narrows a query over journal_lines under the alias `l` (and nothing else: each condition brings its own
     * sub-query, so the same filter serves the balance brought forward and the lines). A line matches on its own
     * fields (account, name, location, class, project, amount, description) and on its entry's (number, type, memo,
     * currency, method, tag, who entered it).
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
        // The line's own customer or supplier, as the reports by customer or supplier count it (a drill-down).
        if ($this->contactId !== null) {
            $this->contactId === self::NONE ? $q->whereNull('l.contact_id') : $q->where('l.contact_id', $this->contactId);
        }
        // Name, as the Name column has it: the line's own, else its document's or payment's.
        if ($this->names !== null) {
            [$ids, $none] = $this->nameParts();
            $q->where(function (Builder $w) use ($ids, $none, $companyId) {
                if ($ids !== []) {
                    $w->whereIn('l.contact_id', $ids)
                        ->orWhere(fn (Builder $y) => $y->whereNull('l.contact_id')->whereIn('l.journal_entry_id', self::entriesNamed($companyId, $ids)));
                }
                if ($none) {
                    $w->orWhere(fn (Builder $y) => $y->whereNull('l.contact_id')->whereNotIn('l.journal_entry_id', self::entriesWithAName($companyId)));
                }
            });
        }
        // The line's amount: its debit or its credit (one of them is nil).
        if ($this->amountMin !== null) {
            $q->where(fn (Builder $w) => $w->where('l.debit', '>=', $this->amountMin)->orWhere('l.credit', '>=', $this->amountMin));
        }
        if ($this->amountMax !== null) {
            $q->where('l.debit', '<=', $this->amountMax)->where('l.credit', '<=', $this->amountMax);
        }
        if ($this->words !== null) {
            $like = self::contains($this->words);
            $q->where(fn (Builder $w) => $w->where('l.description', 'ilike', $like)
                ->orWhereExists(fn (Builder $s) => self::entryOf($s)->where('xe.memo', 'ilike', $like)));
        }
        if ($this->tagId !== null) {
            $q->whereIn('l.journal_entry_id', $this->taggedEntries($companyId));
        }
        if ($this->entryNarrows()) {
            $q->whereExists(fn (Builder $s) => $this->entryConditions(self::entryOf($s), $companyId, 'xe'));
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

    // The transaction list: whole entries (the journal report filters its lines, as the general ledger does).

    /**
     * The company's journal entries the filter matches as whole entries, as a query of their ids: an entry with a line
     * on the account, of the name, at the location; its own number, type, memo, currency, method, tag and who entered
     * it; its amount the sum of its debits (the transaction list's Amount). The list shows each as one row.
     */
    public function entryIds(string $companyId): Builder
    {
        $q = DB::table('journal_entries as je')->where('je.company_id', $companyId)->select('je.id');
        $lines = fn (Builder $s) => $s->from('journal_lines as el')->whereColumn('el.company_id', 'je.company_id')->whereColumn('el.journal_entry_id', 'je.id');
        if ($this->accountIds !== null) {
            $q->whereExists(fn (Builder $s) => $lines($s)->whereIn('el.account_id', $this->accountIds));
        }
        if ($this->accountType !== null) {
            $q->whereExists(fn (Builder $s) => $lines($s)->whereIn('el.account_id', $this->accountsOfType($companyId, $this->accountType)));
        }
        foreach (Dimension::COLUMNS as $column) {   // fixed column names; the ids are bound
            if (isset($this->dimensions[$column])) {
                $value = $this->dimensions[$column];
                $value === self::NONE
                    ? $q->whereNotExists(fn (Builder $s) => $lines($s)->whereNotNull("el.{$column}"))
                    : $q->whereExists(fn (Builder $s) => $lines($s)->where("el.{$column}", $value));
            }
        }
        if ($this->contactId !== null) {
            $contact = $this->contactId;
            $contact === self::NONE
                ? $q->whereNotExists(fn (Builder $s) => $lines($s)->whereNotNull('el.contact_id'))
                : $q->whereExists(fn (Builder $s) => $lines($s)->where('el.contact_id', $contact));
        }
        // Name, as the transaction list's Name column has it: the document's, else the payment's, else a line's.
        if ($this->names !== null) {
            [$ids, $none] = $this->nameParts();
            $q->where(function (Builder $w) use ($ids, $none, $companyId, $lines) {
                if ($ids !== []) {
                    $w->whereIn('je.id', self::entriesNamed($companyId, $ids))
                        ->orWhere(fn (Builder $y) => $y->whereNotIn('je.id', self::entriesWithAName($companyId))
                            ->whereExists(fn (Builder $s) => $lines($s)->whereIn('el.contact_id', $ids)));
                }
                if ($none) {
                    $w->orWhere(fn (Builder $y) => $y->whereNotIn('je.id', self::entriesWithAName($companyId))
                        ->whereNotExists(fn (Builder $s) => $lines($s)->whereNotNull('el.contact_id')));
                }
            });
        }
        // The entry's amount: its debits added up (a fixed expression; the values are bound).
        if ($this->amountMin !== null || $this->amountMax !== null) {
            $q->whereExists(fn (Builder $s) => $lines($s)->selectRaw('1')
                ->when($this->amountMin !== null, fn (Builder $h) => $h->havingRaw('sum(el.debit) >= ?::numeric', [$this->amountMin]))
                ->when($this->amountMax !== null, fn (Builder $h) => $h->havingRaw('sum(el.debit) <= ?::numeric', [$this->amountMax])));
        }
        if ($this->words !== null) {
            // The memo (the entry's, else its document's notes) and the lines' descriptions.
            $like = self::contains($this->words);
            $q->where(fn (Builder $w) => $w->where('je.memo', 'ilike', $like)
                ->orWhereExists(fn (Builder $s) => $lines($s)->where('el.description', 'ilike', $like))
                ->orWhere(fn (Builder $d) => $d->whereIn('je.source_type', EntryReference::DOCUMENT_TYPES)
                    ->whereIn('je.source_id', DB::table('documents as wd')->where('wd.company_id', $companyId)->where('wd.notes', 'ilike', $like)->select('wd.id'))));
        }
        if ($this->tagId !== null) {
            $q->whereIn('je.id', $this->taggedEntries($companyId));
        }

        return $this->entryConditions($q, $companyId, 'je');
    }

    /**
     * The conditions on the entry itself, on journal_entries under $alias ('xe' inside a line's EXISTS, 'je' for whole
     * entries; fixed, never from a request).
     */
    private function entryConditions(Builder $q, string $companyId, string $alias): Builder
    {
        if (! in_array($alias, ['xe', 'je'], true)) {
            throw new \InvalidArgumentException('alias');
        }
        if ($this->number !== null) {
            $q->whereIn("{$alias}.id", $this->entriesNumbered($companyId));
        }
        if ($this->reference !== null) {
            $q->whereIn("{$alias}.id", $this->entriesReferenced($companyId));
        }
        if ($this->sources !== []) {
            $q->where(function (Builder $w) use ($alias) {
                foreach ($this->sources as $source) {
                    $w->orWhere(fn (Builder $x) => JournalSources::narrow($x, $source, $alias));
                }
            });
        }
        if ($this->currency !== null) {
            $q->where("{$alias}.currency", $this->currency);
        }
        if ($this->narrowsByMethod()) {
            // A payment's method, or an expense's or cash sale's (paid at once).
            $payments = $this->byMethod(DB::table('payments as mp')->where('mp.company_id', $companyId), 'mp.payment_method_id', 'mp.method');
            $paidAtOnce = $this->byMethod(DB::table('documents as md')->where('md.company_id', $companyId), 'md.payment_method_id', 'md.payment_method');
            $q->where(fn (Builder $w) => $w->whereIn("{$alias}.id", $payments->select('mp.journal_entry_id'))
                ->orWhere(fn (Builder $d) => $d->whereIn("{$alias}.source_type", ['expense', 'sales_receipt'])
                    ->whereIn("{$alias}.source_id", $paidAtOnce->select('md.id'))));
        }
        if ($this->createdBy !== null) {
            // As the Created by column: who made the document, else who posted the entry.
            $by = $this->createdBy;
            $q->where(fn (Builder $w) => $w->where(fn (Builder $d) => $d->whereIn("{$alias}.source_type", EntryReference::DOCUMENT_TYPES)
                    ->whereIn("{$alias}.source_id", DB::table('documents as bd')->where(['bd.company_id' => $companyId, 'bd.created_by' => $by])->select('bd.id')))
                ->orWhere(fn (Builder $p) => $p->where("{$alias}.posted_by", $by)
                    ->whereNotExists(fn (Builder $s) => $s->from('documents as bn')->whereColumn('bn.company_id', "{$alias}.company_id")->whereColumn('bn.id', "{$alias}.source_id")
                        ->whereIn("{$alias}.source_type", EntryReference::DOCUMENT_TYPES)->whereNotNull('bn.created_by'))));
        }

        return $q;
    }

    /** Whether a payment method narrows: a kind (an older link) or one of the company's methods. */
    private function narrowsByMethod(): bool
    {
        return $this->paymentMethod !== null || $this->paymentMethodId !== null;
    }

    /**
     * A query narrowed to the method asked for, on its table's method and kind columns (fixed names; the values are
     * bound): a kind by the kind; one of the company's methods by the method, and a built-in one also by the rows of its
     * kind from before 173, which name no method (as the transaction report names them).
     */
    private function byMethod(Builder $q, string $methodColumn, string $kindColumn): Builder
    {
        if ($this->paymentMethod !== null) {
            $q->where($kindColumn, $this->paymentMethod);
        }
        if ($this->paymentMethodId !== null) {
            $id = $this->paymentMethodId;
            $kind = $this->paymentMethodBuiltInKind;
            $q->where(fn (Builder $w) => $w->where($methodColumn, $id)
                ->when($kind !== null, fn (Builder $w) => $w->orWhere(fn (Builder $old) => $old->whereNull($methodColumn)->where($kindColumn, $kind))));
        }

        return $q;
    }

    /** Whether a condition on the entry itself narrows (entryConditions). */
    private function entryNarrows(): bool
    {
        return $this->number !== null || $this->reference !== null || $this->sources !== [] || $this->currency !== null
            || $this->narrowsByMethod() || $this->createdBy !== null;
    }

    // The invoice and bill lists: documents.

    /** The company's documents (invoices, bills and their credits) the filter matches, as a query of their ids. */
    public function documentIds(string $companyId): Builder
    {
        $q = DB::table('documents as fd')->where('fd.company_id', $companyId)->select('fd.id');
        $lines = fn (Builder $s) => $s->from('document_lines as fl')->whereColumn('fl.company_id', 'fd.company_id')->whereColumn('fl.document_id', 'fd.id');
        if ($this->number !== null) {
            self::documentNumbered($q, 'fd', $this->number);
        }
        if ($this->reference !== null) {
            $q->where('fd.reference', 'ilike', self::contains($this->reference));
        }
        if ($this->accountIds !== null) {
            $q->whereExists(fn (Builder $s) => $lines($s)->whereIn('fl.account_id', $this->accountIds));
        }
        if ($this->accountType !== null) {
            $q->whereExists(fn (Builder $s) => $lines($s)->whereIn('fl.account_id', $this->accountsOfType($companyId, $this->accountType)));
        }
        if ($this->names !== null) {
            // Every document has its customer or supplier: "no name" alone finds none.
            [$ids, $none] = $this->nameParts();
            $q->where(function (Builder $w) use ($ids, $none) {
                if ($ids !== []) {
                    $w->whereIn('fd.contact_id', $ids);
                }
                if ($none) {
                    $w->orWhereNull('fd.contact_id');
                }
            });
        }
        if ($this->words !== null) {
            $like = self::contains($this->words);
            $q->where(fn (Builder $w) => $w->where('fd.notes', 'ilike', $like)->orWhereExists(fn (Builder $s) => $lines($s)->where('fl.description', 'ilike', $like)));
        }
        // The Amount column: the total in the company's currency (a fixed expression; the value is bound).
        if ($this->amountMin !== null) {
            $q->whereRaw('round(fd.total * fd.fx_rate, 2) >= ?::numeric', [$this->amountMin]);
        }
        if ($this->amountMax !== null) {
            $q->whereRaw('round(fd.total * fd.fx_rate, 2) <= ?::numeric', [$this->amountMax]);
        }
        if ($this->currency !== null) {
            $q->where('fd.currency', $this->currency);
        }
        $this->byMethod($q, 'fd.payment_method_id', 'fd.payment_method');
        foreach (Dimension::COLUMNS as $column) {   // fixed column names; the ids are bound
            if (! isset($this->dimensions[$column])) {
                continue;
            }
            $value = $this->dimensions[$column];
            // A document has a location and a class of its own and on its lines; a project only on its lines.
            $own = $column !== 'project_id';
            if ($value === self::NONE) {
                $q->when($own, fn (Builder $d) => $d->whereNull("fd.{$column}"))->whereNotExists(fn (Builder $s) => $lines($s)->whereNotNull("fl.{$column}"));
            } else {
                $q->where(fn (Builder $w) => $w->when($own, fn (Builder $d) => $d->where("fd.{$column}", $value))
                    ->orWhereExists(fn (Builder $s) => $lines($s)->where("fl.{$column}", $value)));
            }
        }
        if ($this->tagId !== null) {
            $tagId = $this->tagId;
            $tagged = fn (string $column) => DB::table('transaction_tags as tt')->where(['tt.company_id' => $companyId, 'tt.tag_id' => $tagId])->whereNotNull("tt.{$column}")->select("tt.{$column}");
            $q->where(fn (Builder $w) => $w->whereIn('fd.id', $tagged('document_id'))->orWhereIn('fd.journal_entry_id', $tagged('journal_entry_id')));
        }
        if ($this->createdBy !== null) {
            $q->where('fd.created_by', $this->createdBy);
        }
        if ($this->sources !== []) {
            // The kinds of entry: the documents whose entry is of one of them.
            $q->whereIn('fd.journal_entry_id', (new self(sources: $this->sources))->entryIds($companyId));
        }

        return $q;
    }

    // The payments lists.

    /** The company's payments (and refunds) the filter matches, as a query of their ids. */
    public function paymentIds(string $companyId): Builder
    {
        $q = DB::table('payments as fp')->where('fp.company_id', $companyId)->select('fp.id');
        if ($this->number !== null) {
            // A payment's reference, or its cheque's number (174 and 178 index them).
            $n = mb_strtolower($this->number);
            $q->where(fn (Builder $w) => $w->whereRaw('lower(fp.reference) = ?', [$n])->orWhereRaw('lower(fp.cheque_number) = ?', [$n]));
        }
        if ($this->reference !== null) {
            // Their reference: on what the payment paid (Applied to (their nos.)).
            $q->whereIn('fp.id', DB::table('payment_allocations as fa')->where('fa.company_id', $companyId)
                ->whereIn('fa.document_id', DB::table('documents as fr')->where('fr.company_id', $companyId)->where('fr.reference', 'ilike', self::contains($this->reference))->select('fr.id'))
                ->select('fa.payment_id'));
        }
        // The Account column: the bank, cash or wallet account the money moved through.
        if ($this->accountIds !== null) {
            $q->whereIn('fp.account_id', $this->accountIds);
        }
        if ($this->accountType !== null) {
            $q->whereIn('fp.account_id', $this->accountsOfType($companyId, $this->accountType));
        }
        if ($this->names !== null) {
            [$ids, $none] = $this->nameParts();
            $q->where(function (Builder $w) use ($ids, $none) {
                if ($ids !== []) {
                    $w->whereIn('fp.contact_id', $ids);
                }
                if ($none) {
                    $w->orWhereNull('fp.contact_id');
                }
            });
        }
        // The Amount column: the amount in the company's currency (a fixed expression; the value is bound).
        if ($this->amountMin !== null) {
            $q->whereRaw('round(fp.amount * fp.fx_rate, 2) >= ?::numeric', [$this->amountMin]);
        }
        if ($this->amountMax !== null) {
            $q->whereRaw('round(fp.amount * fp.fx_rate, 2) <= ?::numeric', [$this->amountMax]);
        }
        if ($this->currency !== null) {
            $q->where('fp.currency', $this->currency);
        }
        $this->byMethod($q, 'fp.payment_method_id', 'fp.method');
        if ($this->createdBy !== null) {
            // Who posted the payment's entry (the list's Created by).
            $q->whereIn('fp.journal_entry_id', DB::table('journal_entries as fe')->where(['fe.company_id' => $companyId, 'fe.posted_by' => $this->createdBy])->select('fe.id'));
        }
        // A payment carries no memo, location, class, project or tag: a list narrowed by one is empty.
        if ($this->words !== null || $this->dimensions !== [] || $this->tagId !== null) {
            $q->whereNull('fp.id');
        }
        if ($this->sources !== []) {
            $q->whereIn('fp.journal_entry_id', (new self(sources: $this->sources))->entryIds($companyId));
        }

        return $q;
    }

    // Shared pieces.

    /** @return array{0: list<string>, 1: bool} the names' ids, and whether "no name" is asked for */
    private function nameParts(): array
    {
        return [array_values(array_diff($this->names ?? [], [self::NONE])), in_array(self::NONE, $this->names ?? [], true)];
    }

    /** The entry of line `l`, as `xe`, for an EXISTS. */
    private static function entryOf(Builder $s): Builder
    {
        return $s->from('journal_entries as xe')->whereColumn('xe.company_id', 'l.company_id')->whereColumn('xe.id', 'l.journal_entry_id');
    }

    /**
     * The entries a list of documents made (the entry's source), or whose entry they hold (an opening invoice).
     *
     * @param  \Closure(string): Builder  $documents  the documents, selecting the column named ('id' or 'journal_entry_id')
     */
    private static function entriesOfDocuments(string $companyId, \Closure $documents): Builder
    {
        return DB::table('journal_entries as de')->where('de.company_id', $companyId)
            ->where(fn (Builder $w) => $w->where(fn (Builder $s) => $s->whereIn('de.source_type', EntryReference::DOCUMENT_TYPES)->whereIn('de.source_id', $documents('id')))
                ->orWhereIn('de.id', $documents('journal_entry_id')))
            ->select('de.id');
    }

    /**
     * The entries of a query, and the entries that reverse them (a void, a Reverse), so a number shows its whole story.
     *
     * @param  \Closure(): Builder  $entries  entry ids
     */
    private static function withReversals(string $companyId, \Closure $entries): Builder
    {
        return DB::table('journal_entries as re')->where('re.company_id', $companyId)
            ->where(fn (Builder $w) => $w->whereIn('re.id', $entries())->orWhere(fn (Builder $r) => $r->where('re.source_type', 'reversal')->whereIn('re.source_id', $entries())))
            ->select('re.id');
    }

    /**
     * Number, on a document under $alias (fixed, never from a request): our number or their number on it, each as a whole
     * and in any case. Fixed expressions with the value bound, as the indexes of 108 and 178 are written.
     */
    public static function documentNumbered(Builder $q, string $alias, string $number): Builder
    {
        if (! in_array($alias, ['fd', 'nd', 'd'], true)) {
            throw new \InvalidArgumentException('alias');
        }
        $n = mb_strtolower($number);

        return $q->where(fn (Builder $w) => $w->whereRaw("lower({$alias}.number) = ?", [$n])->orWhereRaw("lower({$alias}.reference) = ?", [$n]));
    }

    /** The entries with the number asked for (Number), and the entries that reverse them. */
    private function entriesNumbered(string $companyId): Builder
    {
        $n = mb_strtolower($this->number ?? '');
        $documents = fn (string $column) => self::documentNumbered(DB::table('documents as nd')->where('nd.company_id', $companyId), 'nd', $n)->select("nd.{$column}");
        $own = fn () => DB::table('journal_entries as ne')->where('ne.company_id', $companyId)
            ->where(function (Builder $w) use ($companyId, $n, $documents) {
                // An invoice's, bill's, credit's, cash sale's or expense's number: ours, or theirs on it.
                $w->whereIn('ne.id', self::entriesOfDocuments($companyId, $documents))
                    // A payment's reference, or its cheque's number.
                    ->orWhereIn('ne.id', DB::table('payments as np')->where('np.company_id', $companyId)
                        ->where(fn (Builder $p) => $p->whereRaw('lower(np.reference) = ?', [$n])->orWhereRaw('lower(np.cheque_number) = ?', [$n]))->select('np.journal_entry_id'))
                    // A deposit's slip number.
                    ->orWhereIn('ne.id', DB::table('bank_deposits as ns')->where('ns.company_id', $companyId)->whereRaw('lower(ns.slip_number) = ?', [$n])->select('ns.journal_entry_id'))
                    // A deposit taken against a sales order (161), by the order's number.
                    ->orWhereIn('ne.id', DB::table('payments as op')->where('op.company_id', $companyId)->whereIn('op.deposit_document_id', $documents('id'))->select('op.journal_entry_id'))
                    // A journal's number or reference.
                    ->orWhereRaw('lower(ne.reference) = ?', [$n]);
                // JE-, DEP- and TRF- and a number, as the screens show an entry, a deposit and a transfer.
                if (preg_match('/^je-(\d{1,9})$/', $n, $m) === 1) {
                    $w->orWhere('ne.number', (int) $m[1]);
                }
                if (preg_match('/^dep-(\d{1,9})$/', $n, $m) === 1) {
                    $w->orWhereIn('ne.id', DB::table('bank_deposits as nb')->where(['nb.company_id' => $companyId, 'nb.number' => (int) $m[1]])->select('nb.journal_entry_id'));
                }
                if (preg_match('/^trf-(\d{1,9})$/', $n, $m) === 1) {
                    $transfer = (int) $m[1];
                    $w->orWhere(fn (Builder $t) => $t->where('ne.source_type', 'transfer')
                        ->whereIn('ne.source_id', DB::table('transfers as nt')->where(['nt.company_id' => $companyId, 'nt.number' => $transfer])->select('nt.id')));
                }
            })->select('ne.id');

        return self::withReversals($companyId, $own);
    }

    /** The entries whose document carries their reference (a payment: on what it paid), and the entries that reverse them. */
    private function entriesReferenced(string $companyId): Builder
    {
        $like = self::contains($this->reference ?? '');
        $documents = fn (string $column) => DB::table('documents as rd')->where('rd.company_id', $companyId)->where('rd.reference', 'ilike', $like)->select("rd.{$column}");
        $own = fn () => DB::table('journal_entries as ne')->where('ne.company_id', $companyId)
            ->where(fn (Builder $w) => $w->whereIn('ne.id', self::entriesOfDocuments($companyId, $documents))
                ->orWhereIn('ne.id', DB::table('payments as rp')->where('rp.company_id', $companyId)
                    ->whereIn('rp.id', DB::table('payment_allocations as ra')->where('ra.company_id', $companyId)->whereIn('ra.document_id', $documents('id'))->select('ra.payment_id'))
                    ->select('rp.journal_entry_id')))
            ->select('ne.id');

        return self::withReversals($companyId, $own);
    }

    /**
     * The entries whose document or payment names one of these customers or suppliers (the Name column, after a line's
     * own name): a document's entry by its source, as the ledger joins it; a payment's by its entry.
     *
     * @param  list<string>  $ids
     */
    private static function entriesNamed(string $companyId, array $ids): Builder
    {
        return DB::table('journal_entries as ce')->where('ce.company_id', $companyId)
            ->where(fn (Builder $w) => $w->where(fn (Builder $d) => $d->whereIn('ce.source_type', EntryReference::DOCUMENT_TYPES)
                    ->whereIn('ce.source_id', DB::table('documents as cd')->where('cd.company_id', $companyId)->whereIn('cd.contact_id', $ids)->select('cd.id')))
                ->orWhereIn('ce.id', DB::table('payments as cp')->where('cp.company_id', $companyId)->whereIn('cp.contact_id', $ids)->select('cp.journal_entry_id')))
            ->select('ce.id');
    }

    /** The entries whose document or payment has a customer or supplier at all. */
    private static function entriesWithAName(string $companyId): Builder
    {
        return DB::table('journal_entries as ae')->where('ae.company_id', $companyId)
            ->where(fn (Builder $w) => $w->where(fn (Builder $d) => $d->whereIn('ae.source_type', EntryReference::DOCUMENT_TYPES)
                    ->whereIn('ae.source_id', DB::table('documents as ad')->where('ad.company_id', $companyId)->whereNotNull('ad.contact_id')->select('ad.id')))
                ->orWhereIn('ae.id', DB::table('payments as ap')->where('ap.company_id', $companyId)->whereNotNull('ap.contact_id')->select('ap.journal_entry_id')))
            ->select('ae.id');
    }

    /**
     * As the profit by tag counts: the entries the tag is on (a tagged document's own, a tagged entry), and the entries
     * that reverse them.
     */
    private function taggedEntries(string $companyId): Builder
    {
        $tagId = (string) $this->tagId;
        $tagged = fn (string $column) => DB::table('transaction_tags')->where(['company_id' => $companyId, 'tag_id' => $tagId])->whereNotNull($column)->select($column);
        $entries = fn () => DB::table('journal_entries as te')->where('te.company_id', $companyId)
            ->where(fn ($w) => $w->whereIn('te.source_id', $tagged('document_id'))->orWhereIn('te.id', $tagged('journal_entry_id')))->select('te.id');

        return self::withReversals($companyId, $entries);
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
