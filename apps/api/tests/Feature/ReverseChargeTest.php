<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 164: VAT reverse charge on imported services. Off until the tax adviser confirms the rule: no reverse-charge rate is
 * made, shown or used. Switched on: a VAT rate marked reverse charge goes on purchases only; the supplier is owed the
 * price, and posting adds the VAT the company accounts for (owed, and reclaimed when registered, else in the cost),
 * which the VAT return shows on both sides.
 */
final class ReverseChargeTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const RATE = ['code' => 'RC15', 'name' => 'VAT 15% on imported services', 'kind' => 'vat', 'rate' => '0.15', 'effective_from' => '2020-01-01', 'reverse_charge' => true];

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

    public function test_switched_off_nothing_of_it_is_made_shown_or_used(): void
    {
        $this->getJson('/api/v1/tax-rates', $this->h)->assertOk()->assertJsonPath('can.reverse_charge', false);
        $this->postJson('/api/v1/tax-rates', self::RATE, $this->h)->assertUnprocessable()->assertJsonValidationErrors('reverse_charge');
        $this->assertFalse($this->owner()->table('tax_rates')->where('code', 'RC15')->exists());

        // A rate made while it was on is neither listed nor taken once it is off again.
        config(['tax.reverse_charge' => true]);
        $rate = $this->postJson('/api/v1/tax-rates', self::RATE, $this->h)->assertCreated()->assertJsonPath('reverse_charge', true)->json('id');
        config(['tax.reverse_charge' => false]);
        $this->assertNotContains('RC15', collect($this->getJson('/api/v1/tax-rates', $this->h)->json('data'))->pluck('code')->all());
        $this->postJson('/api/v1/bills', $this->bill($rate), $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
    }

    public function test_a_registered_company_owes_and_reclaims_it_and_the_return_shows_both(): void
    {
        config(['tax.reverse_charge' => true]);
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
        $this->postJson('/api/v1/tax-rates', [...self::RATE, 'kind' => 'withholding'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reverse_charge');
        $rate = $this->postJson('/api/v1/tax-rates', self::RATE, $this->h)->assertCreated()->json('id');
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'subject_id' => $rate, 'action' => 'tax_rate_added'])
            ->where('after->reverse_charge', true)->count());

        // Not on a sale, not on a journal.
        $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Consulting', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->c['sales'], 'tax_rate_id' => $rate]]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-14', 'memo' => 'Licence', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '100', 'tax_rate_id' => $rate], ['account_id' => $this->c['equity'], 'credit' => '100'],
        ]], $this->h)->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');

        // The supplier abroad is owed the price; the company owes the VAT and reclaims it.
        $bill = $this->postJson('/api/v1/bills', $this->bill($rate), $this->h)->assertCreated()
            ->assertJsonPath('total', '2000.00')->json('id');
        $this->assertSame('0.00', (string) $this->owner()->table('document_lines')->where('document_id', $bill)->value('line_tax'));
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '2000.00');
        $lines = $this->entryLines($bill);
        $this->assertSame(['2000.00', '0.00'], $lines[$this->c['rent']]);
        $this->assertSame(['300.00', '0.00'], $lines[$this->system('vat_receivable')]);
        $this->assertSame(['0.00', '300.00'], $lines[$this->system('vat_payable')]);
        $this->assertSame(['0.00', '2000.00'], $lines[$this->system('accounts_payable')]);

        $s = $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30', $this->h)->assertOk();
        $this->assertSame(['0.00', '0.00'], [$s->json('other.output'), $s->json('other.input')]);
        $this->assertSame([$s->json('sales.tax'), $s->json('purchases.tax')], [$s->json('output_tax'), $s->json('input_tax')]);
        $owed = collect($s->json('sales.rates'))->firstWhere('code', 'RC15');
        $this->assertSame(['2000.00', '300.00', true], [$owed['taxable'], $owed['tax'], $owed['reverse_charge']]);
        $this->assertSame('300.00', collect($s->json('sales.documents'))->firstWhere('id', $bill)['tax']);
        $this->assertSame('300.00', collect($s->json('purchases.documents'))->firstWhere('id', $bill)['tax']);
    }

    public function test_an_unregistered_company_keeps_it_in_the_cost(): void
    {
        config(['tax.reverse_charge' => true]);
        $rate = $this->postJson('/api/v1/tax-rates', self::RATE, $this->h)->assertCreated()->json('id');
        $bill = $this->postJson('/api/v1/bills', $this->bill($rate), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '2000.00');
        $lines = $this->entryLines($bill);
        $this->assertSame(['2300.00', '0.00'], $lines[$this->c['rent']]);
        $this->assertSame(['0.00', '300.00'], $lines[$this->system('vat_payable')]);
        $this->assertArrayNotHasKey($this->system('vat_receivable'), $lines);
        $this->assertSame(['0.00', '2000.00'], $lines[$this->system('accounts_payable')]);
    }

    public function test_another_company_neither_sees_nor_uses_the_rate(): void
    {
        config(['tax.reverse_charge' => true]);
        $rate = $this->postJson('/api/v1/tax-rates', self::RATE, $this->h)->assertCreated()->json('id');
        $b = $this->companyWithRecords('b@example.test', 'Company B Trading');   // signed in as B's owner now
        $hb = ['X-Company-Id' => $b['company']];
        $this->assertNotContains('RC15', collect($this->getJson('/api/v1/tax-rates', $hb)->assertOk()->json('data'))->pluck('code')->all());
        $this->postJson('/api/v1/bills', [...$this->bill($rate), 'contact_id' => $b['supplier'], 'lines' => [[...$this->bill($rate)['lines'][0], 'account_id' => $b['rent']]]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
        $this->assertContains($this->postJson('/api/v1/tax-rates', [...self::RATE, 'code' => 'RCB'], $this->h)->status(), [403, 404]);
    }

    /** @return array<string, mixed> a bill from the supplier for a software licence, at the given rate */
    private function bill(string $rate): array
    {
        return ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-13', 'currency' => 'ETB', 'reference' => 'INV-77',
            'lines' => [['description' => 'Software licence', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->c['rent'], 'tax_rate_id' => $rate]]];
    }

    /** @return array<string, array{0: string, 1: string}> the posted entry's debit and credit per account */
    private function entryLines(string $documentId): array
    {
        $entry = $this->owner()->table('documents')->where('id', $documentId)->value('journal_entry_id');
        $out = [];
        foreach ($this->owner()->table('journal_lines')->where('journal_entry_id', $entry)->get(['account_id', 'debit', 'credit']) as $l) {
            $was = $out[$l->account_id] ?? ['0.00', '0.00'];
            $out[$l->account_id] = [bcadd($was[0], (string) $l->debit, 2), bcadd($was[1], (string) $l->credit, 2)];
        }

        return $out;
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }
}
