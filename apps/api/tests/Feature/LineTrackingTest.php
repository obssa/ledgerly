<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Support\SchemaSql;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 8: classes and locations on each line. A company that says at set-up it tracks them tracks them on each line;
 * schema 157 moves companies on "one to each transaction" to each line, once, and leaves every other choice alone;
 * the printed document shows each line's class and location (the document's when the line has none) and names the
 * currency of its money columns.
 */
final class LineTrackingTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private function html(array $c, string $id): string
    {
        return DatabaseTenantContext::run($c['user'], $c['company'], fn () => app(DocumentPdf::class)->html(
            Company::query()->findOrFail($c['company']), Document::query()->findOrFail($id)));
    }

    public function test_a_company_set_up_tracking_classes_tracks_them_on_each_line(): void
    {
        $user = $this->createUser('Owner', 'owner@example.test');
        $this->actingAs($user, 'sanctum');
        $make = fn (array $more) => $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Tracked PLC ' . count($more),
            'country_code' => 'ET', 'fiscal_year_start_month' => 7, ...$more])->assertCreated()->json('id');
        $tracked = $make(['track_classes' => true, 'track_locations' => false]);
        $plain = $make([]);
        $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Odd PLC', 'country_code' => 'ET',
            'fiscal_year_start_month' => 7, 'track_classes' => 'sometimes'])->assertUnprocessable()->assertJsonValidationErrors('track_classes');

        $this->getJson('/api/v1/company', ['X-Company-Id' => $tracked])->assertOk()
            ->assertJsonPath('form_content.track_classes', 'line')->assertJsonPath('form_content.track_locations', 'off');
        $this->getJson('/api/v1/company', ['X-Company-Id' => $plain])->assertOk()
            ->assertJsonPath('form_content.track_classes', 'off')->assertJsonPath('form_content.track_locations', 'off');
    }

    public function test_schema_157_moves_one_to_each_transaction_to_each_line_and_nothing_else(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $set = fn (string $company, array $content) => $this->owner()->table('companies')->where('id', $company)
            ->update(['settings' => json_encode([...json_decode((string) $this->owner()->table('companies')->where('id', $company)->value('settings') ?: '{}', true), 'form_content' => $content])]);
        $set($c['company'], ['track_classes' => 'transaction', 'track_locations' => 'transaction', 'sales' => ['sku' => true]]);
        $set($b['company'], ['track_classes' => 'off', 'track_locations' => 'line']);
        $read = fn (string $company) => json_decode((string) $this->owner()->table('companies')->where('id', $company)->value('settings'), true)['form_content'];

        $this->owner()->unprepared(SchemaSql::load('157_tracking_per_line.sql'));
        // The database keeps its own key order: compare the values.
        $this->assertEquals(['track_classes' => 'line', 'track_locations' => 'line', 'sales' => ['sku' => true]], $read($c['company']));
        $this->assertEquals(['track_classes' => 'off', 'track_locations' => 'line'], $read($b['company']), 'another choice is left as it was');

        $this->owner()->unprepared(SchemaSql::load('157_tracking_per_line.sql'));   // run again: nothing changes
        $this->assertSame('line', $read($c['company'])['track_classes']);
    }

    public function test_the_printed_document_shows_each_lines_class_and_location_and_its_currency(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $version = fn () => $this->getJson('/api/v1/company', $h)->assertOk()->json('version');
        $retail = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RET', 'name' => 'Retail'], $h)->assertCreated()->json('id');
        $export = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'EXP', 'name' => 'Export'], $h)->assertCreated()->json('id');
        $line = fn (array $more = []) => ['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['sales'], ...$more];

        // One to each transaction: the document's class is every line's on paper.
        $this->putJson('/api/v1/company', ['version' => $version(), 'form_content' => ['track_classes' => 'transaction']], $h)->assertOk();
        $whole = $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'ETB', 'class_id' => $retail,
            'lines' => [$line(), $line()]], $h)->assertCreated()->json('id');
        $html = $this->html($c, $whole);
        $this->assertStringContainsString('<th>Class</th>', $html);
        $this->assertSame(2, substr_count($html, '<td>Retail</td>'));
        $this->assertStringContainsString('<th class="n">Unit price (ETB)</th>', $html);
        $this->assertStringContainsString('<th class="n">Amount (ETB)</th>', $html);
        $this->assertStringNotContainsString('<th>Location</th>', $html, 'a column nothing fills is left out');

        // On each line: each line's own.
        $this->putJson('/api/v1/company', ['version' => $version(), 'form_content' => ['track_classes' => 'line']], $h)->assertOk();
        $split = $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'USD',
            'lines' => [$line(['class_id' => $retail]), $line(['class_id' => $export]), $line()]], $h)->assertCreated()->json('id');
        $html = $this->html($c, $split);
        $this->assertStringContainsString('<td>Retail</td>', $html);
        $this->assertStringContainsString('<td>Export</td>', $html);
        $this->assertStringContainsString('<th class="n">Amount (USD)</th>', $html);
        // The older document, now on each line, still prints its class on every line.
        $this->assertSame(2, substr_count($this->html($c, $whole), '<td>Retail</td>'));

        // Another company's class is not taken on a line, and its quote is not found.
        $this->actingAs(\App\Models\User::query()->findOrFail($b['user']), 'sanctum');
        $theirs = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'B1', 'name' => 'Theirs'], ['X-Company-Id' => $b['company']])->assertCreated()->json('id');
        $this->actingAs(\App\Models\User::query()->findOrFail($c['user']), 'sanctum');
        $this->postJson('/api/v1/quotes', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-02', 'currency' => 'ETB',
            'lines' => [$line(['class_id' => $theirs])]], $h)->assertUnprocessable()->assertJsonValidationErrors('lines.0.class_id');
        $this->actingAs(\App\Models\User::query()->findOrFail($b['user']), 'sanctum');
        $this->get("/api/v1/quotes/{$split}/pdf", ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'])->assertNotFound();
    }
}
