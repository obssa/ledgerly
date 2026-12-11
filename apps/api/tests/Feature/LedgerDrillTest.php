<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * An amount opens the lines behind it: the general ledger, narrowed as each report counts, shows the same total as the
 * amount that was clicked; and no filter ever reads another company's customer, tag or account.
 */
final class LedgerDrillTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private const FROM = '2026-07-01';

    private const TO = '2026-12-31';

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** A decimal string with its sign turned ("0.00" stays). */
    private static function neg(string $v): string
    {
        return $v === '0.00' ? $v : (str_starts_with($v, '-') ? substr($v, 1) : "-{$v}");
    }

    /** The ledger's totals for a set of filters. @param array<string, string> $q @return array<string, string> */
    private function totals(array $q): array
    {
        return $this->getJson('/api/v1/reports/general-ledger?' . http_build_query($q), $this->h)->assertOk()->json('totals');
    }

    public function test_a_trial_balance_amount_is_the_ledgers_balance_at_the_date(): void
    {
        $rows = $this->getJson('/api/v1/reports/trial-balance?as_of=' . self::TO, $this->h)->assertOk()->json('data');
        $this->assertNotEmpty($rows);
        foreach ($rows as $r) {
            // Debit or credit, one of them nil: the balance is the debit, or the credit with its sign turned.
            $balance = $r['debit'] !== '0.00' ? $r['debit'] : self::neg($r['credit']);
            $t = $this->totals(['account_code' => $r['code'], 'from' => '1900-01-01', 'to' => self::TO]);
            $this->assertSame($balance, $t['closing'], "{$r['code']} on the trial balance is its ledger's balance");
        }
    }

    public function test_a_balance_sheet_amount_is_the_ledgers_balance_at_the_date(): void
    {
        $sheet = $this->getJson('/api/v1/reports/balance-sheet?as_of=' . self::TO, $this->h)->assertOk()->json('sections');
        $seen = 0;
        foreach (['assets' => false, 'liabilities' => true, 'equity' => true] as $section => $credit) {
            foreach ($sheet[$section] as $row) {
                $t = $this->totals(['account_code' => $row['code'], 'from' => '1900-01-01', 'to' => self::TO]);
                $this->assertSame($row['amount'], $credit ? self::neg($t['closing']) : $t['closing'], "{$row['code']} on the balance sheet is its ledger's balance");
                $seen++;
            }
        }
        $this->assertGreaterThan(3, $seen);
    }

    public function test_a_profit_and_loss_amount_is_the_ledgers_change_in_the_period(): void
    {
        $pl = $this->getJson('/api/v1/reports/profit-and-loss?from=' . self::FROM . '&to=' . self::TO, $this->h)->assertOk()->json('sections');
        $this->assertNotEmpty($pl['income']);
        $this->assertNotEmpty($pl['expenses']);
        foreach (['income' => true, 'cost_of_sales' => false, 'expenses' => false] as $section => $credit) {
            foreach ($pl[$section] as $row) {
                $t = $this->totals(['account_code' => (string) $row['code'], 'from' => self::FROM, 'to' => self::TO, 'leave_out' => 'closing']);
                $this->assertSame($row['current'], $credit ? self::neg($t['change']) : $t['change'], "{$row['code']} on the profit and loss is its ledger's change");
            }
        }
    }

    public function test_the_profit_and_loss_in_columns_opens_each_column(): void
    {
        $q = ['from' => '2026-10-01', 'to' => self::TO];
        // By customer or supplier: a column is the lines with that name, the last one the lines with none.
        $by = $this->getJson('/api/v1/reports/profit-and-loss/columns?' . http_build_query([...$q, 'by' => 'contact']), $this->h)->assertOk()->json();
        $checked = 0;
        foreach (['income' => true, 'cost_of_sales' => false, 'expenses' => false] as $section => $credit) {
            foreach ($by['sections'][$section] as $row) {
                foreach ($by['columns'] as $i => $column) {
                    $t = $this->totals([...$q, 'account_code' => (string) $row['code'], 'contact_id' => $column['key'] === '' ? 'none' : $column['key'], 'leave_out' => 'closing']);
                    $this->assertSame($row['values'][$i], $credit ? self::neg($t['change']) : $t['change'], "{$row['code']} for {$column['label']}");
                    $checked++;
                }
            }
        }
        $this->assertGreaterThan(0, $checked);

        // By location: the fixture's rent line of the head office, and everything else with no location.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-09', 'memo' => 'Rent of the head office', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '300', 'location_id' => $this->c['dimension']], ['account_id' => $this->c['bank'], 'credit' => '300'],
        ]], $this->h)->assertCreated();
        $by = $this->getJson('/api/v1/reports/profit-and-loss/columns?' . http_build_query([...$q, 'by' => 'location']), $this->h)->assertOk()->json();
        $this->assertCount(2, $by['columns']);
        foreach ($by['sections']['expenses'] as $row) {
            foreach ($by['columns'] as $i => $column) {
                $t = $this->totals([...$q, 'account_code' => (string) $row['code'], 'location_id' => $column['key'] === '' ? 'none' : $column['key'], 'leave_out' => 'closing']);
                $this->assertSame($row['values'][$i], $t['change'], "{$row['code']} for {$column['label']}");
            }
        }
    }

    public function test_a_cash_flow_line_is_the_ledgers_change_with_its_sign_turned(): void
    {
        $q = ['from' => '2026-11-01', 'to' => '2026-11-30'];
        $indirect = $this->getJson('/api/v1/reports/cash-flow?' . http_build_query($q), $this->h)->assertOk()->json('sections');
        $seen = 0;
        foreach ($indirect as $lines) {
            foreach ($lines as $line) {
                if ($line['code'] === null) {
                    continue;   // worked out, not an account
                }
                $t = $this->totals([...$q, 'account_code' => (string) $line['code'], 'leave_out' => 'closing,revaluation,opening']);
                $this->assertSame($line['amount'], self::neg($t['change']), "{$line['name']} (indirect)");
                $seen++;
            }
        }
        $this->assertGreaterThan(0, $seen);

        $direct = $this->getJson('/api/v1/reports/cash-flow?' . http_build_query([...$q, 'method' => 'direct']), $this->h)->assertOk()->json('lines');
        $seen = 0;
        foreach ($direct as $line) {
            if ($line['accounts'] === []) {
                continue;
            }
            $t = $this->totals([...$q, 'account_codes' => implode(',', array_column($line['accounts'], 'code')), 'moved_cash' => '1', 'leave_out' => 'opening']);
            $this->assertSame($line['amount'], self::neg($t['change']), "{$line['label']} (direct)");
            $seen++;
        }
        $this->assertGreaterThan(0, $seen);
    }

    public function test_an_equity_movement_and_balance_are_the_ledgers(): void
    {
        $q = ['from' => '2026-11-01', 'to' => '2026-11-30'];
        $lines = $this->getJson('/api/v1/reports/changes-in-equity?' . http_build_query($q), $this->h)->assertOk()->json('lines');
        $seen = 0;
        foreach ($lines as $line) {
            if ($line['code'] === null) {
                continue;   // retained earnings and profit: many accounts together
            }
            $moved = $this->totals([...$q, 'account_code' => (string) $line['code'], 'leave_out' => 'closing,opening']);
            $this->assertSame($line['movement'], self::neg($moved['change']), "{$line['name']}: movement");
            $end = $this->totals(['from' => '1900-01-01', 'to' => $q['to'], 'account_code' => (string) $line['code'], 'leave_out' => 'closing']);
            $this->assertSame($line['closing'], self::neg($end['closing']), "{$line['name']}: at the end");
            $seen++;
        }
        $this->assertGreaterThan(0, $seen);
    }

    public function test_profit_by_location_and_the_custom_report_open_their_rows(): void
    {
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-09', 'memo' => 'Rent of the head office', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '300', 'location_id' => $this->c['dimension']], ['account_id' => $this->c['bank'], 'credit' => '300'],
        ]], $this->h)->assertCreated();
        $q = ['from' => '2026-11-01', 'to' => '2026-11-30'];
        $rows = $this->getJson('/api/v1/reports/profit-by-dimension?' . http_build_query([...$q, 'kind' => 'location']), $this->h)->assertOk()->json('rows');
        $this->assertCount(2, $rows);
        foreach ($rows as $row) {
            $of = fn (string $type) => $this->totals([...$q, 'account_type' => $type, 'location_id' => $row['id'] ?? 'none', 'leave_out' => 'closing'])['change'];
            $this->assertSame($row['income'], self::neg($of('income')), "{$row['name']}: income");
            $this->assertSame($row['cost_of_sales'], $of('cost_of_sales'), "{$row['name']}: cost of sales");
            $this->assertSame($row['expenses'], $of('other_expenses'), "{$row['name']}: expenses");
            $this->assertSame($row['profit'], self::neg($of('income_and_expenses')), "{$row['name']}: profit");
        }

        // The custom report by type of account, debits less credits: each row is the ledger of that type.
        $custom = $this->getJson('/api/v1/reports/custom?' . http_build_query([...$q, 'rows' => 'account_type', 'columns' => 'total', 'measure' => 'net']), $this->h)->assertOk()->json('rows');
        $this->assertNotEmpty($custom);
        foreach ($custom as $row) {
            $this->assertSame($row['total'], $this->totals([...$q, 'account_type' => $row['key'], 'leave_out' => 'closing'])['change'], "custom: {$row['label']}");
        }
    }

    public function test_a_tags_account_amount_is_the_ledger_of_that_tag(): void
    {
        $entry = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Rent paid by transfer', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '400.00'], ['account_id' => $this->c['bank'], 'credit' => '400.00'],
        ]], $this->h)->assertCreated()->json('id');
        $tag = $this->postJson('/api/v1/tags', ['name' => 'Head office'], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/journal-entries/{$entry}/tags", ['tag_ids' => [$tag]], $this->h)->assertOk();
        $q = ['from' => '2026-11-01', 'to' => '2026-11-30'];

        $row = collect($this->getJson('/api/v1/reports/by-tag?' . http_build_query($q), $this->h)->assertOk()->json('data'))->firstWhere('id', $tag);
        $this->assertSame('400.00', $row['expenses']);
        foreach ($row['accounts'] as $a) {
            $t = $this->totals([...$q, 'account_code' => (string) $a['code'], 'tag_id' => $tag]);
            $this->assertSame($a['amount'], $a['type'] === 'income' ? self::neg($t['change']) : $t['change']);
        }
        $this->assertSame($row['profit'], self::neg($this->totals([...$q, 'account_type' => 'income_and_expenses', 'tag_id' => $tag])['change']));

        // The list is only the tagged entry's lines, and says which tag narrows it.
        $gl = $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...$q, 'tag_id' => $tag]), $this->h)->assertOk();
        $this->assertSame('Head office', $gl->json('filters.tag.name'));
        $lines = collect($gl->json('accounts'))->flatMap(fn ($a) => $a['lines']);
        $this->assertCount(2, $lines);
        $this->assertSame([$entry], $lines->pluck('entry_id')->unique()->values()->all());
        $this->assertSame(['400.00', '400.00', '0.00'], [$gl->json('totals.debits'), $gl->json('totals.credits'), $gl->json('totals.change')]);
    }

    public function test_one_name_one_kind_of_entry_and_a_list_of_accounts(): void
    {
        $q = ['from' => '2026-11-01', 'to' => '2026-11-30'];
        // One customer: only lines that carry that name; "none": only lines that carry no name.
        $all = $this->totals($q);
        $named = $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...$q, 'contact_id' => $this->c['contact']]), $this->h)->assertOk();
        $this->assertSame('Abyssinia Coffee customer', $named->json('filters.contact.name'));
        $lines = collect($named->json('accounts'))->flatMap(fn ($a) => $a['lines']);
        $this->assertNotEmpty($lines);
        $this->assertSame(['Abyssinia Coffee customer'], $lines->pluck('contact')->unique()->values()->all());
        $none = $this->totals([...$q, 'contact_id' => 'none']);
        $this->assertNotSame($all['debits'], $none['debits'], 'the lines with a name are left out');

        // One kind of entry.
        $manual = $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...$q, 'source' => 'manual']), $this->h)->assertOk();
        $kinds = collect($manual->json('accounts'))->flatMap(fn ($a) => $a['lines'])->pluck('source_type')->unique()->values()->all();
        $this->assertSame(['manual'], $kinds);
        $this->assertSame($manual->json('totals.debits'), $manual->json('totals.credits'), 'whole entries: debits equal credits');

        // A list of accounts by code: those accounts, and their totals together.
        $two = $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...$q, 'account_codes' => '6100,' . $this->code($this->c['bank'])]), $this->h)->assertOk();
        $this->assertEqualsCanonicalizing(['6100', $this->code($this->c['bank'])], collect($two->json('accounts'))->pluck('code')->all());
        $this->assertSame(2, $two->json('filters.accounts'));
        $one = fn (string $code) => $this->totals([...$q, 'account_code' => $code]);
        $this->assertSame(number_format((float) $one('6100')['change'] + (float) $one($this->code($this->c['bank']))['change'], 2, '.', ''), $two->json('totals.change'));
        // By code is the same ledger as by id.
        $this->assertSame($this->totals([...$q, 'account_id' => $this->c['rent']]), $one('6100'));
    }

    private function code(string $accountId): string
    {
        return (string) $this->owner()->table('accounts')->where('id', $accountId)->value('code');
    }

    public function test_what_is_refused_and_another_companys_ids_never_return_data(): void
    {
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('other@example.test', 'Harar Traders');
        $tagB = $this->postJson('/api/v1/tags', ['name' => 'Harar tag'], ['X-Company-Id' => $b['company']])->assertCreated()->json('id');
        $this->actingAs($userA, 'sanctum');
        $url = fn (array $q) => '/api/v1/reports/general-ledger?' . http_build_query(['from' => '2026-11-01', 'to' => '2026-11-30', ...$q]);

        // Another company's customer, tag, account, location: refused, nothing read.
        foreach (['contact_id' => $b['contact'], 'tag_id' => $tagB, 'account_id' => $b['rent'], 'location_id' => $b['dimension'], 'project_id' => $b['dimension']] as $field => $id) {
            $r = $this->getJson($url([$field => $id]), $this->h)->assertUnprocessable()->assertJsonValidationErrors($field);
            $this->assertNull($r->json('accounts'));
        }

        // Every other choice is a key of a fixed list, or a well-formed code.
        $this->getJson($url(['source' => 'manual; DROP']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->getJson($url(['source' => 'nothing']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->getJson($url(['leave_out' => 'closing,everything']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('leave_out');
        $this->getJson($url(['leave_out' => "closing' OR 1=1"]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('leave_out');
        $this->getJson($url(['account_type' => 'cash']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_type');
        $this->getJson($url(['account_code' => '6100) OR (1=1']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_code');
        $this->getJson($url(['account_code' => '0000']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_code');
        $this->getJson($url(['account_codes' => '6100,0000']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_codes');
        $this->getJson($url(['account_codes' => implode(',', array_map(fn (int $i) => "X{$i}", range(1, 201)))]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_codes');
        $this->getJson($url(['account_id' => $this->c['rent'], 'account_code' => '6100']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->getJson($url(['contact_id' => 'anyone']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->getJson($url(['moved_cash' => 'yes']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('moved_cash');
    }
}
