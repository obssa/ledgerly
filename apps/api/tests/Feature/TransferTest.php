<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A transfer between accounts is a record of its own (148): numbered TRF-1, TRF-2 …, listed, opened on its own page.
 * It is edited in place (142): it keeps its number and its entry number and shows the new figures in both accounts'
 * registers and the ledger, once; the version before stays in its history, with a record of the edit. A void reverses
 * its entry where everyone sees it. What the bank's statement agrees with (a matched line, a completed reconciliation)
 * and closed books stop both, as they stop any other; a stale edit, a voided transfer and an earlier version are refused.
 */
final class TransferTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> 300.00 from the bank to the cash on hand on 12 Nov, with a 5.00 fee */
    private function body(array $over = []): array
    {
        return ['date' => '2026-11-12', 'from_account_id' => $this->c['bank'], 'to_account_id' => $this->account('1000'),
            'amount' => '300', 'fee' => '5', 'memo' => 'Float for the till', ...$over];
    }

    public function test_a_transfer_is_a_numbered_record_that_is_listed_and_opened(): void
    {
        $cash = $this->account('1000');
        $made = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()
            ->assertJsonPath('number', 'TRF-1')->assertJsonPath('version', 1)->assertJsonPath('lock_version', 1)->assertJsonPath('status', 'posted')
            ->assertJsonPath('date', '2026-11-12')->assertJsonPath('amount', '300.00')->assertJsonPath('amount_received', '300.00')->assertJsonPath('fee', '5.00')
            ->assertJsonPath('from_account.id', $this->c['bank'])->assertJsonPath('to_account.id', $cash)->assertJsonPath('memo', 'Float for the till')
            ->assertJsonPath('out_entry', null)->assertJsonPath('can.correct', true)->assertJsonPath('can.void', true)->assertJsonPath('correct_blocked', null)->json();
        $entry = $this->owner()->table('journal_entries')->where('id', $made['journal_entry']['id'])->sole();
        $this->assertSame(['transfer', $made['id'], 'posted'], [$entry->source_type, (string) $entry->source_id, $entry->status]);
        $this->assertSame((int) $entry->number, $made['journal_entry']['number']);
        $record = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'money_transferred', 'subject_id' => $this->c['bank']])->sole();
        $this->assertSame(['TRF-1', $made['id']], [json_decode((string) $record->after, true)['transfer'], json_decode((string) $record->after, true)['transfer_id']]);

        // The next one takes the next number; with no memo it shows none.
        $second = $this->postJson('/api/v1/banking/transfers', $this->body(['amount' => '40', 'fee' => null, 'memo' => null, 'date' => '2026-11-13']), $this->h)->assertCreated()
            ->assertJsonPath('number', 'TRF-2')->assertJsonPath('memo', null)->json();

        // Listed, newest first; by account (either side), by date, by number, by memo.
        $list = fn (string $query = '') => collect($this->getJson('/api/v1/banking/transfers' . $query, $this->h)->assertOk()->json('data'));
        $this->assertSame(['TRF-2', 'TRF-1'], $list()->pluck('number')->all());
        $this->assertSame(['300.00', 'Float for the till', $this->c['bank'], $cash], [$list()[1]['amount'], $list()[1]['memo'], $list()[1]['from_account']['id'], $list()[1]['to_account']['id']]);
        $this->assertCount(2, $list("?account_id={$cash}"));
        $this->assertCount(0, $list("?account_id={$this->c['petty_cash']}"));
        $this->assertSame(['TRF-1'], $list('?from=2026-11-12&to=2026-11-12')->pluck('number')->all());
        $this->assertSame(['TRF-2'], $list('?search=TRF-2')->pluck('number')->all());
        $this->assertSame(['TRF-1'], $list('?search=till')->pluck('number')->all());
        $this->getJson('/api/v1/banking/transfers?account_id=not-an-id', $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_id');

        // Opened by its id; its entry names it, so every list that shows the entry opens the transfer.
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('number', 'TRF-1')->assertJsonPath('journal_entry.id', $made['journal_entry']['id'])
            ->assertJsonCount(1, 'versions')->assertJsonCount(1, 'entries');
        $this->getJson('/api/v1/banking/transfers/' . Str::uuid(), $this->h)->assertNotFound();
        $this->getJson('/api/v1/banking/transfers/not-an-id', $this->h)->assertNotFound();
        $this->getJson("/api/v1/journal-entries/{$made['journal_entry']['id']}", $this->h)->assertOk()
            ->assertJsonPath('display_number', 'TRF-1')->assertJsonPath('source.type', 'transfer')->assertJsonPath('source.id', $made['id'])->assertJsonPath('source.number', 'TRF-1');
        $this->getJson("/api/v1/banking/transfers/{$second['id']}/history", $this->h)->assertOk()->assertJsonCount(0, 'versions')
            ->assertJsonPath('created.by_id', $this->c['user']);
    }

    public function test_a_posted_transfer_is_edited_in_place_and_shown_once_everywhere(): void
    {
        $cash = $this->account('1000');
        $petty = $this->c['petty_cash'];
        $fees = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'bank_charges'])->value('id');
        [$bankBefore, $cashBefore, $pettyBefore, $feesBefore] = [$this->net($this->c['bank']), $this->net($cash), $this->net($petty), $this->net($fees)];

        $first = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()->json();
        $old = (string) $first['journal_entry']['id'];
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');

        // Everything but the number: the date, where it went, the amount, the fee, the memo.
        $edited = $this->putJson("/api/v1/banking/transfers/{$first['id']}", $this->body(['date' => '2026-11-13', 'to_account_id' => $petty, 'amount' => '350', 'fee' => '7.50',
            'memo' => 'Float for the petty cash box', 'reason' => 'It went to the petty cash box, 350', 'lock_version' => 1]), $this->h)->assertOk()
            ->assertJsonPath('number', 'TRF-1')->assertJsonPath('version', 2)->assertJsonPath('lock_version', 2)->assertJsonPath('status', 'posted')
            ->assertJsonPath('date', '2026-11-13')->assertJsonPath('amount', '350.00')->assertJsonPath('fee', '7.50')->assertJsonPath('to_account.id', $petty)
            ->assertJsonPath('journal_entry.number', $first['journal_entry']['number'])->assertJsonPath('edit_reason', 'It went to the petty cash box, 350')
            ->assertJsonPath('can.correct', true)->assertJsonCount(2, 'versions')->json();
        $this->assertNotSame($first['id'], $edited['id']);
        $new = (string) $edited['journal_entry']['id'];
        $t = $this->trio($old, $new);
        $this->assertSame([$first['id'], $edited['id']], [$t->oldSource, $t->newSource], 'each entry names its own version of the transfer');

        // The entry that stands: into the petty cash box, out of the bank with its fee, on the new date.
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $new)->get();
        $this->assertSame('350.00', $lines->where('account_id', $petty)->sole()->debit);
        $this->assertSame('357.50', number_format((float) $lines->where('account_id', $this->c['bank'])->sum('credit'), 2, '.', ''));
        $this->assertSame('2026-11-13', substr((string) $this->owner()->table('journal_entries')->where('id', $new)->value('entry_date'), 0, 10));

        // The version before is kept as it was, replaced; one standing transfer under the number.
        $rows = $this->owner()->table('transfers')->where(['company_id' => $this->c['company'], 'number' => 1])->orderBy('version')->get();
        $this->assertSame(['replaced', 'posted'], $rows->pluck('status')->all());
        $this->assertSame(['300.00', '350.00'], $rows->pluck('amount')->map(fn ($a) => (string) $a)->all());
        $this->assertSame([$first['id'], $old, $new], [(string) $rows[1]->replaces_id, (string) $rows[0]->journal_entry_id, (string) $rows[1]->journal_entry_id]);

        // One record of the edit, naming the three entries, with what it was before; nothing is "posted" a second time.
        $since = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->get(['action', 'subject_type', 'subject_id', 'before', 'after', 'reason']);
        $this->assertSame(1, $since->where('action', 'transfer_edited')->count());
        $this->assertSame(0, $since->where('action', 'posted')->count());
        $this->assertSame(0, $since->where('action', 'money_transferred')->count());
        $record = $since->firstWhere('action', 'transfer_edited');
        $this->assertSame(['transfer', $edited['id'], 'It went to the petty cash box, 350'], [$record->subject_type, (string) $record->subject_id, $record->reason]);
        [$before, $after] = [json_decode((string) $record->before, true), json_decode((string) $record->after, true)];
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);
        $this->assertSame(1, $after['version_saved']);
        $this->assertSame(['300.00', '350.00', '2026-11-12', '2026-11-13', 'TRF-1', 'TRF-1'], [$before['amount'], $after['amount'], $before['date'], $after['date'], $before['number'], $after['number']]);

        // Its history: made, then edited; the version before as it stood. An earlier version is opened and changes nothing.
        $history = $this->getJson("/api/v1/banking/transfers/{$edited['id']}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.version', 1)->assertJsonPath('versions.0.reason', 'It went to the petty cash box, 350')
            ->assertJsonPath('versions.0.snapshot.amount', '300.00')->assertJsonPath('versions.0.snapshot.memo', 'Float for the till')
            ->assertJsonPath('modified.action', 'transfer_edited')->assertJsonPath('created.by_id', $this->c['user']);
        $this->assertSame(['transfer_edited', 'money_transferred'], collect($history->json('audit'))->pluck('action')->all());
        $this->getJson("/api/v1/banking/transfers/{$first['id']}", $this->h)->assertOk()->assertJsonPath('status', 'replaced')->assertJsonPath('amount', '300.00')
            ->assertJsonPath('can.correct', false)->assertJsonPath('can.void', false)->assertJsonPath('replaced_by.id', $edited['id'])->assertJsonPath('standing.id', $edited['id']);

        // One row in the transfers list, the journal list, the transaction list, the general ledger and both registers.
        $listed = collect($this->getJson('/api/v1/banking/transfers', $this->h)->assertOk()->json('data'));
        $this->assertSame([[$edited['id'], 'TRF-1', '350.00']], $listed->map(fn ($r) => [$r['id'], $r['number'], $r['amount']])->all());
        $journals = collect($this->getJson('/api/v1/journal-entries?from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('data'))->where('number', $t->number);
        $this->assertSame([$t->new], $journals->pluck('id')->values()->all());
        $this->assertSame('TRF-1', $journals->first()['display_number']);
        $shown = collect($this->getJson('/api/v1/reports/transactions?report=transactions&from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('rows'))->pluck('id');
        $this->assertTrue($shown->contains($t->new));
        $this->assertFalse($shown->contains($t->old) || $shown->contains($t->mirror));
        $ledger = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-12&to=2026-11-13&account_id={$petty}", $this->h)->assertOk()->json('accounts.0.lines'));
        $this->assertSame([$t->new], $ledger->where('entry', $t->number)->pluck('entry_id')->values()->all());
        $this->assertCount(1, $this->register($petty)->where('entry', $t->number), 'one line in the account it reached');
        $this->assertCount(0, $this->register($cash)->where('entry', $t->number), 'the account it was first sent to shows nothing');
        $this->assertGreaterThanOrEqual(1, $this->register($this->c['bank'])->where('entry', $t->number)->count());
        $this->assertSame('-357.50', bcsub($this->net($this->c['bank']), $bankBefore, 2), 'out of the bank once: the amount and the fee');

        // The books hold the corrected amounts once.
        $this->assertSame([$cashBefore, bcadd($pettyBefore, '350.00', 2), bcadd($feesBefore, '7.50', 2)], [$this->net($cash), $this->net($petty), $this->net($fees)]);

        // Edited again: the next version, still under the one number and the one entry number.
        $again = $this->putJson("/api/v1/banking/transfers/{$edited['id']}", $this->body(['date' => '2026-11-13', 'to_account_id' => $petty, 'amount' => '320', 'fee' => null,
            'reason' => 'No fee after all, and 320', 'lock_version' => 2]), $this->h)->assertOk()->assertJsonPath('number', 'TRF-1')->assertJsonPath('version', 3)->json();
        $this->assertSame($t->number, $this->trio($new, (string) $again['journal_entry']['id'])->number);
        $this->getJson("/api/v1/banking/transfers/{$again['id']}/history", $this->h)->assertOk()->assertJsonCount(2, 'versions')
            ->assertJsonPath('versions.0.version', 2)->assertJsonPath('versions.0.snapshot.amount', '350.00');
        $this->assertSame([bcsub($bankBefore, '320.00', 2), bcadd($pettyBefore, '320.00', 2), $feesBefore], [$this->net($this->c['bank']), $this->net($petty), $this->net($fees)]);

        // Voided afterwards: a reversal everyone sees, of the entry that stands; the money is back where it was.
        $void = $this->postJson("/api/v1/banking/transfers/{$again['id']}/void", ['reason' => 'It never left the bank'], $this->h)->assertOk()
            ->assertJsonPath('status', 'voided')->assertJsonPath('number', 'TRF-1')->assertJsonPath('voided.reason', 'It never left the bank')
            ->assertJsonPath('can.correct', false)->assertJsonPath('can.void', false)->assertJsonCount(1, 'reversal_entries')->json();
        $this->assertSame('reversed', $this->owner()->table('journal_entries')->where('id', $again['journal_entry']['id'])->value('status'));
        $reversal = $this->owner()->table('journal_entries')->where('id', $void['reversal_entries'][0]['id'])->sole();
        $this->assertSame(['reversal', (string) $again['journal_entry']['id'], 'posted', '2026-11-13'], [$reversal->source_type, (string) $reversal->source_id, $reversal->status, substr((string) $reversal->entry_date, 0, 10)]);
        $this->assertSame([$bankBefore, $cashBefore, $pettyBefore], [$this->net($this->c['bank']), $this->net($cash), $this->net($petty)]);
        $voided = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'transfer_voided', 'subject_id' => $again['id']])->sole();
        $this->assertSame('It never left the bank', $voided->reason);
        $this->assertSame(['voided'], collect($this->getJson('/api/v1/banking/transfers?status=voided', $this->h)->assertOk()->json('data'))->pluck('status')->all());

        // A voided transfer is neither edited nor voided again.
        $this->assertStringContainsString('is voided', (string) $this->putJson("/api/v1/banking/transfers/{$again['id']}", $this->body(['reason' => 'Once more', 'lock_version' => 3]), $this->h)
            ->assertUnprocessable()->json('message'));
        $this->postJson("/api/v1/banking/transfers/{$again['id']}/void", ['reason' => 'Once more'], $this->h)->assertUnprocessable();
    }

    public function test_what_an_edit_and_a_void_refuse(): void
    {
        $made = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()->json();
        $put = fn (array $over, ?string $id = null) => $this->putJson('/api/v1/banking/transfers/' . ($id ?? $made['id']), $this->body(['reason' => 'A correction', 'lock_version' => 1, ...$over]), $this->h);

        // A reason, the version read, two different accounts, an amount, a day that has come, an account of this company's money.
        $put(['reason' => null])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $put(['reason' => 'no'])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $put(['lock_version' => null])->assertUnprocessable()->assertJsonValidationErrors('lock_version');
        $put(['to_account_id' => $this->c['bank']])->assertUnprocessable()->assertJsonValidationErrors('from_account_id');
        $put(['amount' => '0'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        $put(['date' => '2099-01-01'])->assertUnprocessable()->assertJsonValidationErrors('date');
        $put(['to_account_id' => $this->c['rent']])->assertUnprocessable()->assertJsonValidationErrors('to_account_id');
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');

        // Between two foreign currencies a transfer has two entries, any other has one: an edit keeps what it has.
        $this->putJson('/api/v1/currencies', ['currency' => 'EUR', 'enabled' => true], $this->h)->assertOk();
        foreach (['USD' => '154.50', 'EUR' => '170.00'] as $currency => $rate) {
            $this->postJson('/api/v1/exchange-rates', ['currency' => $currency, 'rate_date' => '2026-11-12', 'rate' => $rate], $this->h)->assertCreated();
        }
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE USD account', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $eur = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE EUR account', 'kind' => 'bank', 'currency' => 'EUR'], $this->h)->assertCreated()->json('id');
        $bought = $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-12', 'from_account_id' => $this->c['bank'], 'to_account_id' => $usd,
            'amount' => '154500', 'amount_received' => '1000'], $this->h)->assertCreated()->assertJsonPath('fx_rate', '154.5')->assertJsonPath('received_currency', 'USD')->json();
        $pair = $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-12', 'from_account_id' => $usd, 'to_account_id' => $eur,
            'amount' => '500', 'amount_received' => '450', 'fee' => '5'], $this->h)->assertCreated()->assertJsonCount(2, 'entries')->json();
        $this->assertSame($pair['out_entry']['number'] + 1, $pair['journal_entry']['number']);
        $message = (string) $put(['from_account_id' => $usd, 'to_account_id' => $eur, 'amount' => '10', 'amount_received' => '9', 'fee' => null])->assertUnprocessable()
            ->assertJsonPath('type', 'LedgerException')->json('message');
        $this->assertStringContainsString('would need two', $message);
        $message = (string) $put(['from_account_id' => $usd, 'to_account_id' => $this->c['bank'], 'amount' => '10', 'amount_received' => '1545', 'fee' => null], $pair['id'])
            ->assertUnprocessable()->json('message');
        $this->assertStringContainsString('two entries', $message);

        // A transfer in a foreign currency is edited: the dollars bought were 1,100, at the rate given.
        $more = $put(['from_account_id' => $this->c['bank'], 'to_account_id' => $usd, 'amount' => '170500', 'amount_received' => '1100', 'fx_rate' => '155', 'fee' => null, 'memo' => null], $bought['id'])
            ->assertOk()->assertJsonPath('number', $bought['number'])->assertJsonPath('amount_received', '1100.00')->assertJsonPath('fx_rate', '155')->json();
        $this->trio((string) $bought['journal_entry']['id'], (string) $more['journal_entry']['id']);
        $this->getJson("/api/v1/bank-accounts/{$usd}", $this->h)->assertOk()->assertJsonPath('balance', '595.00');   // 1,100 - 500 - 5

        // Between two foreign currencies: both entries are replaced, each under its own number, and two records say so.
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');
        $repaired = $put(['from_account_id' => $usd, 'to_account_id' => $eur, 'amount' => '400', 'amount_received' => '360', 'fee' => '4'], $pair['id'])->assertOk()
            ->assertJsonPath('number', $pair['number'])->assertJsonPath('version', 2)->assertJsonPath('out_entry.number', $pair['out_entry']['number'])
            ->assertJsonPath('journal_entry.number', $pair['journal_entry']['number'])->json();
        $out = $this->trio((string) $pair['out_entry']['id'], (string) $repaired['out_entry']['id']);
        $in = $this->trio((string) $pair['journal_entry']['id'], (string) $repaired['journal_entry']['id']);
        $records = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->where('action', 'transfer_edited')->orderBy('id')->get();
        $this->assertSame([[$out->old, $out->new, 'out'], [$in->old, $in->new, 'in']], $records->map(fn ($r) => json_decode((string) $r->after, true))
            ->map(fn ($a) => [$a['replaced_entry_id'], $a['entry_id'], $a['leg']])->all());
        $transit = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'currency_transit'])->value('id');
        $this->assertSame('0.00', $this->net($transit), 'money between currencies is left at nothing');
        $this->getJson("/api/v1/bank-accounts/{$usd}", $this->h)->assertOk()->assertJsonPath('balance', '696.00');   // 1,100 - 400 - 4
        $this->getJson("/api/v1/bank-accounts/{$eur}", $this->h)->assertOk()->assertJsonPath('balance', '360.00');
        $this->getJson("/api/v1/banking/transfers/{$repaired['id']}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')->assertJsonPath('versions.0.snapshot.amount', '500.00');
        // Voided: both entries are reversed.
        $this->postJson("/api/v1/banking/transfers/{$repaired['id']}/void", ['reason' => 'The bank sent it back'], $this->h)->assertOk()->assertJsonCount(2, 'reversal_entries');
        $this->assertSame('0.00', $this->net($transit));
        $this->getJson("/api/v1/bank-accounts/{$eur}", $this->h)->assertOk()->assertJsonPath('balance', '0.00');

        // Someone else saved first: the version read is no longer the one that stands.
        $current = $put(['amount' => '310'])->assertOk()->json();
        $put(['amount' => '320'])->assertStatus(409)->assertJsonPath('type', 'StaleDocument');
        $put(['amount' => '320', 'lock_version' => 1], $current['id'])->assertStatus(409);
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", ['reason' => 'An old page'], $this->h)->assertStatus(409);
        $this->assertSame('310.00', (string) $this->owner()->table('transfers')->where(['company_id' => $this->c['company'], 'number' => 1, 'status' => 'posted'])->value('amount'));
        $this->assertSame(2, $this->owner()->table('transfers')->where(['company_id' => $this->c['company'], 'number' => 1])->count());
    }

    public function test_a_transfer_the_bank_statement_agrees_with_is_changed_once_the_warning_is_confirmed(): void
    {
        $cash = $this->account('1000');
        // 40.00 from the bank to the cash on hand on 7 Nov, and the bank's statement line for it.
        $made = $this->postJson('/api/v1/banking/transfers', $this->body(['date' => '2026-11-07', 'amount' => '40', 'fee' => null]), $this->h)->assertCreated()->json();
        $entry = (string) $made['journal_entry']['id'];
        $line = (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $this->c['bank']])->value('id');
        $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/statements", ['csv' => "Date,Description,Reference,Debit,Credit,Balance\n07/11/2026,Cash withdrawal,,40.00,,\n"], $this->h)->assertCreated();
        $statementLine = (string) $this->owner()->table('bank_transactions')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['bank'], 'amount' => '-40.00'])->value('id');
        $change = $this->body(['date' => '2026-11-07', 'amount' => '45', 'fee' => null, 'reason' => 'It was 45', 'lock_version' => 1]);

        // Matched to a statement line (150): not a refusal. The page says it; the edit and the void ask first.
        $this->postJson("/api/v1/statement-lines/{$statementLine}/match", ['journal_line_id' => $line], $this->h)->assertOk();
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('can.void', true)
            ->assertJsonPath('correct_blocked', null)->assertJsonPath('edit_warnings.0.kind', 'matched')->assertJsonPath('edit_warnings.0.account_code', (string) $this->owner()->table('accounts')->where('id', $this->c['bank'])->value('code'));
        $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'matched');
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", ['reason' => 'Not needed'], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation');

        // In a completed reconciliation too: both are asked about, together.
        $r = $this->c['reconciliation'];
        $lines = collect($this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('lines'));
        $balance = (string) $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-01-01&to=2026-11-08", $this->h)->assertOk()->json('closing');
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed');
        $kinds = collect($this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->json('edit_warnings'))->pluck('kind')->unique()->sort()->values()->all();
        $this->assertSame(['matched', 'reconciled'], $kinds);
        $this->putJson("/api/v1/banking/transfers/{$made['id']}", [...$change, 'acknowledge' => ['matched']], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation');

        // Not confirmed, each time it is as it was: the same entry, the same amount, no other version, nothing on record.
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $entry)->value('status'));
        $kept = $this->owner()->table('transfers')->where('id', $made['id'])->sole();
        $this->assertSame(['posted', '40.00', $entry], [$kept->status, (string) $kept->amount, (string) $kept->journal_entry_id]);
        $this->assertSame(1, $this->owner()->table('transfers')->where(['company_id' => $this->c['company'], 'number' => 1])->count());
        $this->assertSame(0, $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count());

        // A transfer between other accounts moved onto the reconciled account inside its reconciled days is asked about
        // too, and saved once confirmed; a new one is not made there.
        $till = $this->postJson('/api/v1/bank-accounts', ['name' => 'Shop till', 'kind' => 'cash'], $this->h)->assertCreated()->json('id');
        $other = $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-06', 'from_account_id' => $cash, 'to_account_id' => $till, 'amount' => '10'], $this->h)->assertCreated()->json();
        $moved = ['date' => '2026-11-06', 'from_account_id' => $this->c['bank'], 'to_account_id' => $till, 'amount' => '10', 'reason' => 'It came from the bank', 'lock_version' => 1];
        $this->putJson("/api/v1/banking/transfers/{$other['id']}", $moved, $this->h)->assertStatus(409)->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertStringContainsString('is reconciled through', (string) $this->postJson('/api/v1/banking/transfers', $this->body(['date' => '2026-11-06']), $this->h)->assertUnprocessable()->json('message'));
        $this->putJson("/api/v1/banking/transfers/{$other['id']}", [...$moved, 'acknowledge' => ['reconciled']], $this->h)
            ->assertOk()->assertJsonPath('from_account.id', $this->c['bank'])->assertJsonPath('number', $other['number']);

        // Confirmed, with the bank's side as it was (only the memo changes): the tick and the match move to the line
        // written in its place, so the reconciliation still balances and the statement line stays explained.
        $kept = $this->putJson("/api/v1/banking/transfers/{$made['id']}", [...$this->body(['date' => '2026-11-07', 'amount' => '40', 'fee' => null, 'memo' => 'Float for the shop till',
            'reason' => 'The memo', 'lock_version' => 1]), 'acknowledge' => ['reconciled', 'matched']], $this->h)->assertOk()->assertJsonPath('amount', '40.00')->json();
        $carried = (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $kept['journal_entry']['id'], 'account_id' => $this->c['bank']])->value('id');
        $this->assertSame($carried, (string) $this->owner()->table('bank_transactions')->where('id', $statementLine)->value('journal_line_id'));
        $this->assertSame([1, 0], [$this->owner()->table('reconciliation_lines')->where(['reconciliation_id' => $r, 'journal_line_id' => $carried])->count(),
            $this->owner()->table('reconciliation_lines')->where(['reconciliation_id' => $r, 'journal_line_id' => $line])->count()]);
        $this->assertSame(['reconciled', 'matched'], json_decode((string) $this->owner()->table('audit_log')
            ->where(['subject_id' => $kept['id'], 'action' => 'transfer_edited'])->value('after'), true)['acknowledged']);

        // Voided, confirmed: the money did not move, so the tick and the match are let go, on record.
        $this->postJson("/api/v1/banking/transfers/{$kept['id']}/void", ['reason' => 'Not needed', 'acknowledge' => ['reconciled', 'matched']], $this->h)
            ->assertOk()->assertJsonPath('status', 'voided');
        $this->assertNull($this->owner()->table('bank_transactions')->where('id', $statementLine)->value('journal_line_id'));
        $released = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $carried])->sole();
        $this->assertSame(['released', '-40.00'], [$released->kind, (string) $released->old_amount]);
    }

    public function test_closed_books_stop_an_edit_and_a_void_for_all_but_an_admin(): void
    {
        $made = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()->json();
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $moves = fn (string $action) => $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action])->count();
        [$reopened, $relocked] = [$moves('period_reopened'), $moves('period_relocked')];
        $change = $this->body(['amount' => '310', 'reason' => 'It was 310', 'lock_version' => 1]);

        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        // 150: the page says it in its warning, with who can go ahead; the edit and the void are refused.
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('correct_blocked', null)
            ->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', false)
            ->assertJsonPath('edit_warnings.0.reopens', true);
        $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", ['reason' => 'Not needed'], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');

        // An owner is asked first, then edits it, and the books close again; both steps are on record. The same for the void.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $yes = ['acknowledge' => ['closed_period']];
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('edit_warnings.0.can_proceed', true);
        $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.closed_until', '2026-11-30');
        $this->assertSame([$reopened, $relocked], [$moves('period_reopened'), $moves('period_relocked')]);
        $edited = $this->putJson("/api/v1/banking/transfers/{$made['id']}", [...$change, ...$yes], $this->h)->assertOk()->assertJsonPath('amount', '310.00')->assertJsonPath('number', $made['number'])->json();
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame([$reopened + 1, $relocked + 1], [$moves('period_reopened'), $moves('period_relocked')], 'the reopening and the closing again are both on record');
        $this->postJson("/api/v1/banking/transfers/{$edited['id']}/void", ['reason' => 'It never happened'], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation');
        $this->postJson("/api/v1/banking/transfers/{$edited['id']}/void", ['reason' => 'It never happened', ...$yes], $this->h)->assertOk()->assertJsonPath('status', 'voided');
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame([$reopened + 2, $relocked + 2], [$moves('period_reopened'), $moves('period_relocked')]);
    }

    public function test_who_may_see_make_edit_and_void_a_transfer(): void
    {
        $made = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()->json();
        $change = $this->body(['amount' => '310', 'reason' => 'It was 310', 'lock_version' => 1]);

        // A viewer reads transfers and changes none.
        $this->actingAs($this->member('viewer'), 'sanctum');
        $this->getJson('/api/v1/banking/transfers', $this->h)->assertOk()->assertJsonPath('can.create', false);
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->assertJsonPath('can.void', false)->assertJsonPath('correct_blocked', null);
        $this->getJson("/api/v1/banking/transfers/{$made['id']}/history", $this->h)->assertOk();
        $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertForbidden();
        $this->assertStringContainsString('transactions.edit', (string) $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertForbidden()->json('message'));
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", ['reason' => 'Not needed'], $this->h)->assertForbidden();

        // Making transfers is not changing posted ones: a custom role with banking.transfer makes one and edits none.
        $this->actingAs($this->member('custom', ['banking.view', 'banking.transfer']), 'sanctum');
        $this->postJson('/api/v1/banking/transfers', $this->body(['amount' => '15', 'fee' => null]), $this->h)->assertCreated();
        $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertForbidden();
        $this->postJson("/api/v1/banking/transfers/{$made['id']}/void", ['reason' => 'Not needed'], $this->h)->assertForbidden();
        // Someone with no part in banking sees none.
        $this->actingAs($this->member('custom', ['invoices.view']), 'sanctum');
        $this->getJson('/api/v1/banking/transfers', $this->h)->assertForbidden();
        $this->getJson("/api/v1/banking/transfers/{$made['id']}", $this->h)->assertForbidden();
        $this->getJson("/api/v1/banking/transfers/{$made['id']}/history", $this->h)->assertForbidden();

        // A bookkeeper edits it, and the record says who.
        $keeper = $this->member('bookkeeper');
        $this->actingAs($keeper, 'sanctum');
        $edited = $this->putJson("/api/v1/banking/transfers/{$made['id']}", $change, $this->h)->assertOk()->assertJsonPath('amount', '310.00')->assertJsonPath('can.correct', true)->json();
        $last = $this->owner()->table('audit_log')->where(['subject_id' => $edited['id'], 'action' => 'transfer_edited'])->sole();
        $this->assertSame((string) $keeper->getKey(), (string) $last->user_id);
        $this->assertSame((string) $keeper->getKey(), (string) $this->owner()->table('transfers')->where('id', $edited['id'])->value('created_by'));
    }

    public function test_another_company_cannot_see_edit_or_void_the_transfer_and_nothing_of_theirs_goes_on_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirCash = (string) $this->owner()->table('accounts')->where(['company_id' => $b['company'], 'code' => '1000'])->value('id');
        // A real transfer in each company, so the same request on one's own succeeds.
        $theirs = $this->postJson('/api/v1/banking/transfers', ['date' => '2026-11-12', 'from_account_id' => $b['bank'], 'to_account_id' => $theirCash, 'amount' => '80'], $hb)->assertCreated()->json();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $ours = $this->postJson('/api/v1/banking/transfers', $this->body(), $this->h)->assertCreated()->json();
        $this->assertSame(['TRF-1', 'TRF-1'], [$theirs['number'], $ours['number']], 'each company numbers its own');

        // Our own transfer takes nothing of theirs: not their bank, not their cash.
        $change = ['reason' => 'Planted', 'lock_version' => 1];
        $this->putJson("/api/v1/banking/transfers/{$ours['id']}", $this->body([...$change, 'from_account_id' => $b['bank']]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('from_account_id');
        $this->putJson("/api/v1/banking/transfers/{$ours['id']}", $this->body([...$change, 'to_account_id' => $theirCash]), $this->h)->assertUnprocessable()->assertJsonValidationErrors('to_account_id');
        // Their transfer is not found from here, whatever is sent; nor is it on our list.
        $this->getJson("/api/v1/banking/transfers/{$theirs['id']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/banking/transfers/{$theirs['id']}/history", $this->h)->assertNotFound();
        $this->putJson("/api/v1/banking/transfers/{$theirs['id']}", $this->body($change), $this->h)->assertNotFound();
        $this->postJson("/api/v1/banking/transfers/{$theirs['id']}/void", ['reason' => 'Planted'], $this->h)->assertNotFound();
        $this->assertSame([$ours['id']], array_column($this->getJson('/api/v1/banking/transfers', $this->h)->assertOk()->json('data'), 'id'));
        $this->assertSame(0, $this->owner()->table('transfers')->whereIn('id', [$ours['id'], $theirs['id']])->where('status', '<>', 'posted')->count());

        // The same edit on our own succeeds, and they see none of it: not the transfer, not its versions, not its entries.
        $edited = $this->putJson("/api/v1/banking/transfers/{$ours['id']}", $this->body([...$change, 'amount' => '310', 'reason' => 'It was 310']), $this->h)->assertOk()->assertJsonPath('amount', '310.00')->json();
        $t = $this->trio((string) $ours['journal_entry']['id'], (string) $edited['journal_entry']['id']);
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        foreach ([$ours['id'], $edited['id']] as $id) {
            $this->getJson("/api/v1/banking/transfers/{$id}", $hb)->assertNotFound();
            $this->getJson("/api/v1/banking/transfers/{$id}/history", $hb)->assertNotFound();
            $this->putJson("/api/v1/banking/transfers/{$id}", ['date' => '2026-11-12', 'from_account_id' => $b['bank'], 'to_account_id' => $theirCash, 'amount' => '1', 'reason' => 'Taking it', 'lock_version' => 2], $hb)->assertNotFound();
            $this->postJson("/api/v1/banking/transfers/{$id}/void", ['reason' => 'Taking it'], $hb)->assertNotFound();
        }
        foreach ([$t->old, $t->mirror, $t->new] as $entry) {
            $this->getJson("/api/v1/journal-entries/{$entry}", $hb)->assertNotFound();
        }
        $this->assertSame([$theirs['id']], array_column($this->getJson('/api/v1/banking/transfers', $hb)->assertOk()->json('data'), 'id'));

        // Their own edit succeeds under their own number, and ours stays as it was left.
        $this->putJson("/api/v1/banking/transfers/{$theirs['id']}", ['date' => '2026-11-12', 'from_account_id' => $b['bank'], 'to_account_id' => $theirCash, 'amount' => '90',
            'reason' => 'It was 90', 'lock_version' => 1], $hb)->assertOk()->assertJsonPath('number', 'TRF-1')->assertJsonPath('amount', '90.00');
        $this->assertSame('310.00', (string) $this->owner()->table('transfers')->where('id', $edited['id'])->value('amount'));
        $this->assertSame('posted', $this->owner()->table('transfers')->where('id', $edited['id'])->value('status'));
    }

    /** The entry an edit replaced, the entry that cancels it and the entry that stands, checked as the database holds them. */
    private function trio(string $oldId, string $newId): object
    {
        $entries = $this->owner()->table('journal_entries');
        $old = (clone $entries)->where('id', $oldId)->sole();
        $new = (clone $entries)->where('id', $newId)->sole();
        $mirror = (clone $entries)->where(['company_id' => $old->company_id, 'source_type' => 'reversal', 'source_id' => $oldId])->sole();
        $this->assertNotSame($oldId, $newId);
        $this->assertSame(['replaced', 'replaced', 'posted'], [$old->status, $mirror->status, $new->status]);
        $this->assertSame([(int) $old->number, (int) $old->number], [(int) $mirror->number, (int) $new->number], 'one entry number through the edit');
        $this->assertSame((string) $old->entry_date, (string) $mirror->entry_date, 'cancelled on its own date');
        $this->assertSame($oldId, (string) $new->replaces_id);
        $this->assertSame(['transfer', 'transfer'], [$old->source_type, $new->source_type]);

        return (object) ['old' => $oldId, 'mirror' => (string) $mirror->id, 'new' => $newId, 'number' => (int) $old->number,
            'oldSource' => (string) $old->source_id, 'newSource' => (string) $new->source_id];
    }

    /** @return Collection<int, array<string, mixed>> the account's register lines for the days the tests use */
    private function register(string $accountId): Collection
    {
        return collect($this->getJson("/api/v1/bank-accounts/{$accountId}/register?from=2026-11-12&to=2026-11-13", $this->h)->assertOk()->json('lines'));
    }

    private function net(string $accountId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $accountId])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    /** @param list<string>|null $permissions grants stored on the membership (the custom role) */
    private function member(string $role, ?array $permissions = null): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]
            + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
