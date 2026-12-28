<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 6: the close checklist. The fixtures leave work open on 10 Nov: the bank is not reconciled, two statement
 * lines wait, drafts and a journal request are dated before then. Stock agrees with the inventory account.
 */
final class CloseChecklistTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_the_checklist_says_what_is_left_and_the_close_keeps_what_it_said(): void
    {
        $list = $this->getJson('/api/v1/close-checklist?period_end=2026-11-10', $this->h)->assertOk()->assertJsonPath('period_end', '2026-11-10');
        $items = collect($list->json('items'))->keyBy('key');
        $this->assertSame(['opening_locked', 'banks_reconciled', 'statement_lines', 'stock_valued', 'receivables_payables', 'unapplied_credits', 'wrong_side', 'suspense', 'open_documents', 'journal_requests',
            'unusual_entries', 'depreciation', 'undeposited', 'foreign_revalued', 'tax_return', 'balanced'], $items->keys()->all());
        $this->assertSame('warn', $items['banks_reconciled']['status']);
        $this->assertContains("/banking/{$this->c['bank']}/reconcile", array_column($items['banks_reconciled']['items'], 'link'));
        $this->assertSame(['warn', 'statement line'], [$items['statement_lines']['status'], substr($items['statement_lines']['detail'], 2, 14)]);
        $this->assertSame('ok', $items['stock_valued']['status'], $items['stock_valued']['detail']);
        $this->assertSame('/reports/payables-receivables-check?as_of=2026-11-10', $items['receivables_payables']['link']);
        $this->assertSame('warn', $items['open_documents']['status']);
        $this->assertSame('warn', $items['journal_requests']['status']);
        $this->assertSame('ok', $items['balanced']['status']);
        $this->assertSame('/opening-balances', $items['opening_locked']['link']);   // 168: open until an owner or admin locks them
        $this->assertSame($items->where('status', '!=', 'ok')->count(), $list->json('warnings'));

        // Closing is not blocked; the record keeps which items were open.
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-11-10'], $this->h)->assertOk();
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $this->c['company'], 'action' => 'period_closed'])->value('after'), true);
        $this->assertContains('banks_reconciled', $after['checklist_warnings']);
        $this->assertNotContains('balanced', $after['checklist_warnings']);
        $this->getJson('/api/v1/close-checklist?period_end=2026-11-10', $this->h)->assertOk()->assertJsonPath('books_closed_until', '2026-11-10');
    }

    public function test_the_assistant_adds_credits_sides_suspense_unusual_entries_foreign_balances_and_tax(): void
    {
        $at = fn () => collect($this->getJson('/api/v1/close-checklist?period_end=2026-11-30', $this->h)->assertOk()->json('items'))->keyBy('key');
        $before = $at();
        $this->assertSame('ok', $before['suspense']['status'], $before['suspense']['detail']);
        // The fixture's own manual journal into the bank (4 Nov) is one already.
        $this->assertContains("/journal/{$this->c['entry']}", array_column($before['unusual_entries']['items'], 'link'));

        // Credits not set against anything: as many as the books hold, each linked to its document.
        $open = $this->owner()->table('documents')->where('company_id', $this->c['company'])->whereIn('type', ['credit_note', 'vendor_credit'])
            ->whereIn('status', ['posted', 'part_paid'])->where('amount_due', '>', 0)->where('issue_date', '<=', '2026-11-30')->count();
        $this->assertSame($open === 0 ? 'ok' : 'warn', $before['unapplied_credits']['status']);
        $this->assertCount(min($open, 10), $before['unapplied_credits']['items']);
        foreach ($before['unapplied_credits']['items'] as $i) {
            $this->assertMatchesRegularExpression('#^/(invoices|bills)/[0-9a-f-]{36}$#', $i['link']);
        }

        // An income account in debit, a suspense account holding money, a manual journal straight out of the bank.
        $odd = (string) $this->postJson('/api/v1/accounts', ['code' => '4987', 'name' => 'Other income', 'type' => 'income'], $this->h)->assertCreated()->json('id');
        $suspense = (string) $this->postJson('/api/v1/accounts', ['code' => '1987', 'name' => 'Suspense', 'type' => 'asset'], $this->h)->assertCreated()->json('id');
        $journal = fn (string $date, string $debit, string $credit, string $amount) => (string) $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Checked at month end',
            'lines' => [['account_id' => $debit, 'debit' => $amount], ['account_id' => $credit, 'credit' => $amount]]], $this->h)->assertCreated()->json('id');
        $journal('2026-11-20', $odd, $this->c['rent'], '300');
        $journal('2026-11-21', $suspense, $this->c['rent'], '200');
        $cash = $journal('2026-11-22', $this->c['rent'], $this->c['bank'], '12000');

        $after = $at();
        $side = collect($after['wrong_side']['items'])->firstWhere('id', $odd);
        $this->assertSame(['warn', '4987 Other income'], [$after['wrong_side']['status'], $side['label'] ?? null]);
        $this->assertStringStartsWith('in debit by 300.00', $side['note']);
        $this->assertSame(['warn', [['1987 Suspense', '200.00 ETB']]], [$after['suspense']['status'], array_map(fn ($i) => [$i['label'], $i['note']], $after['suspense']['items'])]);
        $this->assertSame('warn', $after['unusual_entries']['status']);
        $this->assertContains("/journal/{$cash}", array_column($after['unusual_entries']['items'], 'link'));
        $this->assertSame('/journal/review?range=custom&from=2026-11-01&to=2026-11-30', $after['unusual_entries']['link']);

        // Reviewed, it leaves the list.
        $this->postJson("/api/v1/journal-entries/{$cash}/review", [], $this->h)->assertSuccessful();
        $this->assertNotContains("/journal/{$cash}", array_column($at()['unusual_entries']['items'], 'link'));

        // Nothing held in another currency here; the tax returns of November follow the tax calendar.
        $this->assertSame(['ok', 'Nothing is held or owed in another currency.'], [$after['foreign_revalued']['status'], $after['foreign_revalued']['detail']]);
        $calendar = $this->getJson('/api/v1/tax/calendar', $this->h)->assertOk()->json('kinds');
        $missing = collect($calendar)->flatMap(fn (array $k) => $k['periods'])->where('period_start', '2026-11-01')->whereNull('return')->count();
        $this->assertSame([$missing === 0 ? 'ok' : 'warn', $missing], [$after['tax_return']['status'], count($after['tax_return']['items'])]);
        $this->assertSame($after->where('status', '!=', 'ok')->count(), $this->getJson('/api/v1/close-checklist?period_end=2026-11-30', $this->h)->json('warnings'));
    }

    public function test_the_period_end_defaults_to_last_month_and_is_not_in_the_future(): void
    {
        $today = new \DateTimeImmutable('now', new \DateTimeZone('Africa/Addis_Ababa'));   // the company's time zone (ET pack)
        $this->getJson('/api/v1/close-checklist', $this->h)->assertOk()
            ->assertJsonPath('period_end', $today->modify('first day of this month')->modify('-1 day')->format('Y-m-d'));
        $this->getJson('/api/v1/close-checklist?period_end=2099-01-31', $this->h)->assertUnprocessable()->assertJsonValidationErrors('period_end');
    }

    public function test_only_those_who_close_periods_see_the_checklist(): void
    {
        $user = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => 'viewer']);
        $this->actingAs($user, 'sanctum');
        $this->getJson('/api/v1/close-checklist', $this->h)->assertForbidden();
    }
}
