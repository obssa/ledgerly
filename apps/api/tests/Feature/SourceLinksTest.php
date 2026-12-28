<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Ledger\EntryNumbers;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A number opens the transaction it came from: every ledger line, on every report and list, carries the same block
 * `source` {type, id, number} and its `entry_id`. A refund reads as a refund in both directions, a deposit as a deposit,
 * and nothing of another company is ever given or looked up.
 */
final class SourceLinksTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $a;

    /** @var array<string, string> */
    private array $b;

    private User $userA;

    private User $userB;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);

        $this->b = $this->companyWithRecords('b@example.test', 'Company B Trading');
        $this->userB = $this->lastUser;
        // Company B has three entries more than company A will: their numbers exist in B only.
        foreach (['2026-11-20', '2026-11-21', '2026-11-22'] as $date) {
            $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Only in B', 'lines' => [
                ['account_id' => $this->b['bank'], 'debit' => '7'], ['account_id' => $this->b['equity'], 'credit' => '7']]], ['X-Company-Id' => $this->b['company']])->assertCreated();
        }
        $this->a = $this->companyWithRecords('a@example.test', 'Abyssinia Coffee');
        $this->userA = $this->lastUser;
        $this->actingAs($this->userA, 'sanctum');
        $this->h = ['X-Company-Id' => $this->a['company']];
    }

    /** Every line has an entry and a source block of exactly type, id and number. */
    private function assertLinked(array $lines, string $what, bool $entryNeeded = true): void
    {
        $this->assertNotSame([], $lines, "{$what}: there are lines to check");
        foreach ($lines as $l) {
            $this->assertArrayHasKey('entry_id', $l, "{$what}: entry_id");
            $this->assertArrayHasKey('source', $l, "{$what}: source");
            if ($entryNeeded) {
                $this->assertNotNull($l['entry_id'], "{$what}: every line has its entry");
                $this->assertNotNull($l['source'], "{$what}: every line of an entry has a source");
            }
            if ($l['source'] !== null) {
                // Its three keys, in any order: a report read back from the database comes in the database's order.
                $this->assertEqualsCanonicalizing(['type', 'id', 'number'], array_keys($l['source']), "{$what}: the source block");
                $this->assertIsString($l['source']['type']);
            }
        }
    }

    /** The line a record made, by the record's id. */
    private function lineOf(array $lines, string $id): ?array
    {
        return collect($lines)->first(fn ($l) => ($l['source']['id'] ?? null) === $id);
    }

    public function test_every_ledger_line_shape_carries_its_source_and_entry(): void
    {
        $c = $this->a;
        $period = 'from=2026-11-01&to=2026-11-30';
        // A refund to the customer (money out) beside the fixture's refund from the supplier (money in), and a bank deposit.
        $overpaid = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $c['contact'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-10',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '200'], $this->h)->assertCreated()->json('id');
        $refundOut = $this->postJson('/api/v1/refunds/customer', ['contact_id' => $c['contact'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-12',
            'method' => 'bank_transfer', 'reference' => 'TT-RF-1', 'currency' => 'ETB', 'amount' => '150', 'payment_id' => $overpaid], $this->h)->assertCreated()->json('id');
        $refundIn = $c['refund'];
        $undeposited = $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'undeposited_funds'])->value('id');
        $held = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $c['contact'], 'account_id' => $undeposited, 'payment_date' => '2026-11-06',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '300'], $this->h)->assertCreated()->json('id');
        $deposit = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $c['bank'], 'payments' => [$held]], $this->h)->assertCreated()->json();

        // The journal report: every line of every entry.
        $journal = $this->getJson("/api/v1/reports/journal?{$period}", $this->h)->assertOk()->json('lines');
        $this->assertLinked($journal, 'journal report');
        foreach ([$refundOut, $refundIn] as $refund) {
            $line = $this->lineOf($journal, $refund);
            $this->assertNotNull($line, 'a refund is on the journal report');
            $this->assertSame(['refund', 'refund'], [$line['source']['type'], $line['type']], 'a refund reads as a refund, whichever way the money went');
        }
        $this->assertSame('deposit', $this->lineOf($journal, $deposit['id'])['source']['type']);
        $this->assertSame("DEP-{$deposit['number']}", $this->lineOf($journal, $deposit['id'])['source']['number']);
        $this->assertSame('payment_received', $this->lineOf($journal, $c['payment'])['source']['type']);
        $this->assertSame('payment_made', $this->lineOf($journal, $c['payment_made'])['source']['type']);
        $this->assertSame('invoice', $this->lineOf($journal, $c['invoice'])['source']['type']);
        $this->assertSame('bill', $this->lineOf($journal, $c['posted_bill'])['source']['type']);
        // A manual journal has no record of its own: its kind, no id; the screens open the entry.
        $manual = collect($journal)->firstWhere('entry_id', $c['entry']);
        $this->assertSame(['manual', null], [$manual['source']['type'], $manual['source']['id']]);

        // The general ledger of the bank.
        $ledger = $this->getJson("/api/v1/reports/general-ledger?{$period}&account_id={$c['bank']}", $this->h)->assertOk()->json('accounts.0.lines');
        $this->assertLinked($ledger, 'general ledger');
        $this->assertSame('refund', $this->lineOf($ledger, $refundOut)['source']['type']);
        $this->assertSame('refund', $this->lineOf($ledger, $refundIn)['type']);

        // The bank register: the entry and the record of every line.
        $register = $this->getJson("/api/v1/bank-accounts/{$c['bank']}/register?{$period}", $this->h)->assertOk()->json('lines');
        $this->assertLinked($register, 'bank register');
        $this->assertSame(['refund', 'refund'], [$this->lineOf($register, $refundIn)['source']['type'], $this->lineOf($register, $refundIn)['type']]);
        $this->assertSame('refund', $this->lineOf($register, $refundOut)['type']);
        $this->assertSame('deposit', $this->lineOf($register, $deposit['id'])['source']['type']);
        $this->assertSame($c['entry'], collect($register)->firstWhere('entry_id', $c['entry'])['entry_id']);

        // The reconciliation in progress.
        $work = $this->getJson("/api/v1/reconciliations/{$c['reconciliation']}", $this->h)->assertOk()->json('lines');
        $this->assertLinked($work, 'reconciliation');
        $this->assertSame('refund', $this->lineOf($work, $refundIn)['source']['type']);

        // The transaction list and the lists of documents and payments: the row's record, its entry, and its subject.
        $rows = fn (string $report) => $this->getJson("/api/v1/reports/transactions?report={$report}&{$period}", $this->h)->assertOk()->json('rows');
        $all = $rows('transactions');
        $this->assertLinked($all, 'transaction list');
        $this->assertSame(['refund', $refundOut], [$this->lineOf($all, $refundOut)['type'], $this->lineOf($all, $refundOut)['subject_id']]);
        $this->assertSame('deposit', $this->lineOf($all, $deposit['id'])['source']['type']);
        $invoices = $rows('invoices');
        // A draft on the list has no entry yet: it still opens its own page.
        $this->assertLinked($invoices, 'invoice list', false);
        $invoice = collect($invoices)->firstWhere('id', $c['invoice']);
        $this->assertSame(['invoice', $c['invoice']], [$invoice['source']['type'], $invoice['source']['id']]);
        $this->assertSame($this->owner()->table('documents')->where('id', $c['invoice'])->value('journal_entry_id'), $invoice['entry_id']);
        // Money in lists the supplier's refund with the payments received, as a refund; money out the customer's.
        $in = collect($rows('payments_received'));
        $this->assertSame(['refund', 'refund'], [$in->firstWhere('id', $refundIn)['type'], $in->firstWhere('id', $refundIn)['source']['type']]);
        $this->assertSame(['payment_received', $c['payment']], [$in->firstWhere('id', $c['payment'])['source']['type'], $in->firstWhere('id', $c['payment'])['source']['id']]);
        $this->assertSame('refund', collect($rows('payments_made'))->firstWhere('id', $refundOut)['source']['type']);

        // Statements: one customer's, one supplier's, and the statements list.
        $customer = $this->getJson("/api/v1/customers/{$c['contact']}/statement?{$period}", $this->h)->assertOk()->json('lines');
        $this->assertLinked($customer, 'customer statement');
        $this->assertSame(['refund', 'refund'], [$this->lineOf($customer, $refundOut)['source']['type'], $this->lineOf($customer, $refundOut)['type']]);
        $this->assertSame('invoice', $this->lineOf($customer, $c['invoice'])['source']['type']);
        $supplier = $this->getJson("/api/v1/suppliers/{$c['supplier']}/statement?{$period}", $this->h)->assertOk()->json('lines');
        $this->assertLinked($supplier, 'supplier statement');
        $this->assertSame('refund', $this->lineOf($supplier, $refundIn)['source']['type']);
        $list = $this->getJson("/api/v1/customer-statements?contact_id={$c['contact']}&type=transaction&{$period}", $this->h)->assertOk()->json('statements.0.lines');
        $this->assertLinked($list, 'statements list');
        $this->assertSame('refund', $this->lineOf($list, $refundOut)['source']['type']);

        // Ageing detail: each open document is its own source.
        $open = $this->getJson('/api/v1/reports/ar-ageing?as_of=2026-11-30', $this->h)->assertOk()->json('documents');
        $this->assertLinked($open, 'ageing detail', false);
        $this->assertSame(['invoice', $c['invoice']], [$this->lineOf($open, $c['invoice'])['source']['type'], $this->lineOf($open, $c['invoice'])['id']]);

        // The bin card: a move a document made names it; a count or an adjustment names none.
        $moves = $this->getJson("/api/v1/reports/bin-card?item_id={$c['stock_item']}&warehouse_id={$c['store']}&{$period}", $this->h)->assertOk()->json('moves');
        $this->assertLinked($moves, 'bin card', false);

        // What a statement line was matched to.
        $this->postJson("/api/v1/statement-lines/{$c['statement_fuel']}/match", ['journal_line_id' => $c['bank_line']], $this->h)->assertOk();
        $matched = collect($this->getJson("/api/v1/bank-accounts/{$c['bank']}/statement-lines?status=all", $this->h)->assertOk()->json('data'))->firstWhere('id', $c['statement_fuel']);
        $this->assertSame($matched['entry']['id'], $matched['entry']['entry_id']);
        $this->assertSame(['type', 'id', 'number'], array_keys($matched['entry']['source']));

        // The journal list and an entry say the same.
        $this->getJson("/api/v1/journal-entries/{$c['entry']}", $this->h)->assertOk()->assertJsonPath('source.type', 'manual')->assertJsonPath('source.id', null);
    }

    public function test_one_lookup_names_the_record_behind_each_kind_of_entry(): void
    {
        $c = $this->a;
        $entries = $this->owner()->table('journal_entries')->where('company_id', $c['company'])->get(['id', 'source_type', 'source_id']);
        $sources = DatabaseTenantContext::run($this->userA->getKey(), $c['company'],
            fn () => EntryNumbers::for($c['company'], $entries->pluck('id')));
        $this->assertCount($entries->count(), $sources, 'every entry of the company has a source');
        foreach ($entries as $e) {
            $source = $sources[$e->id]['source'];
            $this->assertSame(['type', 'id', 'number'], array_keys($source));
            if (in_array($e->source_type, ['manual', 'reversal'], true)) {
                $this->assertSame([$e->source_type, null], [$source['type'], $source['id']], 'a kind without a record of its own has no id');
            }
        }
        $refund = $this->owner()->table('payments')->where('id', $c['refund'])->value('journal_entry_id');
        $this->assertSame(['type' => 'refund', 'id' => $c['refund']], array_intersect_key($sources[$refund]['source'], ['type' => 1, 'id' => 1]));

        // Another company's entries are not found at all, whatever ids are asked for.
        $foreign = $this->owner()->table('journal_entries')->where('company_id', $this->b['company'])->pluck('id');
        $this->assertSame([], DatabaseTenantContext::run($this->userA->getKey(), $c['company'],
            fn () => EntryNumbers::for($c['company'], $foreign)));
    }

    public function test_a_completed_reconciliation_keeps_its_links_and_an_earlier_report_finds_them_within_the_company(): void
    {
        $c = $this->a;
        $r = $c['reconciliation'];
        $balance = $this->getJson("/api/v1/bank-accounts/{$c['bank']}/register?from=2026-01-01&to=2026-11-08", $this->h)->assertOk()->json('closing');
        $lines = collect($this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('lines'));
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00');
        $done = $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed')->json('cleared');

        // Saved with the report: each cleared line's entry and source, as the workspace showed them.
        $this->assertLinked($done, 'completed reconciliation');
        $saved = json_decode((string) $this->owner()->table('reconciliations')->where('id', $r)->value('report'), true);
        $this->assertSame($lines->pluck('entry_id')->all(), array_column($saved['cleared'], 'entry_id'));
        $this->assertEquals($lines->pluck('source')->all(), array_column($saved['cleared'], 'source'));

        // A report saved before lines carried links: only the entry number. One line is given a number that exists in
        // company B alone. (A completed report never changes: the owner role pauses that rule for this one rewrite.)
        $onlyInB = (int) $this->owner()->table('journal_entries')->where('company_id', $this->b['company'])->max('number');
        $this->assertGreaterThan((int) $this->owner()->table('journal_entries')->where('company_id', $c['company'])->max('number'), $onlyInB);
        $old = $saved;
        $old['cleared'] = array_map(fn (array $l) => array_diff_key($l, ['entry_id' => 1, 'source' => 1]), $saved['cleared']);
        $old['cleared'][0]['entry'] = $onlyInB;
        $this->owner()->transaction(function () use ($r, $old) {
            $this->owner()->unprepared('ALTER TABLE reconciliations DISABLE TRIGGER reconciliations_valid');
            $this->owner()->table('reconciliations')->where('id', $r)->update(['report' => json_encode($old)]);
            $this->owner()->unprepared('ALTER TABLE reconciliations ENABLE TRIGGER reconciliations_valid');
        });

        $read = $this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('cleared');
        $this->assertCount(count($done), $read);
        $this->assertSame([null, null], [$read[0]['entry_id'], $read[0]['source']], 'a number of another company finds nothing');
        foreach (array_slice($read, 1, null, true) as $i => $line) {
            $this->assertEquals([$done[$i]['entry_id'], $done[$i]['source']], [$line['entry_id'], $line['source']], 'found again by the entry number');
        }
        $mine = $this->owner()->table('journal_entries')->where('company_id', $c['company'])->pluck('id')->all();
        $this->assertSame([], array_diff(array_filter(array_column($read, 'entry_id')), $mine), 'every entry found is this company\'s');
    }

    public function test_the_register_and_reconciliation_lines_never_show_or_resolve_another_companys_ids(): void
    {
        $a = $this->a;
        $b = $this->b;
        $hb = ['X-Company-Id' => $b['company']];
        $period = 'from=2026-01-01&to=2026-12-31';
        // The ids a page of lines names: its entries and journal lines, and the records its sources point at.
        $idsOf = function (array $lines, bool $records = true): array {
            $ids = [];
            foreach ($lines as $l) {
                array_push($ids, $l['entry_id'] ?? null, $l['journal_line_id'] ?? null, $records ? ($l['source']['id'] ?? null) : null);
            }

            return array_values(array_unique(array_filter($ids)));
        };
        $owned = fn (string $company) => [
            ...$this->owner()->table('journal_entries')->where('company_id', $company)->pluck('id')->all(),
            ...$this->owner()->table('journal_lines')->where('company_id', $company)->pluck('id')->all(),
            ...$this->owner()->table('documents')->where('company_id', $company)->pluck('id')->all(),
            ...$this->owner()->table('payments')->where('company_id', $company)->pluck('id')->all(),
        ];

        // Company A, as its owner: its own register and reconciliation; everything named is A's.
        $register = $this->getJson("/api/v1/bank-accounts/{$a['bank']}/register?{$period}", $this->h)->assertOk()->json('lines');
        $work = $this->getJson("/api/v1/reconciliations/{$a['reconciliation']}", $this->h)->assertOk()->json('lines');
        $named = [...$idsOf($register), ...$idsOf($work)];
        $this->assertNotSame([], $named);
        $this->assertSame([], array_diff([...$idsOf($register, false), ...$idsOf($work, false)], $owned($a['company'])), 'every entry and line is company A\'s');
        $this->assertContains($a['refund'], $named, 'a record is named: the refund');
        $this->assertSame([], array_intersect($named, $owned($b['company'])), 'none of company B\'s');

        // Company B's bank and reconciliation are not found from company A, nor A's from B.
        $this->getJson("/api/v1/bank-accounts/{$b['bank']}/register?{$period}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/reconciliations/{$b['reconciliation']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/bank-accounts/{$b['bank']}/register?{$period}", $hb)->assertForbidden();   // A's owner is no member of B

        $this->actingAs($this->userB, 'sanctum');
        $this->getJson("/api/v1/bank-accounts/{$a['bank']}/register?{$period}", $hb)->assertNotFound();
        $this->getJson("/api/v1/reconciliations/{$a['reconciliation']}", $hb)->assertNotFound();
        $registerB = $this->getJson("/api/v1/bank-accounts/{$b['bank']}/register?{$period}", $hb)->assertOk()->json('lines');
        $workB = $this->getJson("/api/v1/reconciliations/{$b['reconciliation']}", $hb)->assertOk()->json('lines');
        $namedB = [...$idsOf($registerB), ...$idsOf($workB)];
        $this->assertSame([], array_diff([...$idsOf($registerB, false), ...$idsOf($workB, false)], $owned($b['company'])), 'every entry and line is company B\'s');
        $this->assertContains($b['refund'], $namedB);
        $this->assertSame([], array_intersect($namedB, $owned($a['company'])), 'company B never sees company A\'s ids');
    }
}
