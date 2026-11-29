<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * QuickBooks' report filter by class (and location): two invoices, one to the Retail class (1,000.00) and one with no
 * class (500.00). Filtered by Retail, the profit and loss, trial balance, journal, sales analysis, AR ageing and the
 * invoice list show the Retail one only; the balance sheet says it is filtered. Another company's class, or a location
 * given as a class, is refused.
 */
final class ReportClassFilterTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_every_report_filters_by_class(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $otherClass = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'BLUE', 'name' => 'Blue'], ['X-Company-Id' => $b['company']])->assertCreated()->json('id');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $retail = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RETAIL', 'name' => 'Retail'], $h)->assertCreated()->json('id');
        $version = $this->getJson('/api/v1/company', $h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'form_content' => ['track_classes' => 'transaction']], $h)->assertOk();
        $invoice = fn (?string $class, string $price) => $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-08', 'currency' => 'ETB',
            ...($class ? ['class_id' => $class] : []), 'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $c['sales']]]], $h)->assertCreated()->json('id');
        $mine = $invoice($retail, '1000');
        $this->postJson("/api/v1/invoices/{$mine}/approve", [], $h)->assertOk();
        $plain = $invoice(null, '500');
        $this->postJson("/api/v1/invoices/{$plain}/approve", [], $h)->assertOk();
        $f = "class_id={$retail}";
        $period = 'from=2026-11-01&to=2026-11-30';

        // Profit and loss: the Retail invoice's 1,000.00 of sales only; unfiltered it has both and the fixture's sales.
        $pnl = $this->getJson("/api/v1/reports/profit-and-loss?{$period}&{$f}", $h)->assertOk();
        $this->assertSame('1000.00', $pnl->json('totals.income.current'));
        $this->assertSame('1000.00', $this->getJson("/api/v1/reports/profit-and-loss?{$period}&basis=accrual&{$f}", $h)->json('totals.net_profit.current'));
        $this->assertGreaterThan(1500, (float) $this->getJson("/api/v1/reports/profit-and-loss?{$period}", $h)->json('totals.income.current'));
        $columns = $this->getJson("/api/v1/reports/profit-and-loss/columns?{$period}&by=class&{$f}", $h)->assertOk();
        $this->assertSame('1000.00', $columns->json('totals.income.total'));

        // Trial balance and balance sheet: the class's lines only; the balance sheet says it is filtered.
        $tb = collect($this->getJson("/api/v1/reports/trial-balance?as_of=2026-11-30&{$f}", $h)->assertOk()->json('data'))->keyBy('code');
        $this->assertSame('1000.00', $tb['4000']['credit']);
        $this->assertTrue($this->getJson("/api/v1/reports/balance-sheet?as_of=2026-11-30&{$f}", $h)->assertOk()->json('filtered'));
        $this->assertFalse($this->getJson('/api/v1/reports/balance-sheet?as_of=2026-11-30', $h)->assertOk()->json('filtered'));
        $this->getJson("/api/v1/reports/cash-flow?{$period}&{$f}", $h)->assertOk()->assertJsonPath('filtered', true);

        // Journal: only lines with the class.
        $journal = $this->getJson("/api/v1/reports/journal?{$period}&{$f}", $h)->assertOk()->json('lines');
        $this->assertNotEmpty($journal);
        $this->assertSame(['Retail'], array_values(array_unique(array_column($journal, 'class'))));

        // Sales analysis, AR ageing, the invoice list: the Retail invoice only.
        $this->assertSame('1000.00', $this->getJson("/api/v1/reports/sales?group=contact&{$period}&{$f}", $h)->assertOk()->json('totals.amount'));
        $ageing = $this->getJson("/api/v1/reports/ar-ageing?as_of=2026-11-30&{$f}", $h)->assertOk();
        $this->assertSame([$mine], array_column($ageing->json('documents'), 'id'));
        $this->assertSame('1000.00', $ageing->json('totals.total'));
        $list = $this->getJson("/api/v1/reports/transactions?report=invoices&{$period}&{$f}", $h)->assertOk()->json('rows');
        $this->assertSame([$mine], array_column($list, 'id'));

        // Another company's class, or a location, is not a class of this company.
        $this->getJson("/api/v1/reports/profit-and-loss?{$period}&class_id={$otherClass}", $h)->assertUnprocessable()->assertJsonValidationErrors('class_id');
        $this->getJson("/api/v1/reports/trial-balance?as_of=2026-11-30&class_id={$c['dimension']}", $h)->assertUnprocessable()->assertJsonValidationErrors('class_id');
        $this->getJson("/api/v1/reports/journal?{$period}&location_id={$retail}", $h)->assertUnprocessable()->assertJsonValidationErrors('location_id');
        $this->getJson("/api/v1/reports/ar-ageing?as_of=2026-11-30&class_id=not-a-uuid", $h)->assertUnprocessable()->assertJsonValidationErrors('class_id');
    }
}
