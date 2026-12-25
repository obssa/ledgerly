<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Assist\Checks\Checks;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Checks before saving (step 6 of the assistant): a form sends what it holds and is told what looks out of the
 * ordinary, each with its reason. Every check has a case that fires and one that stays quiet; the route reads only,
 * answers only within the form's own permission, can be switched off check by check, and never reads another company.
 */
final class AssistCheckTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/check';

    private string $company;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        [, $this->company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
    }

    public function test_an_amount_far_from_the_suppliers_usual_is_pointed_out(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        foreach ([['2026-09-10', '1000'], ['2026-10-10', '1200'], ['2026-11-10', '1100']] as [$date, $amount]) {
            $this->bill($supplier, $date, [['6300', $amount]]);
        }
        $before = $this->written();

        $high = $this->found('bill', ['contact_id' => $supplier, 'total' => '5000.00'], 'unusual_amount');
        $this->assertCount(1, $high);
        $this->assertStringContainsString('much more than', $high[0]['message']);
        $this->assertStringContainsString('usually 1100.00 ETB, from 1000.00 to 1200.00', $high[0]['message']);
        $this->assertSame('Counted from their 3 posted bills of the last two years.', $high[0]['reason']);
        $this->assertStringContainsString('much less than', $this->found('bill', ['contact_id' => $supplier, 'total' => '300.00'], 'unusual_amount')[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'total' => '1150.00'], 'unusual_amount'));
        // Two documents are not enough to know what is usual.
        $few = $this->supplier('Addis Packaging PLC');
        $this->bill($few, '2026-10-01', [['6800', '400']]);
        $this->bill($few, '2026-11-01', [['6800', '400']]);
        $before = $this->written();
        $this->assertSame([], $this->found('bill', ['contact_id' => $few, 'total' => '9000.00'], 'unusual_amount'));

        // It only read.
        $this->assertSame($before, $this->written());
    }

    public function test_an_account_and_a_tax_the_supplier_never_had_are_pointed_out(): void
    {
        $supplier = $this->supplier('TotalEnergies Bole');
        foreach (['2026-09-01', '2026-10-01', '2026-11-01'] as $date) {
            $this->bill($supplier, $date, [['6300', '900']]);
        }
        $vat = $this->vat();

        $new = $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $this->account('6100')]]], 'new_account');
        $this->assertCount(1, $new);
        $this->assertStringStartsWith('6100 ', $new[0]['message']);
        $this->assertSame('None of their 3 posted bills of the last two years went to it.', $new[0]['reason']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $this->account('6300')]]], 'new_account'));

        $tax = $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $this->account('6300'), 'tax_rate_id' => $vat]]], 'unusual_tax');
        $this->assertCount(1, $tax);
        $this->assertStringContainsString('have had no tax', $tax[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $this->account('6300'), 'tax_rate_id' => null]]], 'unusual_tax'));
    }

    public function test_vat_from_a_supplier_with_no_tax_number_is_pointed_out(): void
    {
        $supplier = $this->supplier('Merkato Traders');
        $line = ['lines' => [['account_id' => $this->account('6800'), 'tax_rate_id' => $this->vat()]]];

        $found = $this->found('bill', ['contact_id' => $supplier, ...$line], 'vat_without_tin');
        $this->assertCount(1, $found);
        $this->assertStringContainsString('has no tax number recorded', $found[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $this->account('6800')]]], 'vat_without_tin'));
        // A sale is not a claim.
        $this->assertSame([], $this->found('invoice', ['contact_id' => $this->customer('Tomoca Cafe'), ...$line], 'vat_without_tin'));

        $this->putJson("/api/v1/suppliers/{$supplier}", ['tax_id' => '0098765432'], $this->h)->assertOk();
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, ...$line], 'vat_without_tin'));
    }

    public function test_dates_in_the_future_long_ago_or_in_closed_books_are_pointed_out(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $day = fn (int $n) => now()->addDays($n)->format('Y-m-d');

        $this->assertStringContainsString('The date is in the future', $this->found('bill', ['contact_id' => $supplier, 'date' => $day(10)], 'future_date')[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => $day(-2)], 'future_date'));
        // A quote or an order is often dated ahead.
        $this->assertSame([], $this->found('quote', ['contact_id' => $this->customer('Sheger Grand Hotel'), 'date' => $day(10)], 'future_date'));

        $this->assertStringContainsString('days ago', $this->found('journal', ['date' => $day(-120)], 'old_date')[0]['message']);
        $this->assertSame([], $this->found('journal', ['date' => $day(-30)], 'old_date'));

        $this->owner()->table('companies')->where('id', $this->company)->update(['books_closed_until' => $day(-60)]);
        $bill = $this->found('bill', ['contact_id' => $supplier, 'date' => $day(-70)], 'closed_period');
        $this->assertCount(1, $bill);
        $this->assertStringContainsString('It can be kept as a draft.', $bill[0]['message']);
        $journal = $this->found('journal', ['date' => $day(-70)], 'closed_period');
        $this->assertStringNotContainsString('draft', $journal[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => $day(-50)], 'closed_period'));
    }

    public function test_a_bill_or_invoice_entered_twice_is_pointed_out(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $first = $this->bill($supplier, '2026-11-10', [['6300', '1100']], reference: 'INV-77');

        $same = $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-12-01', 'reference' => 'inv-77', 'total' => '999.00'], 'duplicate');
        $this->assertCount(1, $same);
        $this->assertStringContainsString('already has bill no. INV-77', $same[0]['message']);
        $total = $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-11-12', 'total' => '1100.00'], 'duplicate');
        $this->assertCount(1, $total);
        $this->assertStringContainsString('has the same total, 1100.00 ETB, on 2026-11-10', $total[0]['message']);
        // Further apart than three days, another supplier, or the bill itself being edited: nothing.
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-11-20', 'total' => '1100.00'], 'duplicate'));
        $this->assertSame([], $this->found('bill', ['contact_id' => $this->supplier('Safaricom'), 'date' => '2026-11-10', 'reference' => 'INV-77', 'total' => '1100.00'], 'duplicate'));
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-11-10', 'reference' => 'INV-77', 'total' => '1100.00', 'document_id' => $first], 'duplicate'));
        // A reference that is a pattern matches only itself.
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-12-01', 'reference' => 'INV-%'], 'duplicate'));
        // A void bill is not a duplicate.
        $this->postJson("/api/v1/bills/{$first}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => '2026-12-01', 'reference' => 'INV-77'], 'duplicate'));
    }

    public function test_a_rate_far_from_the_days_rate_is_pointed_out(): void
    {
        $date = now()->format('Y-m-d');
        $this->putJson('/api/v1/currencies', ['currency' => 'USD', 'enabled' => true], $this->h)->assertOk();
        $this->postJson('/api/v1/exchange-rates', ['currency' => 'USD', 'rate_date' => $date, 'rate' => '150'], $this->h)->assertCreated();
        $supplier = $this->supplier('Global Shipping LLC');

        $off = $this->found('payment_made', ['contact_id' => $supplier, 'date' => $date, 'currency' => 'USD', 'fx_rate' => '170'], 'rate_off');
        $this->assertCount(1, $off);
        $this->assertStringContainsString('% above', $off[0]['message']);
        $this->assertStringContainsString("of 150 for ", $off[0]['message']);
        $this->assertStringContainsString('% below', $this->found('bill', ['contact_id' => $supplier, 'date' => $date, 'currency' => 'USD', 'fx_rate' => '120'], 'rate_off')[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => $date, 'currency' => 'USD', 'fx_rate' => '153'], 'rate_off'));
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => $date, 'currency' => 'USD'], 'rate_off'));
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'date' => $date, 'currency' => 'ETB', 'fx_rate' => '170'], 'rate_off'));
    }

    public function test_an_invoice_over_the_customers_credit_limit_is_pointed_out(): void
    {
        $customer = $this->customer('Sheger Grand Hotel');
        $this->putJson("/api/v1/customers/{$customer}", ['credit_limit' => '1500'], $this->h)->assertOk();
        $owed = $this->invoice($customer, now()->format('Y-m-d'));

        $over = $this->found('invoice', ['contact_id' => $customer, 'total' => '600.00'], 'credit_limit');
        $this->assertCount(1, $over);
        $this->assertStringContainsString('would owe 1600.00 ETB, over their credit limit of 1500.00 ETB', $over[0]['message']);
        $this->assertSame([], $this->found('invoice', ['contact_id' => $customer, 'total' => '400.00'], 'credit_limit'));
        // An invoice already saved is counted in what they owe; a quote is not owed.
        $this->assertSame([], $this->found('invoice', ['contact_id' => $customer, 'total' => '600.00', 'document_id' => $owed], 'credit_limit'));
        $this->assertSame([], $this->found('quote', ['contact_id' => $customer, 'total' => '600.00'], 'credit_limit'));
    }

    public function test_a_journal_to_a_money_account_or_a_customers_balance_is_pointed_out(): void
    {
        $customer = $this->customer('Tomoca Cafe Bole');
        $bank = $this->system('bank');
        $receivable = $this->system('accounts_receivable');

        $found = $this->asked(['form' => 'journal', 'date' => now()->format('Y-m-d'), 'lines' => [
            ['account_id' => $bank, 'debit' => '100.00'],
            ['account_id' => $receivable, 'credit' => '100.00', 'contact_id' => $customer],
        ]])->json('data');
        $this->assertSame(['journal_bank', 'journal_party'], array_column($found, 'check'));
        $this->assertStringContainsString('is a money account', $found[0]['message']);
        $this->assertSame('This changes what Tomoca Cafe Bole owes. That is usually an invoice, a credit note or a payment.', $found[1]['message']);

        $this->assertSame([], $this->asked(['form' => 'journal', 'date' => now()->format('Y-m-d'), 'lines' => [
            ['account_id' => $this->account('6100'), 'debit' => '100.00'], ['account_id' => $this->account('6200'), 'credit' => '100.00'],
        ]])->json('data'));
    }

    public function test_a_bill_line_on_an_accrual_says_what_it_does_and_when_it_is_more_than_was_accrued(): void
    {
        $supplier = $this->supplier('Clean Office PLC');
        $code = fn (string $c) => (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'code' => $c])->value('id');
        $accrued = $code('2100');
        $this->postJson('/api/v1/journal-entries', ['date' => now()->format('Y-m-d'), 'memo' => 'Cleaning accrued', 'lines' => [
            ['account_id' => $code('6300'), 'debit' => '1000'], ['account_id' => $accrued, 'credit' => '1000'],
        ]], $this->h)->assertCreated();

        $found = $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $accrued, 'debit' => '1500.00']]], 'settlement_line');
        $this->assertCount(2, $found);
        $this->assertStringContainsString('This reduces 2100 Accrued expenses, now 1,000.00 owed. It is not counted as a cost again.', $found[0]['message']);
        $this->assertSame('500.00 more than was accrued on 2100 Accrued expenses.', $found[1]['message']);
        $this->assertCount(1, $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $accrued, 'debit' => '1000.00']]], 'settlement_line'));
        // Drawings are said too; a cost line and an order are not.
        $drawings = $this->found('expense', ['lines' => [['account_id' => $code('3300'), 'debit' => '50.00']]], 'settlement_line');
        $this->assertStringContainsString('recorded as drawings, not as a cost', $drawings[0]['message']);
        $this->assertSame([], $this->found('bill', ['contact_id' => $supplier, 'lines' => [['account_id' => $code('6300'), 'debit' => '50.00']]], 'settlement_line'));
        $this->assertSame([], $this->found('purchase_order', ['contact_id' => $supplier, 'lines' => [['account_id' => $accrued]]], 'settlement_line'));
    }

    public function test_each_check_can_be_switched_off_for_the_company(): void
    {
        $old = ['form' => 'journal', 'date' => now()->subDays(200)->format('Y-m-d')];
        $this->assertSame(['old_date'], array_column($this->asked($old)->json('data'), 'check'));
        $company = $this->getJson('/api/v1/company', $this->h)->assertOk();
        $this->assertSame(array_keys(Checks::LABELS), array_keys($company->json('options.assistant_checks')));
        $this->assertSame([], $company->json('assistant.checks_off'));

        $this->putJson('/api/v1/company', ['version' => $company->json('version'), 'assistant' => ['checks_off' => ['old_date']]], $this->h)->assertOk();
        $this->assertSame([], $this->asked($old)->json('data'));
        $this->assertSame(['old_date'], $this->getJson('/api/v1/company', $this->h)->json('assistant.checks_off'));
        $this->assertTrue($this->getJson('/api/v1/company', $this->h)->json('assistant.enabled'), 'the rest stays as it was');
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'subject_type' => 'company', 'action' => 'updated'])->orderByDesc('id')->first();
        $this->assertSame([], json_decode((string) $audit->before, true)['assistant']['checks_off']);
        $this->assertSame(['old_date'], json_decode((string) $audit->after, true)['assistant']['checks_off']);

        // Only the checks there are, once each.
        foreach ([['nothing_like_it'], ['old_date', 'old_date'], 'old_date'] as $bad) {
            $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['checks_off' => $bad]], $this->h)
                ->assertUnprocessable();
        }
        // An accountant may not switch checks off.
        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['checks_off' => []]], $this->h)->assertForbidden();
    }

    public function test_what_is_sent_is_checked(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $customer = $this->customer('Tomoca Cafe');
        $date = now()->format('Y-m-d');
        foreach ([
            [['form' => 'payment', 'date' => $date], 'form'],
            [['form' => ['bill'], 'date' => $date], 'form'],
            [['form' => 'bill'], 'date'],
            [['form' => 'bill', 'date' => '22/12/2026'], 'date'],
            [['form' => 'bill', 'date' => $date, 'total' => '1,000'], 'total'],
            [['form' => 'bill', 'date' => $date, 'total' => '12.345'], 'total'],
            [['form' => 'bill', 'date' => $date, 'currency' => 'usd'], 'currency'],
            [['form' => 'bill', 'date' => $date, 'fx_rate' => '-1'], 'fx_rate'],
            [['form' => 'bill', 'date' => $date, 'lines' => [['amount' => '5']]], 'lines.0'],
            [['form' => 'bill', 'date' => $date, 'lines' => [['account_id' => (string) Str::uuid()]]], 'lines.0.account_id'],
            [['form' => 'bill', 'date' => $date, 'lines' => [['tax_rate_id' => (string) Str::uuid()]]], 'lines.0.tax_rate_id'],
            [['form' => 'bill', 'date' => $date, 'contact_id' => $customer], 'contact_id'],
            [['form' => 'invoice', 'date' => $date, 'contact_id' => $supplier], 'contact_id'],
        ] as [$body, $field]) {
            $this->postJson(self::ROUTE, $body, $this->h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        // A document id that is not found is only not left out.
        $this->asked(['form' => 'bill', 'date' => $date, 'contact_id' => $supplier, 'document_id' => (string) Str::uuid()]);
    }

    public function test_only_within_the_forms_own_permission_and_while_switched_on(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $customer = $this->customer('Tomoca Cafe');
        $date = now()->format('Y-m-d');
        $bill = ['form' => 'bill', 'date' => $date, 'contact_id' => $supplier];

        $this->actingAs($this->member('purchasing'), 'sanctum');
        $this->asked($bill);
        $this->postJson(self::ROUTE, ['form' => 'invoice', 'date' => $date, 'contact_id' => $customer], $this->h)->assertForbidden();
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->asked(['form' => 'invoice', 'date' => $date, 'contact_id' => $customer]);
        $this->postJson(self::ROUTE, $bill, $this->h)->assertForbidden();
        $this->actingAs($this->member('custom'), 'sanctum');
        foreach (['bill', 'invoice', 'expense', 'journal', 'payment_received', 'payment_made'] as $form) {
            $this->postJson(self::ROUTE, ['form' => $form, 'date' => $date], $this->h)->assertForbidden();
        }

        $this->actingAs($this->first, 'sanctum');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->postJson(self::ROUTE, $bill, $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => true]], $this->h)->assertOk();
        config(['assistant.enabled' => false]);
        $this->postJson(self::ROUTE, $bill, $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        config(['assistant.enabled' => true]);
        $this->asked($bill);
    }

    public function test_another_companys_records_are_never_read(): void
    {
        $ours = $this->supplier('Ethio Telecom');
        $this->bill($ours, '2026-11-10', [['6300', '1100']], reference: 'INV-77');
        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $theirs = $this->postJson('/api/v1/suppliers', ['name' => 'Ethio Telecom'], $hb)->assertCreated()->json('id');
        $theirBank = (string) $this->owner()->table('accounts')->where(['company_id' => $b, 'system_key' => 'bank'])->value('id');

        // B's owner, in A: not a member. In B, A's supplier and A's accounts are not found.
        $this->postJson(self::ROUTE, ['form' => 'bill', 'date' => '2026-11-10', 'contact_id' => $ours], $this->h)->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $this->postJson(self::ROUTE, ['form' => 'bill', 'date' => '2026-11-10', 'contact_id' => $ours], $hb)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->postJson(self::ROUTE, ['form' => 'journal', 'date' => '2026-11-10', 'lines' => [['account_id' => $this->account('6300'), 'debit' => '1.00']]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        // B's own supplier of the same name, the same bill no. and total: nothing of A's is a duplicate.
        $found = $this->postJson(self::ROUTE, ['form' => 'bill', 'date' => '2026-11-10', 'contact_id' => $theirs, 'reference' => 'INV-77', 'total' => '1100.00',
            'lines' => [['account_id' => $theirBank]]], $hb)->assertOk()->json('data');
        $this->assertSame([], array_values(array_filter($found, fn (array $f) => $f['check'] === 'duplicate')));
    }

    // ---- fixtures ----

    /** Whoever made the first company: its owner. */
    private ?User $first = null;

    /** The findings of one check for what a form holds (today, unless a date is given). */
    private function found(string $form, array $values, string $check): array
    {
        $all = $this->asked(['form' => $form, 'date' => now()->format('Y-m-d'), ...$values])->json('data');

        return array_values(array_filter($all, fn (array $f) => $f['check'] === $check));
    }

    private function asked(array $body): TestResponse
    {
        return $this->postJson(self::ROUTE, $body, $this->h)->assertOk()->assertJsonStructure(['data']);
    }

    private function supplier(string $name): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    private function customer(string $name): string
    {
        return (string) $this->postJson('/api/v1/customers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    /** A posted bill with the lines given (account code, amount). */
    private function bill(string $supplier, string $date, array $lines, ?string $reference = null): string
    {
        $id = (string) $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'reference' => $reference ?? 'R-' . Str::random(8),
            'lines' => array_map(fn (array $l) => ['description' => 'Line', 'quantity' => '1', 'unit_price' => $l[1], 'account_id' => $this->account($l[0])], $lines)], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    /** A posted invoice of 1,000.00 (two at 500). */
    private function invoice(string $customer, string $date): string
    {
        $id = (string) $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => $date, 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->system('sales')]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function vat(): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->company, 'kind' => 'vat'])->where('rate', '0.15')->value('id');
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
        return collect(['documents', 'document_lines', 'contacts', 'audit_log', 'assist_events', 'journal_entries'])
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
