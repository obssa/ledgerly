<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 10 (119): budgets, and Budget vs Actuals. The company's fiscal year runs July to
 * June (Gregorian), so November 2026 is period 5 of 2026/27. A budget for the year plans 1,200.00 of sales and 500.00
 * of rent in November; the fixtures posted that month's sales and rent, which the report sets beside it, and the totals
 * match the profit and loss. A budget for the next year pre-filled from this year's actual figures, and a copy of the
 * first, carry the same amounts; a budget by location is kept one location at a time. Names are one of a kind; only
 * income and expense accounts are budgeted; every change is audited; another company finds none of it.
 */
final class BudgetTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_a_budget_is_kept_per_account_and_period_and_set_beside_the_actual_figures(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-02 09:00:00', 'UTC'));
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];

        $list = $this->getJson('/api/v1/budgets', $h)->assertOk()->assertJsonPath('can.manage', true)->json();
        $this->assertSame(['2025-07-01', '2026-07-01', '2027-07-01', '2028-07-01'], array_column($list['years'], 'start'));
        $this->assertSame(['Fixture budget'], array_column($list['data'], 'name'));   // CompanyFixtures' budget, rent in July

        $this->postJson('/api/v1/budgets', ['name' => 'Plan', 'fiscal_year_start' => '2026-08-01'], $h)->assertUnprocessable()->assertJsonValidationErrors('fiscal_year_start');
        $this->postJson('/api/v1/budgets', ['name' => 'Plan', 'fiscal_year_start' => '2031-07-01'], $h)->assertUnprocessable()->assertJsonValidationErrors('fiscal_year_start');
        $plan = $this->postJson('/api/v1/budgets', ['name' => 'Plan 2026/27', 'fiscal_year_start' => '2026-07-01'], $h)->assertCreated()
            ->assertJsonPath('year', '2026/27')->assertJsonPath('periods.4.label', 'November 2026')->assertJsonPath('lines', [])->json('id');
        $this->postJson('/api/v1/budgets', ['name' => ' plan 2026/27 ', 'fiscal_year_start' => '2027-07-01'], $h)->assertUnprocessable()->assertJsonValidationErrors('name');

        $twelve = fn (array $at) => array_replace(array_fill(0, 12, null), $at);
        $this->putJson("/api/v1/budgets/{$plan}", ['lines' => [['account_id' => $c['bank'], 'amounts' => $twelve([4 => '1'])]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/budgets/{$plan}", ['lines' => [['account_id' => $c['sales'], 'amounts' => [1, 2]]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.amounts');
        $saved = $this->putJson("/api/v1/budgets/{$plan}", ['lines' => [
            ['account_id' => $c['sales'], 'amounts' => $twelve([4 => '1200', 5 => '1200.50'])],
            ['account_id' => $c['rent'], 'amounts' => $twelve([4 => '500', 6 => '0'])],
        ]], $h)->assertOk()->json('lines');
        $this->assertCount(2, $saved);
        $sales = collect($saved)->firstWhere('account_id', $c['sales']);
        $this->assertSame(['1200.00', '1200.50'], [$sales['amounts'][4], $sales['amounts'][5]]);
        $this->assertNull(collect($saved)->firstWhere('account_id', $c['rent'])['amounts'][6]);   // a zero is no amount

        // Budget vs actuals for November: the actual figures are the profit and loss's.
        $pl = $this->getJson('/api/v1/reports/profit-and-loss?from=2026-11-01&to=2026-11-30', $h)->assertOk()->json('totals');
        $r = $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}&from_period=5&to_period=5", $h)->assertOk()->json();
        $this->assertSame(['2026-11-01', '2026-11-30', 'Plan 2026/27'], [$r['from'], $r['to'], $r['budget']['name']]);
        $this->assertSame([$pl['income']['current'], '1200.00'], [$r['totals']['income']['total']['actual'], $r['totals']['income']['total']['budget']]);
        $this->assertSame($pl['net_profit']['current'], $r['totals']['net_income']['total']['actual']);
        $income = collect($r['sections']['income'])->firstWhere('account_id', $c['sales']);
        $this->assertNotSame('0.00', $income['total']['actual']);
        $this->assertEqualsWithDelta((float) $income['total']['actual'] / 12, (float) $income['total']['pct'], 0.051);
        $this->assertSame(bcsub($income['total']['actual'], '1200.00', 2), $income['total']['over']);
        $rent = collect($r['sections']['expenses'])->firstWhere('account_id', $c['rent']);
        $this->assertSame(['500.00', bcsub($rent['total']['actual'], '500.00', 2)], [$rent['total']['budget'], $rent['total']['over']]);
        // By month: a column per period, adding up to the total.
        $m = $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}&from_period=5&to_period=6&months=1", $h)->assertOk()->json();
        $this->assertSame([5, 6], array_column($m['columns'], 'period'));
        $this->assertSame(['1200.00', '1200.50', '2400.50'], [$m['totals']['income']['cells'][0]['budget'], $m['totals']['income']['cells'][1]['budget'], $m['totals']['income']['total']['budget']]);
        $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}&from_period=6&to_period=5", $h)->assertUnprocessable()->assertJsonValidationErrors('to_period');

        // Next year from this year's actual figures, period for period; and a copy of the plan.
        $next = $this->postJson('/api/v1/budgets', ['name' => 'Plan 2027/28', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'actuals'], $h)->assertCreated()->json();
        $this->assertSame($income['total']['actual'], collect($next['lines'])->firstWhere('account_id', $c['sales'])['amounts'][4]);
        $this->assertSame($rent['total']['actual'], collect($next['lines'])->firstWhere('account_id', $c['rent'])['amounts'][4]);
        $copy = $this->postJson('/api/v1/budgets', ['name' => 'Plan copy', 'fiscal_year_start' => '2026-07-01', 'prefill' => 'budget', 'from_budget_id' => $plan], $h)->assertCreated()->json();
        $byAccount = fn (array $lines) => collect($lines)->sortBy('account_id')->values()->all();
        $this->assertSame($byAccount($saved), $byAccount($copy['lines']));

        // By location, one location at a time.
        $byLocation = $this->postJson('/api/v1/budgets', ['name' => 'By branch', 'fiscal_year_start' => '2026-07-01', 'subdivide' => 'location'], $h)->assertCreated()->json('id');
        $this->postJson('/api/v1/budgets', ['name' => 'By branch copy', 'fiscal_year_start' => '2026-07-01', 'prefill' => 'budget', 'from_budget_id' => $byLocation], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('from_budget_id');
        $this->putJson("/api/v1/budgets/{$byLocation}", ['lines' => [['account_id' => $c['rent'], 'amounts' => $twelve([4 => '300'])]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('dimension_id');
        $this->putJson("/api/v1/budgets/{$byLocation}", ['dimension_id' => $b['dimension'], 'lines' => [['account_id' => $c['rent'], 'amounts' => $twelve([4 => '300'])]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('dimension_id');
        $this->putJson("/api/v1/budgets/{$byLocation}", ['dimension_id' => $c['dimension'], 'lines' => [['account_id' => $c['rent'], 'amounts' => $twelve([4 => '300'])]]], $h)
            ->assertOk()->assertJsonPath('lines.0.dimension_id', $c['dimension']);
        $hq = $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$byLocation}&from_period=5&to_period=5&dimension_id={$c['dimension']}", $h)->assertOk()->json();
        $this->assertSame(['0.00', '300.00'], [$hq['totals']['expenses']['total']['actual'], $hq['totals']['expenses']['total']['budget']]);   // nothing posted to HQ
        $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}&dimension_id={$c['dimension']}", $h)->assertUnprocessable()->assertJsonValidationErrors('dimension_id');

        // Renamed, and audited; deleted, and audited.
        $this->putJson("/api/v1/budgets/{$plan}", ['name' => 'Plan copy'], $h)->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->putJson("/api/v1/budgets/{$plan}", ['name' => 'Plan 2026/27 (approved)'], $h)->assertOk()->assertJsonPath('name', 'Plan 2026/27 (approved)');
        $this->assertCount(5, $this->getJson('/api/v1/budgets', $h)->assertOk()->json('data'));
        $this->deleteJson("/api/v1/budgets/{$copy['id']}", [], $h)->assertOk();
        $this->getJson("/api/v1/budgets/{$copy['id']}", $h)->assertNotFound();
        $audit = fn (string $id, string $action) => $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => $action])->count();
        $this->assertSame([1, 2, 1], [$audit($plan, 'budget_created'), $audit($plan, 'budget_updated'), $audit($copy['id'], 'budget_deleted')]);
        // The accounts whose amounts changed, by code and name: the log is read by people, not by ids.
        $lines = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $plan, 'action' => 'budget_updated'])
            ->orderBy('id')->value('after'), true);
        $this->assertNotEmpty($lines);
        foreach (array_keys($lines) as $key) {
            $this->assertDoesNotMatchRegularExpression('/^[0-9a-f]{8}-/', (string) $key, 'an account by its code and name');
        }
        $this->assertSame(0, $this->owner()->table('budget_lines')->where('budget_id', $copy['id'])->count());

        // Another company finds none of it.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $own = $this->getJson('/api/v1/budgets', $hb)->assertOk()->json('data');
        $this->assertSame(['Fixture budget'], array_column($own, 'name'));
        $this->getJson("/api/v1/budgets/{$plan}", $hb)->assertNotFound();
        $this->putJson("/api/v1/budgets/{$plan}", ['name' => 'Taken'], $hb)->assertNotFound();
        $this->deleteJson("/api/v1/budgets/{$plan}", [], $hb)->assertNotFound();
        $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}", $hb)->assertUnprocessable()->assertJsonValidationErrors('budget_id');
        $this->postJson('/api/v1/budgets', ['name' => 'Copied', 'fiscal_year_start' => '2026-07-01', 'prefill' => 'budget', 'from_budget_id' => $plan], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('from_budget_id');
        $this->getJson('/api/v1/reports/budget-vs-actuals', $hb)->assertOk()->assertJsonPath('budget.id', $own[0]['id']);
        // With no budget left, the report says so.
        $this->deleteJson("/api/v1/budgets/{$own[0]['id']}", [], $hb)->assertOk();
        $this->getJson('/api/v1/reports/budget-vs-actuals', $hb)->assertOk()->assertJsonPath('budget', null)->assertJsonPath('budgets', []);
    }

    /**
     * "Draft it for me" (the assistant, step 9): next year from this year plus 10%, from the last twelve months' average
     * (December 2025 to November 2026, the months ended before today), and from this year's shape scaled to an income
     * target of 50,000.00, which income then comes to exactly. A year with no income before it has nothing to scale. The
     * person still saves what they keep; each draft is audited with how it was made. Budget vs actuals estimates where
     * the year ends at the pace of the five periods ended (July to November). With the assistant switched off neither
     * is offered; another company's draft is made from its own books only.
     */
    public function test_the_assistant_drafts_a_budget_from_the_books_and_says_where_the_year_ends(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-02 09:00:00', 'UTC'));
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $halfUp = fn (string $x) => bcadd($x, str_starts_with($x, '-') ? '-0.005' : '0.005', 2);
        $all = fn (array $lines) => collect($lines)->flatMap(fn ($l) => collect($l['amounts'])->filter()->map(fn ($a, $p) => [$l['account_id'], $p, $a]))->values();
        $sum = fn (array $lines, array $ids) => $all($lines)->filter(fn ($x) => in_array($x[0], $ids, true))->reduce(fn ($s, $x) => bcadd($s, $x[2], 2), '0.00');
        $accounts = collect($this->getJson('/api/v1/accounts', $h)->assertOk()->json('data'));
        $incomeIds = $accounts->where('type', 'income')->pluck('id')->all();
        $costIds = $accounts->where('type', 'expense')->pluck('id')->all();

        $before = $this->postJson('/api/v1/budgets', ['name' => 'As this year', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'actuals'], $h)->assertCreated()->json('lines');
        $this->assertNotSame('0.00', $sum($before, $incomeIds));

        // This year plus 10%, amount for amount.
        $this->postJson('/api/v1/budgets', ['name' => 'Grow', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'grow'], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('change_percent');
        $this->postJson('/api/v1/budgets', ['name' => 'Grow', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'grow', 'change_percent' => '-101'], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('change_percent');
        $grow = $this->postJson('/api/v1/budgets', ['name' => 'Grow', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'grow', 'change_percent' => '10'], $h)->assertCreated()->json();
        $this->assertSame($all($before)->map(fn ($x) => [$x[0], $x[1], $halfUp(bcmul($x[2], '1.1', 4))])->sortBy(fn ($x) => $x[0] . $x[1])->values()->all(),
            $all($grow['lines'])->sortBy(fn ($x) => $x[0] . $x[1])->values()->all());

        // The last twelve months, spread evenly: the same in each period, adding up to the profit and loss of those months.
        $average = $this->postJson('/api/v1/budgets', ['name' => 'Average', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'average'], $h)->assertCreated()->json();
        $pl = $this->getJson('/api/v1/reports/profit-and-loss?from=2025-12-01&to=2026-11-30', $h)->assertOk()->json('totals');
        $this->assertSame($pl['income']['current'], $sum($average['lines'], $incomeIds));
        $this->assertSame(bcadd($pl['cost_of_sales']['current'], $pl['expenses']['current'], 2), $sum($average['lines'], $costIds));
        foreach ($average['lines'] as $l) {
            $this->assertCount(1, array_unique(array_slice($l['amounts'], 0, 11)), 'one amount for periods one to eleven');
        }

        // This year's shape scaled to 50,000.00 of income: income is exactly that, costs move by the same factor.
        $this->postJson('/api/v1/budgets', ['name' => 'Target', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'target', 'target_income' => '0'], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('target_income');
        $target = $this->postJson('/api/v1/budgets', ['name' => 'Target', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'target', 'target_income' => '50000'], $h)->assertCreated()->json();
        $this->assertSame('50000.00', $sum($target['lines'], $incomeIds));
        $factor = bcdiv('50000', $sum($before, $incomeIds), 10);
        $rentBefore = collect($before)->firstWhere('account_id', $c['rent'])['amounts'][4];
        $this->assertSame($halfUp(bcmul($rentBefore, $factor, 4)), collect($target['lines'])->firstWhere('account_id', $c['rent'])['amounts'][4]);
        // 2025/26 had no income to scale from.
        $this->postJson('/api/v1/budgets', ['name' => 'Target early', 'fiscal_year_start' => '2026-07-01', 'prefill' => 'target', 'target_income' => '50000'], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('target_income');

        $audit = fn (string $id) => json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => 'budget_created'])->value('after'), true);
        $this->assertSame(['grow', '2026-07-01', '2027-06-30', '10'], [$audit($grow['id'])['prefill'], $audit($grow['id'])['drafted_from'], $audit($grow['id'])['drafted_to'], $audit($grow['id'])['change_percent']]);
        $this->assertSame(['2025-12-01', '2026-11-30'], [$audit($average['id'])['drafted_from'], $audit($average['id'])['drafted_to']]);
        $this->assertSame('50000', $audit($target['id'])['target_income']);

        // At this pace: July to November have ended; the year ends at twelve fifths of them.
        $plan = $this->postJson('/api/v1/budgets', ['name' => 'This year', 'fiscal_year_start' => '2026-07-01', 'prefill' => 'actuals'], $h)->assertCreated()->json('id');
        $pace = $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}", $h)->assertOk()->json('pace');
        $soFar = $this->getJson('/api/v1/reports/profit-and-loss?from=2026-07-01&to=2026-11-30', $h)->assertOk()->json('totals');
        $this->assertSame([5, 'November 2026', $soFar['income']['current']], [$pace['done'], $pace['through'], $pace['income']['so_far']]);
        $this->assertSame($halfUp(bcdiv(bcmul($soFar['income']['current'], '12', 4), '5', 4)), $pace['income']['year_end']);
        $this->assertSame(bcsub($pace['income']['year_end'], $pace['costs']['year_end'], 2), $pace['net_income']['year_end']);
        $this->assertSame($soFar['net_profit']['current'], $pace['net_income']['so_far']);
        $this->assertNull($this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$grow['id']}", $h)->assertOk()->json('pace'));   // its year has not begun

        // Switched off: no drafting, no estimate.
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $h)->json('version'), 'assistant' => ['enabled' => false]], $h)->assertOk();
        $this->postJson('/api/v1/budgets', ['name' => 'Off', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'grow', 'change_percent' => '5'], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('prefill');
        $this->assertNull($this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}", $h)->assertOk()->json('pace'));
        $this->postJson('/api/v1/budgets', ['name' => 'Still fine', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'actuals'], $h)->assertCreated();

        // Another company drafts from its own books only.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = $this->postJson('/api/v1/budgets', ['name' => 'Grow', 'fiscal_year_start' => '2027-07-01', 'prefill' => 'grow', 'change_percent' => '10'], $hb)->assertCreated()->json('lines');
        $this->assertNotEmpty($theirs);
        $this->assertSame([], array_values(array_intersect(array_column($theirs, 'account_id'), array_column($grow['lines'], 'account_id'))));
    }
}
