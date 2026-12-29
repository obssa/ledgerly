<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Module 10: every exported report is recorded (who exported it and when). The web builds the file from the report the
 * API gave the same person; this keeps its record in the audit log: which report, for which period, how many rows.
 */
final class ReportExportController extends Controller
{
    public const REPORTS = ['profit-and-loss', 'balance-sheet', 'trial-balance', 'general-ledger', 'cash-flow', 'changes-in-equity',
        'profit-by-dimension', 'sales', 'purchases', 'ar-ageing', 'ap-ageing', 'audit-log', 'stock-movement', 'stock-ageing', 'custom',
        'transaction-list', 'invoice-list', 'open-invoices', 'bill-list', 'unpaid-bills', 'payments-received', 'payments-made',
        'journal', 'cash-forecast', 'inventory-valuation', 'customer-statement', 'supplier-statement', 'realized-gains', 'unrealized-gains', 'budget-vs-actuals',
        'reconciliation', 'reconciliations',   // one reconciliation report, and the list of them (Banking)
        'reconciliation-changes',   // 150: changes to reconciled transactions (Banking)
        // Step 12: the reports that had neither export nor print.
        'by-tag', 'changes', 'financial-health', 'payables-receivables-check', 'tax-worksheet'];

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit)
    {
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $data = $request->validate([
            'report' => ['required', Rule::in(self::REPORTS)],
            'format' => ['required', Rule::in(['csv', 'xlsx', 'pdf'])],   // pdf: printed or saved as PDF from the browser
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'as_of' => ['nullable', 'date_format:Y-m-d'],
            // The page's choices, recorded as they were: its filters, and a report's Customize choices (columns in order,
            // sort, status; the ageing's view and periods). A column list is the longest.
            'options' => ['nullable', 'array:kind,group,account_id,action,user_id,warehouse_id,rows,columns,measure,account_type,project_id,location_id,class_id,cols,sort,dir,status,view,interval,periods,source,by,pct,compare,basis,open,method,weeks,contact_id,diff,c1,c1_from,c1_to,c1_as_of,c2,c2_from,c2_to,c2_as_of,c3,c3_from,c3_to,c3_as_of,budget_id,dimension_id,from_period,to_period,months,codes,collapse,subs,account_code,account_codes,tag_id,leave_out,moved_cash,age,reconciliation_id,number,ref,account_ids,names,words,amount_min,amount_max,currency,payment_method,payment_method_id,created_by,account_from,account_to,item_id,salesperson_id,side,rate,party'],
            // 8000: the Filter's accounts or names (ReportFilter::MAX_ACCOUNTS ids) are the longest, then a list of account codes.
            'options.*' => ['nullable', 'string', 'max:8000'],
            'rows' => ['required', 'integer', 'min:0', 'max:1000000'],
        ]);
        $this->audit->record($this->current->id(), 'report_exported', 'company', $this->current->id(), null, $data, userId: $request->user()->getKey());

        return response()->json(['recorded' => true, 'at' => now()->toIso8601String()], 201);
    }
}
