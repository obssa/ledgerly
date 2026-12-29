<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Website;
use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Models\Account;
use App\Domain\Receivables\OpenItems;
use App\Domain\Reports\ReceivablesReport;
use App\Domain\Sales\Models\Contact;
use App\Http\Controllers\Concerns\ContactRules;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Module 2, customers: the contacts a company sells to. Sales staff read and add them; editing and archiving is for
 * accountants, bookkeepers, owners and admins (contacts.edit). Archived, never deleted; every change is audited.
 * The open balance is what customers owe on posted invoices, in the base currency at each invoice's own rate.
 */
final class CustomerController extends Controller
{
    use ContactRules;

    private const FIELDS = ['name', 'tax_id', 'email', 'phone', 'website', 'currency', 'payment_terms_days', 'payment_terms_id', 'credit_limit',
        'tax_exempt', 'tax_exempt_reason', 'address', 'delivery_address', 'notes', 'is_active', 'price_list_id'];

    public function __construct(private readonly AuditLogger $audit)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('contacts.view');
        $q = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'include_archived' => ['nullable', 'boolean'],
        ]);

        $customers = Contact::query()->where('is_customer', true)
            ->when(! ($q['include_archived'] ?? false), fn ($b) => $b->where('is_active', true))
            // A bound value with the query builder's ilike; the search text never becomes SQL (CLAUDE.md rule 1).
            ->when($q['search'] ?? null, fn ($b, $s) => $b->where(fn ($w) => $w
                ->where('name', 'ilike', '%' . addcslashes($s, '%_\\') . '%')
                ->orWhere('tax_id', $s)))
            ->orderByRaw('lower(name)')->limit(500)
            ->get(['id', 'name', 'tax_id', 'email', 'phone', 'currency', 'payment_terms_days', 'payment_terms_id', 'credit_limit', 'is_active', 'price_list_id', 'address', 'delivery_address', 'tax_exempt', 'tax_exempt_reason']);   // 112: the addresses a new invoice is filled from; its VAT exemption

        // 169: unsearched, every name's balance is worked out once, so the list can say whether it agrees with the ledger.
        $current = app(CurrentCompany::class);
        $all = ($q['search'] ?? null) === null ? \App\Domain\Reports\ControlAgreement::balances($current->id(), 'receivable', (string) $current->get()->base_currency, $current->today()) : null;
        $balances = $all ?? $this->balances($customers->pluck('id')->all());

        return response()->json([
            // open_balance is the net figure in the company's currency: owes less not_applied (credits and payments waiting to
            // be used). overdue is the part of owes past due; open_foreign, the net in each other currency, in it.
            'data' => $customers->map(fn (Contact $c) => [...$c->toArray(), ...OpenItems::figures($balances[$c->getKey()] ?? null)]),
            'can' => $this->can(),
            // The control account at today against every customer's balance, archived ones included (null when searched).
            'agreement' => $all === null ? null : \App\Domain\Reports\ControlAgreement::forList($current->id(), 'receivable', (string) $current->get()->base_currency, $current->today(), $all),
        ]);
    }

    public function show(Contact $customer): JsonResponse
    {
        $this->authorizeCompany('contacts.view');
        $this->assertCustomer($customer);

        return response()->json($this->present($customer));
    }

    /** The customer's statement for a period (default: the last 90 days), from the receivable account's lines. */
    public function statement(Request $request, Contact $customer, CurrentCompany $current, ReceivablesReport $receivables): JsonResponse
    {
        $this->authorizeCompany('contacts.view');
        $this->assertCustomer($customer);
        $q = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $to = $q['to'] ?? app(CurrentCompany::class)->today();
        // 90 days back from the company's today (its time zone), not the server's clock.
        $from = $q['from'] ?? (new \DateTimeImmutable(app(CurrentCompany::class)->today()))->modify('-90 days')->format('Y-m-d');
        $company = $current->get();
        // Step 12: the statement's lines of a number, a type, words or an amount (ReportFilter); its balances stay the customer's own.
        $filter = \App\Domain\Reports\ReportFilter::of($request, 'customer-statement', (string) $company->getKey());

        return response()->json([
            'customer' => $customer->only(['id', 'name', 'tax_id', 'address']),
            ...$receivables->statement($company->getKey(), Account::system('accounts_receivable')->getKey(), $customer->getKey(), $company->base_currency, $from, $to, false, $filter),
            'currency' => $company->base_currency,
        ]);
    }

    public function store(Request $request, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('contacts.create');
        $data = $this->validated($request, $current, creating: true);

        $this->assertExemptionHasReason((bool) ($data['tax_exempt'] ?? false), $data['tax_exempt_reason'] ?? null);
        $customer = Contact::query()->create([...$data, 'is_customer' => true]);
        $this->audit->record($current->id(), 'created', 'customer', $customer->getKey(), null, $data, userId: $request->user()->getKey());

        return response()->json($this->present($customer->refresh()), 201);
    }

    public function update(Request $request, Contact $customer, CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('contacts.edit');
        $this->assertCustomer($customer);
        $data = $this->validated($request, $current, creating: false);

        $before = $customer->only(self::FIELDS);
        $customer->fill($data);
        if (! $customer->tax_exempt) {
            $customer->tax_exempt_reason = null;
        }
        $this->assertExemptionHasReason((bool) $customer->tax_exempt, $customer->tax_exempt_reason);
        $changes = AuditLogger::diff($before, $customer->only(self::FIELDS));
        if ($changes !== []) {
            $customer->save();
            $this->audit->record($current->id(), 'updated', 'customer', $customer->getKey(),
                array_map(fn (array $c) => $c['old'], $changes), array_map(fn (array $c) => $c['new'], $changes),
                userId: $request->user()->getKey());
        }

        return response()->json($this->present($customer->refresh()));
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, CurrentCompany $current, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        self::withoutBareCallingCodes($request, ['phone']);
        $data = $request->validate([
            'name' => [$req, 'string', 'max:200'],
            'tax_id' => ['sometimes', 'nullable', 'string', 'max:30'],
            'email' => ['sometimes', 'nullable', 'email', 'max:190'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:30', 'regex:/^\\+?[0-9 ()-]{6,30}$/'],
            'website' => Website::rules(), // optional; "example.com" is fine
            'currency' => ['sometimes', 'nullable', Rule::in(Currency::all())],
            'payment_terms_days' => ['sometimes', 'integer', 'between:0,365'],
            ...self::termsRules(),
            'credit_limit' => ['sometimes', 'nullable', 'decimal:0,2', 'min:0', 'max:999999999999999999'],
            'tax_exempt' => ['sometimes', 'boolean'],
            'tax_exempt_reason' => ['sometimes', 'nullable', 'string', 'max:300'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'is_active' => [$creating ? 'prohibited' : 'sometimes', 'boolean'],
            // 080: the price list (customer group) they buy at; one of the company's lists in use (row-level security scopes the lookup).
            'price_list_id' => ['sometimes', 'nullable', 'uuid', Rule::exists('price_lists', 'id')->where('is_active', true)],
            ...self::addressRules('address'),
            ...self::addressRules('delivery_address'),
        ]);

        return self::withTerms(self::tidyContact($data, $current, ['address', 'delivery_address']), $creating);
    }

    /** @return array<string, mixed> */
    private function present(Contact $customer): array
    {
        $invoices = DB::table('documents')
            ->where(['contact_id' => $customer->getKey(), 'type' => 'invoice'])
            ->whereIn('status', ['posted', 'part_paid', 'paid'])
            ->orderByDesc('issue_date')->limit(20)
            ->get(['id', 'number', 'issue_date', 'due_date', 'currency', 'total', 'amount_due', 'status']);
        $current = app(CurrentCompany::class);
        $balance = $this->balances([$customer->getKey()])[$customer->getKey()] ?? null;
        $orders = app(OpenItems::class)->quotesAndOrders($current->id(), 'receivable', $current->today(), [$customer->getKey()])[$customer->getKey()] ?? [];

        return [
            ...$customer->only(['id', ...self::FIELDS]),
            ...OpenItems::figures($balance),
            // What is open in each currency, in it: invoices, credits not applied, live quotes and open sales orders.
            'open_by_currency' => OpenItems::byCurrency($balance, $orders, (string) $current->get()->base_currency, 'receivable'),
            'recent_invoices' => $invoices,
            'can' => $this->can(),
        ];
    }

    /**
     * The balance of each customer, from the open items the ageing reads (OpenItems): what is owed, what is not applied, the
     * net and what is overdue, in the base currency as at the company's today.
     *
     * @param list<string> $ids
     * @return array<string, array<string, mixed>>
     */
    private function balances(array $ids): array
    {
        $current = app(CurrentCompany::class);

        return app(OpenItems::class)->balances($current->id(), 'receivable', (string) $current->get()->base_currency, $current->today(), $ids);
    }

    /**
     * What the signed-in member may do, so the screen offers only that; the API checks again on every call. receive:
     * record a payment from the customer (payments.receive).
     */
    private function can(): array
    {
        $membership = app(CurrentCompany::class)->membership();

        return ['create' => (bool) $membership?->can('contacts.create'), 'edit' => (bool) $membership?->can('contacts.edit'),
            'receive' => (bool) $membership?->can('payments.receive'), 'invoice' => (bool) $membership?->can('invoices.create')];
    }

    /** The customer as it will be saved: an exemption always names its reason (also a database rule, 015). */
    private function assertExemptionHasReason(bool $exempt, ?string $reason): void
    {
        if ($exempt && blank($reason)) {
            throw ValidationException::withMessages(['tax_exempt_reason' => ['Say why the customer is exempt, for example the exemption certificate.']]);
        }
    }

    private function assertCustomer(Contact $contact): void
    {
        if (! $contact->is_customer) {
            throw new NotFoundHttpException();
        }
    }
}
