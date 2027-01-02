<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Reports\ReportFilter;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The reports' one filter (ReportFilter, step 11). An amount opens the lines behind it: the general ledger, narrowed as
 * each report counts, shows the same total as the amount that was clicked. The Filter bar narrows the general ledger,
 * the journal and the transaction lists by number, their reference, account, name, type, words, amount, currency,
 * method, tag and who entered it; a filter a report does not take, a bad range or another company's id is refused, and
 * no filter ever reads another company's records. Saved reports and exports keep the filter.
 */
final class ReportFilterTest extends TestCase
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

    // The Filter bar (step 11).

    private const NOV = ['from' => '2026-11-01', 'to' => '2026-11-30'];

    /** The general ledger's lines for a filter. @param array<string, string> $q */
    private function lines(array $q): \Illuminate\Support\Collection
    {
        return collect($this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...self::NOV, ...$q]), $this->h)->assertOk()->json('accounts'))
            ->flatMap(fn ($a) => $a['lines'])->values();
    }

    /** A transaction report's rows for a filter. @param array<string, string> $q */
    private function rows(string $report, array $q): \Illuminate\Support\Collection
    {
        return collect($this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => $report, ...self::NOV, ...$q]), $this->h)->assertOk()->json('rows'));
    }

    /** The entries a list of ledger lines or rows comes from. @return list<string> */
    private static function entries(\Illuminate\Support\Collection $c): array
    {
        return $c->pluck('entry_id')->map(fn ($id) => (string) $id)->unique()->sort()->values()->all();
    }

    private function entryOf(string $table, string $id): string
    {
        return (string) $this->owner()->table($table)->where('id', $id)->value('journal_entry_id');
    }

    public function test_number_finds_an_invoice_a_payment_and_a_journal_in_any_case(): void
    {
        $invoice = $this->owner()->table('documents')->where('id', $this->c['invoice'])->first(['number', 'journal_entry_id']);
        $this->assertNotNull($invoice->number);
        $entry = (string) $invoice->journal_entry_id;

        // The general ledger for INV-0001 (or inv-0001): the invoice's entry, every line of it.
        $gl = $this->lines(['number' => strtolower((string) $invoice->number)]);
        $this->assertSame([$entry], self::entries($gl));
        $this->assertSame($gl->sum(fn ($l) => (float) $l['debit']), $gl->sum(fn ($l) => (float) $l['credit']), 'a whole entry: debits equal credits');
        $this->assertSame([$entry], self::entries($this->rows('transactions', ['number' => (string) $invoice->number])));
        $this->assertSame([$this->c['invoice']], $this->rows('invoices', ['number' => strtoupper((string) $invoice->number)])->pluck('id')->all());
        // The whole number only: a part of it finds nothing.
        $this->assertSame([], $this->lines(['number' => substr((string) $invoice->number, 0, -1)])->all());

        // A payment by its reference.
        $paid = $this->postJson('/api/v1/payments-received', ['contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'bank_transfer', 'reference' => 'TT-5521', 'currency' => 'ETB', 'amount' => '200',
            'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '200']]], $this->h)->assertCreated()->json('id');
        $this->assertSame([$this->entryOf('payments', $paid)], self::entries($this->lines(['number' => 'tt-5521'])));
        $this->assertSame([$paid], $this->rows('payments_received', ['number' => 'TT-5521'])->pluck('id')->all());

        // A journal by its number as the screens show it.
        $number = $this->owner()->table('journal_entries')->where('id', $this->c['entry'])->value('number');
        $journal = collect($this->getJson('/api/v1/reports/journal?' . http_build_query([...self::NOV, 'number' => "JE-{$number}"]), $this->h)->assertOk()->json('lines'));
        $this->assertSame([$this->c['entry']], self::entries($journal));
    }

    public function test_number_also_finds_a_record_by_their_number_and_the_list_shows_the_number_people_see(): void
    {
        // The posted bill by the supplier's invoice number, whole and in any case: its entry in the ledger, each line
        // with their number beside ours; itself on the list of bills and in the payables ageing.
        $bill = $this->entryOf('documents', $this->c['posted_bill']);
        $gl = $this->lines(['number' => 'r-100']);
        $this->assertSame([$bill], self::entries($gl));
        $this->assertSame(['R-100'], $gl->pluck('their_reference')->unique()->values()->all());
        $this->assertSame([$this->c['posted_bill']], $this->rows('bills', ['number' => 'R-100'])->pluck('id')->all());
        $ageing = $this->getJson('/api/v1/reports/ap-ageing?as_of=2026-11-30&number=r-100', $this->h)->assertOk()->json('documents');
        $this->assertSame([$this->c['posted_bill']], array_column($ageing, 'id'));
        // The whole of their number only.
        $this->assertSame([], $this->lines(['number' => 'R-10'])->all());
        $this->assertSame([], $this->rows('bills', ['number' => 'R-10'])->all());

        // The expense by the number on its receipt, on the list of every transaction, which shows both numbers.
        $expense = $this->rows('transactions', ['number' => 'r-7781']);
        $this->assertSame([$this->entryOf('documents', $this->c['expense'])], self::entries($expense));
        $this->assertSame([(string) $this->owner()->table('documents')->where('id', $this->c['expense'])->value('number'), 'R-7781'],
            [$expense->first()['number'], $expense->first()['reference']]);

        // A payment by its cheque's number: on the list of payments made, and its entry in the ledger.
        $paid = $this->postJson('/api/v1/payments-made', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'cheque', 'cheque_number' => 'CQ-4410', 'currency' => 'ETB', 'amount' => '60',
            'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '60']]], $this->h)->assertCreated()->json('id');
        $this->assertSame([$paid], $this->rows('payments_made', ['number' => 'cq-4410'])->pluck('id')->all());
        $this->assertSame([$this->entryOf('payments', $paid)], self::entries($this->lines(['number' => 'CQ-4410'])));
        $this->assertSame([], $this->rows('payments_made', ['number' => 'CQ-441'])->all());

        // A deposit by its slip's number; the list of transactions shows it as DEP- and its number, not the entry's own.
        $deposit = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'slip_number' => 'SLIP-31',
            'lines' => [['account_id' => $this->c['equity'], 'amount' => '5', 'description' => 'Owner put in']]], $this->h)->assertCreated()->json('id');
        $bySlip = $this->rows('transactions', ['number' => 'slip-31']);
        $this->assertSame([$this->entryOf('bank_deposits', $deposit)], self::entries($bySlip));
        $this->assertSame(['DEP-' . $this->owner()->table('bank_deposits')->where('id', $deposit)->value('number')], $bySlip->pluck('number')->all());

        // A manual journal shows the journal number it was given; one given none shows what its own page shows.
        $journal = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-15', 'memo' => 'Accrued audit fee', 'reference' => 'JV-1115-01', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '25'], ['account_id' => $this->c['bank'], 'credit' => '25']]], $this->h)->assertCreated()->json('id');
        $this->assertSame([[$journal, 'JV-1115-01']], $this->rows('transactions', ['number' => 'jv-1115-01'])->map(fn ($r) => [$r['id'], $r['number']])->all());
        $plain = $this->getJson("/api/v1/journal-entries/{$this->c['entry']}", $this->h)->assertOk();
        $shown = $plain->json('display_number') ?? 'JE-' . $plain->json('number');
        $this->assertSame($shown, $this->rows('transactions', [])->firstWhere('id', $this->c['entry'])['number']);
        $this->assertNotSame((string) $plain->json('number'), $shown, 'never the bare number of the entry');

        // Another company's own R-100 and R-7781 are not this company's: each finds its own alone.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = collect($this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => 'bills', ...self::NOV, 'number' => 'R-100']), $hb)->assertOk()->json('rows'));
        $this->assertSame([$b['posted_bill']], $theirs->pluck('id')->all());
        $this->assertSame([], collect($this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => 'payments_made', ...self::NOV, 'number' => 'CQ-4410']), $hb)
            ->assertOk()->json('rows'))->all());
    }

    public function test_their_reference_and_words_are_found_anywhere_and_a_typed_wildcard_is_itself(): void
    {
        // Their reference: the supplier's own number on the bill, anywhere in it, in any case.
        $this->assertSame([$this->c['posted_bill']], $this->rows('bills', ['ref' => 'r-100'])->pluck('id')->all());
        // A payment: by the reference of the bill it paid.
        $paid = $this->postJson('/api/v1/payments-made', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '60', 'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '60']]], $this->h)
            ->assertCreated()->json('id');
        $this->assertSame([$paid], $this->rows('payments_made', ['ref' => 'R-100'])->pluck('id')->all());
        $both = [$this->entryOf('documents', $this->c['posted_bill']), $this->entryOf('payments', $paid)];
        sort($both);
        $this->assertSame($both, self::entries($this->lines(['ref' => 'R-100'])));

        // Words: in the memo or a line's description. "50%" is the words typed, not "50 and anything".
        $post = fn (string $memo) => $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-15', 'memo' => $memo, 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '25'], ['account_id' => $this->c['bank'], 'credit' => '25']]], $this->h)->assertCreated()->json('id');
        $half = $post('Rent: 50% paid ahead');
        $post('Rent of 500 for the store');
        $this->assertSame([$half], self::entries($this->lines(['words' => '50%'])));
        $this->assertSame([$half], $this->rows('transactions', ['words' => '50%'])->pluck('id')->all());
        $this->assertSame([], $this->lines(['words' => 'f_r'])->all(), 'an underscore is itself');
        $this->assertSame([$this->c['posted_bill']], $this->rows('bills', ['words' => 'office RENT'])->pluck('id')->intersect([$this->c['posted_bill']])->values()->all());
    }

    public function test_name_is_matched_as_the_name_column_shows_it_several_or_none(): void
    {
        $customer = 'Abyssinia Coffee customer';
        $supplier = 'Abyssinia Coffee supplier';
        $one = $this->lines(['names' => $this->c['contact']]);
        $this->assertNotEmpty($one);
        $this->assertSame([$customer], $one->pluck('contact')->unique()->values()->all());
        $two = $this->lines(['names' => "{$this->c['contact']},{$this->c['supplier']}"]);
        $this->assertEqualsCanonicalizing([$customer, $supplier], $two->pluck('contact')->unique()->values()->all());
        $this->assertCount($one->count() + $this->lines(['names' => $this->c['supplier']])->count(), $two);
        // "No name": only lines whose Name is empty; with a name, both together.
        $none = $this->lines(['names' => 'none']);
        $this->assertNotEmpty($none);
        $this->assertSame([null], $none->pluck('contact')->unique()->values()->all());
        $this->assertCount($one->count() + $none->count(), $this->lines(['names' => "none,{$this->c['contact']}"]));

        // The lists: the transaction list's Name column, a payment's name, and the older link's one customer.
        $this->assertSame([$supplier], $this->rows('transactions', ['names' => $this->c['supplier']])->pluck('name')->unique()->values()->all());
        $this->assertSame([$supplier], $this->rows('payments_made', ['names' => $this->c['supplier']])->pluck('name')->unique()->values()->all());
        $this->assertSame($this->rows('invoices', ['names' => $this->c['contact']])->pluck('id')->all(), $this->rows('invoices', ['contact_id' => $this->c['contact']])->pluck('id')->all());
        $this->assertSame([], $this->rows('bills', ['names' => 'none'])->all(), 'every bill has its supplier');
    }

    public function test_type_account_amount_currency_method_tag_and_who_entered_it(): void
    {
        // Several kinds of entry.
        $this->assertSame(['bill', 'invoice'], $this->lines(['source' => 'invoice,bill'])->pluck('source_type')->unique()->sort()->values()->all());

        // Several accounts, each with its sub-accounts: the same as each on its own.
        $two = $this->lines(['account_ids' => "{$this->c['rent']},{$this->c['bank']}", 'subs' => '1']);
        $this->assertCount($this->lines(['account_id' => $this->c['rent'], 'subs' => '1'])->count() + $this->lines(['account_id' => $this->c['bank'], 'subs' => '1'])->count(), $two);
        $this->assertSame([], array_values(array_diff(self::entries($this->rows('transactions', ['account_ids' => $this->c['rent']])),
            self::entries($this->lines(['account_ids' => $this->c['rent']])))), 'the transaction list: the entries with a line on the account');

        // Amount from and to: a line's debit or credit on the ledger, the Amount column on a list.
        $lines = $this->lines(['amount_min' => '400', 'amount_max' => '400.00']);
        $this->assertNotEmpty($lines);
        foreach ($lines as $l) {
            $this->assertContains('400.00', [$l['debit'], $l['credit']]);
        }
        $made = $this->rows('payments_made', ['amount_min' => '50', 'amount_max' => '150']);
        $this->assertContains($this->c['payment_made'], $made->pluck('id')->all());
        foreach ([...$made, ...$this->rows('transactions', ['amount_min' => '1000'])] as $r) {
            $this->assertTrue((float) $r['amount'] >= 50 && ($r['type'] === 'payment_made' ? (float) $r['amount'] <= 150 : (float) $r['amount'] >= 1000), json_encode($r));
        }

        // Currency: the dollar invoice alone.
        $usd = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-04', 'currency' => 'USD',
            'lines' => [['description' => 'Export lot', 'quantity' => '1', 'unit_price' => '200', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$usd}/approve", [], $this->h)->assertOk();
        $this->assertSame([$usd], $this->rows('invoices', ['currency' => 'USD'])->pluck('id')->all());
        $this->assertSame([$this->entryOf('documents', $usd)], self::entries($this->lines(['currency' => 'USD'])));

        // Payment method: a payment's, or an expense's paid at once.
        $this->assertSame(['expense', 'payment'], $this->lines(['payment_method' => 'cash'])->pluck('source_type')->unique()->sort()->values()->all());
        $transfers = $this->rows('payments_made', ['payment_method' => 'bank_transfer']);
        $this->assertContains($this->c['payment_made'], $transfers->pluck('id')->all());
        $this->assertSame(['Bank transfer'], $transfers->pluck('method')->unique()->values()->all());   // by its name (173)

        // A tag on an invoice: the invoice on the list, its entry on the transaction list.
        $this->putJson("/api/v1/invoices/{$this->c['invoice']}/tags", ['tag_ids' => [$this->c['tag']]], $this->h)->assertOk();
        $this->assertSame([$this->c['invoice']], $this->rows('invoices', ['tag_id' => $this->c['tag']])->pluck('id')->all());
        $this->assertSame([$this->entryOf('documents', $this->c['invoice'])], self::entries($this->rows('transactions', ['tag_id' => $this->c['tag']])));

        // Entered by: as the Created by column shows it.
        $by = $this->lines(['created_by' => $this->c['user']]);
        $this->assertNotEmpty($by);
        $this->assertSame(['Abyssinia Coffee'], $by->pluck('created_by')->unique()->values()->all());
        $this->assertSame(['Abyssinia Coffee'], $this->rows('invoices', ['created_by' => $this->c['user']])->pluck('created_by')->unique()->values()->all());
    }

    public function test_payment_method_is_one_of_the_companys_methods_its_own_too(): void
    {
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('other@example.test', 'Harar Traders');
        $this->actingAs($userA, 'sanctum');
        $method = fn (string $company, string $name) => (string) $this->owner()->table('payment_methods')->where(['company_id' => $company, 'name' => $name])->value('id');

        // The choices: the company's methods, built-in first, its own and the switched-off ones too, by name.
        $business = $this->postJson('/api/v1/payment-methods', ['name' => 'Telebirr business', 'works_like' => 'mobile_money'], $this->h)->assertCreated()->json('id');
        $paid = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'],
            'payment_date' => '2026-11-12', 'currency' => 'ETB', 'amount' => '250', 'reference' => 'TB-5510', 'payment_method_id' => $business], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/payment-methods/{$business}", ['active' => false], $this->h)->assertOk();
        $choices = collect($this->getJson('/api/v1/reports/filter-choices', $this->h)->assertOk()->json('payment_methods'));
        $this->assertSame(['id' => $business, 'name' => 'Telebirr business', 'works_like' => 'mobile_money', 'active' => false], $choices->firstWhere('id', $business));
        $this->assertSame('Bank transfer', $choices->first()['name'], 'built-in first, by name');
        $this->assertNull($choices->firstWhere('id', $method($b['company'], 'Cash')), 'never another company\'s');

        // Its own method: that payment alone, on the list and in the ledger; switched off, it is still found.
        $rows = $this->rows('payments_received', ['payment_method_id' => $business]);
        $this->assertSame([$paid], $rows->pluck('id')->all());
        $this->assertSame(['Telebirr business'], $rows->pluck('method')->all());
        $this->assertSame([$this->entryOf('payments', $paid)], self::entries($this->lines(['payment_method_id' => $business])));
        // A built-in method: the payments of that method, never the ones of a company's own method of the same kind.
        $cash = $method($this->c['company'], 'Cash');
        $cashRows = $this->rows('payments_received', ['payment_method_id' => $cash]);
        $this->assertContains($this->c['payment'], $cashRows->pluck('id')->all());
        $this->assertNotContains($paid, $cashRows->pluck('id')->all());
        $this->assertNotContains($paid, $this->rows('payments_received', ['payment_method_id' => $method($this->c['company'], 'Mobile money')])->pluck('id')->all());

        // A payment from before 173 names no method: a built-in method takes it by its kind, a company's own never does.
        $builtIn = (new ReportFilter(paymentMethodId: $cash, paymentMethodBuiltInKind: 'cash'))->paymentIds($this->c['company']);
        $this->assertStringContainsString('"fp"."payment_method_id" = ? or ("fp"."payment_method_id" is null and "fp"."method" = ?)', $builtIn->toSql());
        $this->assertSame([$this->c['company'], $cash, 'cash'], $builtIn->getBindings());
        $this->assertStringNotContainsString('is null', (new ReportFilter(paymentMethodId: $business))->paymentIds($this->c['company'])->toSql());

        // Another company's method, or no method at all: refused, never an empty list.
        foreach ([$method($b['company'], 'Cash'), '00000000-0000-0000-0000-000000000000'] as $id) {
            $this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => 'payments_received', ...self::NOV, 'payment_method_id' => $id]), $this->h)
                ->assertUnprocessable()->assertJsonValidationErrors('payment_method_id');
        }
        $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...self::NOV, 'payment_method_id' => 'cash']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_method_id');
        // A list of invoices takes no method.
        $this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => 'invoices', ...self::NOV, 'payment_method_id' => $cash]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_method_id');
    }

    public function test_a_filter_a_report_does_not_take_a_bad_range_or_another_companys_id_is_refused(): void
    {
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('other@example.test', 'Harar Traders');
        $this->actingAs($userA, 'sanctum');
        $gl = fn (array $q) => $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...self::NOV, ...$q]), $this->h);
        $journal = fn (array $q) => $this->getJson('/api/v1/reports/journal?' . http_build_query([...self::NOV, ...$q]), $this->h);
        $tx = fn (string $report, array $q) => $this->getJson('/api/v1/reports/transactions?' . http_build_query(['report' => $report, ...self::NOV, ...$q]), $this->h);

        // A filter of another report: refused, never ignored.
        $tx('payments_received', ['words' => 'rent'])->assertUnprocessable()->assertJsonValidationErrors('words');
        $tx('invoices', ['payment_method' => 'cash'])->assertUnprocessable()->assertJsonValidationErrors('payment_method');
        $tx('payments_made', ['location_id' => $this->c['dimension']])->assertUnprocessable()->assertJsonValidationErrors('location_id');
        $tx('transactions', ['leave_out' => 'closing'])->assertUnprocessable()->assertJsonValidationErrors('leave_out');
        $journal(['account_code' => '6100'])->assertUnprocessable()->assertJsonValidationErrors('account_code');

        // Amounts are decimal strings, "from" at most "to"; every other choice is of a fixed form or list.
        $gl(['amount_min' => '500', 'amount_max' => '100'])->assertUnprocessable()->assertJsonValidationErrors('amount_max');
        foreach (['1e3', '-5', '10.505', '1,000', '0x10', "1' OR '1'='1"] as $bad) {
            $tx('invoices', ['amount_min' => $bad])->assertUnprocessable()->assertJsonValidationErrors('amount_min');
        }
        $gl(['currency' => 'usd'])->assertUnprocessable()->assertJsonValidationErrors('currency');
        $gl(['payment_method' => 'barter'])->assertUnprocessable()->assertJsonValidationErrors('payment_method');
        $gl(['words' => str_repeat('x', 101)])->assertUnprocessable()->assertJsonValidationErrors('words');
        $gl(['names' => 'none,anyone'])->assertUnprocessable()->assertJsonValidationErrors('names');
        $gl(['source' => 'invoice,nothing'])->assertUnprocessable()->assertJsonValidationErrors('source');
        $gl(['account_ids' => $this->c['rent'], 'account_code' => '6100'])->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $tx('invoices', ['contact_id' => $this->c['contact'], 'names' => $this->c['contact']])->assertUnprocessable()->assertJsonValidationErrors('contact_id');

        // Another company's ids, even beside one's own: refused as not of this company, and nothing of theirs read.
        $refused = [
            [$gl(['names' => "{$this->c['contact']},{$b['contact']}"]), 'names'],
            [$gl(['account_ids' => "{$this->c['rent']},{$b['rent']}"]), 'account_ids'],
            [$gl(['created_by' => $b['user']]), 'created_by'],
            [$journal(['names' => $b['supplier']]), 'names'],
            [$journal(['tag_id' => $b['tag']]), 'tag_id'],
            [$journal(['class_id' => $b['dimension']]), 'class_id'],
            [$tx('transactions', ['account_ids' => $b['bank']]), 'account_ids'],
            [$tx('payments_made', ['names' => $b['supplier']]), 'names'],
            [$tx('invoices', ['created_by' => $b['user']]), 'created_by'],
            [$tx('invoices', ['location_id' => $b['dimension']]), 'location_id'],
        ];
        foreach ($refused as [$response, $field]) {
            $response->assertUnprocessable()->assertJsonValidationErrors($field);
            $this->assertStringNotContainsString('Harar', $response->getContent());
        }

        // Two companies number their first invoice alike: the number finds this company's alone.
        $mine = $this->owner()->table('documents')->where('id', $this->c['invoice'])->first(['number', 'journal_entry_id']);
        $theirs = $this->owner()->table('documents')->where('id', $b['invoice'])->first(['number', 'journal_entry_id']);
        $this->assertSame($mine->number, $theirs->number);
        $this->assertSame([(string) $mine->journal_entry_id], self::entries($this->lines(['number' => (string) $mine->number])));
        $this->assertSame([$this->c['invoice']], $this->rows('invoices', ['number' => (string) $mine->number])->pluck('id')->all());
    }

    public function test_a_saved_report_and_an_export_keep_the_filter(): void
    {
        $body = fn (string $report, array $options) => ['name' => 'Filtered', 'report' => $report, 'period' => 'last_month', 'options' => $options];
        // A general ledger is saved with its filter, no account needed.
        $gl = ['names' => "{$this->c['supplier']},none", 'number' => 'R-100', 'amount_min' => '100.00', 'source' => 'bill,expense', 'cols' => 'date,type,split,balance'];
        $this->assertEquals($gl, $this->postJson('/api/v1/saved-reports', $body('general-ledger', $gl), $this->h)->assertCreated()->json('options'));
        $this->postJson('/api/v1/saved-reports', $body('general-ledger', ['cols' => 'date,type']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.account_id');
        // A list keeps its Customize choices and its filter; a filter it does not take is not kept.
        $list = ['names' => $this->c['contact'], 'status' => 'open', 'words' => 'Coffee', 'location_id' => 'none'];
        $this->assertEquals($list, $this->postJson('/api/v1/saved-reports', $body('invoice-list', $list), $this->h)->assertCreated()->json('options'));
        $this->assertEquals(['payment_method' => 'cash'], $this->postJson('/api/v1/saved-reports', $body('payments-received', ['payment_method' => 'cash', 'words' => 'x']), $this->h)
            ->assertCreated()->json('options'));
        // Checked as the report checks it.
        $this->postJson('/api/v1/saved-reports', $body('bill-list', ['amount_min' => '1e3']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.amount_min');
        $this->postJson('/api/v1/saved-reports', $body('transaction-list', ['source' => 'nothing']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.source');
        // Too many choices for the database's limit on options: refused plainly.
        $ids = [];
        foreach (range(1, 10) as $i) {
            $ids[] = $id = (string) \Illuminate\Support\Str::uuid();
            $this->owner()->table('contacts')->insert(['id' => $id, 'company_id' => $this->c['company'], 'name' => "Customer {$i}", 'is_customer' => true]);
        }
        $accounts = $this->owner()->table('accounts')->where('company_id', $this->c['company'])->orderBy('code')->limit(10)->pluck('id')->map(fn ($id) => (string) $id)->all();
        $this->postJson('/api/v1/saved-reports', $body('general-ledger', ['names' => implode(',', $ids), 'account_ids' => implode(',', $accounts),
            'number' => str_repeat('N', 100), 'ref' => str_repeat('R', 100), 'words' => str_repeat('W', 100)]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options');

        // Another company's: refused under the option's name.
        $userA = $this->lastUser;
        $b = $this->companyWithRecords('other@example.test', 'Harar Traders');
        $this->actingAs($userA, 'sanctum');
        $this->postJson('/api/v1/saved-reports', $body('general-ledger', ['names' => $b['contact']]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.names');
        $this->postJson('/api/v1/saved-reports', $body('transaction-list', ['account_ids' => $b['rent']]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.account_ids');
        $this->postJson('/api/v1/saved-reports', $body('unpaid-bills', ['created_by' => $b['user']]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('options.created_by');

        // An export records the filter it was made with.
        $options = ['number' => 'INV-0001', 'names' => $this->c['contact'], 'amount_min' => '10000.00', 'payment_method' => 'cash', 'currency' => 'ETB', 'words' => 'rent',
            'ref' => 'R-1', 'account_ids' => $this->c['rent'], 'created_by' => $this->c['user']];
        $this->postJson('/api/v1/reports/exports', ['report' => 'general-ledger', 'format' => 'csv', ...self::NOV, 'options' => $options, 'rows' => 3], $this->h)->assertCreated();
        $logged = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'report_exported'])->orderByDesc('id')->value('after'), true);
        $this->assertEquals($options, $logged['options']);
    }
}
