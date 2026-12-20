<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A customer or supplier saves with nothing under "Where to pay them" or in an address. The form sends such a part as
 * an empty object; it is kept as an object, the only shape the database takes there (015, 019).
 */
final class ContactEmptyDetailsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** The owner's second company, in Tanzania: a country without a pack of its own. */
    private string $tanzania;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->tanzania = $this->postJson('/api/v1/companies', ['tin' => '100-123-456', 'phone' => '+255 22 000 0000', 'legal_name' => 'East Capital',
            'country_code' => 'TZ', 'base_currency' => 'TZS', 'fiscal_year_start_month' => 1])->assertCreated()->assertJsonPath('base_currency', 'TZS')->json('id');
        $this->h = ['X-Company-Id' => $this->tanzania];
    }

    public function test_a_supplier_saves_without_payout_details_in_a_second_company(): void
    {
        $net30 = $this->owner()->table('payment_terms')->where(['company_id' => $this->tanzania, 'name' => 'Net 30'])->value('id');
        $this->assertNotNull($net30, 'a new company starts with the usual terms');

        // What the New supplier form sends with only the first boxes filled in.
        $id = $this->postJson('/api/v1/suppliers', [
            'name' => 'grand toronto', 'tax_id' => '09097588855', 'email' => 'supplier@example.test', 'phone' => '+255 90900900', 'website' => null,
            'currency' => 'TZS', 'notes' => null, 'default_expense_account_id' => null, 'payment_terms_id' => $net30,
            'address' => ['country' => 'TZ'], 'payout' => (object) [],
        ], $this->h)->assertCreated()->assertJsonPath('name', 'grand toronto')->assertJsonPath('payment_terms_days', 30)->json('id');

        $row = $this->owner()->table('contacts')->where('id', $id)->first(['company_id', 'payout', 'address']);
        $this->assertSame($this->tanzania, $row->company_id);
        $this->assertSame('{}', $row->payout);
        $this->assertSame(['country' => 'TZ'], json_decode($row->address, true));
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $this->tanzania, 'subject_id' => $id, 'action' => 'created'])->exists());

        // The other company of the same owner does not see this supplier.
        $this->getJson("/api/v1/suppliers/{$id}", ['X-Company-Id' => $this->c['company']])->assertNotFound();
        $this->getJson("/api/v1/suppliers/{$id}", $this->h)->assertOk();
    }

    public function test_a_supplier_saves_with_no_address_and_its_payout_details_can_be_cleared(): void
    {
        $id = $this->postJson('/api/v1/suppliers', ['name' => 'Dar Freight', 'address' => (object) [], 'payout' => ['bank_name' => 'CRDB Bank', 'account_number' => '0150123456']],
            $this->h)->assertCreated()->assertJsonPath('payout.bank_name', 'CRDB Bank')->json('id');
        $this->assertSame('{}', $this->owner()->table('contacts')->where('id', $id)->value('address'));

        $this->putJson("/api/v1/suppliers/{$id}", ['payout' => (object) []], $this->h)->assertOk();
        $this->assertSame('{}', $this->owner()->table('contacts')->where('id', $id)->value('payout'));
        $this->assertTrue($this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'payout_changed'])->exists());
    }

    public function test_a_customer_saves_with_empty_addresses(): void
    {
        $id = $this->postJson('/api/v1/customers', ['name' => 'Kariakoo Traders', 'address' => (object) [], 'delivery_address' => (object) []], $this->h)
            ->assertCreated()->json('id');
        $row = $this->owner()->table('contacts')->where('id', $id)->first(['address', 'delivery_address']);
        $this->assertSame('{}', $row->address);
        $this->assertSame('{}', $row->delivery_address);

        $this->putJson("/api/v1/customers/{$id}", ['delivery_address' => ['city' => 'Dar es Salaam']], $this->h)->assertOk();
        $this->putJson("/api/v1/customers/{$id}", ['delivery_address' => (object) []], $this->h)->assertOk();
        $this->assertSame('{}', $this->owner()->table('contacts')->where('id', $id)->value('delivery_address'));
    }
}
