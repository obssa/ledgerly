<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Open items as at a date (139, OpenItems) and the ageing built on them: a document owes on a past date what it owed
 * then, whatever happened after; credits not applied are listed one by one; the total is the ledger, and anything else
 * on the control account is its own figure. The payables and receivables check compares the two.
 *
 * The fixture invoice: 1,050.00 on 2 Nov 2026 (no due date), 50.00 paid on 3 Nov, so 1,000.00 open. The supplier: a bill
 * of 400.00 (5 Nov), an advance of 100.00 (6 Nov), 10.00 of it refunded (8 Nov).
 */
final class OpenItemsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        // The connector registry reads this once, when the company is made: the void test needs an invoice that is not cleared.
        config(['einvoicing.force_sandbox' => $this->name() !== 'test_a_voided_invoice_counts_until_its_void_is_dated', 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> the customer's (or supplier's) row of the ageing at the date */
    private function row(string $asOf, string $report = 'ar-ageing', ?string $contact = null): array
    {
        $rows = collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json('rows'));

        return $rows->firstWhere('contact_id', $contact ?? $this->c['contact']) ?? [];
    }

    /** What the invoice owed at the date, as the ageing detail lists it ('' when not listed). */
    private function owed(string $asOf, string $document): string
    {
        $doc = collect($this->getJson("/api/v1/reports/ar-ageing?as_of={$asOf}", $this->h)->assertOk()->json('documents'))->firstWhere('id', $document);

        return $doc['amount_due'] ?? '';
    }

    private function today(): string
    {
        return now((string) ($this->owner()->table('companies')->where('id', $this->c['company'])->value('timezone') ?: 'UTC'))->format('Y-m-d');
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    /**
     * A line on a control account that is no open item (as old books may hold), written as the owner, as a fixture. Not a
     * manual journal: one of those on a control account names its customer and is an open item (140, JournalOpenItemsTest).
     */
    private function ledgerLine(string $account, ?string $contact, string $date, string $amount): void
    {
        $this->owner()->transaction(function () use ($account, $contact, $date, $amount) {
            $entry = (string) Str::uuid7();
            $number = 1 + (int) $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->max('number');
            $this->owner()->table('journal_entries')->insert(['id' => $entry, 'company_id' => $this->c['company'], 'number' => $number, 'entry_date' => $date,
                'currency' => 'ETB', 'source_type' => 'fixture', 'memo' => 'Fixture line on a control account']);
            $this->owner()->table('journal_lines')->insert([
                ['company_id' => $this->c['company'], 'journal_entry_id' => $entry, 'line_no' => 1, 'entry_date' => $date, 'account_id' => $account,
                    'debit' => $amount, 'credit' => '0', 'contact_id' => $contact, 'description' => 'Fixture'],
                ['company_id' => $this->c['company'], 'journal_entry_id' => $entry, 'line_no' => 2, 'entry_date' => $date, 'account_id' => $this->c['sales'],
                    'debit' => '0', 'credit' => $amount, 'contact_id' => null, 'description' => 'Fixture'],
            ]);
        });
    }

    public function test_a_payment_applied_later_counts_from_the_day_it_was_applied(): void
    {
        $pay = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '300'], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/payments-received/{$pay}/allocate", ['allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '300']]], $this->h)->assertOk();
        $this->assertSame($this->today(), (string) $this->owner()->table('payment_allocations')->where('payment_id', $pay)->value('applied_on'));

        // At the end of November the payment was not applied yet: the invoice owed 1,000.00 and the 300.00 stood apart.
        $nov = $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30', $this->h)->assertOk();
        $row = collect($nov->json('rows'))->firstWhere('contact_id', $this->c['contact']);
        $this->assertSame(['1000.00', '-300.00', '0.00', '-300.00', '700.00'], [$row['days_1_30'], $row['not_applied'], $row['other'], $row['credits'], $row['total']]);
        $credit = collect($nov->json('not_applied'))->firstWhere('id', $pay);
        $this->assertSame(['payment_received', '2026-11-10', '300.00', '-300.00'], [$credit['type'], $credit['date'], $credit['open'], $credit['amount']]);
        $this->assertSame('1000.00', $this->owed('2026-11-30', $this->c['invoice']));

        // Today it is applied: the invoice owes 700.00 and nothing stands apart; the total is the same.
        $now = $this->row($this->today());
        $this->assertSame(['0.00', '0.00', '700.00'], [$now['not_applied'], $now['other'], $now['total']]);
        $this->assertSame('700.00', $this->owed($this->today(), $this->c['invoice']));
        $log = $this->owner()->table('application_log')->where(['payment_id' => $pay, 'event' => 'applied'])->first();
        $this->assertSame(['300.00', $this->today()], [(string) $log->amount, (string) $log->event_on]);
    }

    public function test_a_credit_note_applied_later_counts_from_the_day_it_was_applied(): void
    {
        // The invoice paid in full on 5 Nov, so the credit note (4 Nov) posted after it finds nothing to settle: credit left.
        $this->postJson('/api/v1/payments-received', ['contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-05',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '1000', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']]], $this->h)->assertCreated();
        $cn = $this->c['credit_note'];
        $this->postJson("/api/v1/invoices/{$cn}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '100.00');
        $other = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '500', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$other}/approve", [], $this->h)->assertOk();
        $this->postJson("/api/v1/credit-notes/{$cn}/apply", ['invoice_id' => $other, 'amount' => '100'], $this->h)->assertOk();

        $nov = $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30', $this->h)->assertOk();
        $row = collect($nov->json('rows'))->firstWhere('contact_id', $this->c['contact']);
        $this->assertSame(['500.00', '-100.00', '0.00', '400.00'], [$row['days_1_30'], $row['not_applied'], $row['other'], $row['total']]);
        $credit = collect($nov->json('not_applied'))->firstWhere('id', $cn);
        $this->assertSame(['credit_note', '2026-11-04', '-100.00'], [$credit['type'], $credit['date'], $credit['amount']]);
        $this->assertNotNull($credit['number']);

        $now = $this->row($this->today());
        $this->assertSame(['0.00', '400.00'], [$now['not_applied'], $now['total']]);
        $this->assertSame('400.00', $this->owed($this->today(), $other));
    }

    public function test_a_reversed_payment_settles_the_invoice_until_the_reversal_date_only(): void
    {
        $this->postJson("/api/v1/payments-received/{$this->c['payment']}/reverse", ['date' => '2026-11-20', 'reason' => 'Cheque bounced'], $this->h)->assertOk();
        $log = $this->owner()->table('application_log')->where(['payment_id' => $this->c['payment'], 'event' => 'removed'])->first();
        $this->assertSame(['-50.00', '2026-11-20'], [(string) $log->amount, (string) $log->event_on]);

        $this->assertSame('1000.00', $this->owed('2026-11-15', $this->c['invoice']));
        $this->assertSame(['1000.00', '0.00', '0.00', '1000.00'], array_map(fn ($k) => $this->row('2026-11-15')[$k], ['days_1_30', 'not_applied', 'other', 'total']));
        $this->assertSame('1050.00', $this->owed('2026-11-25', $this->c['invoice']));
        $this->assertSame(['0.00', '0.00', '1050.00'], array_map(fn ($k) => $this->row('2026-11-25')[$k], ['not_applied', 'other', 'total']));
        // Before the payment, it settled nothing yet.
        $this->assertSame('1050.00', $this->owed('2026-11-02', $this->c['invoice']));
    }

    public function test_a_write_off_and_retention_count_from_their_own_dates(): void
    {
        $inv = $this->c['invoice'];
        $this->postJson("/api/v1/invoices/{$inv}/retention", ['amount' => '100', 'held_on' => '2026-11-05'], $this->h)->assertCreated();
        $this->postJson("/api/v1/invoices/{$inv}/retention/release", ['released_on' => '2026-11-15'], $this->h)->assertOk();
        $this->postJson("/api/v1/invoices/{$inv}/write-offs", ['amount' => '400', 'reason' => 'Customer closed the shop', 'date' => '2026-11-20'], $this->h)->assertCreated();
        $this->postJson("/api/v1/invoices/{$inv}/write-offs/reverse", ['reason' => 'Paid in the end', 'date' => '2026-11-25'], $this->h)->assertOk();

        foreach (['2026-11-04' => '1000.00', '2026-11-10' => '900.00', '2026-11-16' => '1000.00', '2026-11-21' => '600.00', '2026-11-26' => '1000.00'] as $day => $owed) {
            $this->assertSame($owed, $this->owed($day, $inv), "owed on {$day}");
            $this->assertSame([$owed, '0.00'], [$this->row($day)['total'], $this->row($day)['other']], "the ledger agrees on {$day}");
        }
    }

    public function test_a_voided_invoice_counts_until_its_void_is_dated(): void
    {
        $other = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '500', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$other}/approve", [], $this->h)->assertOk();
        // In a closed period the void is dated the first open day: 11 Nov.
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-11-10'], $this->h)->assertOk();
        $this->postJson("/api/v1/invoices/{$other}/void", ['reason' => 'Raised in error'], $this->h)->assertStatus(409)->assertJsonPath('warnings.0.kind', 'closed_period');
        $this->postJson("/api/v1/invoices/{$other}/void", ['reason' => 'Raised in error', 'acknowledge' => ['closed_period']], $this->h)->assertOk()->assertJsonPath('status', 'void');

        $this->assertSame('500.00', $this->owed('2026-11-10', $other));
        $this->assertSame(['1500.00', '0.00'], [$this->row('2026-11-10')['total'], $this->row('2026-11-10')['other']]);
        $this->assertSame('', $this->owed('2026-11-11', $other));
        $this->assertSame(['1000.00', '0.00'], [$this->row('2026-11-11')['total'], $this->row('2026-11-11')['other']]);
    }

    public function test_an_advance_partly_refunded_is_listed_as_not_applied_on_payables(): void
    {
        $supplier = $this->c['supplier'];
        $this->assertSame(['-100.00', '0.00', '300.00'], array_map(fn ($k) => $this->row('2026-11-07', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $bill = collect($this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-07', $this->h)->json('documents'))->firstWhere('id', $this->c['posted_bill']);
        $this->assertSame('400.00', $bill['amount_due']);
        $this->assertSame(['-90.00', '0.00', '310.00'], array_map(fn ($k) => $this->row('2026-11-08', 'ap-ageing', $supplier)[$k], ['not_applied', 'other', 'total']));
        $credit = collect($this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-08', $this->h)->json('not_applied'))->firstWhere('id', $this->c['payment_made']);
        $this->assertSame(['payment_made', '2026-11-06', '100.00', '90.00', '-90.00'], [$credit['type'], $credit['date'], $credit['total'], $credit['open'], $credit['amount']]);
    }

    public function test_as_at_today_every_open_item_is_its_amount_due_and_the_totals_are_the_ledger(): void
    {
        // A little of everything: a payment applied later, a credit note posted, a payment received and not applied.
        $this->postJson("/api/v1/invoices/{$this->c['credit_note']}/approve", [], $this->h)->assertOk();
        $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '250'], $this->h)->assertCreated();

        foreach (['ar-ageing' => ['invoice', 'credit_note', 'in'], 'ap-ageing' => ['bill', 'vendor_credit', 'out']] as $report => [$owed, $credit, $direction]) {
            $ageing = $this->getJson("/api/v1/reports/{$report}", $this->h)->assertOk();
            $listed = collect($ageing->json('documents'))->pluck('amount_due', 'id')->all();
            $expected = $this->owner()->table('documents')->where('company_id', $this->c['company'])->where('type', $owed)
                ->whereIn('status', ['posted', 'part_paid'])->where('amount_due', '>', 0)->where('issue_date', '<=', $this->today())->pluck('amount_due', 'id')
                ->map(fn ($v) => (string) $v)->all();
            ksort($listed);
            ksort($expected);
            $this->assertSame($expected, $listed, "{$report}: open documents today are their amount due");

            $credits = collect($ageing->json('not_applied'));
            $docCredits = $this->owner()->table('documents')->where('company_id', $this->c['company'])->where('type', $credit)
                ->whereIn('status', ['posted', 'part_paid'])->where('amount_due', '>', 0)->pluck('amount_due', 'id')->map(fn ($v) => (string) $v)->all();
            $this->assertEquals($docCredits, $credits->whereIn('type', ['credit_note', 'vendor_credit'])->pluck('open', 'id')->all(), "{$report}: credits left");
            foreach ($this->owner()->table('payments')->where(['company_id' => $this->c['company'], 'kind' => 'payment', 'direction' => $direction, 'status' => 'posted'])->get() as $p) {
                $unused = (string) $this->owner()->selectOne('SELECT payment_unused(?::uuid)::numeric(20,2)::text AS n', [$p->id])->n;
                $listedOpen = $credits->firstWhere('id', $p->id)['open'] ?? '0.00';
                $this->assertSame($unused, $listedOpen, "{$report}: what payment {$p->reference} has not applied");
            }
        }

        // The total is the receivable account in the trial balance.
        $tb = collect($this->getJson('/api/v1/reports/trial-balance?as_of=' . $this->today(), $this->h)->json('data'));
        $ar = $tb->firstWhere('account_id', $this->system('accounts_receivable'));
        $total = $this->getJson('/api/v1/reports/ar-ageing', $this->h)->json('totals.total');
        $this->assertSame(bcsub((string) (($ar['debit'] ?? null) ?: '0'), (string) (($ar['credit'] ?? null) ?: '0'), 2), bcadd($total, '0', 2));
    }

    public function test_a_revaluation_shows_as_the_unrealised_exchange_difference_and_the_check_agrees(): void
    {
        // A revaluation of a dollar invoice puts 2,000.00 on the customer's receivable on 10 Nov and takes it off on 11 Nov.
        $usd = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-09', 'currency' => 'USD', 'fx_rate' => '150',
            'lines' => [['description' => 'Coffee for export', 'quantity' => '1', 'unit_price' => '200', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$usd}/approve", [], $this->h)->assertOk();
        $this->postJson('/api/v1/revaluations', ['as_of' => '2026-11-10', 'rates' => ['USD' => '160']], $this->h)->assertCreated();

        // 169: named as what it is, apart from other ledger movement, which stays nil.
        $row = $this->row('2026-11-10');
        $this->assertSame(['2000.00', '0.00', '2000.00', '33000.00'], [$row['unrealised'], $row['other'], $row['credits'], $row['total']]);   // 1,000.00 + 30,000.00 owed, and the revaluation
        $aged = $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-10', $this->h)->json();
        $this->assertSame(['2000.00', '0.00'], [$aged['totals']['unrealised'], $aged['totals']['other']]);
        $this->assertSame($aged['totals']['total'], $aged['ledger'], 'the report agrees with the trial balance');
        $this->assertSame(['0.00', '0.00', '31000.00'], [$this->row('2026-11-11')['unrealised'], $this->row('2026-11-11')['other'], $this->row('2026-11-11')['total']]);
        // The check names it and counts no difference for it: a revaluation is explained.
        $check = $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-10', $this->h)->assertOk();
        $ar = collect($check->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame(['2000.00', '0.00', []], [$ar['unrealised'], $ar['difference'], $ar['contacts']]);
        $doc = collect($this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-10', $this->h)->json('documents'))->firstWhere('id', $usd);
        $this->assertSame(['200.00', '30000.00'], [$doc['amount_due'], $doc['amount']]);

        // Filtered by class there is nothing else: the total is what the documents of that class owe (as before).
        $class = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'EXP', 'name' => 'Export'], $this->h)->assertCreated()->json('id');
        $filtered = $this->getJson("/api/v1/reports/ar-ageing?as_of=2026-11-10&class_id={$class}", $this->h)->assertOk();
        $this->assertSame(['0.00', '0.00', '0.00', '0.00'], [$filtered->json('totals.total'), $filtered->json('totals.unrealised'), $filtered->json('totals.other'), $filtered->json('totals.not_applied')]);
        $this->assertNull($filtered->json('ledger'), 'filtered, the report is not set against the ledger');
    }

    public function test_the_check_flags_differences_and_lines_with_no_customer(): void
    {
        $check = $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $this->h)->assertOk();
        $ar = collect($check->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame(['0.00', [], 0], [$ar['difference'], $ar['contacts'], $ar['no_contact']['count']], 'the fixture agrees');
        $this->assertSame($ar['ledger'], $ar['open_items']);

        $receivable = $this->system('accounts_receivable');
        $this->ledgerLine($receivable, $this->c['contact'], '2026-11-20', '75.00');
        $this->ledgerLine($receivable, null, '2026-11-21', '12.50');

        $check = $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $this->h)->assertOk();
        $this->assertSame(2, $check->json('problems'));
        $ar = collect($check->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame('87.50', $ar['difference']);
        $this->assertSame([[$this->c['contact'], '75.00']], array_map(fn ($c) => [$c['contact_id'], $c['difference']], $ar['contacts']));
        $this->assertSame([1, '12.50', '2026-11-21', '12.50'], [$ar['no_contact']['count'], $ar['no_contact']['total'], $ar['no_contact']['lines'][0]['date'], $ar['no_contact']['lines'][0]['debit']]);
        // Before those lines, nothing to see.
        $this->assertSame(0, $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-19', $this->h)->json('problems'));
        // The ageing shows the customer's line as other ledger movement.
        $this->assertSame('75.00', $this->row('2026-11-30')['other']);

        // The close checklist warns, with the way to the report.
        $item = collect($this->getJson('/api/v1/close-checklist?period_end=2026-11-30', $this->h)->assertOk()->json('items'))->firstWhere('key', 'receivables_payables');
        $this->assertSame('warn', $item['status']);
        $this->assertCount(2, $item['items']);
        $this->assertSame('/reports/payables-receivables-check?as_of=2026-11-30', $item['link']);
    }

    public function test_the_check_is_each_companys_own_and_needs_reports(): void
    {
        $this->ledgerLine($this->system('accounts_receivable'), null, '2026-11-21', '12.50');
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $check = $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $hb)->assertOk();
        $ar = collect($check->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame(0, $ar['no_contact']['count'], 'company A\'s line is not company B\'s');
        $this->assertNotContains($this->c['contact'], array_column($ar['contacts'], 'contact_id'));
        $this->assertSame($b['contact'], $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30', $hb)->json('rows.0.contact_id'));
        $this->assertNotContains($this->c['contact'], collect($this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30', $hb)->json('not_applied'))->pluck('contact_id')->all());
        // Not a member of company A: refused.
        $this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $this->h)->assertForbidden();

        // A viewer of company B reads it.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $b['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->actingAs($viewer, 'sanctum');
        $this->getJson('/api/v1/reports/payables-receivables-check', $hb)->assertOk()->assertJsonStructure(['as_of', 'currency', 'accounts', 'problems']);
        $this->getJson('/api/v1/reports/payables-receivables-check?as_of=30-11-2026', $hb)->assertUnprocessable()->assertJsonValidationErrors('as_of');
    }
}
