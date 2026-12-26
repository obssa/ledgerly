<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Website;
use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\CloseChecklist;
use App\Domain\Ledger\Currency;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\CountryPack;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Support\FiscalCalendar;
use DateTimeImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 1, company profile and fiscal settings: the company being worked in, read by every member and changed by
 * an owner or admin; and the period lock date, moved forward by an accountant and back only by an owner or admin.
 *
 * The foundation of the books (base currency, calendar, fiscal year start, conversion date) can change only while
 * nothing is posted; database/schema/011_company_settings.sql enforces the same for every caller.
 */
final class CompanySettingsController extends Controller
{
    public const LEGAL_FORMS = ['sole_proprietor', 'partnership', 'private_limited', 'share_company', 'cooperative',
        'non_profit', 'branch_of_foreign', 'public_body', 'other'];

    /** Fields fixed once one journal entry exists. The country never changes here: a new country is a new company. */
    public const FOUNDATION = ['base_currency', 'calendar', 'fiscal_year_start_month', 'conversion_date'];

    /** Approval limits a company can set: invoices, bills and manual journals above them need someone else to approve. */
    public const APPROVAL_LIMITS = ['invoice_above', 'bill_above', 'journal_above'];

    private const PROFILE = ['legal_name', 'trading_name', 'legal_form', 'industry', 'tin', 'vat_registered', 'vat_number', 'vat_registered_on',
        'phone', 'email', 'website', 'address_line1', 'address_line2', 'city', 'region', 'postal_code', 'timezone',
        'accounting_basis'];

    public function __construct(private readonly AuditLogger $audit)
    {
    }

    public function show(CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('company.view');

        return response()->json($this->present($current->get()));
    }

    /**
     * Archive this company: it stays in full, read-only (the API refuses every change and the ledger every posting),
     * and leaves the company switcher. Used by "Start fresh", which opens a new empty company first. Nothing is
     * deleted. Owner or admin only (company.manage, and the database's company guard), with the name typed to confirm.
     */
    public function archive(Request $request, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('company.manage');
        $data = $request->validate([
            'confirm' => ['required', 'string', 'max:200'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);
        $company = $current->get();
        if ($company->status === 'archived') {
            return response()->json(['message' => 'This company is already archived.', 'type' => 'CompanyArchived'], 422);
        }
        if (trim($data['confirm']) !== $company->legal_name) {
            return response()->json(['message' => "Type the company's name exactly as it is: {$company->legal_name}.",
                'errors' => ['confirm' => ['Does not match the company name']]], 422);
        }

        DB::transaction(function () use ($company, $data) {
            $before = $company->status;
            // The company state machine (006) runs setting_up -> live -> archived: a company still being set up goes
            // live first, in the same transaction, so every step is one the database allows.
            if ($before === 'setting_up') {
                DB::table('companies')->where('id', $company->getKey())->update(['status' => 'live', 'updated_at' => now()]);
            }
            DB::table('companies')->where('id', $company->getKey())->update(['status' => 'archived', 'updated_at' => now()]);
            $this->audit->record($company->getKey(), 'company_archived', 'company', $company->getKey(),
                ['status' => $before], ['status' => 'archived'], $data['reason'] ?? 'Archived', (string) request()->user()?->getKey());
        });

        return response()->json(['id' => $company->getKey(), 'status' => 'archived']);
    }

    public function update(Request $request, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('company.manage');

        $company = Company::query()->lockForUpdate()->findOrFail($current->id());
        $pack = CountryPack::load($company->country_code);

        $data = $request->validate([
            // The version the client read (from GET company); a save is refused (409) if someone else saved in between.
            'version' => ['required', 'string'],
            'legal_name' => ['sometimes', 'required', 'string', 'max:200'],
            'trading_name' => ['sometimes', 'nullable', 'string', 'max:200'],
            'legal_form' => ['sometimes', 'nullable', Rule::in(self::LEGAL_FORMS)],
            'industry' => ['sometimes', 'nullable', Rule::in(array_keys(CountryPack::industries()))],
            'tin' => ['sometimes', 'required', 'string', 'max:30'],   // printed on every invoice: kept once given
            'vat_registered' => ['sometimes', 'boolean'],
            'vat_registered_on' => ['sometimes', 'nullable', 'date_format:Y-m-d'],   // 120: empty, from the start of the books
            'vat_number' => ['sometimes', 'nullable', 'string', 'max:30'],
            'phone' => ['sometimes', 'required', 'string', 'max:30', 'regex:/^\\+?[0-9 ()-]{6,30}$/'],
            'email' => ['sometimes', 'nullable', 'email', 'max:190'],
            'website' => Website::rules(), // optional; "example.com" is fine
            'address_line1' => ['sometimes', 'nullable', 'string', 'max:200'],
            'address_line2' => ['sometimes', 'nullable', 'string', 'max:200'],
            'city' => ['sometimes', 'nullable', 'string', 'max:100'],
            'region' => ['sometimes', 'nullable', 'string', 'max:100'],
            'postal_code' => ['sometimes', 'nullable', 'string', 'max:20'],
            'timezone' => ['sometimes', 'required', 'timezone'],
            'accounting_basis' => ['sometimes', 'required', Rule::in(['accrual', 'cash'])],
            'base_currency' => ['sometimes', 'required', Rule::in(Currency::all())],
            'calendar' => ['sometimes', 'required', Rule::in(array_values(array_unique(['gregorian', ...$pack->calendars])))],
            'fiscal_year_start_month' => ['sometimes', 'required', 'integer', 'between:1,12'],
            'conversion_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            // The one optional approval step: above these amounts (base currency), someone other than the creator approves.
            'approval' => ['sometimes', 'array:' . implode(',', self::APPROVAL_LIMITS)],
            'approval.*' => ['nullable', 'decimal:0,2', 'gt:0'],
            // 163: expense claims pay mileage and daily allowance at these rates (the company's currency), each to its account.
            'claims' => ['sometimes', 'array:mileage,per_diem'],
            'claims.*' => ['array:rate,account_id'],
            'claims.*.rate' => ['nullable', 'decimal:0,2', 'gt:0', 'max:1000000'],
            'claims.*.account_id' => ['nullable', 'uuid'],
            // Payment reminders (048): an email to the customer so many days after an invoice falls due, while owed.
            'reminders' => ['sometimes', 'array:enabled,days'],
            'reminders.enabled' => ['required_with:reminders', 'boolean'],
            'reminders.days' => ['required_with:reminders', 'array', 'min:1', 'max:3'],
            'reminders.days.*' => ['integer', 'between:1,365', 'distinct'],
            // Interest on late payment (079): an annual rate and the income account it goes to; none charges nothing.
            'late_interest' => ['sometimes', 'array:rate,account_id'],
            'late_interest.rate' => ['nullable', 'decimal:0,4', 'gt:0', 'max:100'],
            'late_interest.account_id' => ['nullable', 'uuid', 'required_with:late_interest.rate'],
            // Reminders of tax returns due (054): on unless turned off.
            'tax_reminders' => ['sometimes', 'boolean'],
            'issue_reports' => ['sometimes', 'boolean'],   // 127: the Report an issue button for everyone in the company
            // The assistant (Help on every page) for everyone in the company: on unless switched off.
            'assistant' => ['sometimes', 'array:enabled,getting_started,skipped,checks_off,questions'],
            'assistant.enabled' => ['boolean'],
            // Getting started on the Overview: shown or hidden, and the steps this company has nothing to do for.
            'assistant.getting_started' => ['boolean'],
            'assistant.skipped' => ['array', 'max:'.count(\App\Domain\Assist\AssistantSetting::SKIPPABLE)],
            'assistant.skipped.*' => ['string', 'distinct', 'in:'.implode(',', \App\Domain\Assist\AssistantSetting::SKIPPABLE)],
            // Checks before saving switched off for everyone in the company.
            'assistant.checks_off' => ['array', 'max:'.count(\App\Domain\Assist\Checks\Checks::LABELS)],
            // 166: questions it could not answer kept 90 days for the guide; switched off, the company's are removed.
            'assistant.questions' => ['boolean'],
            'assistant.checks_off.*' => ['string', 'distinct', 'in:'.implode(',', array_keys(\App\Domain\Assist\Checks\Checks::LABELS))],
            // 153: sales orders delivered in parts on delivery notes that take the goods out of stock (071); off by default.
            'delivery_notes' => ['sometimes', 'boolean'],
            // 160: the roles that see an account's balance when choosing it (owners and admins always do).
            'balance_roles' => ['sometimes', 'array', 'max:' . count(\App\Domain\Ledger\BalanceAccess::ROLES)],
            'balance_roles.*' => ['string', 'distinct', Rule::in(\App\Domain\Ledger\BalanceAccess::ROLES)],
            // Who must use an authenticator app to work here (SECURITY.md S2): owners and admins, everyone, or nobody.
            'authenticator' => ['sometimes', 'required', Rule::in(\App\Domain\Identity\AuthenticatorPolicy::POLICIES)],
            // How dates are written everywhere (Date format); day first unless chosen otherwise.
            'date_format' => ['sometimes', 'required', Rule::in(\App\Support\DateFormat::FORMATS)],
            // 110: The default "Amounts are" for new sales and purchase documents.
            'amounts_are' => ['sometimes', 'required', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            // 146: official exchange rates offered on forms or not ("we type our own"), and which of the figures the
            // source publishes (buying, selling or weighted average, where it publishes more than one).
            'rates' => ['sometimes', 'array:source,figure'],
            'rates.source' => ['sometimes', 'required', Rule::in(['official', 'off'])],
            'rates.figure' => ['sometimes', 'required', Rule::in(\App\Domain\Rates\PublishedRates::figuresFor($company))],
            // 111: Customize, Sales and Purchase form content.
            ...\App\Domain\Sales\FormContent::rules(),
            // How invoices look on paper and as PDF files: an accent colour, how to pay, a footer line.
            'invoice_template' => ['sometimes', 'array:accent,payment_details,footer,terms_invoice,terms_quote,terms_sales_order,terms_purchase_order'],
            'invoice_template.accent' => ['nullable', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'invoice_template.payment_details' => ['nullable', 'string', 'max:600'],
            'invoice_template.footer' => ['nullable', 'string', 'max:300'],
            // The terms and conditions printed on each kind of document (DocumentPdf).
            'invoice_template.terms_invoice' => ['nullable', 'string', 'max:2000'],
            'invoice_template.terms_quote' => ['nullable', 'string', 'max:2000'],
            'invoice_template.terms_sales_order' => ['nullable', 'string', 'max:2000'],
            'invoice_template.terms_purchase_order' => ['nullable', 'string', 'max:2000'],
        ], ['invoice_template.accent.regex' => 'A colour such as #0C7C59.', 'rates.figure.in' => 'The source of this company\'s official rates does not publish that figure.', 'tin.required' => "Enter the company's {$pack->taxIdLabel}.",
            'phone.required' => "Enter the company's phone number."]);

        if ($data['version'] !== $this->version($company)) {
            return response()->json(['message' => 'Someone else changed these settings after you opened them. Reload and try again.', 'type' => 'StaleSettings'], 409);
        }
        unset($data['version']);
        if (array_key_exists('website', $data)) {
            $data['website'] = Website::normalise($data['website']);
        }
        if (! empty($data['tin']) && ! $pack->isValidTaxId($data['tin'])) {
            throw ValidationException::withMessages(['tin' => ["The {$pack->taxIdLabel} format is not valid for this country."]]);
        }

        // 120: a VAT-registered company prints its VAT registration number on every tax invoice.
        $registering = array_key_exists('vat_registered', $data) && (bool) $data['vat_registered'];
        if ($registering && trim((string) (array_key_exists('vat_number', $data) ? $data['vat_number'] : $company->vat_number)) === '') {
            throw ValidationException::withMessages(['vat_number' => ['Enter the VAT registration number: it is printed on every tax invoice.']]);
        }
        if (array_key_exists('vat_registered', $data) && ! $registering) {
            $data['vat_registered_on'] = null;
        }

        $before = $this->editable($company);
        if (array_key_exists('approval', $data)) {
            $limits = [...($company->settings['approval'] ?? []), ...$data['approval']];
            $company->settings = [...($company->settings ?? []), 'approval' => array_filter($limits, fn ($v) => $v !== null && $v !== '')];
            unset($data['approval']);
        }
        if (array_key_exists('reminders', $data)) {
            $days = array_map('intval', $data['reminders']['days']);
            sort($days);
            $company->settings = [...($company->settings ?? []), 'reminders' => ['enabled' => (bool) $data['reminders']['enabled'], 'days' => $days]];
            unset($data['reminders']);
        }
        if (array_key_exists('invoice_template', $data)) {
            $company->settings = [...($company->settings ?? []), 'invoice_template' => self::template([...self::template($company->settings['invoice_template'] ?? []), ...$data['invoice_template']])];
            unset($data['invoice_template']);
        }
        if (array_key_exists('late_interest', $data)) {
            $li = $data['late_interest'];
            // The company's own income account, still in use (company-scoped load).
            if (! empty($li['account_id']) && ! \App\Domain\Ledger\Models\Account::query()->whereKey($li['account_id'])->where(['type' => 'income', 'is_active' => true])->exists()) {
                throw ValidationException::withMessages(['late_interest.account_id' => ['Interest goes to one of the company\'s income accounts.']]);
            }
            $company->settings = [...($company->settings ?? []), 'late_interest' => empty($li['rate'])
                ? ['rate' => null, 'account_id' => null] : ['rate' => (string) $li['rate'], 'account_id' => (string) $li['account_id']]];
            unset($data['late_interest']);
        }
        if (array_key_exists('date_format', $data)) {
            $company->settings = [...($company->settings ?? []), 'date_format' => (string) $data['date_format']];
            unset($data['date_format']);
        }
        if (array_key_exists('form_content', $data)) {
            $company->settings = [...($company->settings ?? []), 'form_content' => \App\Domain\Sales\FormContent::merge($company, (array) $data['form_content'])];
            unset($data['form_content']);
        }
        if (array_key_exists('amounts_are', $data)) {
            $company->settings = [...($company->settings ?? []), 'amounts_are' => (string) $data['amounts_are']];
            unset($data['amounts_are']);
        }
        if (array_key_exists('rates', $data)) {
            // Only what the company chose is kept; the rest follows its country (PublishedRates::settingsOf).
            $chosen = array_filter([...\App\Domain\Rates\PublishedRates::settingsOf($company), ...$data['rates']], fn ($v) => $v !== null);
            $company->settings = [...($company->settings ?? []), 'rates' => $chosen];
            unset($data['rates']);
        }
        if (array_key_exists('authenticator', $data)) {
            $company->settings = [...($company->settings ?? []), 'authenticator' => (string) $data['authenticator']];
            unset($data['authenticator']);
        }
        if (array_key_exists('tax_reminders', $data)) {
            $company->settings = [...($company->settings ?? []), 'tax_reminders' => (bool) $data['tax_reminders']];
            unset($data['tax_reminders']);
        }
        if (array_key_exists('issue_reports', $data)) {
            $company->settings = [...($company->settings ?? []), 'issue_reports' => (bool) $data['issue_reports']];
            unset($data['issue_reports']);
        }
        $keptQuestions = \App\Domain\Assist\AssistantSetting::settingsOf($company)['questions'];
        if (array_key_exists('assistant', $data)) {
            $company->settings = [...($company->settings ?? []), 'assistant' => \App\Domain\Assist\AssistantSetting::merge($company, (array) $data['assistant'])];
            unset($data['assistant']);
        }
        if (array_key_exists('delivery_notes', $data)) {
            $company->settings = [...($company->settings ?? []), 'delivery_notes' => (bool) $data['delivery_notes']];
            unset($data['delivery_notes']);
        }
        if (array_key_exists('balance_roles', $data)) {
            // Kept in the order of BalanceAccess::ROLES, so the same choice is never recorded as a change.
            $company->settings = [...($company->settings ?? []), 'balance_roles' => array_values(array_intersect(\App\Domain\Ledger\BalanceAccess::ROLES, (array) $data['balance_roles']))];
            unset($data['balance_roles']);
        }
        if (array_key_exists('claims', $data)) {   // 163
            $company->settings = [...($company->settings ?? []), 'claims' => \App\Domain\Purchases\ClaimRates::merge($company, (array) $data['claims'])];
            unset($data['claims']);
        }
        $company->fill($data);
        $changes = AuditLogger::diff($before, $this->editable($company));
        if ($changes === []) {
            return response()->json($this->present($company));
        }

        $foundationChanged = array_intersect(array_keys($changes), self::FOUNDATION);
        // 168: the conversion date is locked with the opening balances, even in books with nothing posted.
        if (array_key_exists('conversion_date', $changes) && $company->opening_locked_at !== null) {
            throw ValidationException::withMessages(['conversion_date' => ['Locked with the opening balances: it never changes now.']]);
        }
        if ($foundationChanged !== []) {
            // Waits for a posting in flight, then keeps new ones out until this commits (011_company_settings.sql).
            DB::select('select pg_advisory_xact_lock(ledger_period_lock_key(?::uuid))', [$company->getKey()]);
        }
        if ($foundationChanged !== [] && $this->booksStarted($company)) {
            throw ValidationException::withMessages(array_fill_keys(array_values($foundationChanged),
                ['Fixed once anything is posted. A company that needs another one starts new books.']));
        }

        $company->save();
        if ($keptQuestions && ! \App\Domain\Assist\AssistantSetting::settingsOf($company)['questions']) {
            DB::select('SELECT assist_questions_forget_company()');   // 166: no longer kept, so none are left
        }
        if ($foundationChanged !== []) {
            $this->reopenFirstFiscalYear($company);
        }
        $this->audit->record($company->getKey(), 'updated', 'company', $company->getKey(),
            array_map(fn (array $c) => $c['old'], $changes), array_map(fn (array $c) => $c['new'], $changes),
            userId: $request->user()->getKey());

        return response()->json($this->present($company->refresh()));
    }

    /**
     * The period lock: nothing may post on or before books_closed_until. Moving it forward closes periods (an
     * accountant's everyday work); moving it back or clearing it reopens them, for an owner or admin with a reason.
     */
    /** The close checklist for a period end (default: the end of last month), and where the books are closed now. */
    public function closeChecklist(Request $request, CurrentCompany $current, CloseChecklist $checklist): JsonResponse
    {
        $this->authorizeCompany('periods.close');
        $end = $request->validate(['period_end' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:' . $current->today()]])['period_end']
            ?? (new \DateTimeImmutable($current->today()))->modify('first day of this month')->modify('-1 day')->format('Y-m-d');
        $company = $current->get();

        return response()->json([...$checklist->run($company, $end), 'books_closed_until' => $company->books_closed_until?->format('Y-m-d'),
            'can' => ['reopen' => (bool) $current->membership()?->can('periods.reopen')]]);
    }

    public function periodLock(Request $request, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('periods.close');

        $data = $request->validate([
            'books_closed_until' => ['present', 'nullable', 'date_format:Y-m-d', 'before_or_equal:' . app(CurrentCompany::class)->today()],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $company = Company::query()->lockForUpdate()->findOrFail($current->id());
        $old = $company->books_closed_until?->format('Y-m-d');
        $new = $data['books_closed_until'];
        if ($old === $new) {
            return response()->json(['books_closed_until' => $new]);
        }

        $reopening = $new === null || ($old !== null && $new < $old);
        if ($reopening) {
            $this->authorizeCompany('periods.reopen');
            if (blank($data['reason'] ?? null)) {
                throw ValidationException::withMessages(['reason' => ['Say why the closed period is being reopened.']]);
            }
        }

        // Closing: what the checklist said at that moment goes into the record (it informs the close, it does not block it).
        $checklist = $reopening ? null : app(CloseChecklist::class)->run($company, $new);
        DB::table('companies')->where('id', $company->getKey())->update(['books_closed_until' => $new, 'updated_at' => now()]);
        $this->audit->record($company->getKey(), $reopening ? 'period_reopened' : 'period_closed', 'company', $company->getKey(),
            ['books_closed_until' => $old], ['books_closed_until' => $new, ...($checklist ? ['checklist_warnings' => array_values(array_map(
                fn (array $i) => $i['key'], array_filter($checklist['items'], fn (array $i) => $i['status'] !== 'ok')))] : [])],
            $data['reason'] ?? null, $request->user()->getKey());

        return response()->json(['books_closed_until' => $new]);
    }

    /** @return array<string, mixed> */
    private function present(Company $company): array
    {
        $pack = CountryPack::load($company->country_code);
        $booksStarted = $this->booksStarted($company);
        $membership = app(CurrentCompany::class)->membership();
        $testCompany = DB::table('test_companies')->where('company_id', $company->getKey())->exists();
        $income = \App\Domain\Ledger\Models\Account::query()->where(['type' => 'income', 'is_active' => true])->orderBy('code')->get(['id', 'code', 'name', 'parent_id']);
        $expense = \App\Domain\Ledger\Models\Account::query()->where(['type' => 'expense', 'is_active' => true])->orderBy('code')->get(['id', 'code', 'name', 'parent_id']);

        return [
            'id' => $company->getKey(),
            'version' => $this->version($company),
            'country_code' => $company->country_code,
            'framework' => $company->framework,
            'status' => $company->status,
            ...$this->editable($company),
            'books_closed_until' => $company->books_closed_until?->format('Y-m-d'),
            'books_started' => $booksStarted,
            'has_logo' => DB::table('company_logos')->where('company_id', $company->getKey())->exists(),   // 100
            'test_company' => $testCompany,   // 104: real books its owners may empty and fill with the sample
            'locked_fields' => $booksStarted ? self::FOUNDATION : ($company->opening_locked_at !== null ? ['conversion_date'] : []),
            // 168: when the opening balances were finished and locked; null while they are open.
            'opening_locked_at' => $company->opening_locked_at?->format(DATE_ATOM),
            'fiscal_years' => DB::table('fiscal_years')->where('company_id', $company->getKey())
                ->orderBy('starts_on')->get(['starts_on', 'ends_on', 'status']),
            // What the signed-in member may do here, so the screen offers only that; the API checks again on every call.
            'can' => [
                'manage' => (bool) $membership?->can('company.manage'),
                'close_periods' => (bool) $membership?->can('periods.close'),
                'reopen_periods' => (bool) $membership?->can('periods.reopen'),
                'enter_rates' => (bool) $membership?->can('accounting.rates'),
                'manage_dimensions' => (bool) $membership?->can('accounting.dimensions'),
                // Approve (post) invoices and bills: their forms offer "Save and approve" only then, else "Send for approval".
                'approve_invoices' => (bool) $membership?->can('invoices.approve'),
                'approve_bills' => (bool) $membership?->can('bills.approve'),
                // Record opening stock and adjustments: a new stock product asks for what is on hand only then.
                'adjust_stock' => (bool) $membership?->can('inventory.adjust'),
                // Start fresh / Fill with sample data: an active owner of a test company (DemoBooksController).
                'test_books' => $testCompany && $membership?->role === 'owner' && $membership->status === 'active',
                // 160: an account's balance is shown when choosing it (forms that read GET /accounts get it anyway).
                'see_balances' => $membership !== null && \App\Domain\Ledger\BalanceAccess::for($membership, $company),
                // The assistant is offered: the deployment and the company have it on, and the role may use it.
                'assistant' => \App\Domain\Assist\AssistantSetting::offered($membership, $company),
                // What their role lets them do, for the assistant to offer only the guided tours they can follow through.
                'assistant_may' => \App\Domain\Assist\AssistantSetting::may($membership, $company),
                // The panel may offer the AI built into the browser (config assistant.on_device), once the person says yes.
                'assistant_on_device' => \App\Domain\Assist\AssistantSetting::onDevice($membership, $company),
                // 166: a question it could not answer is kept for the guide (the panel says so).
                'assistant_questions' => \App\Domain\Assist\AssistantSetting::keepsQuestions($membership, $company),
            ],
            'options' => [
                'tax_id_label' => $pack->taxIdLabel,
                'calendars' => array_values(array_unique(['gregorian', ...$pack->calendars])),
                'legal_forms' => self::LEGAL_FORMS,
                'date_formats' => \App\Support\DateFormat::FORMATS,
                'issue_reports' => (bool) config('issue_reports.enabled'),   // 127: offered at all (the testing phase)
                'assistant' => (bool) config('assistant.enabled'),   // offered at all (config/assistant.php)
                'assistant_checks' => \App\Domain\Assist\Checks\Checks::LABELS,   // the checks before saving a company can switch off
                // Where interest on late payment may go (079): the company's own income accounts in use, each under the
                // account it sits under (a heading, in income_accounts_above, when that one is archived).
                'income_accounts' => $income->map(fn ($a) => ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'parent_id' => $a->parent_id])->all(),
                'income_accounts_above' => \App\Domain\Ledger\Models\Account::above($income),
                // 163: where mileage and daily allowance on expense claims go, the same way.
                'expense_accounts' => $expense->map(fn ($a) => ['id' => $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'parent_id' => $a->parent_id])->all(),
                'expense_accounts_above' => \App\Domain\Ledger\Models\Account::above($expense),
            ],
        ];
    }

    /** @return array<string, mixed> the fields this controller may change, as stored */
    private function editable(Company $company): array
    {
        $fields = [];
        foreach ([...self::PROFILE, ...self::FOUNDATION] as $field) {
            $value = $company->getAttribute($field);
            $fields[$field] = match (true) {
                $value instanceof \DateTimeInterface => $value->format('Y-m-d'),
                $field === 'fiscal_year_start_month' => $value === null ? null : (int) $value,
                $field === 'vat_registered' => (bool) $value,
                default => $value,
            };
        }

        $fields['approval'] = array_intersect_key($company->settings['approval'] ?? [], array_flip(self::APPROVAL_LIMITS));
        $fields['reminders'] = \App\Domain\Sales\InvoiceReminders::settingsOf($company);
        $fields['tax_reminders'] = (bool) ($company->settings['tax_reminders'] ?? true);
        $fields['issue_reports'] = (bool) ($company->settings['issue_reports'] ?? true);
        $fields['delivery_notes'] = \App\Domain\Sales\DeliveryNoteSetting::on($company);   // 153
        $fields['assistant'] = \App\Domain\Assist\AssistantSetting::settingsOf($company);
        $fields['balance_roles'] = \App\Domain\Ledger\BalanceAccess::roles($company);   // 160
        $fields['authenticator'] = \App\Domain\Identity\AuthenticatorPolicy::forCompany($company);
        $fields['date_format'] = \App\Support\DateFormat::of($company);
        $fields['amounts_are'] = (string) ($company->settings['amounts_are'] ?? 'exclusive');
        $fields['rates'] = \App\Domain\Rates\PublishedRates::settingsOf($company);
        $fields['form_content'] = \App\Domain\Sales\FormContent::of($company);
        $fields['late_interest'] = \App\Domain\Sales\LateInterest::settingsOf($company);
        $fields['claims'] = \App\Domain\Purchases\ClaimRates::settingsOf($company);   // 163
        $fields['invoice_template'] = self::template($company->settings['invoice_template'] ?? []);

        return $fields;
    }

    /**
     * The invoice template as kept: an accent colour (#RRGGBB) and two texts, trimmed, empty as null.
     *
     * @param array<string, mixed> $t
     * @return array{accent: ?string, payment_details: ?string, footer: ?string}
     */
    public static function template(array $t): array
    {
        $text = fn ($v) => is_string($v) && trim($v) !== '' ? trim($v) : null;
        $accent = is_string($t['accent'] ?? null) && preg_match('/^#[0-9A-Fa-f]{6}$/', $t['accent']) ? strtoupper($t['accent']) : null;

        return ['accent' => $accent, 'payment_details' => $text($t['payment_details'] ?? null), 'footer' => $text($t['footer'] ?? null),
            'terms_invoice' => $text($t['terms_invoice'] ?? null), 'terms_quote' => $text($t['terms_quote'] ?? null), 'terms_sales_order' => $text($t['terms_sales_order'] ?? null),
            'terms_purchase_order' => $text($t['terms_purchase_order'] ?? null)];
    }

    private function version(Company $company): string
    {
        return hash('sha256', json_encode([$company->updated_at?->format('Y-m-d\TH:i:s.uP'), $this->editable($company)], JSON_THROW_ON_ERROR));
    }

    private function booksStarted(Company $company): bool
    {
        return DB::table('journal_entries')->where('company_id', $company->getKey())->exists();
    }

    /** Nothing is posted yet, so the first fiscal year simply follows the new settings. */
    private function reopenFirstFiscalYear(Company $company): void
    {
        $fiscal = new FiscalCalendar($company->calendar, (int) $company->fiscal_year_start_month);
        // The conversion date's year, or the year of the company's today (its time zone, not the server's).
        $year = $fiscal->yearContaining($company->conversion_date !== null
            ? new DateTimeImmutable($company->conversion_date->format('Y-m-d'))
            : new DateTimeImmutable('now', new \DateTimeZone($company->timezone ?: 'Africa/Addis_Ababa')));

        DB::table('fiscal_years')->where('company_id', $company->getKey())->delete();
        DB::table('fiscal_years')->insert([
            'id' => (string) Str::uuid7(),
            'company_id' => $company->getKey(),
            'starts_on' => $year['start']->format('Y-m-d'),
            'ends_on' => $year['end']->format('Y-m-d'),
        ]);
    }
}
