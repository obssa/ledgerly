<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Reports\ReportFilter;
use App\Domain\Reports\ReportService;
use App\Domain\Reports\TransactionReport;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 10: the transaction reports (TransactionReport): Transaction list by date, Invoice list, Open invoices, Bill
 * list, Unpaid bills, Payments received and made. Reports, and the documents each lists: a role sees one only when it may
 * see those documents (the journal, invoices, bills or payments). Each is narrowed by the Filter bar (ReportFilter): the
 * filters that report takes, every id loaded through the company, any other filter refused.
 */
final class TransactionReportController extends Controller
{
    /** What each report lists, and the permission that seeing those takes. */
    private const NEEDS = [
        'transactions' => 'accounting.view',
        'invoices' => 'invoices.view', 'open_invoices' => 'invoices.view',
        'bills' => 'bills.view', 'unpaid_bills' => 'bills.view',
        'payments_received' => 'payments.view', 'payments_made' => 'payments.view',
    ];

    public function __construct(private readonly CurrentCompany $current, private readonly TransactionReport $report)
    {
    }

    public function index(Request $request, ReportService $reports): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $q = $request->validate([
            'report' => ['required', Rule::in(array_keys(TransactionReport::REPORTS))],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            // One customer or supplier, as the assistant's and the older links name them: the Filter's Name of one.
            'contact_id' => ['nullable', 'uuid', 'prohibits:names'],
            'status' => ['nullable', Rule::in(['open', 'overdue', 'paid', 'draft', 'void'])],
        ]);
        $this->authorizeCompany(self::NEEDS[$q['report']]);
        $given = $request->query();
        if (! empty($q['contact_id'])) {
            $given['names'] = $q['contact_id'];
        }
        unset($given['contact_id']);
        ReportFilter::refuseOthers($given, $q['report']);
        $f = validator($given, ReportFilter::rulesFor($q['report']))->validate();
        $company = $this->current->get();
        // Ids from the request are the company's own, or refused (CLAUDE.md, rule 4).
        try {
            $filter = ReportFilter::from($f, (string) $company->getKey(), $reports);
        } catch (ValidationException $e) {
            // The one name of an older link is refused under the name it was given.
            if (! empty($q['contact_id']) && isset($e->errors()['names'])) {
                throw ValidationException::withMessages(['contact_id' => ['No such customer or supplier in this company.']]);
            }
            throw $e;
        }
        // No dates: all dates (the web app sends the report period it shows).
        $from = $q['from'] ?? '1900-01-01';
        $to = $q['to'] ?? '2999-12-31';
        if ($to < $from) {
            throw ValidationException::withMessages(['to' => ['A report ends on or after it starts.']]);
        }

        $result = $this->report->run((string) $company->getKey(), (string) $company->base_currency, $this->current->today(), $q['report'],
            ['from' => $from, 'to' => $to, 'status' => $q['status'] ?? null], $filter);

        return response()->json(['report' => $q['report'], 'from' => $from, 'to' => $to, 'currency' => $company->base_currency, ...$result]);
    }
}
