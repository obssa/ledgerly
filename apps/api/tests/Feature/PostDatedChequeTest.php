<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 5: post-dated cheques (062). A customer's cheque dated next week is held, not booked; on its date it is
 * presented and becomes a cheque received (the customer's credit until allocated). A cheque written to a supplier
 * becomes a cheque paid, its number used once. Another company's customer is not found; nothing posts while held.
 * Presented, it is applied to the invoices or bills chosen then. A role that records cheques received (Sales) sees and
 * presents those without the rest of banking.
 */
final class PostDatedChequeTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_a_post_dated_cheque_is_held_then_presented_as_a_payment_on_its_date(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $this->travelTo(Carbon::parse('2026-11-10 12:00'));
        $cheque = fn (array $over = []) => [...['direction' => 'in', 'contact_id' => $c['contact'], 'account_id' => $c['bank'], 'cheque_number' => 'CH-77',
            'drawn_on' => 'Dashen Bank', 'handed_on' => '2026-11-10', 'cheque_date' => '2026-11-20', 'currency' => 'ETB', 'amount' => '500'], ...$over];
        $entries = fn () => $this->owner()->table('journal_entries')->where('company_id', $c['company'])->count();
        $before = $entries();

        $this->postJson('/api/v1/post-dated-cheques', $cheque(['cheque_date' => '2026-11-10']), $h)->assertUnprocessable()->assertJsonValidationErrors('cheque_date');
        $this->postJson('/api/v1/post-dated-cheques', $cheque(['contact_id' => $b['contact']]), $h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $id = $this->postJson('/api/v1/post-dated-cheques', $cheque(), $h)->assertCreated()->assertJsonPath('status', 'held')->json('id');
        $this->assertSame($before, $entries(), 'a held cheque is not in the books');
        $list = $this->getJson('/api/v1/post-dated-cheques', $h)->assertOk();
        $row = collect($list->json('data'))->firstWhere('id', $id);
        $this->assertSame([false, 'Dashen Bank'], [$row['due'], $row['drawn_on']]);
        $this->assertSame('600.00', collect($list->json('held'))->firstWhere('direction', 'in')['amount']);   // with the fixture's 100.00

        // Not before its date; on it, a cheque received for 500.00 that the customer can apply to their invoices.
        $this->postJson("/api/v1/post-dated-cheques/{$id}/present", [], $h)->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->travelTo(Carbon::parse('2026-11-21 12:00'));
        $this->assertTrue(collect($this->getJson('/api/v1/post-dated-cheques', $h)->json('data'))->firstWhere('id', $id)['due']);
        $payment = $this->postJson("/api/v1/post-dated-cheques/{$id}/present", ['date' => '2026-11-21'], $h)->assertOk()
            ->assertJsonPath('status', 'presented')->assertJsonPath('closed_on', '2026-11-21')->json('payment_id');
        $this->getJson("/api/v1/payments-received/{$payment}", $h)->assertOk()->assertJsonPath('method', 'cheque')->assertJsonPath('cheque_number', 'CH-77')
            ->assertJsonPath('amount', '500.00')->assertJsonPath('payment_date', '2026-11-21');
        $this->assertSame($before + 1, $entries());
        $this->postJson("/api/v1/post-dated-cheques/{$id}/present", [], $h)->assertUnprocessable();

        // One written to the supplier: numbered once on the account, then paid on its date.
        $out = fn (array $over = []) => $cheque(['direction' => 'out', 'contact_id' => $c['supplier'], 'cheque_number' => '880001', 'handed_on' => '2026-11-21',
            'cheque_date' => '2026-11-28', 'amount' => '300', ...$over]);
        $this->postJson('/api/v1/post-dated-cheques', $out(['contact_id' => $c['contact']]), $h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $written = $this->postJson('/api/v1/post-dated-cheques', $out(), $h)->assertCreated()->json('id');
        $this->postJson('/api/v1/post-dated-cheques', $out(['amount' => '50']), $h)->assertUnprocessable()->assertJsonValidationErrors('cheque_number');
        $this->travelTo(Carbon::parse('2026-11-28 12:00'));
        $paid = $this->postJson("/api/v1/post-dated-cheques/{$written}/present", [], $h)->assertOk()->json('payment_id');
        $this->getJson("/api/v1/payments-made/{$paid}", $h)->assertOk()->assertJsonPath('cheque_number', '880001')->assertJsonPath('amount', '300.00');

        // Cancelled with a reason: it never becomes a payment.
        $this->postJson("/api/v1/post-dated-cheques/{$c['post_dated_cheque']}/cancel", [], $h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson("/api/v1/post-dated-cheques/{$c['post_dated_cheque']}/cancel", ['reason' => 'Returned to the customer'], $h)->assertOk()->assertJsonPath('status', 'cancelled');
        $this->assertSame(['post_dated_cheque_cancelled', 'post_dated_cheque_presented', 'post_dated_cheque_recorded'],
            $this->owner()->table('audit_log')->where('company_id', $c['company'])->where('action', 'like', 'post_dated_cheque_%')->distinct()->orderBy('action')->pluck('action')->all());
    }

    public function test_a_cheque_in_another_currency_through_a_birr_account_is_presented_at_its_rate(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $this->travelTo(Carbon::parse('2026-11-10 12:00'));
        $cheque = fn (array $over = []) => [...['direction' => 'out', 'contact_id' => $c['supplier'], 'account_id' => $c['bank'], 'cheque_number' => '990001',
            'handed_on' => '2026-11-10', 'cheque_date' => '2026-11-20', 'currency' => 'USD', 'amount' => '300'], ...$over];
        $usd = $this->postJson('/api/v1/post-dated-cheques', $cheque(), $h)->assertCreated()->json('id');
        $birr = $this->postJson('/api/v1/post-dated-cheques', $cheque(['cheque_number' => '990002', 'currency' => 'ETB']), $h)->assertCreated()->json('id');

        // The list says which cheque needs a rate when it is presented: the one in dollars on the birr account.
        $rows = collect($this->getJson('/api/v1/post-dated-cheques', $h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame(['ETB', null], [$rows[$usd]['through_currency'], $rows[$birr]['through_currency']]);

        // Without a rate or what the account moved it is refused, and stays held; nothing is booked at a rate nobody saw.
        $this->travelTo(Carbon::parse('2026-11-21 12:00'));
        $entries = fn () => $this->owner()->table('journal_entries')->where('company_id', $c['company'])->count();
        $before = $entries();
        $this->postJson("/api/v1/post-dated-cheques/{$usd}/present", [], $h)->assertUnprocessable()->assertJsonValidationErrors('account_amount');
        $this->postJson("/api/v1/post-dated-cheques/{$usd}/present", ['fx_rate' => 'high'], $h)->assertUnprocessable()->assertJsonValidationErrors('fx_rate');
        $this->assertSame($before, $entries());
        $this->assertSame('held', $this->owner()->table('post_dated_cheques')->where('id', $usd)->value('status'));

        // With the rate: USD 300.00 at 150 leaves the birr account as ETB 45,000.00.
        $paid = $this->postJson("/api/v1/post-dated-cheques/{$usd}/present", ['fx_rate' => '150'], $h)->assertOk()->assertJsonPath('status', 'presented')->json('payment_id');
        $payment = $this->owner()->table('payments')->where('id', $paid)->first();
        $this->assertSame(['USD', '300.00', '45000.00'], [$payment->currency, (string) $payment->amount, (string) $payment->account_amount]);
        $this->assertEqualsWithDelta(150.0, (float) $payment->fx_rate, 0.0000005);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'post_dated_cheque_presented', 'subject_id' => $usd])->first();
        $this->assertNotNull($audit);

        // What the account moved, from the bank slip, gives the rate instead: ETB 45,300.00 for USD 300.00 is 151.
        $slip = $this->postJson('/api/v1/post-dated-cheques', $cheque(['cheque_number' => '990003', 'handed_on' => '2026-11-21', 'cheque_date' => '2026-11-22']), $h)->assertCreated()->json('id');
        $this->travelTo(Carbon::parse('2026-11-22 12:00'));
        $byslip = $this->postJson("/api/v1/post-dated-cheques/{$slip}/present", ['account_amount' => '45300'], $h)->assertOk()->json('payment_id');
        $this->assertEqualsWithDelta(151.0, (float) $this->owner()->table('payments')->where('id', $byslip)->value('fx_rate'), 0.0000005);

        // Another company neither sees nor presents it.
        $hb = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->assertNull(collect($this->getJson('/api/v1/post-dated-cheques', $hb)->assertOk()->json('data'))->firstWhere('id', $birr));
        $this->postJson("/api/v1/post-dated-cheques/{$birr}/present", [], $hb)->assertNotFound();
    }

    public function test_sales_records_cheques_received_and_presents_them_applied_to_an_invoice(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $this->travelTo(Carbon::parse('2026-11-10 12:00'));
        // The owner writes one to the supplier: Sales does not see it.
        $written = $this->postJson('/api/v1/post-dated-cheques', ['direction' => 'out', 'contact_id' => $c['supplier'], 'account_id' => $c['bank'], 'cheque_number' => '880002',
            'handed_on' => '2026-11-10', 'cheque_date' => '2026-11-30', 'currency' => 'ETB', 'amount' => '200'], $h)->assertCreated()->json('id');

        $sales = $this->createUser('Selam', 'sales-' . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $sales->getKey(), 'role' => 'sales']);
        $this->actingAs($sales, 'sanctum');
        $received = ['direction' => 'in', 'contact_id' => $c['contact'], 'account_id' => $c['bank'], 'cheque_number' => 'CH-88', 'drawn_on' => 'Awash Bank',
            'handed_on' => '2026-11-10', 'cheque_date' => '2026-11-20', 'currency' => 'ETB', 'amount' => '500'];
        $id = $this->postJson('/api/v1/post-dated-cheques', $received, $h)->assertCreated()->json('id');
        $this->postJson('/api/v1/post-dated-cheques', [...$received, 'direction' => 'out', 'contact_id' => $c['supplier'], 'cheque_number' => '880003'], $h)->assertForbidden();
        $list = $this->getJson('/api/v1/post-dated-cheques', $h)->assertOk()->assertJsonPath('can', ['receive' => true, 'pay' => false]);
        $this->assertSame(['in'], collect($list->json('data'))->pluck('direction')->unique()->values()->all());
        $this->assertNull(collect($list->json('data'))->firstWhere('id', $written));
        $this->assertNull(collect($list->json('held'))->firstWhere('direction', 'out'));
        $this->getJson("/api/v1/bank-accounts/{$c['bank']}/register", $h)->assertForbidden();   // the rest of banking stays closed

        // On its date the customer's open invoice is offered, and the cheque is applied to it when presented.
        $this->travelTo(Carbon::parse('2026-11-21 12:00'));
        $row = collect($this->getJson('/api/v1/post-dated-cheques', $h)->json('data'))->firstWhere('id', $id);
        $invoice = collect($row['open_documents'])->firstWhere('id', $c['invoice']);
        $this->assertNotNull($invoice, "the customer's open invoice is offered");
        $due = $invoice['amount_due'];
        $this->postJson("/api/v1/post-dated-cheques/{$id}/present", ['allocations' => [['document_id' => $b['invoice'], 'amount' => '100']]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('allocations.0.invoice_id');   // another company's invoice
        $this->postJson("/api/v1/post-dated-cheques/{$id}/present", ['allocations' => [['document_id' => $c['invoice'], 'amount' => '500.01']]], $h)
            ->assertUnprocessable();   // more than the cheque
        $payment = $this->postJson("/api/v1/post-dated-cheques/{$id}/present", ['allocations' => [['document_id' => $c['invoice'], 'amount' => '300']]], $h)
            ->assertOk()->assertJsonPath('status', 'presented')->json('payment_id');
        $this->assertSame('300.00', (string) $this->owner()->table('payment_allocations')->where(['payment_id' => $payment, 'document_id' => $c['invoice']])->value('amount'));
        $this->assertSame(bcsub($due, '300', 2), (string) $this->owner()->table('documents')->where('id', $c['invoice'])->value('amount_due'));
        $this->assertNotNull($this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'post_dated_cheque_presented', 'subject_id' => $id])->value('id'));

        // Another company sees none of these and cannot present them.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $theirs = $this->getJson('/api/v1/post-dated-cheques', ['X-Company-Id' => $b['company']])->assertOk();
        $this->assertNull(collect($theirs->json('data'))->firstWhere('id', $id));
        $this->postJson("/api/v1/post-dated-cheques/{$written}/present", [], ['X-Company-Id' => $b['company']])->assertNotFound();
    }
}
