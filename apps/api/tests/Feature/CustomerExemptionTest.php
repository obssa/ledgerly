<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A customer "Exempt from VAT" (015): their sales take the company's VAT exempt rate by default. A line sent with no
 * tax choice gets it on an invoice, a quote, a sales order, a cash sale and a credit note; a rate chosen on the line,
 * "No tax" included, stands. Only while the company is registered for VAT (120), never out of scope of tax, and always
 * the company's own rate for its own customer.
 */
final class CustomerExemptionTest extends TestCase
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
    }

    public function test_an_exempt_customers_lines_take_the_exempt_rate_unless_another_is_chosen(): void
    {
        $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->register();
        $exempt = $this->customer('Embassy of Kenya', 'Diplomatic exemption certificate DX-114');
        $rate = $this->rate('EXEMPT');

        // The customer list says so, with the reason, for the forms to start new lines on it.
        $listed = collect($this->getJson('/api/v1/customers', $this->h)->assertOk()->json('data'))->firstWhere('id', $exempt);
        $this->assertTrue($listed['tax_exempt']);
        $this->assertSame('Diplomatic exemption certificate DX-114', $listed['tax_exempt_reason']);

        // No tax choice: the exempt rate, and no tax.
        $invoice = $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-05', [[]]), $this->h)->assertCreated()->assertJsonPath('tax_total', '0.00');
        $this->assertSame($rate, $invoice->json('lines.0.tax_rate_id'));

        // A rate chosen on the line stands: VAT charged after all, or "No tax" (null).
        $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-05', [['tax_rate_id' => $this->rate('VAT15')]]), $this->h)
            ->assertCreated()->assertJsonPath('tax_total', '150.00')->assertJsonPath('lines.0.tax_rate_id', $this->rate('VAT15'));
        $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-05', [['tax_rate_id' => null]]), $this->h)
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', null);

        // Out of scope of tax: no rate at all.
        $this->postJson('/api/v1/invoices', [...$this->sale($exempt, '2026-11-05', [[]]), 'tax_mode' => 'out_of_scope'], $this->h)
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', null);

        // A customer who is not exempt: nothing is chosen for them.
        $this->postJson('/api/v1/invoices', $this->sale($this->c['contact'], '2026-11-05', [[]]), $this->h)
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', null);

        // A quote and a sales order, new and saved again.
        $quote = $this->postJson('/api/v1/quotes', $this->sale($exempt, '2026-11-05', [[]]), $this->h)->assertCreated();
        $this->assertSame($rate, $quote->json('lines.0.tax_rate_id'));
        $this->putJson('/api/v1/quotes/' . $quote->json('id'), $this->sale($exempt, '2026-11-06', [[], ['tax_rate_id' => $this->rate('VAT15')]]), $this->h)
            ->assertOk()->assertJsonPath('lines.0.tax_rate_id', $rate)->assertJsonPath('lines.1.tax_rate_id', $this->rate('VAT15'));
        $this->postJson('/api/v1/sales-orders', $this->sale($exempt, '2026-11-05', [[]]), $this->h)->assertCreated()->assertJsonPath('lines.0.tax_rate_id', $rate);

        // A cash sale, posted at once.
        $this->postJson('/api/v1/sales-receipts', [...$this->sale($exempt, '2026-11-12', [[]]), 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash'], $this->h)
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', $rate)->assertJsonPath('tax_total', '0.00');

        // A credit note on the exempt customer's invoice: the invoice's customer decides.
        $this->postJson('/api/v1/invoices/' . $invoice->json('id') . '/approve', [], $this->h)->assertOk();
        $this->postJson('/api/v1/invoices/' . $invoice->json('id') . '/credit-notes', ['issue_date' => '2026-11-06', 'notes' => 'One bag returned',
            'lines' => [['description' => 'Coffee returned', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->c['sales']]]], $this->h)
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', $rate);

        // Saving is audited as ever: the invoice's creation is in the audit log.
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $invoice->json('id'), 'action' => 'created'])->exists());
    }

    public function test_a_company_not_registered_for_vat_gives_no_exempt_rate(): void
    {
        $this->company('owner@example.test', 'Abyssinia Coffee');
        $exempt = $this->customer('Embassy of Kenya', 'Diplomatic exemption certificate DX-114');

        // Not registered, a sale carries no VAT treatment at all (120): the line stays without a rate, and saves.
        $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-05', [[]]), $this->h)->assertCreated()->assertJsonPath('lines.0.tax_rate_id', null);

        // Registered from a later day: before it, still none.
        $this->register('2026-11-10');
        $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-05', [[]]), $this->h)->assertCreated()->assertJsonPath('lines.0.tax_rate_id', null);
        $this->postJson('/api/v1/invoices', $this->sale($exempt, '2026-11-12', [[]]), $this->h)->assertCreated()->assertJsonPath('lines.0.tax_rate_id', $this->rate('EXEMPT'));
    }

    public function test_each_company_uses_its_own_customer_and_its_own_rate(): void
    {
        $this->company('b@example.test', 'Blue Nile Traders');
        $this->register();
        $theirs = $this->customer('Embassy of Kenya', 'Diplomatic exemption certificate DX-114');
        $theirRate = $this->rate('EXEMPT');
        $b = $this->c;

        $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->register();
        $ours = $this->customer('Embassy of Ghana', 'Diplomatic exemption certificate DX-201');

        // The other company's customer is not found here; nothing is saved for it.
        $this->postJson('/api/v1/invoices', $this->sale($theirs, '2026-11-05', [[]]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->assertFalse($this->owner()->table('documents')->where(['company_id' => $this->c['company'], 'contact_id' => $theirs])->exists());

        // Our exempt customer takes our own exempt rate, never the other company's.
        $line = $this->postJson('/api/v1/invoices', $this->sale($ours, '2026-11-05', [[]]), $this->h)->assertCreated()->json('lines.0.tax_rate_id');
        $this->assertSame($this->rate('EXEMPT'), $line);
        $this->assertNotSame($theirRate, $line);

        // And the other company, signed in as itself, still gets its own.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->postJson('/api/v1/invoices', $this->sale($theirs, '2026-11-05', [['account_id' => $b['sales']]]), ['X-Company-Id' => $b['company']])
            ->assertCreated()->assertJsonPath('lines.0.tax_rate_id', $theirRate);
    }

    private function company(string $email, string $name): void
    {
        $this->c = $this->companyWithRecords($email, $name);
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    private function register(?string $from = null): void
    {
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => $from], $this->h)->assertOk();
    }

    private function customer(string $name, string $reason): string
    {
        return $this->postJson('/api/v1/customers', ['name' => $name, 'tax_exempt' => true, 'tax_exempt_reason' => $reason], $this->h)->assertCreated()->json('id');
    }

    /**
     * A sale of coffee at 500.00 x 2 a line; each line's own fields (its tax_rate_id) are added to it, and a line
     * given none is sent without a tax choice.
     *
     * @param  list<array<string, mixed>>  $lines
     * @return array<string, mixed>
     */
    private function sale(string $contact, string $date, array $lines): array
    {
        return ['contact_id' => $contact, 'issue_date' => $date, 'currency' => 'ETB',
            'lines' => array_map(fn (array $l) => ['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->c['sales'], ...$l], $lines)];
    }

    private function rate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
