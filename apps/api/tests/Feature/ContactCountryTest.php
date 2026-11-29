<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Support\Countries;
use App\Support\Website;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Customers' and suppliers' country is one of the ISO countries, their website may be written "example.com", and
 * their tax ID is checked for their own country: a Kenyan supplier of an Ethiopian company has a KRA PIN.
 */
final class ContactCountryTest extends TestCase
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
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // an Ethiopian company
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_a_country_is_one_from_the_list_and_kept_upper_case(): void
    {
        $id = $this->postJson('/api/v1/customers', ['name' => 'Nairobi Roasters', 'address' => ['city' => 'Nairobi', 'country' => 'ke']], $this->h)
            ->assertCreated()->assertJsonPath('address.country', 'KE')->json('id');
        $this->putJson("/api/v1/customers/{$id}", ['address' => ['country' => 'XX']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('address.country');
        $this->postJson('/api/v1/suppliers', ['name' => 'Nowhere Ltd', 'address' => ['country' => 'QQ']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('address.country');
    }

    public function test_a_website_needs_no_https(): void
    {
        $this->postJson('/api/v1/customers', ['name' => 'Sheger Hotel', 'website' => 'shegerhotel.com'], $this->h)
            ->assertCreated()->assertJsonPath('website', 'https://shegerhotel.com');
        $this->postJson('/api/v1/suppliers', ['name' => 'Tana Packaging', 'website' => 'http://tana.example/about'], $this->h)
            ->assertCreated()->assertJsonPath('website', 'http://tana.example/about');
        $this->postJson('/api/v1/suppliers', ['name' => 'No site', 'website' => ''], $this->h)->assertCreated()->assertJsonPath('website', null);
        $this->postJson('/api/v1/customers', ['name' => 'Bad site', 'website' => 'not a website'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('website');
    }

    public function test_a_tax_id_is_checked_for_the_contacts_own_country(): void
    {
        // Kenya's KRA PIN for a supplier in Kenya; an Ethiopian TIN would be wrong there.
        $this->postJson('/api/v1/suppliers', ['name' => 'Mombasa Freight', 'tax_id' => 'P051234567X', 'address' => ['country' => 'KE']], $this->h)
            ->assertCreated();
        $this->postJson('/api/v1/suppliers', ['name' => 'Mombasa Freight 2', 'tax_id' => '0012345678', 'address' => ['country' => 'KE']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('tax_id');
        // Without an address country, the company's own (Ethiopia: a 10-digit TIN).
        $this->postJson('/api/v1/customers', ['name' => 'Short TIN', 'tax_id' => '123456789'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('tax_id');
        // A country without its own pack takes the general format.
        $this->postJson('/api/v1/suppliers', ['name' => 'Rotterdam BV', 'tax_id' => 'NL123456789B01', 'address' => ['country' => 'NL']], $this->h)
            ->assertCreated();
    }

    public function test_an_import_reads_a_country_by_code_or_name(): void
    {
        $csv = "Name,Country,Website\nNairobi Roasters,Kenya,nairobiroasters.co.ke\nAddis Cafe,et,\n";
        $this->postJson('/api/v1/imports/customers', ['csv' => $csv], $this->h)->assertCreated()->assertJsonPath('added', 2);
        $rows = $this->owner()->table('contacts')->where('company_id', $this->c['company'])->whereIn('name', ['Nairobi Roasters', 'Addis Cafe'])
            ->orderBy('name')->get(['name', 'address', 'website']);
        $this->assertSame('ET', json_decode($rows[0]->address, true)['country']);
        $this->assertSame('KE', json_decode($rows[1]->address, true)['country']);
        $this->assertSame('https://nairobiroasters.co.ke', $rows[1]->website);
    }

    public function test_the_country_list_and_the_website_rule(): void
    {
        $this->assertCount(250, Countries::codes());   // ISO 3166-1, and Kosovo
        $this->assertSame('251', Countries::dial('et'));
        $this->assertSame('1 268', Countries::dial('AG'));
        $this->assertSame('KE', Countries::find('Kenya'));
        $this->assertSame('GB', Countries::find('United Kingdom'));
        $this->assertSame('ET', Countries::find(' et '));
        $this->assertNull(Countries::find('Atlantis'));
        $this->assertSame('https://example.com', Website::normalise('example.com'));
        $this->assertNull(Website::normalise('  '));
    }
}
