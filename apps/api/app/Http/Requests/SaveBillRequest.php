<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Domain\Ledger\Currency;
use App\Domain\Purchases\LineAccounts;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A supplier's bill, or a purchase order. A bill's line may use any account LineAccounts allows (a cost, an accrual it
 * clears, a loan it repays, drawings); an order's lines are costs only. A line with a stock item goes to the inventory
 * account instead (SaveInvoiceDraft) and brings the goods into the bill's warehouse on posting.
 */
final class SaveBillRequest extends FormRequest
{
    /** Checked before the rules, so a role that may not save bills is refused (403), not told what is missing (422). */
    public function authorize(): bool
    {
        $membership = app(CurrentCompany::class)->membership();

        return $membership !== null && $membership->can($this->permission());
    }

    protected function failedAuthorization(): never
    {
        throw new HttpException(403, "Your role does not allow {$this->permission()}.");
    }

    /** Saving a draft needs bills.create; changing a posted bill needs transactions.edit. */
    private function permission(): string
    {
        $bill = $this->route('bill');

        return $bill instanceof Document && $bill->isPosted() ? 'transactions.edit' : 'bills.create';
    }

    public function rules(): array
    {
        return [
            'contact_id' => ['required', 'uuid', Rule::exists('contacts', 'id')->where('is_vendor', true)],
            // The supplier's own invoice number ("Bill no."): every supplier bill has one, and DuplicateBills
            // keeps it one of a kind per supplier. Purchase orders, supplier credits and staff claims may leave it out.
            'reference' => [$this->supplierBill() ? 'required' : 'nullable', 'string', 'max:60'],
            'number' => ['nullable', 'string', 'max:40'],      // automatic numbering: none until posted
            'issue_date' => ['required', 'date_format:Y-m-d'],
            'due_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:issue_date'],
            // 109: the term it is on (Terms); sets the due date when none is typed.
            'payment_terms_id' => ['nullable', 'uuid', Rule::exists('payment_terms', 'id')],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'prices_include_tax' => ['boolean'],
            // 110: the tax mode (Amounts are). Given, it decides; else prices_include_tax does (exclusive or inclusive).
            'tax_mode' => ['nullable', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            'lock_version' => ['nullable', 'integer', 'min:1'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            'lines.*.quantity' => ['required', 'decimal:0,2', 'not_in:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2'],
            'lines.*.discount_rate' => ['nullable', 'decimal:0,6', 'between:0,1'],
            // Kept in the company's currency (137), and allowed for a bill or for an order (LineAccounts), each refusal saying why.
            'lines.*.account_id' => ['required', 'uuid', LineAccounts::rule($this->purchaseOrder() ? LineAccounts::COST : LineAccounts::BILL,
                app(CurrentCompany::class)->get()->base_currency)],
            'lines.*.tax_rate_id' => ['nullable', 'uuid', SaveInvoiceRequest::rateOfCompany()->whereIn('kind', ['vat', 'tot'])],
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')->where('is_active', true)],
            'lines.*.unit_id' => ['nullable', 'uuid', Rule::exists('item_units', 'id')->where('is_active', true)],   // 072
            'lines.*.batch_number' => ['nullable', 'string', 'max:2000'],   // 074: the batch coming in (a bill) or back (a credit note)
            'lines.*.batch_expires_on' => ['nullable', 'date_format:Y-m-d'],
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
            ...\App\Http\Requests\Concerns\DocumentFieldRules::rules(),   // 111: class, location, custom fields, service date
            // The purchase order line a bill line bills (068): kept through edits; the database checks it is its order's.
            'lines.*.source_line_id' => ['nullable', 'uuid'],
            'warehouse_id' => ['nullable', 'uuid', Rule::exists('warehouses', 'id')->where('is_active', true)],   // where stock lines arrive
            // 180: the tax withheld from the supplier, line by line, and its certificate (a purchase order keeps none: DocumentWithholding).
            ...\App\Domain\Tax\DocumentWithholding::rules(),
        ];
    }

    /** A purchase order, new or saved: its lines are what is ordered, costs only. */
    private function purchaseOrder(): bool
    {
        $document = $this->route('purchaseOrder') ?? $this->route('document');
        if ($document instanceof Document) {
            return $document->type === 'purchase_order';
        }

        return str_contains((string) $this->route()?->uri(), 'purchase-orders');
    }

    /** A new bill, or a saved one that is not a staff expense claim (083): not a purchase order or a supplier credit. */
    private function supplierBill(): bool
    {
        $bill = $this->route('bill');
        if ($bill instanceof Document) {
            return $bill->type === 'bill' && $bill->claimed_by === null;
        }

        return $this->isMethod('POST') && str_ends_with((string) $this->route()?->uri(), '/bills');
    }

    public function messages(): array
    {
        return [
            'reference.required' => \App\Domain\Purchases\DuplicateBills::MISSING,
        ];
    }
}
