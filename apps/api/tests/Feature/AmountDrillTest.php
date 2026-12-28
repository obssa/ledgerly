<?php

declare(strict_types=1);

namespace Tests\Feature;

use Brick\Math\BigDecimal;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * An amount opens the lines behind it, and the list that opens ends in the amount that was clicked. Here, the reports
 * that do not open the general ledger (those are in ReportFilterTest): the ageing (a period of a customer or supplier
 * is their open items of that period), the VAT worksheet (a rate is its documents' amounts at that rate), the sales and
 * purchases analysis (a row is its documents), the stock valuation (a value is where the bin card ends) and the
 * payables and receivables check (a ledger figure is the account's balance for that name). The fixture company's
 * November, plus a sale of 2,000.00 and a bill of 1,000.00 at VAT 15%.
 */
final class AmountDrillTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private const PERIOD = 'from=2026-11-01&to=2026-11-30';

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
        $vat15 = $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => 'VAT15'])->value('id');
        $sale = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '4', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $vat15]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$sale}/approve", [], $this->h)->assertOk();
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-13', 'currency' => 'ETB', 'reference' => 'GEN-9',
            'lines' => [['description' => 'Generator service', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $vat15]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();
    }

    /** @param iterable<array<string, mixed>> $rows */
    private static function sum(iterable $rows, string $column): string
    {
        $t = BigDecimal::zero();
        foreach ($rows as $r) {
            $t = $t->plus((string) $r[$column]);
        }

        return (string) $t->toScale(2);
    }

    private static function neg(string $v): string
    {
        return $v === '0.00' ? $v : (str_starts_with($v, '-') ? substr($v, 1) : "-{$v}");
    }

    public function test_an_ageing_period_is_the_open_items_of_that_party_and_period(): void
    {
        foreach (['ar-ageing', 'ap-ageing'] as $report) {
            $a = $this->getJson("/api/v1/reports/{$report}?as_of=2026-11-30", $this->h)->assertOk();
            $this->assertNotEmpty($a->json('rows'), $report);
            $documents = collect($a->json('documents'));
            $credits = collect($a->json('not_applied'));
            foreach ($a->json('rows') as $row) {
                $across = BigDecimal::zero();
                foreach ($a->json('buckets') as $bucket) {
                    // The detail narrowed to the party and the period lists these, and ends in their sum.
                    $this->assertSame($row[$bucket], self::sum($documents->where('contact_id', $row['contact_id'])->where('bucket', $bucket), 'amount'), "{$report} {$row['name']} {$bucket}");
                    $across = $across->plus($row[$bucket]);
                }
                $this->assertSame($row['not_applied'], self::sum($credits->where('contact_id', $row['contact_id']), 'amount'), "{$report} {$row['name']} not applied");
                // The party's total: the periods, the credits not applied, a revaluation (169) and what else the ledger holds for them.
                $this->assertSame($row['total'], (string) $across->plus($row['not_applied'])->plus($row['unrealised'])->plus($row['other'])->toScale(2), "{$report} {$row['name']} total");
            }
        }
    }

    public function test_a_vat_rate_is_its_documents_amounts_at_that_rate(): void
    {
        $s = $this->getJson('/api/v1/tax/worksheet?kind=vat&' . self::PERIOD, $this->h)->assertOk();
        foreach (['sales', 'purchases'] as $side) {
            $this->assertNotEmpty($s->json("{$side}.rates"), $side);
            $documents = collect($s->json("{$side}.documents"));
            foreach ($s->json("{$side}.rates") as $rate) {
                $at = $documents->filter(fn ($d) => isset($d['by_rate'][$rate['code']]))->map(fn ($d) => $d['by_rate'][$rate['code']]);
                $this->assertNotEmpty($at->all(), "{$side} {$rate['code']}");
                $this->assertSame($rate['taxable'], self::sum($at, 'taxable'), "{$side} {$rate['code']} taxable");
                $this->assertSame($rate['tax'], self::sum($at, 'tax'), "{$side} {$rate['code']} tax");
            }
            // And a document's rates add up to the document.
            foreach ($documents as $d) {
                $this->assertSame($d['taxable'], self::sum($d['by_rate'], 'taxable'), "{$side} {$d['number']}");
                $this->assertSame($d['tax'], self::sum($d['by_rate'], 'tax'), "{$side} {$d['number']}");
            }
        }
        // The sale of this test is the one document at VAT 15%: 2,000.00 and 300.00 of tax.
        $vat = collect($s->json('sales.rates'))->firstWhere('code', 'VAT15');
        $this->assertSame(['2000.00', '300.00'], [$vat['taxable'], $vat['tax']]);
    }

    public function test_a_row_of_the_sales_or_purchases_analysis_is_its_documents(): void
    {
        $this->postJson("/api/v1/invoices/{$this->c['credit_note']}/approve", [], $this->h)->assertOk();
        $this->postJson("/api/v1/bills/{$this->c['supplier_credit']}/approve", [], $this->h)->assertOk();
        foreach (['sales' => ['contact', 'item', 'month', 'salesperson'], 'purchases' => ['contact', 'item', 'month']] as $side => $groups) {
            foreach ($groups as $group) {
                $report = $this->getJson("/api/v1/reports/{$side}?group={$group}&" . self::PERIOD, $this->h)->assertOk();
                $this->assertNull($report->json('detail'), 'no row asked for, no documents listed');
                $this->assertNotEmpty($report->json('rows'), "{$side} by {$group}");
                foreach ($report->json('rows') as $row) {
                    $key = $row['key'] ?? 'none';
                    $r = $this->getJson("/api/v1/reports/{$side}?group={$group}&row={$key}&" . self::PERIOD, $this->h)->assertOk();
                    $what = "{$side} by {$group}: {$row['label']}";
                    $this->assertSame($row['amount'], $r->json('detail.amount'), $what);
                    $this->assertSame($row['tax'], $r->json('detail.tax'), $what);
                    $this->assertSame($row['documents'], $r->json('detail.count'), $what);
                    $this->assertSame($row['amount'], self::sum($r->json('detail.documents'), 'amount'), $what);
                    $this->assertSame($row['tax'], self::sum($r->json('detail.documents'), 'tax'), $what);
                    // The report itself is as it was without the row.
                    $this->assertSame($report->json('rows'), $r->json('rows'), $what);
                }
            }
        }
    }

    public function test_a_row_is_checked_and_another_companys_row_reads_nothing(): void
    {
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('other@example.test', 'Harar Traders');
        $this->actingAs($userA, 'sanctum');
        $url = fn (string $side, string $group, string $row) => "/api/v1/reports/{$side}?" . http_build_query(['group' => $group, 'row' => $row, 'from' => '2026-11-01', 'to' => '2026-11-30']);

        // Another company's customer, supplier, item or user: refused, nothing listed.
        foreach ([['sales', 'contact', $b['contact']], ['purchases', 'contact', $b['supplier']], ['sales', 'item', $b['stock_item']], ['sales', 'salesperson', $b['user']]] as [$side, $group, $id]) {
            $r = $this->getJson($url($side, $group, $id), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
            $this->assertNull($r->json('detail'));
        }
        // A row is an id, a month or "none", and only where the report has such a row.
        $this->getJson($url('sales', 'contact', 'none'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
        $this->getJson($url('sales', 'month', $this->c['contact']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
        $this->getJson($url('sales', 'contact', '2026-11'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
        $this->getJson($url('sales', 'month', '2026-13'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
        $this->getJson($url('sales', 'item', "none' OR 1=1"), $this->h)->assertUnprocessable()->assertJsonValidationErrors('row');
        // A month outside the period lists nothing: the period still holds.
        $this->getJson($url('sales', 'month', '2026-10'), $this->h)->assertOk()->assertJsonPath('detail.amount', '0.00')->assertJsonPath('detail.documents', []);
        // And company A's own customer still opens.
        $this->getJson($url('sales', 'contact', $this->c['contact']), $this->h)->assertOk()->assertJsonPath('detail.row', $this->c['contact']);
    }

    public function test_a_stock_value_is_where_the_bin_card_ends(): void
    {
        $v = $this->getJson('/api/v1/reports/inventory-valuation?as_of=2026-11-30', $this->h)->assertOk();
        $this->assertNotEmpty($v->json('rows'));
        foreach ($v->json('rows') as $row) {
            $card = $this->getJson('/api/v1/reports/bin-card?' . http_build_query(['item_id' => $row['item_id'], 'warehouse_id' => $row['warehouse_id'], 'from' => '1900-01-01', 'to' => '2026-11-30']), $this->h)->assertOk();
            $moves = $card->json('moves');
            $end = $moves === [] ? $card->json('opening') : ['quantity' => end($moves)['balance_qty'], 'value' => end($moves)['balance_value']];
            $this->assertSame([$row['quantity'], $row['value']], [$end['quantity'], $end['value']], $row['name']);
            // The same card from a later start is brought forward from the value at the day before.
            $later = $this->getJson('/api/v1/reports/bin-card?' . http_build_query(['item_id' => $row['item_id'], 'warehouse_id' => $row['warehouse_id'], 'from' => '2026-12-01', 'to' => '2026-12-31']), $this->h)->assertOk();
            $this->assertSame($row['value'], $later->json('opening.value'), $row['name']);
        }
    }

    public function test_a_ledger_figure_of_the_payables_and_receivables_check_is_the_accounts_balance(): void
    {
        $check = $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $this->h)->assertOk();
        $closing = fn (array $q) => (string) $this->getJson('/api/v1/reports/general-ledger?' . http_build_query(['from' => '1900-01-01', 'to' => '2026-11-30', ...$q]), $this->h)->assertOk()->json('totals.closing');
        foreach ($check->json('accounts') as $a) {
            // The ledger shows debits less credits; the check shows payables as what is owed.
            $natural = fn (string $v) => $a['side'] === 'payable' ? self::neg($v) : $v;
            $this->assertSame($a['ledger'], $natural($closing(['account_id' => $a['account_id']])), $a['side']);
            $this->assertSame($a['no_contact']['total'], $natural($closing(['account_id' => $a['account_id'], 'contact_id' => 'none'])), "{$a['side']} with no name");
            foreach ($a['contacts'] as $c) {
                $this->assertSame($c['ledger'], $natural($closing(['account_id' => $a['account_id'], 'contact_id' => $c['contact_id']])), "{$a['side']} {$c['name']}");
            }
        }
    }
}
