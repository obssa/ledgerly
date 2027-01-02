<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1, numbering: a document takes the next number in the sequence when it is saved,
 * or the person's own (Custom transaction numbers), unique whatever its letter case; the sequence skips a number already
 * typed and restarts each fiscal year; manual numbering takes the number from the invoice book; a posted number never
 * changes. By default a number is prefix, month and year of the document, counter: INV-11-2026-0001 (116).
 * Roles: PermissionMatrixTest. Database rules: T40.
 */
final class NumberingTest extends TestCase
{
    use RefreshLedgerDatabase;

    private array $h;

    private string $company;

    private string $customer;

    private string $sales;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
    }

    public function test_a_document_takes_the_next_number_when_saved_or_its_own_unique_one(): void
    {
        $this->travelTo(Carbon::parse('2026-11-20 10:00', 'Africa/Addis_Ababa'));
        $this->company(['fiscal_year_start_month' => 7]);   // Gregorian, July to June: Nov 2026 is in fiscal year 2027
        $next = fn () => collect($this->getJson('/api/v1/numbering', $this->h)->json('data'))->firstWhere('doc_type', 'invoice')['next_number'];

        $this->assertSame('INV-11-2026-0001', $next());
        $first = $this->draft()->assertCreated()->assertJsonPath('number', 'INV-11-2026-0001')->json('id');
        $this->draft()->assertCreated()->assertJsonPath('number', 'INV-11-2026-0002');
        // The person's own number, unique whatever its letter case; the sequence then skips it.
        $this->draft(['number' => 'MY-OWN-1'])->assertCreated()->assertJsonPath('number', 'MY-OWN-1');
        $this->draft(['number' => 'my-own-1'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->draft(['number' => 'inv-11-2026-0001'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->draft(['number' => 'INV-11-2026-0003'])->assertCreated();
        $this->assertSame('INV-11-2026-0004', $next());
        $this->draft()->assertCreated()->assertJsonPath('number', 'INV-11-2026-0004');

        // A new month carries on the fiscal year's counter: the month and year say when, the counter never repeats.
        $this->draft(['issue_date' => '2026-12-01'])->assertCreated()->assertJsonPath('number', 'INV-12-2026-0005');

        // Saving a draft again keeps its number; posting keeps it too.
        $this->putJson("/api/v1/invoices/{$first}", $this->body(), $this->h)->assertOk()->assertJsonPath('number', 'INV-11-2026-0001');
        $this->approve($first)->assertOk()->assertJsonPath('number', 'INV-11-2026-0001');

        // Custom numbers can be turned off: the next number only.
        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'INV-', 'date_part' => 'month_year', 'padding' => 4, 'allow_custom' => false], $this->h)
            ->assertOk()->assertJsonPath('allow_custom', false)->assertJsonPath('date_part', 'month_year');
        $this->draft(['number' => 'MY-OWN-2'])->assertUnprocessable()->assertJsonValidationErrors('number');

        // The next fiscal year starts again at 1.
        $this->draft(['issue_date' => '2027-07-01'])->assertCreated()->assertJsonPath('number', 'INV-07-2027-0001');
    }

    public function test_the_date_in_the_number_is_a_choice_and_digits_are_the_companys(): void
    {
        $this->travelTo(Carbon::parse('2026-11-20 10:00', 'Africa/Addis_Ababa'));
        $this->company(['fiscal_year_start_month' => 7]);
        $set = fn (array $s) => $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'INV-', 'padding' => 4, ...$s], $this->h);

        $set(['date_part' => 'month_year', 'padding' => 6])->assertOk()->assertJsonPath('next_number', 'INV-11-2026-000001');
        $set(['date_part' => 'fiscal_year'])->assertOk()->assertJsonPath('next_number', 'INV-2027-0001')->assertJsonPath('include_year', true);
        $set(['date_part' => 'none'])->assertOk()->assertJsonPath('next_number', 'INV-0001')->assertJsonPath('include_year', false);
        $set(['date_part' => 'week'])->assertUnprocessable()->assertJsonValidationErrors('date_part');
        $set(['date_part' => 'month_year', 'padding' => 9])->assertUnprocessable()->assertJsonValidationErrors('padding');

        // A company that chose a format keeps it: the number follows the choice, not the default.
        $set(['date_part' => 'fiscal_year'])->assertOk();
        $this->approve($this->draft()->json('id'))->assertOk()->assertJsonPath('number', 'INV-2027-0001');

        // Another company's numbering is its own (row-level security).
        $mine = $this->h;
        $this->company(['fiscal_year_start_month' => 7]);
        $row = collect($this->getJson('/api/v1/numbering', $this->h)->assertOk()->json('data'))->firstWhere('doc_type', 'invoice');
        $this->assertSame(['month_year', 'INV-11-2026-0001'], [$row['date_part'], $row['next_number']]);
        $this->assertSame('fiscal_year', collect($this->getJson('/api/v1/numbering', $mine)->json('data'))->firstWhere('doc_type', 'invoice')['date_part']);
    }

    public function test_a_posting_that_fails_keeps_the_number_the_draft_was_saved_with(): void
    {
        $this->company(['fiscal_year_start_month' => 7]);
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-11-10'], $this->h)->assertOk();

        $refused = $this->draft(['issue_date' => '2026-11-05'])->assertJsonPath('number', 'INV-11-2026-0001')->json('id');
        $this->approve($refused)->assertUnprocessable();
        $this->assertSame('INV-11-2026-0001', $this->owner()->table('documents')->where('id', $refused)->value('number'));
        $this->approve($this->draft(['issue_date' => '2026-11-12'])->json('id'))->assertOk()->assertJsonPath('number', 'INV-11-2026-0002');
    }

    public function test_the_ethiopian_calendar_names_the_year_in_its_own_calendar(): void
    {
        $this->company(['calendar' => 'ethiopian', 'fiscal_year_start_month' => 11]);   // Hamle to Sene: 2 Nov 2026 is in 2019 E.C.

        // 2 Nov 2026 is 23 Tikimt 2019: the second month of 2019 E.C.
        $this->approve($this->draft()->json('id'))->assertOk()->assertJsonPath('number', 'INV-02-2019-0001');
        // With the fiscal year instead, it is named in E.C. too, and the year's counter carries on.
        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'INV-', 'date_part' => 'fiscal_year', 'padding' => 4], $this->h)->assertOk();
        $this->approve($this->draft()->json('id'))->assertOk()->assertJsonPath('number', 'INV-2019-0002');
    }

    public function test_the_owner_changes_the_format_and_the_change_is_audited(): void
    {
        $this->company(['fiscal_year_start_month' => 7]);
        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'FV/', 'include_year' => false, 'padding' => 6], $this->h)
            ->assertOk()->assertJsonPath('next_number', 'FV/000001');
        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'automatic', 'prefix' => 'bad prefix!', 'include_year' => false, 'padding' => 6], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('prefix');

        $this->approve($this->draft()->json('id'))->assertOk()->assertJsonPath('number', 'FV/000001');
        $row = collect($this->getJson('/api/v1/numbering', $this->h)->assertOk()->json('data'))->firstWhere('doc_type', 'invoice');
        $this->assertSame('FV/000002', $row['next_number']);

        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'numbering_changed'])->sole();
        // A screen from before 116 sends include_year: false is "no date in the number".
        $this->assertEquals(['doc_type' => 'invoice', 'prefix' => 'INV-', 'date_part' => 'month_year', 'include_year' => true, 'padding' => 4], json_decode($audit->before, true));
        $this->assertEquals(['doc_type' => 'invoice', 'prefix' => 'FV/', 'date_part' => 'none', 'include_year' => false, 'padding' => 6], json_decode($audit->after, true));
    }

    public function test_manual_numbering_takes_the_number_from_the_invoice_book(): void
    {
        $this->company(['fiscal_year_start_month' => 7]);
        $this->putJson('/api/v1/numbering', ['doc_type' => 'invoice', 'mode' => 'manual', 'prefix' => '', 'include_year' => false, 'padding' => 6], $this->h)->assertOk();

        $this->draft()->assertUnprocessable()->assertJsonValidationErrors('number');
        $id = $this->draft(['number' => 'A-000123'])->assertCreated()->json('id');
        $this->draft(['number' => 'A-000123'])->assertUnprocessable()->assertJsonValidationErrors('number');
        $this->approve($id)->assertOk()->assertJsonPath('number', 'A-000123');
    }

    public function test_a_posted_number_changes_only_when_another_is_typed_on_its_edit_and_voiding_keeps_it(): void
    {
        // Not cleared by the tax authority (the Ethiopian connector keeps it queued), so editing and voiding are open.
        config(['einvoicing.force_sandbox' => false]);
        $this->company(['fiscal_year_start_month' => 7]);
        $id = $this->draft()->json('id');
        $this->approve($id)->assertOk();
        $this->assertSame('INV-11-2026-0001', $this->owner()->table('documents')->where('id', $id)->value('number'));

        // 177: another number typed on the edit of a posted invoice is taken, with the edit's reason (it was refused
        // before). NumberChangeTest has the history, the audit record and the refusal of a number already used.
        $this->putJson("/api/v1/invoices/{$id}", $this->body(['number' => 'INV-9999', 'reason' => 'Renumber']), $this->h)
            ->assertOk()->assertJsonPath('number', 'INV-9999');

        // Voiding never changes it: the number is kept.
        $this->postJson("/api/v1/invoices/{$id}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->assertSame('INV-9999', $this->owner()->table('documents')->where('id', $id)->value('number'));
    }

    /** @param array<string, mixed> $settings */
    private function company(array $settings): void
    {
        $this->company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', ...$settings])->assertCreated()->json('id');
        $this->h = ['X-Company-Id' => $this->company];
        $this->sales = $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => 'sales'])->value('id');
        $this->customer = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $this->customer, 'company_id' => $this->company, 'name' => 'Sheger Grand Hotel', 'is_customer' => true]);
    }

    /** @param array<string, mixed> $over */
    private function body(array $over = []): array
    {
        return [
            'contact_id' => $this->customer, 'issue_date' => '2026-11-02', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->sales]],
            ...$over,
        ];
    }

    /** @param array<string, mixed> $over */
    private function draft(array $over = []): TestResponse
    {
        return $this->postJson('/api/v1/invoices', $this->body($over), $this->h);
    }

    private function approve(string $id): TestResponse
    {
        return $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h);
    }
}
