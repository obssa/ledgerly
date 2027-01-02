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
 * The columns of the bank deposit and journal entry forms (2 Jan 2027): class, location and project, each shown until
 * the company turns it off under Settings › Forms. A column turned off is not stored on a line, whatever is sent;
 * the other form, the other columns and the other company are left as they are.
 */
final class FormColumnsTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ALL = ['class' => true, 'location' => true, 'project' => true];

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

    private function content(array $content, ?array $h = null): TestResponse
    {
        $version = $this->getJson('/api/v1/company', $h ?? $this->h)->assertOk()->json('version');

        return $this->putJson('/api/v1/company', ['version' => $version, 'form_content' => $content], $h ?? $this->h);
    }

    /** Money the owner put in, banked, its one line tagged as given. */
    private function deposit(array $tags, ?array $c = null, string $date = '2026-11-10'): TestResponse
    {
        $c ??= $this->c;

        return $this->postJson('/api/v1/bank-deposits', ['date' => $date, 'bank_account_id' => $c['bank'],
            'lines' => [['account_id' => $c['equity'], 'amount' => '100', 'description' => 'Money the owner put in', ...$tags]]], ['X-Company-Id' => $c['company']]);
    }

    /** Rent paid by the owner, its first line tagged as given. */
    private function journalBody(array $tags, array $more = []): array
    {
        return [...['date' => '2026-11-10', 'memo' => 'Rent the owner paid', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '500', 'description' => 'Rent, November', ...$tags],
            ['account_id' => $this->c['equity'], 'credit' => '500'],
        ]], ...$more];
    }

    /** What the deposit's line keeps (class, location, project): in the answer, in its own table and on the ledger. */
    private function onDeposit(TestResponse $made, array $c): array
    {
        $line = $made->json('lines.0');
        $kept = [$line['class_id'], $line['location_id'], $line['project_id']];
        $row = $this->owner()->table('bank_deposit_lines')->where('deposit_id', $made->json('id'))->first(['class_id', 'location_id', 'project_id']);
        $this->assertSame($kept, [$row->class_id, $row->location_id, $row->project_id]);
        $posted = $this->owner()->table('journal_lines')->where(['journal_entry_id' => $made->json('journal_entry.id'), 'account_id' => $c['equity']])
            ->first(['class_id', 'location_id', 'project_id']);
        $this->assertSame($kept, [$posted->class_id, $posted->location_id, $posted->project_id]);

        return $kept;
    }

    /** What the journal's first line keeps on the ledger (class, location, project). */
    private function onJournal(string $entry): array
    {
        $posted = $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $this->c['rent']])
            ->first(['class_id', 'location_id', 'project_id']);

        return [$posted->class_id, $posted->location_id, $posted->project_id];
    }

    public function test_the_company_chooses_the_columns_of_its_deposit_and_journal_forms(): void
    {
        $this->getJson('/api/v1/company', $this->h)->assertOk()
            ->assertJsonPath('form_content.bank_deposit', self::ALL)->assertJsonPath('form_content.journal', self::ALL);

        $this->content(['bank_deposit' => ['class' => false]])->assertOk()
            ->assertJsonPath('form_content.bank_deposit', ['class' => false, 'location' => true, 'project' => true])
            ->assertJsonPath('form_content.journal', self::ALL);
        // Sent in part: the rest stays, on this form and on the other.
        $this->content(['journal' => ['location' => false, 'project' => false]])->assertOk()
            ->assertJsonPath('form_content.bank_deposit', ['class' => false, 'location' => true, 'project' => true])
            ->assertJsonPath('form_content.journal', ['class' => true, 'location' => false, 'project' => false]);
        // With the document forms' own fields: each is kept where it belongs, and a column is turned on again.
        $this->content(['sales' => ['service_date' => true], 'journal' => ['project' => true]])->assertOk()
            ->assertJsonPath('form_content.sales.service_date', true)->assertJsonPath('form_content.bank_deposit.class', false)
            ->assertJsonPath('form_content.journal', ['class' => true, 'location' => false, 'project' => true])
            ->assertJsonPath('form_content.track_classes', 'off');

        // Only the three columns, each on or off, and only these two forms.
        $this->content(['bank_deposit' => ['colour' => true]])->assertUnprocessable()->assertJsonValidationErrors('form_content.bank_deposit');
        $this->content(['journal' => ['class' => 'sometimes']])->assertUnprocessable()->assertJsonValidationErrors('form_content.journal.class');
        $this->content(['petty_cash' => ['class' => false]])->assertUnprocessable()->assertJsonValidationErrors('form_content');
        $this->getJson('/api/v1/company', $this->h)->assertOk()->assertJsonPath('form_content.journal', ['class' => true, 'location' => false, 'project' => true]);
        // Each save is in the audit log; a refused one is not.
        $this->assertSame(3, $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->whereRaw("after::text LIKE '%form_content%'")->count());

        // A viewer reads the settings and changes none.
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->as($viewer)->putJson('/api/v1/company', ['version' => $version, 'form_content' => ['journal' => ['class' => false]]], $this->h)->assertForbidden();
        $this->as($this->ownerUser)->getJson('/api/v1/company', $this->h)->assertOk()->assertJsonPath('form_content.journal.class', true);

        // Another company starts with every column, chooses its own, and changes nothing here.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson('/api/v1/company', $hb)->assertOk()->assertJsonPath('form_content.bank_deposit', self::ALL)->assertJsonPath('form_content.journal', self::ALL);
        $this->content(['bank_deposit' => ['project' => false]], $hb)->assertOk()
            ->assertJsonPath('form_content.bank_deposit', ['class' => true, 'location' => true, 'project' => false])->assertJsonPath('form_content.journal', self::ALL);
        $this->as($this->ownerUser)->getJson('/api/v1/company', $this->h)->assertOk()
            ->assertJsonPath('form_content.bank_deposit', ['class' => false, 'location' => true, 'project' => true])
            ->assertJsonPath('form_content.journal', ['class' => true, 'location' => false, 'project' => true]);
    }

    public function test_a_column_turned_off_is_not_kept_on_a_deposit_or_a_journal(): void
    {
        $class = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RETAIL', 'name' => 'Retail'], $this->h)->assertCreated()->json('id');
        $project = $this->postJson('/api/v1/dimensions', ['kind' => 'project', 'code' => 'MILL', 'name' => 'The new mill'], $this->h)->assertCreated()->json('id');
        $location = $this->c['dimension'];
        $tags = ['class_id' => $class, 'location_id' => $location, 'project_id' => $project];

        // Every column shown: each line keeps what it was given.
        $first = $this->deposit($tags)->assertCreated();
        $this->assertSame([$class, $location, $project], $this->onDeposit($first, $this->c));
        $journal = $this->postJson('/api/v1/journal-entries', $this->journalBody($tags), $this->h)->assertCreated()->json('id');
        $this->assertSame([$class, $location, $project], $this->onJournal($journal));

        // Class off the deposit form, location off the journal form: sent all the same, neither is kept, and the rest is.
        $this->content(['bank_deposit' => ['class' => false], 'journal' => ['location' => false]])->assertOk();
        $second = $this->deposit($tags, date: '2026-11-11')->assertCreated()->assertJsonPath('lines.0.class', null);
        $this->assertSame([null, $location, $project], $this->onDeposit($second, $this->c));
        $plain = $this->postJson('/api/v1/journal-entries', $this->journalBody($tags, ['date' => '2026-11-11']), $this->h)->assertCreated()->json('id');
        $this->assertSame([$class, null, $project], $this->onJournal($plain));
        // What is hidden is not checked either: a class that is not this company's is put aside with the column, not refused.
        $this->deposit([...$tags, 'class_id' => (string) Str::uuid()], date: '2026-11-12')->assertCreated()->assertJsonPath('lines.0.class_id', null);

        // The ones saved before keep theirs until they are edited; an edit is saved as the form now is.
        $this->getJson('/api/v1/bank-deposits/' . $first->json('id'), $this->h)->assertOk()->assertJsonPath('lines.0.class_id', $class);
        $edited = $this->putJson('/api/v1/bank-deposits/' . $first->json('id'), ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'reason' => 'The description was short',
            'lines' => [['account_id' => $this->c['equity'], 'amount' => '100', 'description' => 'Money the owner put in, slip 12', ...$tags]]], $this->h)->assertOk()->assertJsonPath('version', 2);
        $this->assertSame([null, $location, $project], $this->onDeposit($edited, $this->c));
        $this->assertSame([$class, $location, $project], $this->onJournal($journal));
        $again = $this->putJson("/api/v1/journal-entries/{$journal}", $this->journalBody($tags, ['memo' => 'Rent the owner paid, November', 'reason' => 'The memo was short']), $this->h)->assertOk()->json('id');
        $this->assertSame([$class, null, $project], $this->onJournal($again));

        // A draft posts through the same door: what the form hides is not kept.
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => ['date' => '2026-11-13', 'bank_account_id' => $this->c['bank'],
            'lines' => [['account_id' => $this->c['equity'], 'amount' => '70', ...$tags]]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/transaction-drafts/{$draft}/post", [], $this->h)->assertCreated();
        $posted = $this->owner()->table('bank_deposits')->where(['company_id' => $this->c['company'], 'deposit_date' => '2026-11-13'])->value('id');
        $row = $this->owner()->table('bank_deposit_lines')->where('deposit_id', $posted)->first(['class_id', 'location_id', 'project_id']);
        $this->assertSame([null, $location, $project], [$row->class_id, $row->location_id, $row->project_id]);

        // Turned on again, it is kept again, and checked again.
        $this->content(['bank_deposit' => ['class' => true]])->assertOk();
        $this->assertSame([$class, $location, $project], $this->onDeposit($this->deposit($tags, date: '2026-11-14')->assertCreated(), $this->c));
        $this->deposit([...$tags, 'class_id' => (string) Str::uuid()], date: '2026-11-14')->assertUnprocessable();
        $this->content(['bank_deposit' => ['class' => false]])->assertOk();

        // Another company's forms are its own: its class is kept while this company's is hidden, and this company's is not its to use.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RETAIL', 'name' => 'Retail'], $hb)->assertCreated()->json('id');
        $own = $this->deposit(['class_id' => $theirs, 'location_id' => $b['dimension']], $b)->assertCreated();
        $this->assertSame([$theirs, $b['dimension'], null], $this->onDeposit($own, $b));
        $this->deposit(['class_id' => $class], $b)->assertUnprocessable();
        $this->getJson('/api/v1/bank-deposits/' . $second->json('id'), $hb)->assertNotFound();
        $this->getJson("/api/v1/bank-deposits/{$own->json('id')}", $hb)->assertOk()->assertJsonPath('lines.0.class_id', $theirs);
    }
}
