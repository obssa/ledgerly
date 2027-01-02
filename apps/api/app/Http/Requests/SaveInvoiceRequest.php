<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Domain\Ledger\Currency;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class SaveInvoiceRequest extends FormRequest
{
    /**
     * Checked before the rules below run: a form request validates before the controller's first line, so
     * without this a role that may not save invoices got a validation answer (422) instead of a refusal
     * (SECURITY.md S4, found by PermissionMatrixTest). The controller checks again.
     */
    public function authorize(): bool
    {
        $membership = app(CurrentCompany::class)->membership();

        return $membership !== null && $membership->can($this->permission());
    }

    protected function failedAuthorization(): never
    {
        throw new HttpException(403, "Your role does not allow {$this->permission()}.");
    }

    /** Saving a draft needs invoices.create; changing a posted invoice needs transactions.edit. */
    private function permission(): string
    {
        $invoice = $this->route('invoice');

        return $invoice instanceof Document && $invoice->isPosted() ? 'transactions.edit' : 'invoices.create';
    }

    public function rules(): array
    {
        return [
            'contact_id' => ['required', 'uuid', Rule::exists('contacts', 'id')->where('is_customer', true)],
            'number' => ['nullable', 'string', 'max:40'],   // automatic numbering: the next in the sequence when saved (SaveInvoiceDraft::draftNumber)
            'issue_date' => ['required', 'date_format:Y-m-d'],
            'due_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:issue_date'],
            // 109: the term it is on (Terms); sets the due date when none is typed.
            'payment_terms_id' => ['nullable', 'uuid', Rule::exists('payment_terms', 'id')],
            'currency' => ['required', Rule::in(Currency::all())],
            'fx_rate' => ['nullable', 'decimal:0,6', 'gt:0'],
            'prices_include_tax' => ['boolean'],
            // 110: the tax mode (Amounts are). Given, it decides; else prices_include_tax does (exclusive or inclusive).
            'tax_mode' => ['nullable', Rule::in(['exclusive', 'inclusive', 'out_of_scope'])],
            'language' => ['nullable', 'in:en'],
            // The version the client read; a save is refused (409) if someone else saved in between.
            'lock_version' => ['nullable', 'integer', 'min:1'],
            'notes' => ['nullable', 'string', 'max:2000'],
            // The customer's PO number: their own reference for what they ordered, printed on the document.
            'reference' => ['nullable', 'string', 'max:60'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            'lines.*.quantity' => ['required', 'decimal:0,2', 'not_in:0'],
            'lines.*.unit_price' => ['required', 'decimal:0,2'],
            'lines.*.discount_rate' => ['nullable', 'decimal:0,6', 'between:0,1'],
            'lines.*.account_id' => ['required', 'uuid', Rule::exists('accounts', 'id')->where('type', 'income')],
            // 172: a withholding code is not a sale's tax: what a customer withholds is a withholding line (180), or entered when they pay.
            'lines.*.tax_rate_id' => ['nullable', 'uuid', self::rateOfCompany(), self::notWithholding()],
            'lines.*.item_id' => ['nullable', 'uuid', Rule::exists('items', 'id')->where('is_active', true)],
            'lines.*.unit_id' => ['nullable', 'uuid', Rule::exists('item_units', 'id')->where('is_active', true)],   // 072
            'lines.*.batch_number' => ['nullable', 'string', 'max:2000'],   // 074: the batch coming in (a bill) or back (a credit note)
            'lines.*.batch_expires_on' => ['nullable', 'date_format:Y-m-d'],
            'lines.*.project_id' => ['nullable', 'uuid', Rule::exists('dimensions', 'id')->where('kind', 'project')->where('is_active', true)],
            ...\App\Http\Requests\Concerns\DocumentFieldRules::rules(),   // 111: class, location, custom fields, service date
            // The sales order line an invoice line delivers (067): kept through edits; the database checks it is its order's.
            'lines.*.source_line_id' => ['nullable', 'uuid'],
            'warehouse_id' => ['nullable', 'uuid', Rule::exists('warehouses', 'id')->where('is_active', true)],   // for stock lines
            'salesperson_id' => ['nullable', 'uuid'],   // an active member of the company: checked in SaveInvoiceDraft (044)
            // 180: the tax the customer will withhold, line by line, and its certificate; a credit note only whether it gives it back.
            ...\App\Domain\Tax\DocumentWithholding::rules(),
        ];
    }

    /**
     * 176: a rate the company's lines may name: its own, or one of its country's (a rate with no company), as the
     * database allows. Chain whereIn('kind', ...) for the kinds a line takes.
     */
    public static function rateOfCompany(): \Illuminate\Validation\Rules\Exists
    {
        return Rule::exists('tax_rates', 'id')->where(\App\Domain\Ledger\LineTax::ofCompany(app(CurrentCompany::class)->get()));
    }

    /**
     * 172: a sale's line takes VAT or turnover tax, never a withholding code. Tax a customer withholds is what they keep
     * back when they pay: it is added with Add withholding (179, 180), or entered on Receive payment. The id is bound, never SQL.
     */
    public static function notWithholding(): \Closure
    {
        return function (string $attribute, mixed $value, \Closure $fail): void {
            if (is_string($value) && \Illuminate\Support\Str::isUuid($value)
                && \Illuminate\Support\Facades\DB::table('tax_rates')->where('id', $value)->value('kind') === 'withholding') {
                $fail('A withholding code is not a tax on a sale: what the customer withholds is added with Add withholding, or entered when they pay (Receive payment).');
            }
        };
    }
}
