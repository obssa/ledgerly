<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 6, a journal as accountants keep one (130): its own journal number, checked as it is typed; a currency at a
 * rate; a name on a line; and edits in place (142) that keep its entry number, every version, its reason and who made it.
 */
final class JournalEditTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private User $ownerUser;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->ownerUser = $this->lastUser;
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }

    /** @param array<string, mixed> $more */
    private function journal(string $amount, array $more = []): TestResponse
    {
        return $this->postJson('/api/v1/journal-entries', [...['date' => '2026-11-10', 'memo' => "Accrued rent\nNovember, second floor", 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => $amount, 'contact_id' => $this->c['contact']], ['account_id' => $this->c['equity'], 'credit' => $amount],
        ]], ...$more], $this->h);
    }

    public function test_a_journal_number_is_suggested_checked_as_typed_and_never_used_twice(): void
    {
        // The fixture's journal took 1 (a journal left without a number gets the next one).
        $this->getJson('/api/v1/journal-entries/reference', $this->h)->assertOk()->assertJsonPath('next', '2');
        $first = $this->journal('400.00', ['reference' => ' JE-0041 '])->assertCreated()
            ->assertJsonPath('reference', 'JE-0041')->assertJsonPath('memo', "Accrued rent\nNovember, second floor")
            ->assertJsonPath('lines.0.contact_id', $this->c['contact'])->json();
        $this->getJson('/api/v1/journal-entries/reference', $this->h)->assertOk()->assertJsonPath('next', 'JE-0042');
        $this->getJson('/api/v1/journal-entries/reference?reference=je-0041', $this->h)->assertOk()
            ->assertJsonPath('free', false)->assertJsonPath('suggestion', 'JE-0042');
        // The journal being edited keeps its own number.
        $this->getJson("/api/v1/journal-entries/reference?reference=JE-0041&entry_id={$first['id']}", $this->h)->assertOk()->assertJsonPath('free', true);
        $this->journal('10.00', ['reference' => 'je-0041'])->assertUnprocessable()->assertJsonValidationErrors('reference');
        // Left blank, the journal gets the next free number: every journal has one.
        $this->journal('10.00')->assertCreated()->assertJsonPath('reference', 'JE-0042')->assertJsonPath('display_number', 'JE-0042');
        $this->assertSame(1, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'reference' => 'JE-0041'])->count());

        // Searching the list finds it by its number.
        $found = collect($this->getJson('/api/v1/journal-entries?search=JE-0041', $this->h)->assertOk()->json('data'));
        $this->assertSame([$first['id']], $found->pluck('id')->all());
    }

    public function test_an_edit_replaces_the_journal_in_place_and_keeps_every_version(): void
    {
        $first = $this->journal('400.00', ['reference' => 'JE-7'])->assertCreated()->json();
        $edit = fn (string $id, array $body) => $this->putJson("/api/v1/journal-entries/{$id}", [...[
            'date' => '2026-11-12', 'memo' => 'Accrued rent, corrected', 'reason' => 'The landlord billed 450',
            'lines' => [['account_id' => $this->c['rent'], 'debit' => '450.00', 'description' => 'Rent'], ['account_id' => $this->c['equity'], 'credit' => '450.00']],
        ], ...$body], $this->h);

        $edit($first['id'], ['reason' => ''])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $second = $edit($first['id'], [])->assertOk()->assertJsonPath('reference', 'JE-7')->assertJsonPath('total', '450.00')
            ->assertJsonPath('date', '2026-11-12')->assertJsonPath('versions', 2)->assertJsonPath('can.edit', true)->json();
        $this->assertNotSame($first['id'], $second['id']);
        $this->assertSame($first['number'], $second['number'], 'an edit keeps the entry number');
        // The version it replaced is kept and found by its id: it was edited, not reversed, and names what stands now.
        $this->getJson("/api/v1/journal-entries/{$first['id']}", $this->h)->assertOk()->assertJsonPath('status', 'replaced')
            ->assertJsonPath('reversed_by', null)->assertJsonPath('standing.id', $second['id'])
            ->assertJsonPath('replaced_by.id', $second['id'])->assertJsonPath('replaced_by.version', 1)->assertJsonPath('can.edit', false);
        $edit($first['id'], [])->assertUnprocessable()->assertJsonValidationErrors('entry');   // the old version is not edited again

        // The books hold the corrected amount only, and the list shows the journal once.
        $rent = $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['rent']])
            ->whereIn('journal_entry_id', $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->whereIn('source_type', ['manual', 'reversal'])->pluck('id'))
            ->selectRaw('sum(debit - credit) AS net')->value('net');
        $this->assertSame('450.00', number_format((float) $rent, 2, '.', ''));
        $listed = collect($this->getJson('/api/v1/journal-entries?source=manual', $this->h)->json('data'))->pluck('id');
        $this->assertTrue($listed->contains($second['id']));
        $this->assertFalse($listed->contains($first['id']));

        // A second edit is version 3 of the same journal; the history has both versions and the reasons.
        $third = $edit($second['id'], ['memo' => 'Accrued rent, final', 'reason' => 'Memo wording', 'reference' => 'JE-8'])->assertOk()
            ->assertJsonPath('reference', 'JE-8')->assertJsonPath('versions', 3)->json();
        $history = $this->getJson("/api/v1/journal-entries/{$third['id']}/history", $this->h)->assertOk()->json();
        $this->assertSame([2, 1], array_column($history['versions'], 'version'));
        $this->assertSame('Memo wording', $history['versions'][0]['reason']);
        $this->assertSame('450.00', $history['versions'][0]['snapshot']['lines'][0]['debit']);
        $this->assertSame('400.00', $history['versions'][1]['snapshot']['lines'][0]['debit']);
        $this->assertSame('JE-7', $history['versions'][1]['snapshot']['reference']);
        $this->assertNotNull($history['versions'][0]['edited_by_name']);
        $edited = $this->owner()->table('audit_log')->where(['subject_id' => $third['id'], 'action' => 'journal_edited'])->first();
        $this->assertSame('Memo wording', $edited->reason);
        $this->assertSame('Accrued rent, corrected', json_decode((string) $edited->before, true)['memo']);
        // The first number is free again once its journal took another.
        $this->journal('5.00', ['reference' => 'JE-7'])->assertCreated();
    }

    public function test_only_a_standing_manual_journal_is_edited(): void
    {
        $invoice = $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->where('source_type', '!=', 'manual')->value('id');
        $this->assertNotNull($invoice, 'the fixture has entries made by documents');
        $body = ['date' => '2026-11-10', 'memo' => 'Change it', 'reason' => 'Trying', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '1'], ['account_id' => $this->c['equity'], 'credit' => '1']]];
        $this->getJson("/api/v1/journal-entries/{$invoice}", $this->h)->assertOk()->assertJsonPath('can.edit', false);
        $this->putJson("/api/v1/journal-entries/{$invoice}", $body, $this->h)->assertUnprocessable()->assertJsonValidationErrors('entry');
        $reversed = $this->journal('20.00')->assertCreated()->json('id');
        $this->postJson("/api/v1/journal-entries/{$reversed}/reverse", ['date' => '2026-11-10', 'reason' => 'Entered twice'], $this->h)->assertCreated();
        $this->putJson("/api/v1/journal-entries/{$reversed}", $body, $this->h)->assertUnprocessable()->assertJsonValidationErrors('entry');

        // A bookkeeper does not write journals, so does not edit them either.
        $posted = $this->journal('30.00')->assertCreated()->json('id');
        $bookkeeper = $this->createUser('Bookkeeper', 'bk@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $bookkeeper->getKey(), 'role' => 'bookkeeper']);
        $this->as($bookkeeper)->putJson("/api/v1/journal-entries/{$posted}", $body, $this->h)->assertForbidden();
    }

    public function test_a_journal_in_another_currency_balances_in_it_at_the_rate(): void
    {
        $usd = (string) Str::uuid();
        $this->owner()->table('accounts')->insert(['id' => $usd, 'company_id' => $this->c['company'], 'code' => '2510', 'name' => 'Loan in dollars',
            'type' => 'liability', 'subtype' => 'loan', 'currency' => 'USD']);
        $lines = [['account_id' => $this->c['rent'], 'debit' => '33.33'], ['account_id' => $this->c['rent'], 'debit' => '33.33'],
            ['account_id' => $this->c['rent'], 'debit' => '33.34'], ['account_id' => $usd, 'credit' => '100.00']];

        // A dollar account is not on a birr journal.
        $this->journal('1', ['lines' => [['account_id' => $this->c['rent'], 'debit' => '1'], ['account_id' => $usd, 'credit' => '1']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        $this->journal('1', ['currency' => 'EUR', 'lines' => $lines])->assertUnprocessable()->assertJsonValidationErrors('currency');

        $entry = $this->journal('1', ['currency' => 'USD', 'fx_rate' => '134.523333', 'lines' => $lines])->assertCreated()
            ->assertJsonPath('currency', 'USD')->assertJsonPath('fx_rate', '134.523333')->json();
        // 33.33 × 134.523333 = 4483.66; 33.34 × it = 4485.01; 100 × it = 13452.33: each line at the rate, in cents.
        $this->assertSame(['4483.66', '4483.66', '4485.01'], array_column(array_slice($entry['lines'], 0, 3), 'debit'));
        $this->assertSame('13452.33', $entry['lines'][3]['credit']);
        $this->assertSame('13452.33', $entry['total']);
        $this->assertSame(['33.33', '33.33', '33.34', '-100.00'], array_column($entry['lines'], 'amount_txn'));

        // At 1.5, two debits of 0.01 are 0.02 each and their credit of 0.02 is 0.03: the cent left by rounding goes on
        // the largest line of the lighter side, so the books balance as the dollars do.
        $cents = $this->journal('1', ['currency' => 'USD', 'fx_rate' => '1.5', 'lines' => [['account_id' => $this->c['rent'], 'debit' => '0.01'],
            ['account_id' => $this->c['rent'], 'debit' => '0.01'], ['account_id' => $usd, 'credit' => '0.02']]])->assertCreated()->json('lines');
        $this->assertSame(['0.02', '0.02', '0.00'], array_column($cents, 'debit'));
        $this->assertSame('0.04', $cents[2]['credit']);

        // Unbalanced in dollars: refused, saying so in dollars.
        $this->journal('1', ['currency' => 'USD', 'fx_rate' => '134.5', 'lines' => [['account_id' => $this->c['rent'], 'debit' => '10'], ['account_id' => $usd, 'credit' => '9']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines');
        // Without a rate, the company's rate for the date is taken (the fixture's 2 Nov rate is within a week of 5 Nov).
        $this->journal('1', ['date' => '2026-11-05', 'currency' => 'USD', 'lines' => $lines])->assertCreated()->assertJsonPath('fx_rate', '134.523333');
    }

    public function test_an_edit_above_the_approval_limit_waits_and_is_made_by_the_approver(): void
    {
        $posted = $this->journal('500.00', ['reference' => 'JE-1'])->assertCreated()->json('id');
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'approval' => ['journal_above' => '1000']], $this->h)->assertOk();
        $accountant = $this->createUser('Accountant', 'acc@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $accountant->getKey(), 'role' => 'accountant']);

        $asked = $this->putJson("/api/v1/journal-entries/{$posted}", ['date' => '2026-11-10', 'memo' => 'Accrued rent, the full year', 'reason' => 'Whole year, not a month',
            'lines' => [['account_id' => $this->c['rent'], 'debit' => '6000'], ['account_id' => $this->c['equity'], 'credit' => '6000']]], $this->h)
            ->assertStatus(202)->assertJsonPath('request.replaces.id', $posted)->assertJsonPath('request.replaces.reason', 'Whole year, not a month')
            ->assertJsonPath('request.reference', 'JE-1')->json('request.id');
        // Waiting: the journal stands as it was and cannot be edited a second time meanwhile.
        $this->getJson("/api/v1/journal-entries/{$posted}", $this->h)->assertOk()->assertJsonPath('status', 'posted')->assertJsonPath('can.edit', false);
        $this->postJson("/api/v1/journal-requests/{$asked}/approve", [], $this->h)->assertUnprocessable();   // not by the one who asked

        $edited = $this->as($accountant)->postJson("/api/v1/journal-requests/{$asked}/approve", [], $this->h)->assertCreated()
            ->assertJsonPath('reference', 'JE-1')->assertJsonPath('total', '6000.00')->json('id');
        $this->getJson("/api/v1/journal-entries/{$posted}", $this->h)->assertJsonPath('replaced_by.id', $edited);
        $this->assertSame($accountant->getKey(), $this->owner()->table('journal_versions')->where('replaced_by', $edited)->value('edited_by'));
        // Decided once: the request's states move only forward (state_transitions, 130).
        $this->postJson("/api/v1/journal-requests/{$asked}/approve", [], $this->h)->assertUnprocessable();
    }

    public function test_another_company_neither_sees_nor_edits_these_journals(): void
    {
        $mine = $this->journal('400.00', ['reference' => 'JE-1'])->assertCreated()->json('id');
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        // Their numbers are their own: JE-1 is free in company B.
        $this->getJson('/api/v1/journal-entries/reference?reference=JE-1', $hb)->assertOk()->assertJsonPath('free', true);
        $this->getJson("/api/v1/journal-entries/{$mine}", $hb)->assertNotFound();
        $this->putJson("/api/v1/journal-entries/{$mine}", ['date' => '2026-11-10', 'memo' => 'Theirs now', 'reason' => 'Taking it', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '1'], ['account_id' => $b['equity'], 'credit' => '1']]], $hb)->assertNotFound();
        // A line naming company A's customer is refused in company B.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Wrong name', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '1', 'contact_id' => $this->c['contact']], ['account_id' => $b['equity'], 'credit' => '1']]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.contact_id');
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $mine)->value('status'));
    }
}
