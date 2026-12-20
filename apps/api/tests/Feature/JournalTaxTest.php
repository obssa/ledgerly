<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Step 12: a tax code on a journal line (159) and the journal import rebuilt.
 *
 * A line with a tax code is the amount before tax; the journal gets the tax line right after it, on VAT payable for a
 * sale and on VAT receivable for a purchase by a VAT-registered company, and the VAT return counts the journal by rate,
 * with the documents. A reversal names the same rates, so a reversed journal comes to nothing. A tax code on a tax
 * account, or another company's rate, is refused; an unbalanced journal says by how much, the tax included.
 *
 * The import groups rows by journal number and keeps it; finds accounts by code or name, names (adding the missing
 * ones when asked), class, location, project and tax code; checks each journal's balance before saving anything; warns
 * when a journal's rows are apart; refuses a number already used. Another company finds none of it.
 */
final class JournalTaxTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const PERIOD = 'from=2026-11-01&to=2026-11-30';

    /** @return array{0: array<string, string>, 1: array<string, string>} the company's fixtures and headers, registered for VAT */
    private function registered(string $email, string $name): array
    {
        $c = $this->companyWithRecords($email, $name);
        $h = ['X-Company-Id' => $c['company']];
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-07-08'], $h)->assertOk();

        return [$c, $h];
    }

    private function rate(string $company, string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $company, 'code' => $code])->value('id');
    }

    private function account(string $company, string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $company, 'code' => $code])->value('id');
    }

    public function test_a_tax_code_adds_the_tax_line_and_the_vat_return_counts_the_journal(): void
    {
        [$b, $hb] = $this->registered('b@example.test', 'Blue Nile Traders');
        [$c, $h] = $this->registered('owner@example.test', 'Abyssinia Coffee');
        $vat = $this->rate($c['company'], 'VAT15');
        $expense = $this->account($c['company'], '6900');
        $vatPayable = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'vat_payable'])->value('id');
        $vatReceivable = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'vat_receivable'])->value('id');

        // A sale: 1,000 to sales at 15% balances with 1,150 to the bank; the tax line follows the sales line.
        $sale = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Market stall takings', 'lines' => [
            ['account_id' => $c['bank'], 'debit' => '1150'],
            ['account_id' => $c['sales'], 'credit' => '1000', 'description' => 'Coffee sold', 'tax_rate_id' => $vat],
        ]], $h)->assertCreated()->json();
        $this->assertCount(3, $sale['lines']);
        $this->assertSame([$vatPayable, '150.00', true, 'VAT15'], [$sale['lines'][2]['account_id'], $sale['lines'][2]['credit'], $sale['lines'][2]['tax_line'], $sale['lines'][2]['tax']]);
        $this->assertSame(['VAT15', false], [$sale['lines'][1]['tax'], $sale['lines'][1]['tax_line']]);
        $this->assertTrue($this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $sale['id'], 'action' => 'journal_posted'])->exists());

        // A purchase by a VAT-registered company: the VAT is reclaimed.
        $purchase = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-21', 'memo' => 'Audit fee paid', 'lines' => [
            ['account_id' => $expense, 'debit' => '200', 'tax_rate_id' => $vat],
            ['account_id' => $c['bank'], 'credit' => '230'],
        ]], $h)->assertCreated()->json();
        $this->assertSame([$vatReceivable, '30.00', true], [$purchase['lines'][1]['account_id'], $purchase['lines'][1]['debit'], $purchase['lines'][1]['tax_line']]);

        // Unbalanced once the tax is added: said by how much. A tax code on a tax account, or another company's rate: refused.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Forgot the tax', 'lines' => [
            ['account_id' => $c['bank'], 'debit' => '1000'], ['account_id' => $c['sales'], 'credit' => '1000', 'tax_rate_id' => $vat],
        ]], $h)->assertUnprocessable()->assertJsonValidationErrors('lines')
            ->assertJsonFragment(['lines' => ['Debits (1000.00) and credits (1150.00) must be equal, the tax lines included: they differ by 150.00.']]);
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Tax on tax', 'lines' => [
            ['account_id' => $c['bank'], 'debit' => '100'], ['account_id' => $vatPayable, 'credit' => '100', 'tax_rate_id' => $vat],
        ]], $h)->assertUnprocessable()->assertJsonValidationErrors('lines.1.tax_rate_id');
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Their rate', 'lines' => [
            ['account_id' => $c['bank'], 'debit' => '115'], ['account_id' => $c['sales'], 'credit' => '100', 'tax_rate_id' => $this->rate($b['company'], 'VAT15')],
        ]], $h)->assertUnprocessable()->assertJsonValidationErrors('lines.1.tax_rate_id');

        // The VAT return: each journal by rate, with the documents, and not among the movements nothing explains.
        $sheet = $this->getJson('/api/v1/tax/worksheet?kind=vat&' . self::PERIOD, $h)->assertOk()->json();
        $journal = fn (string $side) => collect($sheet[$side]['documents'])->where('type', 'journal')->values()->all();
        $this->assertSame([[$sale['id'], '1000.00', '150.00']], array_map(fn ($d) => [$d['id'], $d['taxable'], $d['tax']], $journal('sales')));
        $this->assertSame([[$purchase['id'], '200.00', '30.00']], array_map(fn ($d) => [$d['id'], $d['taxable'], $d['tax']], $journal('purchases')));
        $this->assertSame(['taxable' => '1000.00', 'tax' => '150.00'], array_intersect_key(collect($sheet['sales']['rates'])->firstWhere('code', 'VAT15'), ['taxable' => 1, 'tax' => 1]));
        $this->assertSame([], array_values(array_intersect([$sale['id'], $purchase['id']], array_column($sheet['other']['entries'], 'id'))));
        $this->assertSame('0.00', $sheet['other']['input']);

        // Reversed, the sale comes to nothing on the return.
        $this->postJson("/api/v1/journal-entries/{$sale['id']}/reverse", ['date' => '2026-11-22', 'reason' => 'Entered twice'], $h)->assertSuccessful();
        $after = $this->getJson('/api/v1/tax/worksheet?kind=vat&' . self::PERIOD, $h)->assertOk()->json();
        $this->assertSame(['taxable' => '0.00', 'tax' => '0.00'], array_intersect_key(collect($after['sales']['rates'])->firstWhere('code', 'VAT15'), ['taxable' => 1, 'tax' => 1]));

        // Another company sees neither the journal nor its tax.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->getJson("/api/v1/journal-entries/{$sale['id']}", $hb)->assertNotFound();
        $theirs = $this->getJson('/api/v1/tax/worksheet?kind=vat&' . self::PERIOD, $hb)->assertOk()->json();
        $this->assertSame([], collect($theirs['sales']['documents'])->where('type', 'journal')->values()->all());
    }

    public function test_journals_import_with_numbers_names_tracking_and_tax_codes(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        [$c, $h] = $this->registered('owner@example.test', 'Abyssinia Coffee');
        $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RET', 'name' => 'Retail'], $h)->assertCreated();
        $head = "Journal number,Journal date,Account,Debit,Credit,Description,Name,Currency,Exchange rate,Class,Location,Project,Tax code,Memo\n";
        $csv = $head
            . "JV-9001,2026-11-20,1100 Bank account,1150,,Shop takings,,,,Retail,,,,Takings for the day\n"
            . "JV-9001,2026-11-20,4000,,1000,Coffee sold,,,,RET,,,VAT15,\n"
            . "JV-9002,2026-11-21,Accounts payable,,500,Invoice 77,New Roaster PLC,,,,,,,Roaster invoice\n"
            . "JV-9002,2026-11-21,6900,500,,,,,,,,,,\n";
        $suppliers = fn () => $this->owner()->table('contacts')->where(['company_id' => $c['company'], 'name' => 'New Roaster PLC'])->count();

        // Without adding names, the one not in Evenbooks stops the file at its row.
        $refused = $this->postJson('/api/v1/imports/journals', ['csv' => $csv, 'check' => true], $h)->assertOk()->json();
        $this->assertSame([4], array_column($refused['errors'], 'row'));
        $this->assertStringContainsString('New Roaster PLC', $refused['errors'][0]['messages'][0]);

        // Check, adding names: every journal summed up, the names that would be added listed, nothing kept.
        $checked = $this->postJson('/api/v1/imports/journals', ['csv' => $csv, 'check' => true, 'add_contacts' => true], $h)->assertOk()
            ->assertJsonPath('errors', [])->assertJsonPath('contacts_added', ['New Roaster PLC'])->assertJsonPath('entries', 2)->json();
        $this->assertSame([['JV-9001', '1150.00', '1150.00', '150.00', true], ['JV-9002', '500.00', '500.00', '0.00', true]],
            array_map(fn ($s) => [$s['journal'], $s['debit'], $s['credit'], $s['tax'], $s['ok']], $checked['summary']));
        $this->assertSame(0, $suppliers());

        $done = $this->postJson('/api/v1/imports/journals', ['csv' => $csv, 'add_contacts' => true], $h)->assertCreated()->assertJsonPath('added', 2)->json();
        $this->assertSame(['JV-9001', 'JV-9002'], array_column($done['journals'], 'reference'));
        $this->assertTrue((bool) $this->owner()->table('contacts')->where(['company_id' => $c['company'], 'name' => 'New Roaster PLC'])->value('is_vendor'));
        $entry = (string) $this->owner()->table('journal_entries')->where(['company_id' => $c['company'], 'reference' => 'JV-9001'])->value('id');
        $lines = $this->owner()->table('journal_lines')->where(['company_id' => $c['company'], 'journal_entry_id' => $entry])->orderBy('line_no')->get();
        $class = (string) $this->owner()->table('dimensions')->where(['company_id' => $c['company'], 'code' => 'RET'])->value('id');
        $this->assertSame(['1150.00', '0.00', '0.00'], $lines->pluck('debit')->map(fn ($v) => (string) $v)->all());
        $this->assertSame(['0.00', '1000.00', '150.00'], $lines->pluck('credit')->map(fn ($v) => (string) $v)->all());
        $this->assertSame([$class, $class, $class], $lines->pluck('class_id')->all());
        $this->assertSame([false, false, true], $lines->pluck('tax_line')->map(fn ($v) => (bool) $v)->all());

        // The same file again: the numbers are taken, so nothing is imported twice.
        $again = $this->postJson('/api/v1/imports/journals', ['csv' => $csv, 'check' => true], $h)->assertOk()->json('errors');
        $this->assertStringContainsString('already in Evenbooks', $again[0]['messages'][0]);

        // Unbalanced: the difference is stated, the tax included. Rows apart: a warning, put together.
        $short = str_replace(['JV-9001', 'JV-9002', '1150,,Shop'], ['JV-9101', 'JV-9102', '1100,,Shop'], $csv);
        $unbalanced = $this->postJson('/api/v1/imports/journals', ['csv' => $short, 'check' => true], $h)->assertOk()->json('errors');
        $this->assertSame('Journal JV-9101 does not balance: debits 1100.00, credits 1150.00 (the tax included), a difference of 50.00 ETB.', $unbalanced[0]['messages'][0]);
        $apart = $head . "JV-9201,2026-11-22,6900,40,,,,,,,,,,Tea\nJV-9202,2026-11-22,6900,10,,,,,,,,,,Sugar\nJV-9202,2026-11-22,1100,,10,,,,,,,,,\nJV-9201,2026-11-22,1100,,40,,,,,,,,,\n";
        $warned = $this->postJson('/api/v1/imports/journals', ['csv' => $apart, 'check' => true], $h)->assertOk()->assertJsonPath('errors', [])->assertJsonPath('entries', 2)->json('warnings');
        $this->assertSame(5, $warned[0]['row']);

        // Another company: its own chart, names and classes; ours are not found.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $theirs = $this->postJson('/api/v1/imports/journals', ['csv' => str_replace(['JV-90', 'New Roaster PLC'], ['JV-80', ''], $csv), 'check' => true], ['X-Company-Id' => $b['company']])->assertOk()->json('errors');
        $this->assertStringContainsString('No active class named or coded "Retail"', $theirs[0]['messages'][0]);
    }
}
