<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 12: the reports' one filter (ReportFilter) on every other report. The statements by a range of account codes
 * and a kind of account (the totals then theirs, the statement saying so); the ageing by name, number, reference and
 * currency; the registers and statements by number, type, words and amount, each line keeping its running balance;
 * sales and purchases by item and salesperson; the stock reports by item and warehouse; the analysis reports by account
 * and tag; the audit log by words. A filter a report does not take, "none" where only ids are taken, a range typed the
 * wrong way round, or another company's id is refused; the saved report keeps what it was saved with.
 */
final class ReportFilterEverywhereTest extends TestCase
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
    }

    /** @return array<string, mixed> */
    private function report(string $uri): array
    {
        return $this->getJson("/api/v1/{$uri}", $this->h)->assertOk()->json();
    }

    private function numberOf(string $documentId): string
    {
        return (string) $this->owner()->table('documents')->where('id', $documentId)->value('number');
    }

    public function test_the_statements_take_a_range_of_account_codes_and_a_kind_of_account(): void
    {
        // The trial balance from 6000 to 6999: those accounts only, each as on the whole trial balance; it says it is filtered.
        $all = collect($this->report('reports/trial-balance?as_of=2026-11-30')['data'])->keyBy('code');
        $range = $this->report('reports/trial-balance?as_of=2026-11-30&account_from=6000&account_to=6999');
        $this->assertTrue($range['filtered']);
        $codes = array_column($range['data'], 'code');
        $this->assertContains('6100', $codes);
        foreach ($range['data'] as $row) {
            $this->assertTrue(strcmp((string) $row['code'], '6000') >= 0 && strcmp((string) $row['code'], '6999') <= 0, "{$row['code']} is in the range");
            $this->assertSame([$all[$row['code']]['debit'], $all[$row['code']]['credit']], [$row['debit'], $row['credit']], "{$row['code']} as on the whole trial balance");
        }
        $this->assertFalse($this->report('reports/trial-balance?as_of=2026-11-30')['filtered']);

        // The profit and loss of the expense accounts: no income, the expenses as they were; the totals theirs.
        $pl = $this->report('reports/profit-and-loss?' . self::PERIOD);
        $expenses = $this->report('reports/profit-and-loss?' . self::PERIOD . '&account_type=expense');
        $this->assertTrue($expenses['filtered']);
        $this->assertSame([], $expenses['sections']['income']);
        $this->assertSame(array_column($pl['sections']['expenses'], 'current', 'code'), array_column($expenses['sections']['expenses'], 'current', 'code'));
        $this->assertSame('0.00', $expenses['totals']['income']['current']);

        // The balance sheet of one account code: its line only, and filtered (so it may not balance).
        $sheet = $this->report('reports/balance-sheet?as_of=2026-11-30&account_from=1000&account_to=1999');
        $this->assertTrue($sheet['filtered']);
        $this->assertSame([], $sheet['sections']['liabilities']);
        // Cash flow and changes in equity take the same filter, and say so.
        $this->assertTrue($this->report('reports/cash-flow?' . self::PERIOD . "&location_id={$this->c['dimension']}")['filtered']);
        $this->assertTrue($this->report('reports/changes-in-equity?' . self::PERIOD . '&account_from=3000')['filtered']);

        // Refused: a range the wrong way round, a code that is not a code, "none" where only ids are taken, a filter the
        // statements do not take.
        $this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-30&account_from=6999&account_to=6000', $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_to');
        $this->getJson('/api/v1/reports/trial-balance?as_of=2026-11-30&account_from=' . urlencode("6000' OR 1=1"), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_from');
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-11-30&location_id=none', $this->h)->assertUnprocessable()->assertJsonValidationErrors('location_id');
        $this->getJson('/api/v1/reports/profit-and-loss?' . self::PERIOD . '&words=rent', $this->h)->assertUnprocessable()->assertJsonValidationErrors('words');
        $this->getJson('/api/v1/reports/profit-and-loss?' . self::PERIOD . '&number=INV-0001', $this->h)->assertUnprocessable()->assertJsonValidationErrors('number');
    }

    public function test_the_ageing_takes_a_name_a_number_their_reference_and_a_currency(): void
    {
        // Payables by the supplier's reference R-100: the posted bill only; the total is what it owes.
        $ap = $this->report('reports/ap-ageing?as_of=2026-11-30&ref=R-100');
        $this->assertSame([$this->c['posted_bill']], array_column($ap['documents'], 'id'));
        $this->assertSame($ap['documents'][0]['amount'], $ap['totals']['total']);
        // Receivables by the invoice's number, in any case.
        $number = $this->numberOf($this->c['invoice']);
        $ar = $this->report('reports/ar-ageing?as_of=2026-11-30&number=' . urlencode(mb_strtolower($number)));
        $this->assertSame([$this->c['invoice']], array_column($ar['documents'], 'id'));
        // By the customer: the same customer's whole balance; in dollars, nothing.
        $this->assertNotEmpty($this->report("reports/ar-ageing?as_of=2026-11-30&names={$this->c['contact']}")['documents']);
        $this->assertSame([], $this->report('reports/ar-ageing?as_of=2026-11-30&currency=USD')['documents']);
        // Narrowed, a total is not the control account's: the line at the foot that sets one against the other is left out.
        $this->assertNull($ap['ledger'], 'by their reference');
        $this->assertNull($ar['ledger'], 'by the number');
        $this->assertNull($this->report("reports/ar-ageing?as_of=2026-11-30&names={$this->c['contact']}")['ledger'], 'by the customer');
        $this->assertNotNull($this->report('reports/ar-ageing?as_of=2026-11-30')['ledger'], 'the whole report');
        $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30&names=none', $this->h)->assertUnprocessable()->assertJsonValidationErrors('names');
        $this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30&item_id=' . $this->c['stock_item'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('item_id');
    }

    public function test_a_register_shows_the_lines_asked_for_each_with_its_running_balance(): void
    {
        $uri = "bank-accounts/{$this->c['bank']}/register?" . self::PERIOD;
        $all = $this->report($uri);
        // 1,000.00 or more in or out: the opening cash journal of 4 Nov; the balances at the start and the end are the account's.
        $big = $this->report("{$uri}&amount_min=1000");
        $this->assertTrue($big['filtered']);
        $this->assertSame([$all['opening'], $all['closing']], [$big['opening'], $big['closing']]);
        $want = collect($all['lines'])->filter(fn (array $l) => bccomp($l['in'], '1000', 2) >= 0 || bccomp($l['out'], '1000', 2) >= 0)->values();
        $this->assertNotEmpty($want);
        $this->assertSame($want->map(fn (array $l) => [$l['line_id'], $l['balance']])->all(), collect($big['lines'])->map(fn (array $l) => [$l['line_id'], $l['balance']])->all());
        // Words in the memo or description: the lines that say "opening cash" (the journal of 4 Nov).
        $said = collect($all['lines'])->filter(fn (array $l) => stripos(($l['memo'] ?? '') . ' ' . ($l['description'] ?? ''), 'opening cash') !== false)->pluck('line_id')->values()->all();
        $this->assertNotEmpty($said);
        $this->assertSame($said, array_column($this->report("{$uri}&words=opening%20cash")['lines'], 'line_id'));
        // By type: the expense of 7 Nov, its balance as on the whole register.
        $expense = $this->report("{$uri}&source=expense")['lines'];
        $this->assertSame(['expense'], array_values(array_unique(array_column($expense, 'type'))));
        $this->assertSame(collect($all['lines'])->firstWhere('line_id', $expense[0]['line_id'])['balance'], $expense[0]['balance']);

        // A customer's statement by type: the payment of 3 Nov, with the running balance it has on the whole statement;
        // the balances before and after are the customer's own. The fixture's credit note is a draft: nothing posted.
        $statement = "customers/{$this->c['contact']}/statement?" . self::PERIOD;
        $whole = $this->report($statement);
        $paid = $this->report("{$statement}&source=payment_received");
        $this->assertTrue($paid['filtered']);
        $this->assertNotEmpty($paid['lines']);
        $this->assertSame([$whole['opening'], $whole['closing']], [$paid['opening'], $paid['closing']]);
        $this->assertSame(['payment'], array_values(array_unique(array_column($paid['lines'], 'source_type'))));
        $this->assertSame(['payment_received'], array_values(array_unique(array_column($paid['lines'], 'type'))));
        $this->assertSame(collect($whole['lines'])->firstWhere('line_id', $paid['lines'][0]['line_id'])['balance'], $paid['lines'][0]['balance']);
        $this->assertSame([], $this->report("{$statement}&source=credit_note")['lines']);
        // A supplier's statement by amount; realized gains by words. A statement takes no tag.
        $this->assertTrue($this->report("suppliers/{$this->c['supplier']}/statement?" . self::PERIOD . '&amount_max=50')['filtered']);
        $this->assertSame('0.00', $this->report('reports/exchange-gains/realized?' . self::PERIOD . '&words=nothing-like-this')['total']);
        $this->getJson("/api/v1/customers/{$this->c['contact']}/statement?" . self::PERIOD . "&tag_id={$this->c['tag']}", $this->h)->assertUnprocessable()->assertJsonValidationErrors('tag_id');
    }

    public function test_sales_and_purchases_take_an_item_a_salesperson_and_a_number(): void
    {
        // The invoice by its number: its 1,000.00 before tax; the credit note (another number) is left out.
        $number = $this->numberOf($this->c['invoice']);
        $this->assertSame('1000.00', $this->report('reports/sales?group=contact&' . self::PERIOD . '&number=' . urlencode($number))['totals']['amount']);
        // No sale of the stock item in November; the owner as salesperson is someone of the company.
        $item = $this->report('reports/sales?group=item&' . self::PERIOD . "&item_id={$this->c['stock_item']}");
        $this->assertTrue($item['filtered']);
        $this->assertSame('0.00', $item['totals']['amount']);
        $this->assertTrue($this->report('reports/sales?group=contact&' . self::PERIOD . "&salesperson_id={$this->c['user']}")['filtered']);
        $this->assertNotSame('0.00', $this->report('reports/purchases?group=contact&' . self::PERIOD . "&names={$this->c['supplier']}")['totals']['amount']);
        // Purchases have no salesperson; an item that is not an id is refused.
        $this->getJson('/api/v1/reports/purchases?group=contact&' . self::PERIOD . "&salesperson_id={$this->c['user']}", $this->h)->assertUnprocessable()->assertJsonValidationErrors('salesperson_id');
        $this->getJson('/api/v1/reports/sales?group=item&' . self::PERIOD . '&item_id=RC-1K', $this->h)->assertUnprocessable()->assertJsonValidationErrors('item_id');
    }

    public function test_the_stock_reports_take_an_item_and_a_warehouse(): void
    {
        // The valuation in the main store: the 20 bags at 50.00; narrowed, there is no difference with the account.
        $store = $this->report("reports/inventory-valuation?as_of=2026-11-30&warehouse_id={$this->c['store']}");
        $this->assertTrue($store['filtered']);
        $this->assertNull($store['difference']);
        $bags = collect($store['rows'])->firstWhere('item_id', $this->c['stock_item']);
        $this->assertSame(['20.00', '1000.00'], [$bags['quantity'], $bags['value']]);
        $this->assertNotNull($this->report('reports/inventory-valuation?as_of=2026-11-30')['difference']);
        // The service item has no stock; the movement and ageing of the bags only.
        $this->assertSame([], $this->report("reports/inventory-valuation?as_of=2026-11-30&item_id={$this->c['item']}")['rows']);
        $this->assertCount(1, $this->report('reports/stock-movement?' . self::PERIOD . "&item_id={$this->c['stock_item']}")['rows']);
        $this->assertCount(1, $this->report("reports/stock-ageing?as_of=2026-11-30&item_id={$this->c['stock_item']}&warehouse_id={$this->c['store']}")['rows']);
        $this->getJson("/api/v1/reports/stock-ageing?as_of=2026-11-30&names={$this->c['contact']}", $this->h)->assertUnprocessable()->assertJsonValidationErrors('names');
    }

    public function test_the_analysis_reports_take_accounts_and_a_tag_and_the_audit_log_words(): void
    {
        // Budget against actuals for rent alone; for sales alone, no rent.
        $rent = $this->report("reports/budget-vs-actuals?budget_id={$this->c['budget']}&account_ids={$this->c['rent']}");
        $this->assertTrue($rent['filtered']);
        $this->assertSame([$this->c['rent']], array_column($rent['sections']['expenses'], 'account_id'));
        $sales = $this->report("reports/budget-vs-actuals?budget_id={$this->c['budget']}&account_ids={$this->c['sales']}");
        $this->assertSame([], $sales['sections']['expenses']);
        // Profit by tag, by location, the custom report: filtered, and say so.
        $this->assertTrue($this->report('reports/by-tag?' . self::PERIOD . "&account_ids={$this->c['rent']}")['filtered']);
        $this->assertTrue($this->report('reports/profit-by-dimension?kind=location&' . self::PERIOD . "&tag_id={$this->c['tag']}")['filtered']);
        $custom = $this->report('reports/custom?' . self::PERIOD . "&rows=account&account_ids={$this->c['rent']}");
        $this->assertTrue($custom['filtered']);
        $this->assertSame(['6100'], array_values(array_unique(array_column($custom['rows'], 'code'))));

        // The audit log by words: the invoice's number, in any case: the invoice's own records, and any that name it.
        $number = $this->numberOf($this->c['invoice']);
        $log = $this->report('audit-log?words=' . urlencode(mb_strtolower($number)));
        $this->assertTrue($log['filtered']);
        $this->assertContains($this->c['invoice'], array_column($log['data'], 'subject_id'));
        foreach ($log['data'] as $e) {
            $this->assertTrue($e['subject_id'] === $this->c['invoice'] || stripos(json_encode([$e['reason'], $e['before'], $e['after'], $e['document']], JSON_UNESCAPED_UNICODE), $number) !== false,
                "entry {$e['id']} names {$number}");
        }
        $this->assertTrue($this->report('audit-log?group=document_changes&words=' . urlencode('nothing-like-this'))['filtered']);
        $this->getJson('/api/v1/audit-log?names=' . $this->c['contact'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('names');
    }

    public function test_a_saved_report_keeps_its_filter_and_refuses_what_its_report_does_not_take(): void
    {
        $save = fn (string $report, array $options) => $this->postJson('/api/v1/saved-reports', ['name' => 'Filtered', 'report' => $report, 'period' => 'last_month', 'options' => $options], $this->h);
        $kept = ['account_from' => '6000', 'account_to' => '6999', 'location_id' => $this->c['dimension'], 'rows' => 'non_zero'];
        $this->assertEquals($kept, $save('trial-balance', $kept)->assertCreated()->json('options'));
        $stock = ['item_id' => $this->c['stock_item'], 'warehouse_id' => $this->c['store']];
        $this->assertEquals($stock, $save('stock-ageing', $stock)->assertCreated()->json('options'));
        $sales = ['group' => 'item', 'item_id' => $this->c['stock_item'], 'salesperson_id' => $this->c['user']];
        $this->assertEquals($sales, $save('sales', $sales)->assertCreated()->json('options'));
        // A filter the report does not take is not kept; "none" where ids only are taken, and a range the wrong way round, are refused.
        $this->assertEquals(['group' => 'contact'], $save('sales', ['group' => 'contact', 'words' => 'rent'])->assertCreated()->json('options'));
        $save('ar-ageing', ['names' => 'none'])->assertUnprocessable()->assertJsonValidationErrors('options.names');
        $save('balance-sheet', ['account_from' => '6999', 'account_to' => '6000'])->assertUnprocessable()->assertJsonValidationErrors('options.account_to');
    }
}
