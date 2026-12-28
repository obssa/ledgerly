<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Documents\PaymentReceiptPdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Payment methods of the company's own (173): six built in and the country's own to start with, more added from the form
 * that records money, each working like one of the six for good. A method is renamed and switched off, never deleted;
 * switched off, it is refused on a new payment and still read on the old ones. Every caller that sends only a kind gets
 * the company's built-in method of that kind. Roles: PermissionMatrixTest. Isolation: TenantIsolationTest. Database
 * rules: T221 to T223.
 */
final class PaymentMethodsTest extends TestCase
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

    private function method(string $name): ?string
    {
        return $this->owner()->table('payment_methods')->where(['company_id' => $this->c['company'], 'name' => $name])->value('id');
    }

    private function add(string $name, string $worksLike): string
    {
        return $this->postJson('/api/v1/payment-methods', ['name' => $name, 'works_like' => $worksLike], $this->h)->assertCreated()->json('id');
    }

    /** @return array<string, mixed> 250.00 from the fixture's customer into the bank on 12 Nov, not applied yet */
    private function received(array $over = []): array
    {
        return ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'currency' => 'ETB', 'amount' => '250', 'reference' => 'TB-5510', ...$over];
    }

    /** @return array<string, mixed> 40.00 to the fixture's supplier from the bank on 12 Nov, not applied yet */
    private function paid(array $over = []): array
    {
        return ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'currency' => 'ETB', 'amount' => '40', ...$over];
    }

    public function test_a_company_starts_with_the_six_built_in_and_its_countrys_own_and_adds_its_own(): void
    {
        $list = $this->getJson('/api/v1/payment-methods', $this->h)->assertOk()->assertJsonPath('can.add', true)->assertJsonPath('can.manage', true)->json('data');
        $this->assertSame(['Bank transfer', 'Card', 'Cash', 'Cheque', 'Mobile money', 'Other', 'CBE Birr', 'Telebirr'], array_column($list, 'name'));
        $telebirr = collect($list)->firstWhere('name', 'Telebirr');
        $this->assertSame(['mobile_money', false, true], [$telebirr['works_like'], $telebirr['built_in'], $telebirr['active']]);

        $id = $this->postJson('/api/v1/payment-methods', ['name' => ' Telebirr business ', 'works_like' => 'mobile_money'], $this->h)->assertCreated()
            ->assertJsonPath('name', 'Telebirr business')->assertJsonPath('works_like', 'mobile_money')->assertJsonPath('active', true)->assertJsonPath('built_in', false)->json('id');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $id, 'action' => 'created'])->count());

        // One name once in the company, whatever its capitals; one of the six kinds; a name of at most 40 letters.
        $this->postJson('/api/v1/payment-methods', ['name' => 'TELEBIRR Business', 'works_like' => 'cash'], $this->h)->assertUnprocessable()
            ->assertJsonValidationErrors('name')->assertJsonPath('errors.name.0', 'There is already a payment method called Telebirr business.');
        $this->postJson('/api/v1/payment-methods', ['name' => 'cash', 'works_like' => 'cash'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson('/api/v1/payment-methods', ['name' => 'Crypto wallet', 'works_like' => 'crypto'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('works_like');
        $this->postJson('/api/v1/payment-methods', ['name' => str_repeat('M', 41), 'works_like' => 'other'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson('/api/v1/payment-methods', ['works_like' => 'other'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('name');
    }

    public function test_a_method_is_renamed_and_switched_off_never_deleted_and_works_like_the_same_for_good(): void
    {
        $id = $this->add('Telebirr business', 'mobile_money');

        $this->putJson("/api/v1/payment-methods/{$id}", ['name' => 'Telebirr merchant'], $this->h)->assertOk()->assertJsonPath('name', 'Telebirr merchant');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $id, 'action' => 'updated'])->count());
        $this->putJson("/api/v1/payment-methods/{$id}", ['works_like' => 'cash'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('works_like');
        $this->putJson("/api/v1/payment-methods/{$id}", ['name' => 'cbe birr'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->putJson("/api/v1/payment-methods/{$id}", ['name' => 'Telebirr merchant', 'works_like' => 'mobile_money', 'active' => false], $this->h)->assertOk()
            ->assertJsonPath('active', false);

        // A built-in method keeps its name, and may be switched off like any other.
        $cash = $this->method('Cash');
        $this->putJson("/api/v1/payment-methods/{$cash}", ['name' => 'Cash box'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->putJson("/api/v1/payment-methods/{$cash}", ['name' => 'Cash', 'active' => false], $this->h)->assertOk()->assertJsonPath('active', false);
        $names = fn (string $q = '') => array_column($this->getJson('/api/v1/payment-methods' . $q, $this->h)->assertOk()->json('data'), 'name');
        $this->assertNotContains('Cash', $names());
        $this->assertNotContains('Telebirr merchant', $names());
        $this->assertContains('Telebirr merchant', $names('?include_inactive=1'));

        // Never deleted: no route for it, and the database refuses it whoever asks.
        $this->deleteJson("/api/v1/payment-methods/{$id}", [], $this->h)->assertStatus(405);
        try {
            $this->owner()->table('payment_methods')->where('id', $id)->delete();
            $this->fail('A payment method was deleted.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('switched off, never deleted', $e->getMessage());
        }
        try {
            $this->owner()->table('payment_methods')->where('id', $id)->update(['works_like' => 'cash']);
            $this->fail('What a payment method works like was changed.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('for good', $e->getMessage());
        }
    }

    public function test_a_payment_by_the_companys_own_method_keeps_its_kind_and_reads_by_its_name(): void
    {
        $business = $this->add('Telebirr business', 'mobile_money');

        // The method's id alone: the kind is the method's.
        $payment = $this->postJson('/api/v1/payments-received', $this->received(['payment_method_id' => $business]), $this->h)->assertCreated()
            ->assertJsonPath('method', 'mobile_money')->assertJsonPath('payment_method_id', $business)->json('id');
        // A kind alone, as every caller sent it before: the company's built-in method of that kind.
        $this->postJson('/api/v1/payments-received', $this->received(['method' => 'cash', 'reference' => 'RC-2']), $this->h)->assertCreated()
            ->assertJsonPath('method', 'cash')->assertJsonPath('payment_method_id', $this->method('Cash'));
        // Both, when they agree; refused when they do not, or when the id is none of the company's.
        $this->postJson('/api/v1/payments-received', $this->received(['method' => 'mobile_money', 'payment_method_id' => $business, 'reference' => 'TB-5511']), $this->h)
            ->assertCreated();
        $this->postJson('/api/v1/payments-received', $this->received(['method' => 'cash', 'payment_method_id' => $business]), $this->h)->assertUnprocessable()
            ->assertJsonValidationErrors('method')->assertJsonPath('errors.method.0', 'Telebirr business works like mobile money, not cash.');
        $this->postJson('/api/v1/payments-received', $this->received(['payment_method_id' => (string) Str::uuid()]), $this->h)->assertUnprocessable()
            ->assertJsonValidationErrors('payment_method_id');
        $this->postJson('/api/v1/payments-received', $this->received(), $this->h)->assertUnprocessable()->assertJsonValidationErrors('method');

        // Printed and listed by its name; a payment from before by its kind's built-in name.
        $html = DatabaseTenantContext::run($this->c['user'], $this->c['company'], fn () => app(PaymentReceiptPdf::class)->html(
            Company::query()->findOrFail($this->c['company']), Payment::query()->findOrFail($payment)));
        $this->assertStringContainsString('Payment method Telebirr business', $html);
        $rows = collect($this->getJson('/api/v1/reports/transactions?report=payments_received&from=2026-11-01&to=2026-11-30', $this->h)->assertOk()->json('rows'))
            ->keyBy('id');
        $this->assertSame('Telebirr business', $rows[$payment]['method']);
        $this->assertSame('Cash', $rows[$this->c['payment']]['method']);
    }

    public function test_a_method_switched_off_is_refused_on_a_new_payment_and_still_read_on_the_old(): void
    {
        $business = $this->add('Telebirr business', 'mobile_money');
        $payment = $this->postJson('/api/v1/payments-received', $this->received(['payment_method_id' => $business]), $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/payment-methods/{$business}", ['active' => false], $this->h)->assertOk();

        $this->postJson('/api/v1/payments-received', $this->received(['payment_method_id' => $business, 'reference' => 'TB-5512']), $this->h)->assertUnprocessable()
            ->assertJsonPath('errors.payment_method_id.0', 'Telebirr business is switched off: choose another method, or switch it on again in Settings.');
        $shown = $this->getJson("/api/v1/payments-received/{$payment}", $this->h)->assertOk()->assertJsonPath('payment_method_id', $business)->json();

        // An edit keeps it: the payment's own method, switched off since or not.
        $this->putJson("/api/v1/payments-received/{$payment}", $this->received(['payment_method_id' => $business, 'amount' => '260',
            'lock_version' => $shown['lock_version'], 'reason' => 'The wallet shows 260']), $this->h)->assertOk()
            ->assertJsonPath('amount', '260.00')->assertJsonPath('payment_method_id', $business)->assertJsonPath('method', 'mobile_money');
    }

    public function test_a_method_that_works_like_a_cheque_needs_its_number_and_one_like_a_transfer_goes_in_the_bank_file(): void
    {
        $cheque = $this->add('Dashen cheque', 'cheque');
        $this->postJson('/api/v1/payments-made', $this->paid(['payment_method_id' => $cheque]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('cheque_number');
        $this->postJson('/api/v1/payments-made', $this->paid(['payment_method_id' => $cheque, 'cheque_number' => '000301']), $this->h)->assertCreated()
            ->assertJsonPath('method', 'cheque')->assertJsonPath('cheque_number', '000301')->assertJsonPath('payment_method_id', $cheque);
        // Cheques are written one by one: not in a batch.
        $this->postJson('/api/v1/payments-made/batch', ['account_id' => $this->c['bank'], 'payment_date' => '2026-11-12', 'currency' => 'ETB',
            'payment_method_id' => $cheque, 'bills' => [['bill_id' => $this->c['posted_bill']]]], $this->h)->assertUnprocessable()->assertJsonValidationErrors('payment_method_id');

        $transfer = $this->add('Dashen transfer', 'bank_transfer');
        $this->putJson("/api/v1/suppliers/{$this->c['supplier']}", ['payout' => ['bank_name' => 'Dashen Bank', 'account_name' => 'Addis Rentals',
            'account_number' => '5000123456789']], $this->h)->assertOk();
        $sent = $this->postJson('/api/v1/payments-made', $this->paid(['payment_method_id' => $transfer, 'payment_date' => '2026-11-15', 'reference' => 'Nov rent']), $this->h)
            ->assertCreated()->assertJsonPath('method', 'bank_transfer')->json('id');
        $rows = $this->getJson('/api/v1/payments-made/bank-file?' . http_build_query(['date' => '2026-11-15', 'account_id' => $this->c['bank']]), $this->h)->assertOk()->json('rows');
        $this->assertSame([$sent], array_column($rows, 'payment_id'));
    }

    public function test_a_cash_sale_and_an_expense_print_the_companys_method_and_a_plan_keeps_its_method_when_confirmed(): void
    {
        $business = $this->add('Telebirr business', 'mobile_money');
        $sale = $this->postJson('/api/v1/sales-receipts', ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method_id' => $business,
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'reference' => 'TB-55102',
            'lines' => [['description' => 'Cupping session', 'quantity' => '1', 'unit_price' => '300', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()
            ->assertJsonPath('payment_method', 'mobile_money')->assertJsonPath('payment_method_id', $business)->json('id');
        $html = DatabaseTenantContext::run($this->c['user'], $this->c['company'], fn () => app(DocumentPdf::class)->html(
            Company::query()->findOrFail($this->c['company']), Document::query()->findOrFail($sale)));
        $this->assertStringContainsString('Payment method Telebirr business', $html);
        $this->assertStringContainsString('Paid by Telebirr business', $html);

        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->c['bank'], 'payment_method_id' => $business,
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '20', 'account_id' => $this->c['rent']]]], $this->h)
            ->assertCreated()->assertJsonPath('payment_method', 'mobile_money')->assertJsonPath('payment_method_id', $business);
        $this->postJson('/api/v1/expenses', ['contact_id' => $this->c['supplier'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash', 'payment_method_id' => $business,
            'issue_date' => '2026-11-12', 'currency' => 'ETB', 'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '20', 'account_id' => $this->c['rent']]]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_method');

        // A payment scheduled by the method, the method switched off before the day: confirmed, the payment has it still.
        $this->travelTo(Carbon::parse('2026-11-10 09:00', 'UTC'));
        $plan = $this->postJson('/api/v1/scheduled-payments', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'currency' => 'ETB', 'pay_on' => '2026-11-20',
            'payment_method_id' => $business, 'bills' => [['bill_id' => $this->c['posted_bill'], 'amount' => '200']]], $this->h)->assertCreated()
            ->assertJsonPath('method', 'mobile_money')->assertJsonPath('payment_method_id', $business)->json('id');
        $this->putJson("/api/v1/payment-methods/{$business}", ['active' => false], $this->h)->assertOk();
        $this->travelTo(Carbon::parse('2026-11-21 09:00', 'UTC'));
        $confirmed = $this->postJson("/api/v1/scheduled-payments/{$plan}/confirm", ['reference' => 'TB-77'], $this->h)->assertOk()->json('payment_id');
        $this->travelBack();
        $this->getJson("/api/v1/payments-made/{$confirmed}", $this->h)->assertOk()->assertJsonPath('method', 'mobile_money')->assertJsonPath('payment_method_id', $business);
    }
}
