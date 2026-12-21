<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A deposit taken on a sales order (161): an ordinary payment received, held as the customer's credit, applied to the
 * invoices made from the order as each is approved, oldest deposit first. Never more than the order still has to be
 * paid; undone by reversing the payment; a cancelled order leaves it as credit. Database rules: T203.
 */
final class OrderDepositTest extends TestCase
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

    /** An accepted order of two lines, 600 + 400, no tax. @return array{0: string, 1: string, 2: string} id and the two line ids */
    private function order(): array
    {
        $order = $this->postJson('/api/v1/sales-orders', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'ETB', 'lines' => [
            ['description' => 'Roasted coffee', 'quantity' => '1', 'unit_price' => '600', 'account_id' => $this->c['sales']],
            ['description' => 'Delivery', 'quantity' => '1', 'unit_price' => '400', 'account_id' => $this->c['sales']],
        ]], $this->h)->assertCreated()->json();
        $this->postJson("/api/v1/sales-orders/{$order['id']}/deposit", $this->deposit('100'), $this->h)
            ->assertUnprocessable();   // a draft order takes no deposit yet
        $this->postJson("/api/v1/sales-orders/{$order['id']}/accept", [], $this->h)->assertOk()->assertJsonPath('can.take_deposit', true)
            ->assertJsonPath('deposits.still_to_pay', '1000.00');

        return [$order['id'], ...array_column($order['lines'], 'id')];
    }

    private function deposit(string $amount, array $over = []): array
    {
        return ['account_id' => $this->c['bank'], 'payment_date' => '2026-11-05', 'method' => 'bank_transfer', 'amount' => $amount, ...$over];
    }

    public function test_a_deposit_is_held_as_credit_and_applied_when_the_invoice_is_approved(): void
    {
        [$id] = $this->order();
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('1000.01'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('100', ['payment_date' => '2999-01-01']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('100', ['account_id' => $this->c['sales']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('account_id');

        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('300'), $this->h)->assertCreated()
            ->assertJsonPath('deposits.received', '300.00')->assertJsonPath('deposits.still_to_pay', '700.00')
            ->assertJsonPath('deposits.deposits.0.amount', '300.00')->assertJsonPath('deposits.deposits.0.used', '0.00')
            ->assertJsonPath('deposits.deposits.0.reference', 'Deposit on ' . $this->getJson("/api/v1/sales-orders/{$id}", $this->h)->json('number'));
        $payment = $this->owner()->table('payments')->where(['company_id' => $this->c['company'], 'deposit_document_id' => $id])->first();
        $this->assertSame('300.00', (string) $payment->amount);
        $this->assertNotNull($payment->journal_entry_id, 'posted by the PostingService');
        $this->assertSame(0, $this->owner()->table('payment_allocations')->where('payment_id', $payment->id)->count(), 'held as credit');
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'sales_order_deposit_taken', 'subject_id' => $id])->exists());

        // Its amount is the order's: changing it means reversing it.
        $this->getJson("/api/v1/payments-received/{$payment->id}", $this->h)->assertOk()->assertJsonPath('unallocated', '300.00');

        $invoice = $this->postJson("/api/v1/sales-orders/{$id}/convert", ['to' => 'invoice'], $this->h)->assertCreated()->json('id');
        $this->getJson("/api/v1/invoices/{$invoice}", $this->h)->assertOk()->assertJsonPath('order_deposit.amount', '300.00')->assertJsonPath('order_deposit.order_id', $id);
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $this->h)->assertOk()
            ->assertJsonPath('amount_due', '700.00')->assertJsonPath('status', 'part_paid');
        $this->getJson("/api/v1/invoices/{$invoice}", $this->h)->assertOk()->assertJsonPath('order_deposit', null);
        $this->assertSame('300.00', (string) $this->owner()->table('payment_allocations')->where(['payment_id' => $payment->id, 'document_id' => $invoice])->value('amount'));
        $this->getJson("/api/v1/sales-orders/{$id}", $this->h)->assertOk()->assertJsonPath('deposits.used', '300.00')
            ->assertJsonPath('deposits.deposits.0.used', '300.00')->assertJsonPath('can.take_deposit', false);
    }

    public function test_deposits_are_shared_over_invoices_made_in_parts_oldest_first(): void
    {
        [$id, $coffee, $delivery] = $this->order();
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('500'), $this->h)->assertCreated();
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('200', ['payment_date' => '2026-11-06']), $this->h)->assertCreated()
            ->assertJsonPath('deposits.still_to_pay', '300.00');
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('300.01'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('amount');

        // First invoice: the delivery, 400; the older 500 pays it, 100 of it left.
        $first = $this->postJson("/api/v1/sales-orders/{$id}/convert", ['to' => 'invoice', 'lines' => [['line_id' => $delivery, 'quantity' => '1'], ['line_id' => $coffee, 'quantity' => '0']]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$first}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '0.00')->assertJsonPath('status', 'paid');

        // Second invoice: the coffee, 600; the 100 left and the 200 pay 300 of it.
        $second = $this->postJson("/api/v1/sales-orders/{$id}/convert", ['to' => 'invoice'], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$second}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '300.00');
        $shown = $this->getJson("/api/v1/sales-orders/{$id}", $this->h)->assertOk()->assertJsonPath('deposits.received', '700.00')
            ->assertJsonPath('deposits.used', '700.00')->assertJsonPath('status', 'converted');
        $this->assertSame(['500.00', '200.00'], array_column($shown->json('deposits.deposits'), 'used'));
    }

    public function test_a_deposit_taken_after_an_invoice_was_approved_is_applied_at_once(): void
    {
        [$id, $coffee, $delivery] = $this->order();
        $first = $this->postJson("/api/v1/sales-orders/{$id}/convert", ['to' => 'invoice', 'lines' => [['line_id' => $delivery, 'quantity' => '1'], ['line_id' => $coffee, 'quantity' => '0']]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$first}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '400.00');

        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('600'), $this->h)->assertCreated()->assertJsonPath('deposits.used', '400.00');
        $this->getJson("/api/v1/invoices/{$first}", $this->h)->assertOk()->assertJsonPath('amount_due', '0.00');
    }

    public function test_a_reversed_deposit_is_not_counted_and_a_cancelled_order_leaves_it_as_credit(): void
    {
        [$id] = $this->order();
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('400'), $this->h)->assertCreated();
        $payment = $this->owner()->table('payments')->where(['company_id' => $this->c['company'], 'deposit_document_id' => $id])->value('id');
        $this->postJson("/api/v1/payments-received/{$payment}/reverse", ['date' => '2026-11-07', 'reason' => 'Taken in error'], $this->h)->assertOk();
        $this->getJson("/api/v1/sales-orders/{$id}", $this->h)->assertOk()->assertJsonPath('deposits.received', '0.00')
            ->assertJsonPath('deposits.still_to_pay', '1000.00')->assertJsonPath('deposits.deposits.0.status', 'reversed');

        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('250'), $this->h)->assertCreated();
        $this->postJson("/api/v1/sales-orders/{$id}/cancel", ['note' => 'Customer changed their mind'], $this->h)->assertOk()->assertJsonPath('status', 'void')
            ->assertJsonPath('can.take_deposit', false);
        $kept = $this->owner()->table('payments')->where(['company_id' => $this->c['company'], 'deposit_document_id' => $id, 'status' => 'posted'])->value('id');
        $this->getJson("/api/v1/payments-received/{$kept}", $this->h)->assertOk()->assertJsonPath('unallocated', '250.00');
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('100'), $this->h)->assertUnprocessable();
    }

    public function test_a_quote_takes_no_deposit_and_an_order_stores_none(): void
    {
        $this->postJson("/api/v1/quotes/{$this->c['quote']}/accept", [], $this->h)->assertOk();
        $this->postJson("/api/v1/sales-orders/{$this->c['quote']}/deposit", $this->deposit('100'), $this->h)->assertNotFound();

        $order = $this->postJson('/api/v1/sales-orders', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'ETB',
            'deposit_amount' => '100', 'deposit_account_id' => $this->c['bank'],
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '1', 'unit_price' => '600', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        // No deposit on the order itself (113's columns, no amount and no account): an order's deposit is a payment.
        $this->assertSame(['0.00', null], array_values((array) $this->owner()->table('documents')->where('id', $order)->first(['deposit_amount', 'deposit_account_id'])));
    }

    public function test_another_company_cannot_take_a_deposit_on_the_order_or_see_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        [$id] = $this->order();
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", $this->deposit('300'), $this->h)->assertCreated();

        $hb = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        // Their own order exists and works; this company's order is not found, even with their own bank account.
        $this->postJson("/api/v1/sales-orders/{$id}/deposit", ['account_id' => $b['bank'], 'payment_date' => '2026-11-05', 'method' => 'cash', 'amount' => '10'], $hb)->assertNotFound();
        $this->getJson("/api/v1/sales-orders/{$id}", $hb)->assertNotFound();
        $this->assertSame(1, $this->owner()->table('payments')->where('deposit_document_id', $id)->count());
    }
}
