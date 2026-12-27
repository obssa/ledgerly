<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Money a payment leaves unallocated becomes the customer's credit or the advance to a supplier. The payment routes ask
 * before keeping it (NeedsConfirmation, kind `unallocated`), write nothing until it is confirmed, and record what was
 * kept. An edit asks only when it leaves more than the payment already did. Refusals come before the question.
 */
final class UnallocatedMoneyTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // posted invoice 1,050.00, 50.00 paid
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_a_payment_received_that_leaves_money_over_asks_first_and_writes_nothing(): void
    {
        $customer = (string) $this->owner()->table('contacts')->where('id', $this->c['contact'])->value('name');
        $counts = $this->counts();
        $due = $this->due($this->c['invoice']);

        $this->receive(['amount' => '1500', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']]])
            ->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'unallocated')->assertJsonPath('warnings.0.amount', '500.00')->assertJsonPath('warnings.0.currency', 'ETB')
            ->assertJsonPath('warnings.0.as', 'credit')->assertJsonPath('warnings.0.contact_name', $customer)->assertJsonPath('warnings.0.can_proceed', true)
            ->assertJsonPath('message', "ETB 500.00 is not allocated to an invoice. Saved like this it becomes a credit for {$customer}, and their balance shows it until it is used. Allocate it, or confirm keeping it.");
        $this->assertSame($counts, $this->counts(), 'asked, nothing is written');
        $this->assertSame($due, $this->due($this->c['invoice']));

        // A thousand and more is written with its thousands mark.
        $this->receive(['amount' => '3250.5'])->assertStatus(409)->assertJsonPath('warnings.0.amount', '3250.50')
            ->assertJsonPath('message', "ETB 3,250.50 is not allocated to an invoice. Saved like this it becomes a credit for {$customer}, and their balance shows it until it is used. Allocate it, or confirm keeping it.");

        // Confirmed: saved, and the record says what was kept.
        $id = $this->receive(['amount' => '1500', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']], 'acknowledge' => ['unallocated']])
            ->assertCreated()->json('id');
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertJsonPath('unallocated', '500.00');
        $this->assertSame('500.00', $this->audited('payment_received', $id)['unallocated'] ?? null);
        $this->assertSame('0.00', $this->due($this->c['invoice']));
    }

    public function test_a_payment_that_settles_exactly_what_it_brings_is_not_asked(): void
    {
        // 970.00 received and 30.00 withheld settle 1,000.00: nothing is over.
        $id = $this->receive(['amount' => '970', 'withholding' => '30', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']]])
            ->assertCreated()->json('id');
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertJsonPath('unallocated', '0.00');
        $this->assertArrayNotHasKey('unallocated', $this->audited('payment_received', $id));

        $bill = $this->c['posted_bill'];
        $paid = $this->pay(['amount' => '40', 'allocations' => [['bill_id' => $bill, 'amount' => '40']]])->assertCreated()->json('id');
        $this->getJson("/api/v1/payments-made/{$paid}", $this->h)->assertJsonPath('unallocated', '0.00');
    }

    public function test_a_payment_made_that_leaves_money_over_asks_about_an_advance(): void
    {
        $supplier = (string) $this->owner()->table('contacts')->where('id', $this->c['supplier'])->value('name');
        $counts = $this->counts();

        $this->pay(['amount' => '60', 'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '25']]])
            ->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'unallocated')
            ->assertJsonPath('warnings.0.amount', '35.00')->assertJsonPath('warnings.0.as', 'advance')->assertJsonPath('warnings.0.contact_name', $supplier)
            ->assertJsonPath('message', "ETB 35.00 is not allocated to a bill. Saved like this it becomes an advance to {$supplier}, and their balance shows it until it is used. Allocate it, or confirm keeping it.");
        $this->assertSame($counts, $this->counts(), 'asked, nothing is written');

        $id = $this->pay(['amount' => '60', 'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '25']], 'acknowledge' => ['unallocated']])
            ->assertCreated()->json('id');
        $this->getJson("/api/v1/payments-made/{$id}", $this->h)->assertJsonPath('unallocated', '35.00');
        $this->assertSame('35.00', $this->audited('payment_made', $id)['unallocated'] ?? null);
    }

    public function test_a_refusal_is_answered_before_the_question(): void
    {
        // More allocated than received: refused, not asked.
        $this->receive(['amount' => '100', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '101']]])->assertUnprocessable()->assertJsonValidationErrors('allocations');

        // Closed books: refused as before, though the money would also be over.
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-11-10'], $this->h)->assertOk();
        $counts = $this->counts();
        $this->receive(['payment_date' => '2026-11-09'])->assertUnprocessable();
        $this->pay(['payment_date' => '2026-11-09'])->assertUnprocessable();
        $this->assertSame($counts, $this->counts());
    }

    public function test_an_edit_asks_only_when_it_leaves_more_over_than_before(): void
    {
        // An advance of 50.00, kept on purpose.
        $id = $this->pay(['amount' => '50', 'acknowledge' => ['unallocated']])->assertCreated()->json('id');
        $edit = fn (array $over) => $this->putJson("/api/v1/payments-made/{$id}", [
            'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer', 'reference' => 'TT-9',
            'amount' => '50', 'reason' => 'The bank slip says so', ...$over,
        ], $this->h);

        // The same 50.00 over, or less: not asked again.
        $edit(['reference' => 'TT-10'])->assertOk()->assertJsonPath('reference', 'TT-10')->assertJsonPath('unallocated', '50.00');
        $edit(['amount' => '30'])->assertOk()->assertJsonPath('unallocated', '30.00');

        // 80.00 over where 30.00 was: asked, and nothing changes until it is confirmed.
        $entry = (string) $this->owner()->table('payments')->where('id', $id)->value('journal_entry_id');
        $edit(['amount' => '80'])->assertStatus(409)->assertJsonPath('warnings.0.kind', 'unallocated')->assertJsonPath('warnings.0.amount', '80.00')
            ->assertJsonPath('warnings.0.as', 'advance');
        $this->assertSame(['30.00', $entry], [(string) $this->owner()->table('payments')->where('id', $id)->value('amount'),
            (string) $this->owner()->table('payments')->where('id', $id)->value('journal_entry_id')]);
        $edit(['amount' => '80', 'acknowledge' => ['unallocated']])->assertOk()->assertJsonPath('unallocated', '80.00');

        // A payment received that settled all it brought, raised without a new allocation: asked.
        $received = $this->receive(['amount' => '1000', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']]])->assertCreated()->json('id');
        $body = ['account_id' => $this->c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer', 'reference' => 'TRF-1', 'amount' => '1200',
            'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']], 'reason' => 'The bank shows 1,200'];
        $this->putJson("/api/v1/payments-received/{$received}", $body, $this->h)->assertStatus(409)->assertJsonPath('warnings.0.amount', '200.00')
            ->assertJsonPath('warnings.0.as', 'credit');
        $this->putJson("/api/v1/payments-received/{$received}", [...$body, 'acknowledge' => ['unallocated']], $this->h)->assertOk()->assertJsonPath('unallocated', '200.00');
    }

    /** @param array<string, mixed> $over */
    private function receive(array $over = []): TestResponse
    {
        return $this->postJson('/api/v1/payments-received', [
            'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer',
            'reference' => 'TRF-1', 'currency' => 'ETB', 'amount' => '100', ...$over,
        ], $this->h);
    }

    /** @param array<string, mixed> $over */
    private function pay(array $over = []): TestResponse
    {
        return $this->postJson('/api/v1/payments-made', [
            'contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer',
            'reference' => 'TT-9', 'currency' => 'ETB', 'amount' => '100', ...$over,
        ], $this->h);
    }

    /** @return array<string, int> payments, journal entries and audit records in the company */
    private function counts(): array
    {
        $company = $this->c['company'];

        return [
            'payments' => $this->owner()->table('payments')->where('company_id', $company)->count(),
            'entries' => $this->owner()->table('journal_entries')->where('company_id', $company)->count(),
            'audit' => $this->owner()->table('audit_log')->where('company_id', $company)->count(),
        ];
    }

    private function due(string $document): string
    {
        return (string) $this->owner()->table('documents')->where('id', $document)->value('amount_due');
    }

    /** @return array<string, mixed> the audit record's after */
    private function audited(string $action, string $subject): array
    {
        $row = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action, 'subject_id' => $subject])->sole();

        return json_decode((string) $row->after, true) ?? [];
    }
}
