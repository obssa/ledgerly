<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * A company's tax rates. A country pack installs the statutory ones; a company in any other country
 * enters its own here (VAT, GST, sales tax, withholding). Rates are versioned, never edited: a change in
 * law is a new row with a new effective_from, so documents in earlier periods still recalculate correctly.
 */
final class TaxRateController extends Controller
{
    /** Every role reads the tax rates: every document form applies them. */
    public function index(CurrentCompany $current): JsonResponse
    {
        $this->authorizeCompany('company.view');

        $reverse = \App\Domain\Tax\ReverseCharge::enabled();

        return response()->json([
            'data' => DB::table('tax_rates')
                ->where('company_id', $current->id())
                ->when(! $reverse, fn ($q) => $q->where('reverse_charge', false))   // 164: nothing of it shows while off
                ->orderBy('code')->orderByDesc('effective_from')
                ->get(['id', 'code', 'name', 'kind', 'rate', 'effective_from', 'effective_to', 'reverse_charge']),
            'can' => ['manage' => (bool) $current->membership()?->can('tax.manage'), 'reverse_charge' => $reverse],
        ]);
    }

    public function store(Request $request, CurrentCompany $current, AuditLogger $audit): JsonResponse
    {
        $this->authorizeCompany('tax.manage');

        $data = $request->validate([
            'code' => ['required', 'string', 'max:20', 'regex:/^[A-Z0-9_]+$/'],
            'name' => ['required', 'string', 'max:80'],
            'kind' => ['required', Rule::in(['vat', 'sales_tax', 'tot', 'withholding', 'excise', 'other'])],
            'rate' => ['required', 'decimal:0,6', 'gte:0', 'lt:1'],   // 0.075 = 7.5%
            'effective_from' => ['required', 'date_format:Y-m-d'],
            // 164: VAT on services bought from abroad, accounted for by the company itself (switched on by config).
            'reverse_charge' => ['sometimes', 'boolean'],
        ], ['code.regex' => 'Use capital letters, digits and _ only (for example TOT2).']);
        $data['reverse_charge'] = (bool) ($data['reverse_charge'] ?? false);
        if ($data['reverse_charge'] && ! \App\Domain\Tax\ReverseCharge::enabled()) {
            throw ValidationException::withMessages(['reverse_charge' => ['Reverse charge is not switched on yet: it waits for your tax adviser to confirm the rule.']]);
        }
        if ($data['reverse_charge'] && $data['kind'] !== 'vat') {
            throw ValidationException::withMessages(['reverse_charge' => ['Only a VAT rate can be a reverse-charge rate.']]);
        }

        $company = $current->get();
        // One version of a code per day it takes effect (the database's unique index says the same, less kindly).
        if (DB::table('tax_rates')->where(['company_id' => $company->getKey(), 'country_code' => $company->country_code,
            'code' => $data['code'], 'effective_from' => $data['effective_from']])->exists()) {
            throw ValidationException::withMessages(['effective_from' => ["{$data['code']} already has a rate from {$data['effective_from']}: a change in the rate takes effect on another day."]]);
        }
        $id = (string) Str::uuid7();
        DB::table('tax_rates')->insert([...$data, 'id' => $id, 'company_id' => $company->getKey(), 'country_code' => $company->country_code]);
        if ($data['kind'] === 'tot') {
            $this->totAccount($company);   // turnover tax posts to its own account (ApproveInvoice, 052)
        }
        $audit->record($company->getKey(), 'tax_rate_added', 'tax_rate', $id, null, $data, userId: $request->user()->getKey());

        return response()->json(['id' => $id, ...$data], 201);
    }

    /** The company's TOT payable account, made with its first TOT rate: a liability next to VAT payable in the chart. */
    private function totAccount(\App\Domain\Tenancy\Models\Company $company): void
    {
        if (DB::table('accounts')->where(['company_id' => $company->getKey(), 'system_key' => 'tot_payable'])->exists()) {
            return;
        }
        $taken = DB::table('accounts')->where('company_id', $company->getKey())->pluck('code')->all();
        $code = collect(array_map(fn ($n) => (string) $n, range(2320, 2399)))->first(fn ($c) => ! in_array($c, $taken, true)) ?? 'TOT-' . Str::upper(Str::random(4));
        DB::table('accounts')->insert(['id' => (string) Str::uuid(), 'company_id' => $company->getKey(), 'code' => $code, 'name' => 'Turnover tax payable',
            'type' => 'liability', 'subtype' => 'tax_payable', 'system_key' => 'tot_payable']);
    }
}
