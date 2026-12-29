<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** Module 10: every exported report is recorded in the audit log, with who exported it, when, and what (step 12: with its Filter). */
final class ReportExportTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_an_export_is_recorded_with_its_report_and_period(): void
    {
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $this->postJson('/api/v1/reports/exports', ['report' => 'sales', 'format' => 'csv', 'from' => '2026-07-08', 'to' => '2026-11-17',
            'options' => ['group' => 'item'], 'rows' => 12], $h)->assertCreated()->assertJsonPath('recorded', true);
        $log = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'report_exported'])->sole();
        $this->assertSame($this->lastUser->getKey(), $log->user_id);
        $this->assertEquals(['report' => 'sales', 'format' => 'csv', 'from' => '2026-07-08', 'to' => '2026-11-17', 'options' => ['group' => 'item'], 'rows' => 12],
            json_decode((string) $log->after, true));

        $this->postJson('/api/v1/reports/exports', ['report' => 'payroll', 'format' => 'csv', 'rows' => 1], $h)->assertUnprocessable()->assertJsonValidationErrors('report');
        $this->postJson('/api/v1/reports/exports', ['report' => 'sales', 'format' => 'docx', 'rows' => 1], $h)->assertUnprocessable()->assertJsonValidationErrors('format');
        // An Excel download, and a report printed or saved as PDF from the browser: recorded the same way, with its format.
        $this->postJson('/api/v1/reports/exports', ['report' => 'balance-sheet', 'format' => 'xlsx', 'as_of' => '2026-11-17', 'rows' => 30], $h)->assertCreated();
        $this->postJson('/api/v1/reports/exports', ['report' => 'balance-sheet', 'format' => 'pdf', 'as_of' => '2026-11-17', 'rows' => 30], $h)->assertCreated();
        $this->assertSame('pdf', json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'report_exported'])
            ->orderByDesc('id')->value('after'), true)['format']);
        $this->postJson('/api/v1/reports/exports', ['report' => 'sales', 'format' => 'csv', 'rows' => 1, 'options' => ['sql' => 'x']], $h)->assertUnprocessable();
        // The statements, the forecast and the inventory valuation are recorded too, with what the page chose.
        $this->postJson('/api/v1/reports/exports', ['report' => 'customer-statement', 'format' => 'csv', 'from' => '2026-08-28', 'to' => '2026-11-26', 'rows' => 4,
            'options' => ['contact_id' => $c['contact']]], $h)->assertCreated();
        $this->postJson('/api/v1/reports/exports', ['report' => 'cash-forecast', 'format' => 'xlsx', 'as_of' => '2026-11-26', 'rows' => 16, 'options' => ['weeks' => '13']], $h)->assertCreated();
        // A reconciliation report (as of its statement date) and the list of them.
        $this->postJson('/api/v1/reports/exports', ['report' => 'reconciliation', 'format' => 'pdf', 'as_of' => '2026-11-08', 'rows' => 7,
            'options' => ['reconciliation_id' => $c['reconciliation'], 'account_id' => $c['bank']]], $h)->assertCreated();
        $this->postJson('/api/v1/reports/exports', ['report' => 'reconciliations', 'format' => 'xlsx', 'from' => '1900-01-01', 'to' => '2999-12-31', 'rows' => 1,
            'options' => ['status' => 'completed', 'account_id' => $c['bank']]], $h)->assertCreated();
        $this->postJson('/api/v1/reports/exports', ['report' => 'cash-flow', 'format' => 'csv', 'from' => '2026-07-08', 'to' => '2026-11-26', 'rows' => 9, 'options' => ['method' => 'direct']], $h)->assertCreated();
        // A comparison is recorded as the page had it: each period compared with, and the change columns.
        $this->postJson('/api/v1/reports/exports', ['report' => 'profit-and-loss', 'format' => 'xlsx', 'from' => '2026-07-01', 'to' => '2026-09-30', 'rows' => 20,
            'options' => ['c1' => 'previous_year', 'c2' => 'custom', 'c2_from' => '2024-07-01', 'c2_to' => '2024-09-30', 'diff' => 'both']], $h)->assertCreated();
        // A report's Customize choices are recorded with it: the columns in order, the sort, the ageing's periods.
        $this->postJson('/api/v1/reports/exports', ['report' => 'open-invoices', 'format' => 'csv', 'rows' => 3,
            'options' => ['cols' => 'date,number,name,due_date,amount,open_balance,foreign_amount,foreign_open_balance,currency', 'sort' => 'date', 'dir' => 'asc', 'group' => 'name']], $h)->assertCreated();
        $this->postJson('/api/v1/reports/exports', ['report' => 'ar-ageing', 'format' => 'xlsx', 'as_of' => '2026-11-17', 'rows' => 5,
            'options' => ['view' => 'detail', 'interval' => '15', 'periods' => '6', 'group' => 'age']], $h)->assertCreated();

        // Step 12: the reports that had neither export nor print are recorded too, and every report's Filter is recorded
        // with it as the page had it (lib/reportFilters.ts sends exactly the filters the report takes).
        foreach (['by-tag', 'changes', 'financial-health', 'tax-worksheet'] as $report) {
            $this->postJson('/api/v1/reports/exports', ['report' => $report, 'format' => 'csv', 'from' => '2026-11-01', 'to' => '2026-11-30', 'rows' => 3], $h)->assertCreated();
        }
        $this->postJson('/api/v1/reports/exports', ['report' => 'payables-receivables-check', 'format' => 'pdf', 'as_of' => '2026-11-30', 'rows' => 2], $h)->assertCreated();
        $latest = fn () => json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'report_exported'])->orderByDesc('id')->value('after'), true);
        foreach ([
            ['trial-balance', ['account_from' => '6000', 'account_to' => '6999', 'account_type' => 'expense', 'location_id' => $c['dimension'], 'source' => 'bill,expense']],
            ['ap-ageing', ['names' => $c['supplier'], 'number' => 'BILL-0001', 'ref' => 'R-100', 'currency' => 'ETB']],
            ['customer-statement', ['contact_id' => $c['contact'], 'number' => 'INV-0001', 'source' => 'invoice', 'words' => 'coffee', 'amount_min' => '100.00', 'amount_max' => '1050.00']],
            ['sales', ['group' => 'item', 'item_id' => $c['stock_item'], 'salesperson_id' => $c['user'], 'names' => $c['contact']]],
            ['stock-ageing', ['item_id' => $c['stock_item'], 'warehouse_id' => $c['store']]],
            ['custom', ['rows' => 'account', 'account_ids' => $c['rent'], 'subs' => '1', 'account_type' => 'expense', 'tag_id' => $c['tag']]],
            ['changes', ['words' => 'One bag returned']],
            ['tax-worksheet', ['kind' => 'vat', 'side' => 'sales', 'rate' => 'LOCAL5', 'party' => 'Abyssinia', 'number' => 'INV-0001']],
        ] as [$report, $options]) {
            $this->postJson('/api/v1/reports/exports', ['report' => $report, 'format' => 'xlsx', 'from' => '2026-11-01', 'to' => '2026-11-30', 'rows' => 1, 'options' => $options], $h)->assertCreated();
            $this->assertEquals($options, $latest()['options'], "{$report}: its Filter is recorded with the export");
        }

        // A role without reports cannot record one either.
        $sales = $this->createUser('Sales', 'sales@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $sales->getKey(), 'role' => 'sales']);
        $this->app['auth']->forgetGuards();
        $this->actingAs($sales, 'sanctum')->postJson('/api/v1/reports/exports', ['report' => 'sales', 'format' => 'csv', 'rows' => 1], $h)->assertForbidden();
    }
}
