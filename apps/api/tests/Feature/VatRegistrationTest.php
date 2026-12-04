<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Sales\InvoicePdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use Illuminate\Support\Carbon;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 120: what VAT registration (Settings, Accounting) turns on, and from which day: VAT on sales, the VAT on bills
 * reclaimed, VAT returns and their reminders, "Tax invoice" with the VAT number on the PDF.
 */
final class VatRegistrationTest extends TestCase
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
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // not registered for VAT
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_a_company_not_registered_for_vat_cannot_charge_it(): void
    {
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', 'VAT15'), $this->h)->assertUnprocessable()
            ->assertJsonValidationErrors('lines')->assertJsonPath('errors.lines.0', fn (string $m) => str_contains($m, 'not registered for VAT'));
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', 'VAT0'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines');
        $this->postJson('/api/v1/quotes', $this->sale('2026-11-05', 'VAT15'), $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines');
        // Out of scope of tax, or no rate, it is fine; so is another kind of tax.
        $this->postJson('/api/v1/invoices', [...$this->sale('2026-11-05', 'VAT15'), 'tax_mode' => 'out_of_scope'], $this->h)->assertCreated();
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', null), $this->h)->assertCreated();
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', $this->c['tax_rate']), $this->h)->assertCreated();
    }

    public function test_registration_needs_a_vat_number_and_counts_from_its_date(): void
    {
        $this->settings(['vat_registered' => true])->assertUnprocessable()->assertJsonValidationErrors('vat_number');
        $this->settings(['vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-11-01'])->assertOk()
            ->assertJsonPath('vat_registered', true)->assertJsonPath('vat_registered_on', '2026-11-01');

        $this->postJson('/api/v1/invoices', $this->sale('2026-10-20', 'VAT15'), $this->h)->assertUnprocessable()
            ->assertJsonPath('errors.lines.0', fn (string $m) => str_contains($m, 'registered for VAT from'));
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', 'VAT15'), $this->h)->assertCreated()->assertJsonPath('tax_total', '150.00');

        // Turned off, the date goes with it.
        $this->settings(['vat_registered' => false])->assertOk()->assertJsonPath('vat_registered_on', null);
        $this->postJson('/api/v1/invoices', $this->sale('2026-11-05', 'VAT15'), $this->h)->assertUnprocessable();
    }

    public function test_bills_reclaim_vat_only_from_the_registration_date(): void
    {
        $this->settings(['vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-11-01'])->assertOk();
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Ethio Telecom'], $this->h)->assertCreated()->json('id');
        $bill = function (string $date, string $reference) use ($supplier): array {
            $id = $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'reference' => $reference,
                'lines' => [['description' => 'Internet', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->account('6300'),
                    'tax_rate_id' => $this->rate('VAT15')]]], $this->h)->assertCreated()->json('id');
            $entry = $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk()->json('journal_entry_id');

            return $this->owner()->table('journal_lines')->where('journal_entry_id', $entry)->get()
                ->mapWithKeys(fn ($l) => [$l->account_id => $l->debit])->all();
        };

        $before = $bill('2026-10-25', 'ET-1');
        $this->assertSame('1150.00', $before[$this->account('6300')], 'before registration the VAT is part of the cost');
        $this->assertArrayNotHasKey($this->account('1350'), $before);

        $after = $bill('2026-11-10', 'ET-2');
        $this->assertSame(['1000.00', '150.00'], [$after[$this->account('6300')], $after[$this->account('1350')]], 'from it, the VAT is reclaimed');

        // The return's purchases side starts on the registration date.
        $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-10-01&to=2026-11-30', $this->h)->assertOk()->assertJsonPath('purchases.tax', '150.00');
    }

    public function test_vat_returns_and_reminders_are_for_a_registered_company_from_its_month(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-22 09:00:00', 'UTC'));
        $this->getJson('/api/v1/tax/calendar', $this->h)->assertOk()->assertJsonMissingPath('kinds.vat');

        $this->settings(['vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-10-15'])->assertOk();
        $periods = collect($this->getJson('/api/v1/tax/calendar', $this->h)->assertOk()->json('kinds.vat.periods'));
        $this->assertSame('2026-10-01', $periods->last()['period_start'], 'from the month the registration takes effect');
    }

    public function test_a_registered_company_issues_a_tax_invoice_with_its_vat_number(): void
    {
        $html = fn () => DatabaseTenantContext::run(null, $this->c['company'], fn () => app(InvoicePdf::class)
            ->html(Company::query()->findOrFail($this->c['company']), Document::query()->findOrFail($this->c['invoice'])));
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['tin' => null, 'vat_number' => '0099887766']);
        $this->assertStringContainsString('<h1>Invoice ', $html());
        $this->assertStringNotContainsString('VAT 0099887766', $html(), 'not registered: no VAT number');

        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true]);
        $this->assertStringContainsString('<h1>Tax invoice ', $html());
        $this->assertStringContainsString('VAT 0099887766', $html(), 'printed without a TIN too');
    }

    public function test_the_invoice_says_what_it_is_called_on_paper_as_its_pdf_does(): void
    {
        // Printed from the page (the browser's Print or save as PDF), the title is the invoice's "title".
        $this->getJson("/api/v1/invoices/{$this->c['invoice']}", $this->h)->assertOk()->assertJsonPath('title', 'Invoice');
        $this->getJson("/api/v1/invoices/{$this->c['credit_note']}", $this->h)->assertOk()->assertJsonPath('title', 'Credit note');

        $this->settings(['vat_registered' => true, 'vat_number' => '0012345678'])->assertOk();
        $this->getJson("/api/v1/invoices/{$this->c['invoice']}", $this->h)->assertOk()->assertJsonPath('title', 'Tax invoice');
        $this->getJson("/api/v1/invoices/{$this->c['credit_note']}", $this->h)->assertOk()->assertJsonPath('title', 'Credit note');

        // Registered from a later day: an invoice dated before it is still an invoice.
        $this->settings(['vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-11-10'])->assertOk();
        $this->getJson("/api/v1/invoices/{$this->c['invoice']}", $this->h)->assertOk()->assertJsonPath('title', 'Invoice');
    }

    public function test_a_new_company_registered_for_vat_gives_its_number(): void
    {
        $this->postJson('/api/v1/companies', ['legal_name' => 'Sheba Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7,
            'tin' => '0012345678', 'phone' => '+251 11 000 0000', 'vat_registered' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('vat_number');
    }

    /** @return array<string, mixed> */
    private function sale(string $date, ?string $rate): array
    {
        $id = $rate === null ? null : (strlen($rate) > 10 ? $rate : $this->rate($rate));

        return ['contact_id' => $this->c['contact'], 'issue_date' => $date, 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $this->c['sales'], 'tax_rate_id' => $id]]];
    }

    private function settings(array $body): \Illuminate\Testing\TestResponse
    {
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');

        return $this->putJson('/api/v1/company', ['version' => $version, ...$body], $this->h);
    }

    private function rate(string $code): string
    {
        return $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    private function account(string $code): string
    {
        return $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
