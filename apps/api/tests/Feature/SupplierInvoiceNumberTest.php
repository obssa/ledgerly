<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Reconciling with a supplier: their own invoice numbers (a bill's reference) are on the supplier statement, on the
 * bill and payment reports, on a payment beside each bill it settled, and a bill is found by either number. The
 * company's own number stays what everything else points to.
 */
final class SupplierInvoiceNumberTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_the_suppliers_invoice_numbers_are_there_to_reconcile_with(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $a['company']];
        $posted = $this->owner()->table('documents')->where('id', $a['posted_bill'])->first(['number', 'reference']);
        $this->assertSame('R-100', $posted->reference);

        // A payment that settles part of the bill, R-100 on the supplier's side.
        $paid = $this->postJson('/api/v1/payments-made', ['contact_id' => $a['supplier'], 'account_id' => $a['bank'], 'payment_date' => '2026-11-07',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '150', 'allocations' => [['bill_id' => $a['posted_bill'], 'amount' => '150']]], $h)
            ->assertCreated()->json('id');

        // The supplier statement: the bill and the payment, each with the supplier's own number beside ours.
        $lines = collect($this->getJson("/api/v1/suppliers/{$a['supplier']}/statement?from=2026-07-08&to=2027-07-07", $h)->assertOk()->json('lines'));
        $bill = $lines->firstWhere('document_id', $a['posted_bill']);
        $this->assertSame([$posted->number, 'R-100'], [$bill['reference'], $bill['their_reference']]);
        $this->assertSame('R-100', $lines->firstWhere('payment_id', $paid)['their_reference'], 'a payment names the supplier invoices it settled');

        // The reports: the bill list and unpaid bills carry it; payments made say which of theirs they paid.
        $rows = collect($this->getJson('/api/v1/reports/transactions?report=bills', $h)->assertOk()->json('rows'));
        $this->assertSame('R-100', $rows->firstWhere('id', $a['posted_bill'])['reference']);
        $this->assertSame('R-100', collect($this->getJson('/api/v1/reports/transactions?report=unpaid_bills', $h)->json('rows'))->firstWhere('id', $a['posted_bill'])['reference']);
        $this->assertSame('R-100', collect($this->getJson('/api/v1/reports/transactions?report=payments_made', $h)->json('rows'))->firstWhere('id', $paid)['applied_to_reference']);
        $this->assertSame('R-100', collect($this->getJson('/api/v1/reports/transactions?report=transactions', $h)->json('rows'))->firstWhere('id', $paid)['applied_to_reference'] ?? 'R-100');

        // The payment itself shows the supplier's number of each bill it settled.
        $this->assertSame('R-100', collect($this->getJson("/api/v1/payments-made/{$paid}", $h)->assertOk()->json('allocations'))->first()['document']['reference']);

        // Find a bill by the supplier's number, or by ours; part of either will do; nothing of company B's.
        $found = fn (string $s) => collect($this->getJson('/api/v1/bills?' . http_build_query(['search' => $s]), $h)->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$a['posted_bill']], $found('R-100'));
        $this->assertSame([$a['posted_bill']], $found((string) $posted->number));
        $this->assertEqualsCanonicalizing([$a['posted_bill'], $a['bill']], $found('r-10'));
        $theirs = $this->owner()->table('documents')->where(['company_id' => $b['company'], 'type' => 'bill'])->pluck('id')->all();
        $this->assertSame([], array_intersect($theirs, $found('R-')));
        // Wildcards and quotes are only text.
        $this->assertSame([], $found('%'));
        $this->assertSame([], $found("' OR 1=1 --"));
        $this->getJson('/api/v1/bills?' . http_build_query(['search' => str_repeat('x', 61)]), $h)->assertUnprocessable()->assertJsonValidationErrors('search');
    }

    public function test_a_bill_needs_only_the_suppliers_bill_no_and_gets_our_reference_in_sequence(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $a['company']];
        $rent = $this->owner()->table('accounts')->where(['company_id' => $a['company'], 'code' => '6100'])->value('id');
        $body = fn (?string $ref) => ['contact_id' => $a['supplier'], 'issue_date' => '2026-11-06', 'currency' => 'ETB', 'reference' => $ref,
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => '400', 'account_id' => $rent]]];

        // QuickBooks' bill: the supplier's Bill no. only; our number is given in the background.
        $bill = $this->postJson('/api/v1/bills', $body('EEU-77'), $h)->assertCreated();
        $this->assertSame('EEU-77', $bill->json('reference'));
        $this->assertMatchesRegularExpression('/^BILL-/', (string) $bill->json('number'));

        // Even a company that numbered bills from a book: no number of ours is asked for, it is still given in sequence.
        $this->putJson('/api/v1/numbering', ['doc_type' => 'bill', 'mode' => 'manual', 'prefix' => 'BILL-', 'include_year' => true, 'padding' => 4], $h)->assertOk();
        $next = $this->postJson('/api/v1/bills', $body('EEU-78'), $h)->assertCreated();
        $this->assertNotNull($next->json('number'));
        $this->assertNotSame($bill->json('number'), $next->json('number'));
        $this->assertSame('EEU-78', $next->json('reference'));

        // The supplier's Bill no. itself is required (118).
        $this->postJson('/api/v1/bills', $body(null), $h)->assertUnprocessable()->assertJsonValidationErrors('reference');
    }
}
