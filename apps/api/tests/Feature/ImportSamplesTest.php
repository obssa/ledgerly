<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 1: the sample files offered on the Import page (apps/web/src/lib/import-samples.json, the same file the web
 * builds the Excel and CSV templates from) import cleanly, in the order the page lists them, into a new company whose
 * conversion date is 2026-10-31. Each is checked first (nothing kept), then imported. The statement sample goes into the
 * bank account.
 */
final class ImportSamplesTest extends TestCase
{
    use RefreshLedgerDatabase;

    private const ORDER = ['accounts', 'bank-accounts', 'customers', 'suppliers', 'items', 'opening-balances', 'open-invoices', 'open-bills', 'stock-on-hand',
        'fixed-assets', 'journals'];

    /** @return array<string, array{columns: list<array{heading: string, required: bool}>, rows: list<list<string>>}> */
    private function samples(): array
    {
        $path = base_path('../web/src/lib/import-samples.json');
        $this->assertFileExists($path);

        return json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
    }

    /** A sample as the CSV the web sends: the headings, then the rows. */
    private function csv(array $sample): string
    {
        $cell = fn (string $c) => preg_match('/[",\r\n]/', $c) ? '"' . str_replace('"', '""', $c) . '"' : $c;
        $lines = [array_column($sample['columns'], 'heading'), ...$sample['rows']];

        return implode("\n", array_map(fn (array $r) => implode(',', array_map($cell, $r)), $lines)) . "\n";
    }

    public function test_every_sample_file_imports_cleanly_in_order(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7,
            'tin' => '0012345678', 'phone' => '+251 11 000 0000'])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $company];
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-10-31'], $h)->assertOk();

        $samples = $this->samples();
        $this->assertEqualsCanonicalizing([...self::ORDER, 'statement'], array_values(array_diff(array_keys($samples), ['_about'])),
            'Every import kind has a sample, and nothing else does.');

        foreach (self::ORDER as $kind) {
            $csv = $this->csv($samples[$kind]);
            $rows = count($samples[$kind]['rows']);
            $checked = $this->postJson("/api/v1/imports/{$kind}", ['csv' => $csv, 'check' => true], $h)->assertOk()->json();
            $this->assertSame([], $checked['errors'], "The {$kind} sample checks without errors.");
            $this->assertSame([], $checked['ignored_columns'], "Every column of the {$kind} sample is read.");
            $this->assertSame(0, $checked['added']);

            $done = $this->postJson("/api/v1/imports/{$kind}", ['csv' => $csv], $h)->assertSuccessful()->json();
            $this->assertSame([], $done['errors'], "The {$kind} sample imports without errors.");
            $this->assertSame([], $done['skipped'] ?? [], "No account of the {$kind} sample is in the chart already.");
            $this->assertGreaterThan(0, $done['added'], "The {$kind} sample adds something.");
            if (! in_array($kind, ['journals', 'opening-balances'], true)) {
                $this->assertSame($rows, $done['added'], "Every row of the {$kind} sample is added.");
            }
        }

        // The statement sample, into the bank account.
        $bank = (string) $this->owner()->table('accounts')->where(['company_id' => $company, 'system_key' => 'bank'])->value('id');
        $this->postJson("/api/v1/bank-accounts/{$bank}/statements", ['csv' => $this->csv($samples['statement']), 'file_name' => 'evenbooks-statement-template.csv'], $h)
            ->assertSuccessful();
        $this->assertSame(count($samples['statement']['rows']), $this->owner()->table('bank_transactions')->where('account_id', $bank)->count());
    }
}
