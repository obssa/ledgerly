<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Tenancy\Models\Membership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * What needs attention (step 8 of the assistant): notices read from the company's own books, each saying why it is
 * shown, each built only from a module the person's role may view, put aside for 30 days by that person alone. Read
 * only, reports.view, switched off with the assistant, the company's own books only.
 */
final class AssistInsightTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/insights';

    /** Each notice's kind and the permission it is built from, beyond reports.view. */
    private const NEEDS = ['late' => 'invoices.view', 'chase' => 'invoices.view', 'one_customer' => 'invoices.view', 'reconcile' => 'banking.view', 'review' => 'accounting.view',
        'stock_low' => 'inventory.view', 'tax' => 'tax.view', 'cost' => null, 'margin' => null, 'budget' => null];

    private string $company;

    /** @var array<string, string> */
    private array $h;

    private ?User $first = null;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2027-01-10 09:00:00', 'UTC'));
        [, $this->company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_a_customer_paying_later_than_their_habit_is_named(): void
    {
        // Abebe pays about five days late; an invoice is now 41 days late.
        $abebe = $this->customer('Abebe Coffee');
        foreach ([['2026-07-01', '2026-07-31', '2026-08-05'], ['2026-08-01', '2026-08-31', '2026-09-05'], ['2026-09-01', '2026-09-30', '2026-10-04']] as [$issued, $due, $paid]) {
            $this->pay($abebe, $this->invoice($abebe, $issued, '1000', $due), $paid);
        }
        $late = $this->invoice($abebe, '2026-11-01', '1000', '2026-11-30');
        // Tigist always pays forty days late; 26 days late is her habit, not news.
        $tigist = $this->customer('Tigist Traders');
        foreach ([['2026-07-01', '2026-07-31', '2026-09-09'], ['2026-08-01', '2026-08-31', '2026-10-10'], ['2026-09-01', '2026-09-30', '2026-11-09']] as [$issued, $due, $paid]) {
            $this->pay($tigist, $this->invoice($tigist, $issued, '1000', $due), $paid);
        }
        $this->invoice($tigist, '2026-11-15', '1000', '2026-12-15');
        // One paid invoice is no habit.
        $new = $this->customer('Selam Cafe');
        $this->pay($new, $this->invoice($new, '2026-09-01', '1000', '2026-09-30'), '2026-09-30');
        $this->invoice($new, '2026-10-01', '1000', '2026-10-31');
        $before = $this->written();

        $got = $this->notices();
        $abebeNotice = $got->firstWhere('key', "late:{$abebe}");
        $this->assertNotNull($abebeNotice);
        $number = (string) $this->owner()->table('documents')->where('id', $late)->value('number');
        $this->assertSame(['warn', 'Abebe Coffee is paying later than usual', "/customers/{$abebe}"], [$abebeNotice['tone'], $abebeNotice['title'], $abebeNotice['href']]);
        $this->assertSame("Abebe Coffee usually pays 5 days after the due date; {$number} is 41 days late.", $abebeNotice['reason']);
        $this->assertNull($got->firstWhere('key', "late:{$tigist}"));
        $this->assertNull($got->firstWhere('key', "late:{$new}"));
        $this->assertSame($before, $this->written());
    }

    public function test_costs_margin_one_customer_and_the_budget_are_read_from_the_reports(): void
    {
        $big = $this->customer('Tomoca Wholesale');
        $small = [$this->customer('Kaldi Cafe'), $this->customer('Galani Cafe')];
        $supplier = $this->supplier('Fuel and Freight');
        foreach (['2026-09', '2026-10', '2026-11', '2026-12'] as $month) {
            $this->invoice($big, "{$month}-05", '8000');
            foreach ($small as $s) {
                $this->invoice($s, "{$month}-06", '1000');
            }
            $december = $month === '2026-12';
            $this->bill($supplier, "{$month}-10", $december ? '3000' : '1000', '6100');   // well above its average in December
            $this->bill($supplier, "{$month}-11", $december ? '6000' : '4000', '5000');   // cost of sales: 60% margin, then 40%
        }
        $plan = (string) $this->postJson('/api/v1/budgets', ['name' => 'Plan 2026/27', 'fiscal_year_start' => '2026-07-01'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/budgets/{$plan}", ['lines' => [['account_id' => $this->account('6100'), 'amounts' => array_fill(0, 12, '100')]]], $this->h)->assertOk();

        $got = $this->notices();
        $cost = $got->firstWhere('key', 'cost:6100:2026-12-01');
        $this->assertNotNull($cost);
        $this->assertStringEndsWith('rose 200% last month', $cost['title']);
        $this->assertSame('3000.00 ETB against an average of 1000.00 over the three months before.', $cost['reason']);
        $this->assertNull($got->firstWhere('key', 'cost:5000:2026-12-01'));   // 6,000 against 4,000 is not above half as much again

        $margin = $got->firstWhere('key', 'margin:2026-12-01');
        $this->assertNotNull($margin);
        $this->assertStringStartsWith('40.0% against an average of 60.0%', $margin['reason']);

        $one = $got->firstWhere('key', "one_customer:{$big}");
        $this->assertNotNull($one);
        $this->assertSame('80% of sales since 2026-10-01 were to Tomoca Wholesale (24000.00 ETB of 30000.00).', $one['reason']);

        // The budget: 700.00 for July to January, 6,000.00 spent; the figures are budget vs actuals' own.
        $over = $got->firstWhere('key', "budget:{$plan}:6100");
        $this->assertNotNull($over);
        $r = $this->getJson("/api/v1/reports/budget-vs-actuals?budget_id={$plan}&from_period=1&to_period=7", $this->h)->assertOk()->json();
        $row = collect($r['sections']['expenses'])->firstWhere('code', '6100')['total'];
        $this->assertSame(['6000.00', '700.00'], [$row['actual'], $row['budget']]);
        $this->assertSame("6000.00 so far this year against a budget of 700.00: {$row['pct']}% of it.", $over['reason']);
        $this->assertNull($got->firstWhere('key', "budget:{$plan}:5000"));   // no budget for it: nothing to be over
    }

    public function test_each_notice_needs_the_role_to_see_what_it_is_built_from(): void
    {
        $customer = $this->customer('Abebe Coffee');
        $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $customer, 'account_id' => $this->system('bank'), 'payment_date' => '2026-12-20',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '500'], $this->h)->assertCreated();
        // A manual journal straight out of the bank: an unusual entry.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-12-28', 'memo' => 'Fuel paid by journal', 'lines' => [
            ['account_id' => $this->account('6100'), 'debit' => '12000'], ['account_id' => $this->system('bank'), 'credit' => '12000']]], $this->h)->assertCreated();
        $item = (string) $this->postJson('/api/v1/items', ['name' => 'Coffee beans', 'type' => 'inventory', 'unit' => 'kg'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/items/{$item}", ['reorder_point' => '10'], $this->h)->assertOk();

        $got = $this->notices();
        $bank = $this->system('bank');
        $this->assertSame(['It has never been reconciled.', "/banking/{$bank}/reconcile"], [$got->firstWhere('key', "reconcile:{$bank}")['reason'] ?? null, $got->firstWhere('key', "reconcile:{$bank}")['href'] ?? null]);
        // The journal is the one unusual entry. Run between 22:00 and 05:00 company time (the database's own clock, which
        // the test does not set), every entry it posts is also flagged as posted at night: those count as well then.
        $queue = collect($this->getJson('/api/v1/journal-entries/review', $this->h)->assertOk()->json('data'));
        $this->assertCount(1, $queue->reject(fn (array $e) => $e['flags'] === ['out_of_hours']));
        $this->assertSame($queue->count() === 1 ? 'An unusual entry to review' : "{$queue->count()} unusual entries to review", $got->firstWhere('key', 'review')['title'] ?? null);
        $this->assertSame('At or below their reorder point: Coffee beans.', $got->firstWhere('key', 'stock_low')['reason'] ?? null);
        // Every tax return the calendar shows overdue or due soon, and no other.
        $calendar = $this->getJson('/api/v1/tax/calendar', $this->h)->assertOk()->json('kinds');
        $due = collect($calendar)->flatMap(fn (array $k) => $k['periods'])->whereIn('status', ['overdue', 'due_soon'])->count();
        $this->assertSame($due, $got->filter(fn (array $n) => str_starts_with($n['key'], 'tax:'))->count());
        // The worst first.
        $tones = $got->pluck('tone')->all();
        $this->assertSame($tones, collect($tones)->sortBy(fn ($t) => $t === 'bad' ? 0 : 1)->values()->all());

        foreach (['viewer', 'bookkeeper', 'accountant'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $kinds = $this->notices()->map(fn (array $n) => explode(':', $n['key'])[0])->unique()->all();
            foreach (['reconcile', 'review', 'stock_low'] as $kind) {
                $this->assertSame($this->may($role, self::NEEDS[$kind]), in_array($kind, $kinds, true), "{$role}: {$kind}");
            }
            foreach ($kinds as $kind) {
                $this->assertTrue(self::NEEDS[$kind] === null || $this->may($role, self::NEEDS[$kind]), "{$role} is not shown {$kind}");
            }
        }
    }

    public function test_a_notice_put_aside_is_hidden_from_that_person_for_thirty_days(): void
    {
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-12-28', 'memo' => 'Fuel paid by journal', 'lines' => [
            ['account_id' => $this->account('6100'), 'debit' => '12000'], ['account_id' => $this->system('bank'), 'credit' => '12000']]], $this->h)->assertCreated();
        $this->assertNotNull($this->notices()->firstWhere('key', 'review'));

        foreach (['', 'x', "review'; drop table x", str_repeat('a', 121), 'Review', 'review:a:b:c:d'] as $bad) {
            $this->postJson(self::ROUTE . '/dismiss', ['key' => $bad], $this->h)->assertUnprocessable()->assertJsonValidationErrors('key');
        }
        $before = $this->written();
        $this->postJson(self::ROUTE . '/dismiss', ['key' => 'review'], $this->h)->assertCreated()->assertJsonPath('data.days', 30);
        $this->assertSame([...$before, 'assist_events' => $before['assist_events'] + 1], $this->written());
        $row = $this->owner()->table('assist_events')->where(['company_id' => $this->company, 'kind' => 'insight_dismissed'])->first();
        $this->assertSame(['insight', null, ['key' => 'review'], (string) $this->first->getKey()], [$row->subject_type, $row->subject_id, json_decode($row->detail, true), (string) $row->user_id]);
        $this->assertNull($this->notices()->firstWhere('key', 'review'));

        // Only for that person: the accountant still sees it, and what they put aside 31 days ago is shown again.
        $accountant = $this->member('accountant');
        $long = (string) $this->owner()->selectOne("SELECT (now() - interval '31 days')::text AS t")->t;
        $this->owner()->table('assist_events')->insert(['company_id' => $this->company, 'user_id' => (string) $accountant->getKey(), 'kind' => 'insight_dismissed',
            'subject_type' => 'insight', 'detail' => json_encode(['key' => 'review']), 'created_at' => $long]);
        $this->actingAs($accountant, 'sanctum');
        $this->assertNotNull($this->notices()->firstWhere('key', 'review'));
    }

    public function test_only_with_reports_view_and_while_switched_on(): void
    {
        $this->actingAs($this->member('viewer'), 'sanctum');
        $this->notices();
        $this->actingAs($this->member('custom'), 'sanctum');
        $this->getJson(self::ROUTE, $this->h)->assertForbidden();
        $this->postJson(self::ROUTE . '/dismiss', ['key' => 'review'], $this->h)->assertForbidden();

        $this->actingAs($this->first, 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->getJson(self::ROUTE, $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->postJson(self::ROUTE . '/dismiss', ['key' => 'review'], $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => true]], $this->h)->assertOk();
        config(['assistant.enabled' => false]);
        $this->getJson(self::ROUTE, $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        config(['assistant.enabled' => true]);
        $this->notices();
    }

    public function test_another_companys_books_are_never_read(): void
    {
        $supplier = $this->supplier('Fuel and Freight');
        foreach (['2026-09', '2026-10', '2026-11'] as $month) {
            $this->bill($supplier, "{$month}-10", '1000', '6100');
        }
        $this->bill($supplier, '2026-12-10', '3000', '6100');
        $this->assertNotNull($this->notices()->firstWhere('key', 'cost:6100:2026-12-01'));
        $this->postJson(self::ROUTE . '/dismiss', ['key' => 'cost:6100:2026-12-01'], $this->h)->assertCreated();

        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $this->getJson(self::ROUTE, $this->h)->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $theirs = collect($this->getJson(self::ROUTE, $hb)->assertOk()->json('data'));
        $this->assertSame([], $theirs->filter(fn (array $n) => ! str_starts_with($n['key'], 'tax:'))->values()->all());
        // A's notice put aside is A's: B's own rows hold nothing of it.
        $this->assertSame(0, $this->owner()->table('assist_events')->where('company_id', $b)->count());
    }

    // ---- fixtures ----

    /** @return \Illuminate\Support\Collection<int, array<string, string>> */
    private function notices(): \Illuminate\Support\Collection
    {
        return collect($this->getJson(self::ROUTE, $this->h)->assertOk()->json('data'));
    }

    private function may(string $role, ?string $permission): bool
    {
        $m = new Membership();
        $m->role = $role;

        return $permission === null || $m->can($permission);
    }

    private function customer(string $name): string
    {
        return (string) $this->postJson('/api/v1/customers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    private function supplier(string $name): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    /** A posted invoice of one line on sales, with no tax. */
    private function invoice(string $customer, string $date, string $amount, ?string $due = null): string
    {
        $id = (string) $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => $date, 'currency' => 'ETB', ...($due ? ['due_date' => $due] : []),
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->system('sales')]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    /** The invoice paid in full on the day. */
    private function pay(string $customer, string $invoice, string $date): void
    {
        $due = (string) $this->owner()->table('documents')->where('id', $invoice)->value('amount_due');
        $this->postJson('/api/v1/payments-received', ['contact_id' => $customer, 'account_id' => $this->system('bank'), 'payment_date' => $date, 'method' => 'cash',
            'currency' => 'ETB', 'amount' => $due, 'allocations' => [['invoice_id' => $invoice, 'amount' => $due]]], $this->h)->assertCreated();
        $this->assertSame('paid', $this->owner()->table('documents')->where('id', $invoice)->value('status'));
    }

    /** A posted bill of one line. */
    private function bill(string $supplier, string $date, string $amount, string $code): void
    {
        $id = (string) $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'reference' => 'R-' . Str::random(8),
            'lines' => [['description' => 'Costs', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account($code)]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'code' => $code])->value('id');
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => $key])->value('id');
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['documents', 'journal_entries', 'journal_lines', 'audit_log', 'assist_events'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $this->first ??= $user;
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
