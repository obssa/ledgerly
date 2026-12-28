<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 175: a document in another currency settled in parts clears to the cent. Each part takes the part at the document's
 * rate off its control account, except the part that leaves nothing due, which takes off exactly what the ledger still
 * holds for the document; the cent of rounding is an exchange gain or loss. Every part keeps what it took off, and taking
 * it back gives exactly that back. The aged reports value a document in another currency at what the ledger holds for
 * it, so they agree with the trial balance to the cent, on any date. Database rules: T230 to T232.
 *
 * The numbers, at 130.005 birr to the dollar:
 *   USD 301.00 = 39,131.505, posted as ETB 39,131.51
 *   USD 101.00 = 13,130.505, a part of ETB 13,130.51
 *   USD  99.00 = 12,870.495, a part of ETB 12,870.50 at the rate
 *   Paid 101.00 + 101.00 + 99.00, the parts at the rate come to 39,131.52: a cent more than the invoice put on the
 *   receivable. After the first two, 39,131.51 - 2 x 13,130.51 = 12,870.49 is left, and the last part takes off that.
 */
final class SettleToTheCentTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const RATE = '130.005';

    /** @var array<string, string> */
    private array $c;

    private array $h;

    /** A cash account in dollars, so a payment's bank line is the amount at the payment's rate. */
    private string $cash;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->cash = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => '1010'])->value('id');
        $this->owner()->table('accounts')->where('id', $this->cash)->update(['currency' => 'USD']);
    }

    public function test_an_invoice_paid_in_three_parts_clears_to_the_cent_and_the_ageing_agrees_on_every_day(): void
    {
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Hamburg Kaffee Import GmbH'], $this->h)->assertCreated()->json('id');
        $invoice = $this->invoice($customer, '301', '2026-11-10');
        $this->assertSame('39131.51', $this->ledger('accounts_receivable', $customer));

        $this->receive($customer, $invoice, '101', '2026-11-11');
        $this->assertAged('ar-ageing', $customer, '26001.00');
        $this->receive($customer, $invoice, '101', '2026-11-12');
        // 99.00 left: at the rate that is 12,870.50, but the ledger holds 12,870.49 for it, and so does the ageing.
        $this->assertSame(['99.00', '12870.49'], [$this->listed('ar-ageing', $invoice)['amount_due'], $this->listed('ar-ageing', $invoice)['amount']]);
        $this->assertAged('ar-ageing', $customer, '12870.49');
        $this->assertAgrees('receivable');

        // The last part takes off exactly 12,870.49; the bank got 12,870.50 and the cent is a gain.
        $last = $this->receive($customer, $invoice, '99', '2026-11-13');
        $entry = (string) $this->owner()->table('payments')->where('id', $last)->value('journal_entry_id');
        $this->assertSame(['12870.50', '12870.49', '0.01'], [$this->onEntry($entry, $this->cash, 'debit'),
            $this->onEntry($entry, $this->system('accounts_receivable'), 'credit'), $this->onEntry($entry, $this->system('fx_gain_loss'), 'credit')]);
        $this->assertSame(['13130.51', '13130.51', '12870.49'], $this->owner()->table('payment_allocations')->where('document_id', $invoice)
            ->orderBy('applied_on')->pluck('base_amount')->map(fn ($b) => (string) $b)->all());
        $this->assertSame(['0.00', 'paid'], [$this->due($invoice), (string) $this->owner()->table('documents')->where('id', $invoice)->value('status')]);
        $this->assertSame('0.00', $this->ledger('accounts_receivable', $customer), 'nothing of the invoice is left on the receivable');
        $this->assertAged('ar-ageing', $customer, '0.00');
        $this->assertAgrees('receivable');

        // On each day before, the ageing is what the ledger held then.
        foreach (['2026-11-10' => '39131.51', '2026-11-11' => '26001.00', '2026-11-12' => '12870.49'] as $day => $held) {
            $this->assertSame($held, $this->ledger('accounts_receivable', $customer, $day));
            $this->assertAged('ar-ageing', $customer, $held, $day);
        }
        $this->assertSame('12870.49', $this->listed('ar-ageing', $invoice, '2026-11-12')['amount']);

        // Un-applied: the invoice owes its 12,870.49 again, the customer's credit is its 12,870.50 at the payment's rate.
        $allocation = $this->owner()->table('payment_allocations')->where(['payment_id' => $last, 'document_id' => $invoice])->sole();
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'payment_allocation', 'id' => $allocation->id], $this->h)->assertOk();
        $undo = $this->owner()->table('journal_entries')->where(['source_type' => 'payment_allocation', 'source_id' => $last])->sole();
        $this->assertSame(['12870.49', '12870.50', '0.01'], [$this->onEntry($undo->id, $this->system('accounts_receivable'), 'debit'),
            $this->onEntry($undo->id, $this->system('accounts_receivable'), 'credit'), $this->onEntry($undo->id, $this->system('fx_gain_loss'), 'debit')]);
        $this->assertSame('99.00', $this->due($invoice));
        $this->assertSame('-0.01', $this->ledger('accounts_receivable', $customer));
        $this->assertAged('ar-ageing', $customer, '-0.01');
        $this->assertSame('-12870.49', (string) $this->owner()->table('application_log')
            ->where(['allocation_id' => $allocation->id, 'event' => 'removed'])->value('base_amount'), 'the log keeps what came back');
        $this->assertAgrees('receivable');

        // Applied again: it clears the same 12,870.49, the cent a gain again.
        $this->postJson("/api/v1/payments-received/{$last}/allocate", ['allocations' => [['invoice_id' => $invoice, 'amount' => '99']]], $this->h)->assertOk();
        $again = $this->owner()->table('journal_entries')->where(['source_type' => 'payment_allocation', 'source_id' => $last])->where('id', '<>', $undo->id)->sole();
        $this->assertSame(['12870.50', '12870.49', '0.01'], [$this->onEntry($again->id, $this->system('accounts_receivable'), 'debit'),
            $this->onEntry($again->id, $this->system('accounts_receivable'), 'credit'), $this->onEntry($again->id, $this->system('fx_gain_loss'), 'credit')]);
        $this->assertSame('12870.49', (string) $this->owner()->table('payment_allocations')->where(['payment_id' => $last, 'document_id' => $invoice])->value('base_amount'));
        $this->assertSame(['0.00', '0.00'], [$this->due($invoice), $this->ledger('accounts_receivable', $customer)]);
        $this->assertAged('ar-ageing', $customer, '0.00');
        $this->assertAged('ar-ageing', $customer, '12870.49', '2026-11-12');
        $this->assertAgrees('receivable');
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_bill_paid_in_three_parts_clears_to_the_cent(): void
    {
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Hamburg Freight GmbH'], $this->h)->assertCreated()->json('id');
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => '2026-11-10', 'currency' => 'USD', 'fx_rate' => self::RATE, 'reference' => 'HF-301',
            'lines' => [['description' => 'Freight to Djibouti', 'quantity' => '1', 'unit_price' => '301', 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();
        $this->assertSame('39131.51', $this->ledger('accounts_payable', $supplier));

        $this->pay($supplier, $bill, '101', '2026-11-11');
        $this->pay($supplier, $bill, '101', '2026-11-12');
        $this->assertSame('12870.49', $this->listed('ap-ageing', $bill)['amount']);
        $this->assertAged('ap-ageing', $supplier, '12870.49');
        $this->assertAgrees('payable');

        // The last 99.00 leaves the cash at 12,870.50 and clears exactly the 12,870.49 the payable holds: a cent lost.
        $last = $this->pay($supplier, $bill, '99', '2026-11-13');
        $entry = (string) $this->owner()->table('payments')->where('id', $last)->value('journal_entry_id');
        $this->assertSame(['12870.49', '12870.50', '0.01'], [$this->onEntry($entry, $this->system('accounts_payable'), 'debit'),
            $this->onEntry($entry, $this->cash, 'credit'), $this->onEntry($entry, $this->system('fx_gain_loss'), 'debit')]);
        $this->assertSame(['0.00', '0.00'], [$this->due($bill), $this->ledger('accounts_payable', $supplier)]);
        $this->assertAged('ap-ageing', $supplier, '0.00');
        $this->assertAged('ap-ageing', $supplier, '12870.49', '2026-11-12');
        $this->assertAgrees('payable');
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_credit_note_used_up_across_two_invoices_clears_to_the_cent(): void
    {
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Rotterdam Roasters BV'], $this->h)->assertCreated()->json('id');
        // USD 301.00 (ETB 39,131.51), USD 200.00 of it paid (26,001.00): 101.00 left, which the ledger holds at 13,130.51.
        $first = $this->invoice($customer, '301', '2026-11-10');
        $this->receive($customer, $first, '200', '2026-11-11');

        // A credit note of USD 202.00 on it (ETB 26,261.01) settles the 101.00 left: 13,130.51 off each side, nothing to book.
        $credit = $this->postJson("/api/v1/invoices/{$first}/credit-notes", ['issue_date' => '2026-11-12', 'notes' => 'Wrong grade shipped',
            'lines' => [['description' => 'Grade allowance', 'quantity' => '1', 'unit_price' => '202', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $auto = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $first])->sole();
        $this->assertSame(['13130.51', '13130.51', null], [(string) $auto->owed_base, (string) $auto->credit_base, $auto->fx_entry_id]);
        // 101.00 of credit left, which the ledger holds at 26,261.01 - 13,130.51 = 13,130.50 (at the rate, 13,130.51).
        $this->assertSame(['-13130.50', '0.00'], [$this->ledger('accounts_receivable', $customer), $this->due($first)]);
        $this->assertSame('-13130.50', collect($this->getJson('/api/v1/reports/ar-ageing', $this->h)->json('not_applied'))->firstWhere('id', $credit)['amount']);
        $this->assertAged('ar-ageing', $customer, '-13130.50');
        $this->assertAgrees('receivable');

        // The rest of the credit settles a second invoice of USD 101.00 (ETB 13,130.51): the credit gives its last 13,130.50,
        // the invoice takes its 13,130.51, and the cent is an exchange loss, at one rate.
        $second = $this->invoice($customer, '101', '2026-11-14');
        $this->postJson("/api/v1/credit-notes/{$credit}/apply", ['invoice_id' => $second, 'amount' => '101'], $this->h)->assertOk()
            ->assertJsonPath('invoice.amount_due', '0.00')->assertJsonPath('credit_note.amount_due', '0.00');
        $application = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $second])->sole();
        $this->assertSame(['13130.51', '13130.50'], [(string) $application->owed_base, (string) $application->credit_base]);
        $this->assertNotNull($application->fx_entry_id);
        $this->assertSame(['13130.50', '13130.51', '0.01'], [$this->onEntry($application->fx_entry_id, $this->system('accounts_receivable'), 'debit'),
            $this->onEntry($application->fx_entry_id, $this->system('accounts_receivable'), 'credit'), $this->onEntry($application->fx_entry_id, $this->system('fx_gain_loss'), 'debit')]);
        $this->assertSame('0.00', $this->ledger('accounts_receivable', $customer), 'nothing of either invoice or the credit is left on the receivable');
        $this->assertAged('ar-ageing', $customer, '0.00');
        $this->assertAgrees('receivable');

        // Un-applied, the credit and the invoice get back exactly what they gave, with the exchange difference: the second
        // invoice owes its 13,130.51 again and the credit holds its 13,130.50 again, a cent apart.
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $application->id], $this->h)->assertOk();
        $this->assertSame(['0.01', '101.00', '101.00'], [$this->ledger('accounts_receivable', $customer), $this->due($second), $this->due($credit)]);
        $this->assertSame('13130.51', $this->listed('ar-ageing', $second)['amount']);
        $this->assertAged('ar-ageing', $customer, '0.01');
        $this->assertAgrees('receivable');
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_another_company_neither_reaches_nor_sees_the_parts(): void
    {
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Hamburg Kaffee Import GmbH'], $this->h)->assertCreated()->json('id');
        $invoice = $this->invoice($customer, '301', '2026-11-10');
        $paid = $this->receive($customer, $invoice, '101', '2026-11-11');
        $allocation = (string) $this->owner()->table('payment_allocations')->where('payment_id', $paid)->value('id');

        $b = $this->companyWithRecords('b@example.test', 'Company B');
        $this->actingAs($this->lastUser, 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        // Company B can neither un-apply company A's part nor settle company A's invoice with its own payment.
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'payment_allocation', 'id' => $allocation], $hb)->assertNotFound();
        $this->postJson("/api/v1/payments-received/{$b['payment']}/allocate", ['allocations' => [['invoice_id' => $invoice, 'amount' => '1']]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('allocations.0.invoice_id');
        // Its ageing has nothing of company A's.
        $aged = $this->getJson('/api/v1/reports/ar-ageing', $hb)->assertOk();
        $this->assertNull(collect($aged->json('documents'))->firstWhere('id', $invoice));
        $this->assertNull(collect($aged->json('rows'))->firstWhere('contact_id', $customer));
        $this->assertSame(['0.00', $aged->json('ledger')], [$aged->json('totals.other'), $aged->json('totals.total')]);

        // Company A's part is as it was.
        $this->assertSame(['200.00', '13130.51'], [$this->due($invoice), (string) $this->owner()->table('payment_allocations')->where('id', $allocation)->value('base_amount')]);
    }

    private function invoice(string $customer, string $amount, string $date): string
    {
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => $date, 'currency' => 'USD', 'fx_rate' => self::RATE,
            'lines' => [['description' => 'Green coffee for export', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    /** A payment received in dollars at the invoice's own rate, all of it on the invoice: its id. */
    private function receive(string $customer, string $invoice, string $amount, string $date): string
    {
        return (string) $this->postJson('/api/v1/payments-received', ['contact_id' => $customer, 'account_id' => $this->cash, 'payment_date' => $date,
            'method' => 'cash', 'currency' => 'USD', 'fx_rate' => self::RATE, 'amount' => $amount,
            'allocations' => [['invoice_id' => $invoice, 'amount' => $amount]]], $this->h)->assertCreated()->json('id');
    }

    /** A payment made in dollars at the bill's own rate, all of it on the bill: its id. */
    private function pay(string $supplier, string $bill, string $amount, string $date): string
    {
        return (string) $this->postJson('/api/v1/payments-made', ['contact_id' => $supplier, 'account_id' => $this->cash, 'payment_date' => $date,
            'method' => 'cash', 'currency' => 'USD', 'fx_rate' => self::RATE, 'amount' => $amount,
            'allocations' => [['bill_id' => $bill, 'amount' => $amount]]], $this->h)->assertCreated()->json('id');
    }

    /**
     * A customer's (or supplier's) balance on the control account at the date (all of it when none), in its natural
     * sign: the receivable as a debit, the payable as a credit.
     */
    private function ledger(string $system, string $contact, ?string $asOf = null): string
    {
        $lines = fn () => $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $this->system($system), 'contact_id' => $contact])
            ->when($asOf !== null, fn ($q) => $q->where('entry_date', '<=', $asOf));
        [$debit, $credit] = [(string) $lines()->sum('debit'), (string) $lines()->sum('credit')];
        return $system === 'accounts_payable' ? bcsub($credit, $debit, 2) : bcsub($debit, $credit, 2);
    }

    /** The customer's or supplier's row of the ageing at the date agrees with the ledger: nothing else, and the total is $expected. */
    private function assertAged(string $report, string $contact, string $expected, ?string $asOf = null): void
    {
        $row = collect($this->getJson("/api/v1/reports/{$report}" . ($asOf === null ? '' : "?as_of={$asOf}"), $this->h)->assertOk()->json('rows'))
            ->firstWhere('contact_id', $contact);
        $when = $asOf ?? 'today';
        if ($row === null) {
            $this->assertSame('0.00', $expected, "{$report} at {$when}: nothing is listed");

            return;
        }
        $this->assertSame(['0.00', $expected], [$row['other'], $row['total']], "{$report} at {$when}: the ageing is the ledger, to the cent");
    }

    /** @return array<string, mixed> a document's line in the ageing's detail at the date */
    private function listed(string $report, string $document, ?string $asOf = null): array
    {
        return collect($this->getJson("/api/v1/reports/{$report}" . ($asOf === null ? '' : "?as_of={$asOf}"), $this->h)->assertOk()->json('documents'))
            ->firstWhere('id', $document) ?? [];
    }

    /** The control account and its open items agree, and the aged report adds up to the trial balance, today. */
    private function assertAgrees(string $side): void
    {
        $account = collect($this->getJson('/api/v1/reports/payables-receivables-check', $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
        $this->assertSame(['0.00', []], [$account['difference'], $account['credits_without_difference']], "{$side}: the check agrees");
        $aged = $this->getJson('/api/v1/reports/' . ($side === 'payable' ? 'ap' : 'ar') . '-ageing', $this->h)->assertOk()->json();
        $this->assertSame(['0.00', $aged['ledger']], [$aged['totals']['other'], $aged['totals']['total']], "{$side}: the aged report agrees with the ledger");
        $list = $this->getJson('/api/v1/' . ($side === 'payable' ? 'suppliers' : 'customers'), $this->h)->assertOk()->json('agreement');
        $this->assertSame('0.00', $list['difference'], "{$side}: the list agrees with the ledger");
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    private function onEntry(string $entryId, string $accountId, string $column): string
    {
        return bcadd((string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entryId, 'account_id' => $accountId])->sum($column), '0', 2);
    }

    private function due(string $document): string
    {
        return (string) $this->owner()->table('documents')->where('id', $document)->value('amount_due');
    }
}
