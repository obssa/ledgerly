<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Ledger\JournalSources;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The kind of entry as a filter (JournalSources): the same keys on the journal list, the journal report, the general
 * ledger, the transaction list and the profit and loss; payments received, payments made and refunds told apart.
 */
final class JournalSourceFilterTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const YEAR = ['from' => '2026-07-01', 'to' => '2027-06-30'];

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

    /** The entries each list or report shows for a kind, by entry id. */
    private function entries(string $kind, array $h): array
    {
        $q = http_build_query([...self::YEAR, 'source' => $kind]);

        return [
            'journal list' => collect($this->getJson("/api/v1/journal-entries?{$q}", $h)->assertOk()->json('data'))->pluck('id')->unique()->values()->all(),
            'journal report' => collect($this->getJson("/api/v1/reports/journal?{$q}", $h)->assertOk()->json('lines'))->pluck('entry_id')->unique()->values()->all(),
            'general ledger' => collect($this->getJson("/api/v1/reports/general-ledger?{$q}", $h)->assertOk()->json('accounts'))
                ->flatMap(fn ($a) => array_column($a['lines'], 'entry_id'))->unique()->values()->all(),
            'transaction list' => collect($this->getJson("/api/v1/reports/transactions?report=transactions&{$q}", $h)->assertOk()->json('rows'))->map(fn ($r) => $r['entry_id'] ?? $r['id'])->unique()->values()->all(),
        ];
    }

    private function entryOf(string $paymentId): string
    {
        return (string) $this->owner()->table('payments')->where('id', $paymentId)->value('journal_entry_id');
    }

    public function test_payments_received_payments_made_and_refunds_are_told_apart_on_every_list(): void
    {
        $received = $this->entryOf($this->c['payment']);
        $made = $this->entryOf($this->c['payment_made']);
        $refund = $this->entryOf($this->c['refund']);

        foreach ([['payment_received', $received, [$made, $refund]], ['payment_made', $made, [$received, $refund]], ['refund', $refund, [$received, $made]]] as [$kind, $own, $others]) {
            foreach ($this->entries($kind, $this->h) as $where => $ids) {
                $this->assertContains($own, $ids, "{$kind} on the {$where}");
                $this->assertSame([], array_values(array_intersect($ids, $others)), "{$kind} on the {$where} lists no other kind of payment");
            }
        }
        // "Payment" alone is still every one of them.
        foreach ($this->entries('payment', $this->h) as $where => $ids) {
            $this->assertSame([], array_values(array_diff([$received, $made, $refund], $ids)), "all payments on the {$where}");
        }
        // A kind that has nothing to do with payments lists none of them.
        foreach ($this->entries('bill', $this->h) as $where => $ids) {
            $this->assertNotSame([], $ids, "bills on the {$where}");
            $this->assertSame([], array_values(array_intersect($ids, [$received, $made, $refund])), "bills on the {$where}");
        }
    }

    public function test_every_kind_in_the_list_is_taken_and_nothing_else(): void
    {
        $year = http_build_query(self::YEAR);
        foreach (JournalSources::filters() as $kind) {
            $this->getJson("/api/v1/journal-entries?source={$kind}", $this->h)->assertOk();
            $this->getJson("/api/v1/reports/general-ledger?{$year}&source={$kind}", $this->h)->assertOk();
        }
        foreach (['nothing', 'expense_claim', "bill' OR 1=1 --", 'BILL'] as $bad) {
            $q = http_build_query([...self::YEAR, 'source' => $bad]);
            foreach (['journal-entries', 'reports/journal', 'reports/general-ledger', 'reports/transactions?report=transactions', 'reports/profit-and-loss',
                'reports/profit-and-loss/columns?by=location'] as $path) {
                $this->getJson("/api/v1/{$path}" . (str_contains($path, '?') ? '&' : '?') . $q, $this->h)->assertStatus(422)->assertJsonValidationErrors('source');
            }
        }
        // What an entry is called comes from the same list.
        $bill = collect($this->getJson('/api/v1/journal-entries?source=bill', $this->h)->assertOk()->json('data'))->first();
        $this->assertSame('bill', $bill['source_label']);
    }

    public function test_the_profit_and_loss_of_one_kind_of_entry_is_the_ledger_of_that_kind(): void
    {
        $pl = fn (array $q) => $this->getJson('/api/v1/reports/profit-and-loss?' . http_build_query([...self::YEAR, ...$q]), $this->h)->assertOk()->json();
        // Debits less credits on the income and expense accounts, for the entries of one kind: the net profit, the other way round.
        $ledger = fn (string $kind) => (string) $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...self::YEAR, 'account_type' => 'income_and_expenses',
            'leave_out' => 'closing', 'source' => $kind]), $this->h)->assertOk()->json('totals.change');
        $opposite = fn (string $amount) => number_format(-1 * (float) $amount, 2, '.', '');

        $bills = $pl(['source' => 'bill']);
        $this->assertSame('0.00', $bills['totals']['income']['current'], 'a bill earns nothing');
        $this->assertNotSame('0.00', $bills['totals']['expenses']['current']);
        $this->assertSame($opposite($ledger('bill')), $bills['totals']['net_profit']['current']);

        $invoices = $pl(['source' => 'invoice']);
        $this->assertNotSame('0.00', $invoices['totals']['income']['current']);
        $this->assertSame('0.00', $invoices['totals']['expenses']['current']);
        $this->assertSame($opposite($ledger('invoice')), $invoices['totals']['net_profit']['current']);

        // Together with a location: both narrow.
        $here = $pl(['source' => 'bill', 'location_id' => $this->c['dimension']]);
        $this->assertSame($opposite((string) $this->getJson('/api/v1/reports/general-ledger?' . http_build_query([...self::YEAR, 'account_type' => 'income_and_expenses',
            'leave_out' => 'closing', 'source' => 'bill', 'location_id' => $this->c['dimension']]), $this->h)->assertOk()->json('totals.change')), $here['totals']['net_profit']['current']);

        // The kinds together are the whole statement: nothing is counted under two kinds or under none.
        $whole = (float) $pl([])['totals']['net_profit']['current'];
        $parts = 0.0;
        foreach (array_keys(JournalSources::ALL) as $kind) {
            $parts += (float) $pl(['source' => $kind])['totals']['net_profit']['current'];
        }
        $this->assertSame(number_format($whole, 2, '.', ''), number_format($parts, 2, '.', ''));

        // By column, and on the cash basis, the same key is taken.
        $columns = $this->getJson('/api/v1/reports/profit-and-loss/columns?' . http_build_query([...self::YEAR, 'by' => 'location', 'source' => 'bill']), $this->h)->assertOk()->json();
        $this->assertSame([], $columns['sections']['income'] ?? []);
        $this->assertNotSame([], $columns['sections']['expenses'] ?? []);
        $this->getJson('/api/v1/reports/profit-and-loss?' . http_build_query([...self::YEAR, 'basis' => 'cash', 'source' => 'expense']), $this->h)->assertOk();
    }

    public function test_another_company_sees_only_its_own_entries_of_a_kind(): void
    {
        $mine = $this->entryOf($this->c['payment']);
        $other = $this->companyWithRecords('other@example.test', 'Other Coffee');
        $h = ['X-Company-Id' => $other['company']];
        $theirs = $this->entryOf($other['payment']);

        foreach ($this->entries('payment_received', $h) as $where => $ids) {
            $this->assertContains($theirs, $ids, "its own payment on the {$where}");
            $this->assertNotContains($mine, $ids, "never the first company's payment on the {$where}");
        }
        // The first company's location on the other company's profit and loss is refused, with a kind or without.
        $this->getJson('/api/v1/reports/profit-and-loss?' . http_build_query([...self::YEAR, 'source' => 'bill', 'location_id' => $this->c['dimension']]), $h)
            ->assertStatus(422)->assertJsonValidationErrors('location_id');
    }
}
