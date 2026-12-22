<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\Checks\CheckInput;
use App\Domain\Assist\Checks\Checks;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Checks before saving (Domain/Assist/Checks): the form sends what it holds, once its customer or supplier and its
 * amounts have settled, and is told what looks out of the ordinary, each with its reason. Read only: nothing is saved,
 * kept or audited, and a save is never stopped by it; the record's own route checks everything again when it is saved.
 */
final class AssistCheckController extends Controller
{
    /** Each form: the permission that writes it, its party, and the kinds of past document it learns from. */
    private const FORMS = [
        'invoice' => ['invoices.create', 'customer', ['invoice', 'sales_receipt']],
        'sales_receipt' => ['invoices.create', 'customer', ['sales_receipt', 'invoice']],
        'quote' => ['invoices.create', 'customer', ['invoice', 'sales_receipt']],
        'sales_order' => ['invoices.create', 'customer', ['invoice', 'sales_receipt']],
        'bill' => ['bills.create', 'supplier', ['bill', 'expense']],
        'purchase_order' => ['bills.create', 'supplier', ['bill', 'expense']],
        'expense' => ['expenses.create', 'supplier', ['expense', 'bill']],
        'journal' => ['journals.create', null, []],
        'payment_received' => ['payments.receive', 'customer', []],
        'payment_made' => ['payments.pay', 'supplier', []],
    ];

    private const SEEN_WITH = ['invoice' => 'invoices.view', 'sales_receipt' => 'invoices.view', 'bill' => 'bills.view', 'expense' => 'expenses.view'];

    private const MONEY = 'regex:/^\d{1,16}(\.\d{1,2})?$/';

    public function __construct(private readonly CurrentCompany $current, private readonly Checks $checks)
    {
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('assistant.use');
        $company = $this->current->get();
        $membership = $this->current->membership();
        if (! AssistantSetting::offered($membership, $company)) {
            return response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403);
        }
        $form = $request->validate(['form' => ['required', 'string', Rule::in(array_keys(self::FORMS))]])['form'];
        [$permission, $party, $types] = self::FORMS[$form];
        $this->authorizeCompany($permission);
        $data = $request->validate([
            'contact_id' => ['nullable', 'uuid'],
            'date' => ['required', 'date_format:Y-m-d'],
            'total' => ['nullable', 'string', self::MONEY],
            'currency' => ['nullable', 'string', 'size:3', 'regex:/^[A-Z]{3}$/'],
            'fx_rate' => ['nullable', 'string', 'regex:/^\d{1,12}(\.\d{1,6})?$/'],
            'reference' => ['nullable', 'string', 'max:60'],
            'document_id' => ['nullable', 'uuid'],
            'lines' => ['nullable', 'array', 'max:200'],
            'lines.*' => ['array:account_id,tax_rate_id,item_id,debit,credit,contact_id'],
            'lines.*.account_id' => ['nullable', 'uuid'],
            'lines.*.tax_rate_id' => ['nullable', 'uuid'],
            'lines.*.item_id' => ['nullable', 'uuid'],
            'lines.*.debit' => ['nullable', 'string', self::MONEY],
            'lines.*.credit' => ['nullable', 'string', self::MONEY],
            'lines.*.contact_id' => ['nullable', 'uuid'],
        ]);

        // Every id is loaded through the company's own models (row-level security behind them); one that is not the
        // company's is not found and is refused (422), as the record's own route would refuse it. A document being
        // edited that is not found is simply not left out of the comparisons.
        $contact = null;
        if (($data['contact_id'] ?? null) !== null && $party !== null) {
            $contact = Contact::query()->where($party === 'customer' ? 'is_customer' : 'is_vendor', true)->find($data['contact_id'])
                ?? throw ValidationException::withMessages(['contact_id' => ["Choose a {$party} of this company."]]);
        }
        $lines = $data['lines'] ?? [];
        $accounts = Account::query()->whereIn('id', array_values(array_filter(array_column($lines, 'account_id'))))->get()->keyBy(fn ($a) => (string) $a->getKey());
        $taxes = DB::table('tax_rates')->whereIn('id', array_values(array_filter(array_column($lines, 'tax_rate_id'))))
            ->get(['id', 'name', 'kind', 'rate'])->keyBy(fn ($t) => (string) $t->id);
        $people = Contact::query()->whereIn('id', array_values(array_filter(array_column($lines, 'contact_id'))))->get(['id', 'name'])->keyBy(fn ($c) => (string) $c->getKey());
        foreach ([['account_id', $accounts, 'an account'], ['tax_rate_id', $taxes, 'a tax rate'], ['contact_id', $people, 'a customer or supplier']] as [$field, $found, $what]) {
            foreach ($lines as $n => $l) {
                if (($l[$field] ?? null) !== null && ! isset($found[$l[$field]])) {
                    throw ValidationException::withMessages(["lines.{$n}.{$field}" => ["Choose {$what} of this company."]]);
                }
            }
        }
        $documentId = ($data['document_id'] ?? null) !== null && Document::query()->whereKey($data['document_id'])->exists() ? (string) $data['document_id'] : null;

        $in = new CheckInput(
            company: $company,
            form: $form,
            contact: $contact,
            date: $data['date'],
            total: $data['total'] ?? null,
            currency: $data['currency'] ?? $company->base_currency,
            fxRate: $data['fx_rate'] ?? null,
            reference: $data['reference'] ?? null,
            documentId: $documentId,
            lines: array_map(fn (array $l): array => [
                'account' => $accounts[$l['account_id'] ?? ''] ?? null,
                'tax' => $taxes[$l['tax_rate_id'] ?? ''] ?? null,
                'item_id' => $l['item_id'] ?? null,
                'debit' => $l['debit'] ?? null,
                'credit' => $l['credit'] ?? null,
                'contact' => $people[$l['contact_id'] ?? ''] ?? null,
            ], array_values($lines)),
            seen: array_values(array_filter($types, static fn (string $t): bool => $membership->can(self::SEEN_WITH[$t]))),
        );

        return response()->json(['data' => $this->checks->run($in, AssistantSetting::settingsOf($company)['checks_off'])]);
    }
}
