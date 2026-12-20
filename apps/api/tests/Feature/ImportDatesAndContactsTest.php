<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Banking\StatementCsv;
use App\Support\DateFormat;
use Illuminate\Support\Str;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 11: imports read dates as ISO first and then in the company's Date format (or the one chosen for the file),
 * add the customers and suppliers an open-items file names when asked (each through the same endpoint and audit as by
 * hand), and tell the web which fields they read so it can match a file's columns. Another company sees none of it.
 */
final class ImportDatesAndContactsTest extends TestCase
{
    use RefreshLedgerDatabase;

    public function test_dates_are_read_iso_first_then_in_the_given_format_and_calendar(): void
    {
        $this->assertSame('2026-06-15', DateFormat::parse('2026-06-15', 'MM/DD/YYYY'));
        $this->assertSame('2026-06-15', DateFormat::parse('15/06/2026'));
        $this->assertSame('2026-06-15', DateFormat::parse('15.06.2026', 'DD/MM/YYYY'));
        $this->assertSame('2026-06-15', DateFormat::parse('06/15/2026', 'MM/DD/YYYY'));
        $this->assertSame('2026-06-05', DateFormat::parse('2026/06/05', 'YYYY-MM-DD'));
        $this->assertNull(DateFormat::parse('31/02/2026'));
        $this->assertNull(DateFormat::parse('15/06/26'), 'the year is written in full');
        $this->assertNull(DateFormat::parse('15 June 2026'));
        // Hidar 17, 2019 on the Ethiopian calendar is 26 November 2026.
        $this->assertSame('2026-11-26', DateFormat::parse('17/03/2019', 'DD/MM/YYYY', 'ethiopian'));
        $this->assertNull(DateFormat::parse('31/03/2019', 'DD/MM/YYYY', 'ethiopian'));

        // A bank statement's numeric dates: day first, or month first for a company that writes them so.
        $csv = "Date,Description,Amount\n11/05/2026,Bank fee,-10\n";
        $this->assertSame('2026-05-11', app(StatementCsv::class)->parse($csv, '2026-12-01')['lines'][0]['posted_on']);
        $this->assertSame('2026-11-05', app(StatementCsv::class)->monthFirst(true)->parse($csv, '2026-12-01')['lines'][0]['posted_on']);
    }

    public function test_open_invoices_in_the_company_format_add_the_customers_they_name(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $c = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $c];
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], $h)->assertOk();
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'date_format' => 'MM/DD/YYYY'], $h)->assertOk();
        $this->postJson('/api/v1/customers', ['name' => 'Kaldi Cafe'], $h)->assertCreated();
        $this->postJson('/api/v1/customers', ['name' => 'Twin Cafe'], $h)->assertCreated();
        $this->postJson('/api/v1/customers', ['name' => 'twin cafe'], $h)->assertCreated();

        $csv = "Customer,Invoice number,Date,Due date,Amount,Email\n"
            . "Kaldi Cafe,OLD-30,06/15/2026,07/15/2026,500,\n"
            . "Sheger Hotel,OLD-31,06/16/2026,,700,accounts@sheger.test\n"
            . "Sheger Hotel,OLD-32,06/17/2026,,300,\n";

        // Without the tick, a customer not in Evenbooks stops the row, as before.
        $plain = $this->postJson('/api/v1/imports/open-invoices', ['csv' => $csv, 'check' => true], $h)->assertOk();
        $this->assertSame([3, 4], array_column($plain->json('errors'), 'row'));
        $this->assertStringContainsString('Add customers that are not in Evenbooks yet', $plain->json('errors.0.messages.0'));

        // With it, a check says who would be added and keeps nothing.
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => $csv, 'check' => true, 'add_contacts' => true], $h)->assertOk()
            ->assertJsonPath('errors', [])->assertJsonPath('contacts_added', ['Sheger Hotel'])->assertJsonPath('date_format', 'MM/DD/YYYY')
            ->assertJsonPath('headings.5.heading', 'Email')->assertJsonPath('headings.5.field', 'contact_email');
        $this->assertSame(0, $this->owner()->table('contacts')->where(['company_id' => $c, 'name' => 'Sheger Hotel'])->count());

        // The import adds it once, with the row's email, audited as by hand; the dates are read month first.
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => $csv, 'add_contacts' => true], $h)->assertCreated()
            ->assertJsonPath('added', 3)->assertJsonPath('contacts_added', ['Sheger Hotel']);
        $sheger = $this->owner()->table('contacts')->where(['company_id' => $c, 'name' => 'Sheger Hotel'])->get();
        $this->assertCount(1, $sheger);
        $this->assertSame('accounts@sheger.test', $sheger[0]->email);
        $this->assertTrue((bool) $sheger[0]->is_customer);
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $c, 'action' => 'created', 'subject_id' => $sheger[0]->id])->count());
        $this->assertSame(['2026-06-15', '2026-07-15'], array_values((array) $this->owner()->table('documents')
            ->where(['company_id' => $c, 'number' => 'OLD-30'])->first(['issue_date', 'due_date'])));

        // A file written day first, said so for this file only.
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => "Customer,Invoice number,Date,Amount\nKaldi Cafe,OLD-33,16/06/2026,100\n", 'date_format' => 'DD/MM/YYYY'], $h)
            ->assertCreated()->assertJsonPath('added', 1);
        $this->assertSame('2026-06-16', (string) $this->owner()->table('documents')->where(['company_id' => $c, 'number' => 'OLD-33'])->value('issue_date'));

        // Two customers of the same name still stop the row, tick or not.
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => "Customer,Invoice number,Date,Amount\nTwin Cafe,OLD-34,06/16/2026,100\n", 'check' => true, 'add_contacts' => true], $h)
            ->assertOk()->assertJsonPath('errors.0.row', 2)->assertJsonPath('contacts_added', []);

        // A supplier on an open bill, added the same way.
        $this->postJson('/api/v1/imports/open-bills', ['csv' => "Supplier,Supplier invoice number,Date,Amount,TIN\nAddis Packaging,AP-90,06/21/2026,900,0098765432\n", 'add_contacts' => true], $h)
            ->assertCreated()->assertJsonPath('contacts_added', ['Addis Packaging']);
        $this->assertTrue((bool) $this->owner()->table('contacts')->where(['company_id' => $c, 'name' => 'Addis Packaging'])->value('is_vendor'));

        // The fields a kind reads, for matching a file's columns.
        $fields = collect($this->getJson('/api/v1/imports/open-invoices/columns', $h)->assertOk()->assertJsonPath('date_format', 'MM/DD/YYYY')->json('fields'))->keyBy('field');
        $this->assertTrue($fields['contact']['required']);
        $this->assertFalse($fields['due_date']['required']);
        $this->assertSame('contact_email', $this->getJson('/api/v1/imports/open-invoices/columns', $h)->json('columns.email'));
        $this->getJson('/api/v1/imports/journals/columns', $h)->assertOk()->assertJsonPath('fields.0.field', 'journal_number');

        // Another company: none of the customers added here, and none of their documents.
        $this->actingAs($this->createUser('Selam', 'selam-' . Str::random(4) . '@example.test'), 'sanctum');
        $b = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Blue Nile Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $names = collect($this->getJson('/api/v1/customers', ['X-Company-Id' => $b])->assertOk()->json('data'))->pluck('name');
        $this->assertNotContains('Sheger Hotel', $names);
        $this->getJson('/api/v1/opening-balances', ['X-Company-Id' => $b])->assertOk()->assertJsonCount(0, 'documents');
        $this->getJson('/api/v1/imports/open-invoices/columns', $h)->assertForbidden();   // not a member of the first company
    }

    public function test_a_role_without_contacts_create_cannot_add_customers_through_an_import(): void
    {
        config(['queue.default' => 'sync']);
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $c = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $c];
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], $h)->assertOk();
        // A custom role that may enter opening balances but not add customers.
        $user = $this->createUser('Opening clerk', 'clerk@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c, 'user_id' => $user->getKey(), 'role' => 'custom',
            'permissions' => json_encode(['company.view', 'accounting.opening'])]);
        $this->actingAs($user, 'sanctum');
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => "Customer,Invoice number,Date,Amount\nNew Cafe,OLD-40,15/06/2026,100\n", 'check' => true, 'add_contacts' => true], $h)
            ->assertOk()->assertJsonPath('contacts_added', [])->assertJsonPath('errors.0.row', 2);
        $this->assertSame(0, $this->owner()->table('contacts')->where(['company_id' => $c, 'name' => 'New Cafe'])->count());
    }
}
