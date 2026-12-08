<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Ledger\Models\Account;
use App\Domain\Receivables\ApplyOpenItems;
use App\Domain\Receivables\OpenItems;
use App\Domain\Receivables\UnapplySettlement;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Open items of one customer or supplier, used against each other (141): what they owe (invoices or bills, amounts owed
 * by journal) next to the credits they hold (credit notes or supplier credits, payments with a part not applied, credits
 * by journal); a credit applied to what is owed; one settlement un-applied.
 *
 * Applying and un-applying on the receivable side is the work of whoever records customers' payments (payments.receive);
 * on the payable side, of whoever pays suppliers (payments.pay). A journal's credit against a journal's amount owed is
 * the work of journals too (journals.create). Each route asks first for either payment permission, then, once it knows
 * the side from the record itself, for that side's.
 */
final class OpenItemController extends Controller
{
    /** Either one opens these routes; the side of the record decides which is needed. */
    private const ANY = ['payments.receive', 'payments.pay'];

    private const BY_SIDE = ['receivable' => 'payments.receive', 'payable' => 'payments.pay'];

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    /** What the customer owes and the credits they hold today, every one of them, in the order they fall due. */
    public function customer(Contact $customer, OpenItems $openItems): JsonResponse
    {
        $this->authorizeCompany('payments.receive');
        if (! $customer->is_customer) {
            throw new NotFoundHttpException();
        }

        return response()->json($this->items($customer, 'receivable', $openItems));
    }

    /** What the supplier is owed and the credits the company holds with them today, every one of them. */
    public function supplier(Contact $supplier, OpenItems $openItems): JsonResponse
    {
        $this->authorizeCompany('payments.pay');
        if (! $supplier->is_vendor) {
            throw new NotFoundHttpException();
        }

        return response()->json($this->items($supplier, 'payable', $openItems));
    }

    /**
     * One credit applied to one or more things owed by the same customer or supplier, in the same currency. Each pair
     * goes to the mechanism that keeps it (ApplyOpenItems); all of them are made, or none.
     */
    public function apply(Request $request, ApplyOpenItems $apply): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $data = $request->validate([
            'credit' => ['required', 'array'],
            'credit.type' => ['required', Rule::in(ApplyOpenItems::CREDIT_TYPES)],
            'credit.id' => ['required', 'uuid'],
            'targets' => ['required', 'array', 'min:1', 'max:200'],
            'targets.*.type' => ['required', Rule::in(ApplyOpenItems::TARGET_TYPES)],
            'targets.*.id' => ['required', 'uuid'],
            'targets.*.amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999999999'],
            'date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
        ]);
        // The credit is read within the company (rule 4); its side says whose work this is.
        $credit = $apply->credit($data['credit']['type'], $data['credit']['id']) ?? throw new NotFoundHttpException();
        $this->authorizeCompany(self::BY_SIDE[$credit['side']]);
        if ($credit['type'] === 'journal' && in_array('journal', array_column($data['targets'], 'type'), true)) {
            $this->authorizeCompany('journals.create');
        }

        return response()->json($apply->handle($data['credit'], array_values($data['targets']), $data['date'] ?? null, $request->user()->getKey()));
    }

    /** One settlement undone: a payment's allocation, a credit's application, or a journal item's. Nothing else moves. */
    public function unapply(Request $request, UnapplySettlement $unapply): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $data = $request->validate([
            'kind' => ['required', Rule::in(UnapplySettlement::KINDS)],
            'id' => ['required', 'uuid'],
            'date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:' . $this->current->today()],
        ]);
        $what = $unapply->describe($data['kind'], $data['id']) ?? throw new NotFoundHttpException();
        $this->authorizeCompany(self::BY_SIDE[$what['side']]);
        if ($what['journals_only']) {
            $this->authorizeCompany('journals.create');
        }

        return response()->json($unapply->handle($data['kind'], $data['id'], $data['date'] ?? null, $request->user()->getKey()));
    }

    /** @return array<string, mixed> */
    private function items(Contact $contact, string $side, OpenItems $openItems): array
    {
        $company = $this->current->get();
        $control = Account::system($side === 'receivable' ? 'accounts_receivable' : 'accounts_payable');
        $all = $openItems->at($company->getKey(), $control->getKey(), $company->base_currency, $this->current->today());
        $mine = fn (array $items): array => array_values(array_map(fn (array $i) => [
            'kind' => $i['kind'], 'id' => $i['id'], 'journal_entry_id' => $i['journal_entry_id'] ?? null,
            'number' => in_array($i['kind'], ['payment_received', 'payment_made'], true) ? ApplyOpenItems::paymentLabel($i['number'], (string) $i['date']) : $i['number'],
            'reference' => $i['reference'], 'memo' => $i['memo'], 'date' => $i['date'], 'due_date' => $i['due_date'],
            'currency' => $i['currency'], 'fx_rate' => $i['fx_rate'], 'original' => $i['original'], 'open' => $i['open'],
        ], array_filter($items, fn (array $i) => $i['contact_id'] === $contact->getKey())));

        return [
            'side' => $side, 'as_of' => $this->current->today(), 'base_currency' => $company->base_currency,
            'contact' => ['id' => $contact->getKey(), 'name' => $contact->name],
            'owed' => $mine($all['owed']), 'credits' => $mine($all['credits']),
            'can' => ['apply' => (bool) $this->current->membership()?->can(self::BY_SIDE[$side]), 'apply_journals' => (bool) $this->current->membership()?->can('journals.create')],
        ];
    }

    /** The first of ANY the member has (so the check passes), or the first of all (so the refusal names it). */
    private function anyPermission(): string
    {
        foreach (self::ANY as $permission) {
            if ($this->current->membership()?->can($permission)) {
                return $permission;
            }
        }

        return self::ANY[0];
    }
}
