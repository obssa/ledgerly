<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\AssistEventController;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Prepared with the assistant (schema 165): a record its author has just saved from a form the assistant filled in is
 * logged once, and its history says so. The route is sent the record's kind and id only; what the person typed is never
 * kept. It asks for assistant.use, then for the permission of the record's own page, finds the record through the
 * company-scoped models, and writes nothing for someone else's record, an old one, or another company's.
 */
final class AssistEventTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/events';

    /** What a person might have typed to the assistant: it must be nowhere in what is kept. */
    private const TYPED = 'invoice Tomoca 5000 birr typed-by-the-person';

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);   // one test posts an invoice
    }

    public function test_an_invoice_saved_from_a_filled_in_form_is_logged_once_and_nothing_typed_is_kept(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->draft($company, 'invoices');
        $before = $this->getJson("/api/v1/invoices/{$invoice}/history", $h)->assertOk()->json('modified');

        // Whatever else is sent with it is not looked at and not kept.
        $made = $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $invoice,
            'detail' => ['typed' => self::TYPED], 'text' => self::TYPED], $h)->assertCreated()
            ->assertJsonPath('data.kind', 'prepared')->assertJsonPath('data.subject_type', 'invoice')->assertJsonPath('data.subject_id', $invoice);
        $this->assertSame(['id', 'kind', 'subject_type', 'subject_id', 'created_at'], array_keys($made->json('data')));
        $this->assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/', (string) $made->json('data.created_at'));

        // The event: this company's, this person's, naming the invoice, with an empty detail.
        $events = $this->owner()->table('assist_events')->get();
        $this->assertCount(1, $events);
        $this->assertSame(
            [$made->json('data.id'), $company, (string) $owner->getKey(), 'prepared', 'invoice', $invoice, '{}'],
            [$events[0]->id, $events[0]->company_id, $events[0]->user_id, $events[0]->kind, $events[0]->subject_type, $events[0]->subject_id, $events[0]->detail],
        );

        // The audit record: on the invoice, as the invoice's own records are, by this person.
        $audit = $this->audits($company);
        $this->assertCount(1, $audit);
        $this->assertSame(['invoice', $invoice, (string) $owner->getKey(), 'user', null, ['with' => 'assistant'], null],
            [$audit[0]->subject_type, $audit[0]->subject_id, $audit[0]->user_id, $audit[0]->actor_type, $audit[0]->before, json_decode((string) $audit[0]->after, true), $audit[0]->reason]);

        // Nothing typed is in either table.
        foreach (['assist_events', 'audit_log'] as $table) {
            $this->assertStringNotContainsString('typed-by-the-person', (string) json_encode($this->owner()->table($table)->get()));
        }

        // The invoice's history shows it, and it is not a change: who changed the invoice last is as it was.
        $history = $this->getJson("/api/v1/invoices/{$invoice}/history", $h)->assertOk();
        $this->assertContains('prepared_with_assistant', array_column($history->json('audit'), 'action'));
        $this->assertSame($before, $history->json('modified'));

        // Asked again: the same event is the answer, and nothing more is written.
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $invoice], $h)->assertOk()
            ->assertExactJson(['data' => $made->json('data')]);
        $this->assertSame(1, $this->owner()->table('assist_events')->count());
        $this->assertCount(1, $this->audits($company));
    }

    public function test_what_is_sent_is_checked_and_only_a_prepared_record_is_logged_here(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->draft($company, 'invoices');
        $good = ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $invoice];

        $bad = [
            [['kind' => null], 'kind'],
            [['kind' => 'typed'], 'kind'],
            // The table's other kinds get routes of their own in later steps: refused here.
            [['kind' => 'suggestion_used'], 'kind'],
            [['kind' => 'suggestion_dismissed'], 'kind'],
            [['kind' => 'insight_dismissed'], 'kind'],
            [['kind' => 'on_device_on'], 'kind'],
            [['kind' => ['prepared']], 'kind'],
            [['subject_type' => null], 'subject_type'],
            [['subject_type' => 'payment'], 'subject_type'],
            [['subject_type' => 'contact'], 'subject_type'],   // in the table for later kinds, not a record the assistant prepares
            [['subject_type' => 'insight'], 'subject_type'],
            [['subject_type' => 'documents'], 'subject_type'],
            [['subject_id' => null], 'subject_id'],
            [['subject_id' => 'not-an-id'], 'subject_id'],
            [['subject_id' => "{$invoice}' OR '1'='1"], 'subject_id'],
            [['subject_id' => [$invoice]], 'subject_id'],
        ];
        foreach ($bad as [$change, $field]) {
            $this->postJson(self::ROUTE, array_filter([...$good, ...$change], fn ($v) => $v !== null), $h)
                ->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $this->postJson(self::ROUTE, [], $h)->assertUnprocessable()->assertJsonValidationErrors(['kind', 'subject_type', 'subject_id']);

        $this->assertSame(0, $this->owner()->table('assist_events')->count());
        $this->assertCount(0, $this->audits($company));
    }

    public function test_another_companys_record_is_not_found_and_nothing_is_written_in_either_company(): void
    {
        [$ownerB, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $theirs = $this->draft($b, 'invoices');
        $theirCustomer = $this->postJson('/api/v1/customers', ['name' => 'Tomoca'], ['X-Company-Id' => $b])->assertCreated()->json('id');
        [$ownerA, $a] = $this->company('a@example.test', 'Abyssinia Coffee');
        $ours = $this->draft($a, 'invoices');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];

        // Company B's ids, sent by company A's owner working in company A: not found, as an id that does not exist.
        foreach ([['invoice', $theirs], ['customer', $theirCustomer], ['invoice', (string) Str::uuid()]] as [$type, $id]) {
            $response = $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => $type, 'subject_id' => $id], $ha)->assertNotFound();
            $this->assertSame(['message' => 'Not found.'], $response->json());
        }
        // And A's owner has no place in company B at all.
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $theirs], ['X-Company-Id' => $b, 'Accept' => 'application/json'])
            ->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $ours], ['X-Company-Id' => $b, 'Accept' => 'application/json'])
            ->assertForbidden();

        $this->assertSame(0, $this->owner()->table('assist_events')->count());
        $this->assertCount(0, $this->audits($a));
        $this->assertCount(0, $this->audits($b));

        // Control: each company logs its own, and sees only its own.
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $ours], $ha)->assertCreated();
        $this->assertSame(1, $this->owner()->table('assist_events')->where(['company_id' => $a, 'user_id' => $ownerA->getKey(), 'subject_id' => $ours])->count());
        $this->assertSame(0, $this->owner()->table('assist_events')->where('company_id', $b)->count());
        $this->assertCount(0, $this->audits($b));

        $this->actingAs($ownerB, 'sanctum');
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $ours], ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertNotFound();
        $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $theirs], ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertCreated();
        $this->assertSame(1, $this->owner()->table('assist_events')->where(['company_id' => $b, 'user_id' => $ownerB->getKey(), 'subject_id' => $theirs])->count());
        $this->assertSame(2, $this->owner()->table('assist_events')->count());
        $this->assertCount(1, $this->audits($a));
        $this->assertCount(1, $this->audits($b));
    }

    public function test_it_is_for_a_record_the_person_may_see_and_has_just_saved_themselves(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->draft($company, 'invoices');
        $send = fn (string $type, string $id) => $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => $type, 'subject_id' => $id], $h);

        // A role that may not see invoices: refused as on the invoice's own page, whether the invoice exists or not.
        $this->actingAs($this->member($company, 'purchasing'), 'sanctum');
        $this->getJson("/api/v1/invoices/{$invoice}", $h)->assertForbidden();
        $refused = $send('invoice', $invoice)->assertForbidden();
        $this->assertStringContainsString('invoices.view', (string) $refused->json('message'));
        $send('invoice', (string) Str::uuid())->assertForbidden();

        // Someone who may see it, but did not save it.
        $accountant = $this->member($company, 'accountant');
        $this->actingAs($accountant, 'sanctum');
        $this->getJson("/api/v1/invoices/{$invoice}", $h)->assertOk();
        $send('invoice', $invoice)->assertForbidden()->assertJsonPath('type', 'SavedBySomeoneElse');

        // Their own invoice, saved too long ago; then one saved within the time allowed.
        $theirs = $this->draft($company, 'invoices');
        $aged = fn (int $minutes) => $this->owner()->table('documents')->where('id', $theirs)->update(['created_at' => now()->subMinutes($minutes)]);
        $aged(AssistEventController::FRESH_MINUTES + 1);
        $send('invoice', $theirs)->assertUnprocessable()->assertJsonPath('type', 'SavedTooLongAgo');
        $this->assertSame(0, $this->owner()->table('assist_events')->count());
        $this->assertCount(0, $this->audits($company));

        $aged(AssistEventController::FRESH_MINUTES - 1);
        $send('invoice', $theirs)->assertCreated();
        $this->assertSame((string) $accountant->getKey(), (string) $this->owner()->table('assist_events')->where('subject_id', $theirs)->value('user_id'));
        $this->assertSame((string) $accountant->getKey(), (string) $this->audits($company)[0]->user_id);

        // The owner's own invoice is still the owner's to log.
        $this->actingAs($owner, 'sanctum');
        $send('invoice', $invoice)->assertCreated();
        $this->assertSame(2, $this->owner()->table('assist_events')->count());
    }

    public function test_nothing_is_logged_while_the_assistant_is_switched_off(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->draft($company, 'invoices');
        $send = fn () => $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => 'invoice', 'subject_id' => $invoice], $h);
        $switch = fn (bool $on) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $h)->json('version'), 'assistant' => ['enabled' => $on]], $h)->assertOk();

        // Switched off by the company: refused before anything is read, even an empty request.
        $switch(false);
        $send()->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->postJson(self::ROUTE, [], $h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');

        // Switched off for every company by the deployment, whatever the company chose.
        $switch(true);
        config(['assistant.enabled' => false]);
        $send()->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->assertSame(0, $this->owner()->table('assist_events')->count());
        $this->assertCount(0, $this->audits($company));

        config(['assistant.enabled' => true]);
        $send()->assertCreated();
    }

    public function test_every_kind_of_record_the_assistant_prepares_is_found_as_its_own_kind_and_logged_on_its_own_history(): void
    {
        [$owner, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $account = fn (string $key) => $this->owner()->table('accounts')->where(['company_id' => $company, 'system_key' => $key])->value('id');
        $send = fn (string $type, string $id) => $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => $type, 'subject_id' => $id], $h);

        $customer = $this->postJson('/api/v1/customers', ['name' => 'Tomoca'], $h)->assertCreated()->json('id');
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Addis Paper'], $h)->assertCreated()->json('id');
        $entry = $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-04', 'memo' => 'Opening cash', 'lines' => [
            ['account_id' => $account('bank'), 'debit' => '1000'], ['account_id' => $account('opening_balance_equity'), 'credit' => '1000'],
        ]], $h)->assertCreated()->json('id');

        // subject_type => the record's id, and the subject its own audit records are written under.
        $records = [
            'invoice' => [$this->draft($company, 'invoices'), 'invoice'],
            'quote' => [$this->draft($company, 'quotes'), 'quote'],
            'sales_order' => [$this->draft($company, 'sales-orders'), 'sales_order'],
            'bill' => [$this->draft($company, 'bills'), 'bill'],
            'expense' => [$this->draft($company, 'expenses'), 'expense'],
            'journal_entry' => [$entry, 'journal_entry'],
            'customer' => [$customer, 'customer'],
            'supplier' => [$supplier, 'supplier'],
            'product' => [$this->postJson('/api/v1/items', ['name' => 'Roasting service', 'type' => 'service'], $h)->assertCreated()->json('id'), 'item'],
        ];

        // A record sent as another kind is not found: a bill is not an invoice, a customer is not a supplier, an
        // invoice's own ledger entry is not a manual journal.
        $posted = $this->draft($company, 'invoices');
        $this->postJson("/api/v1/invoices/{$posted}/approve", [], $h)->assertOk();
        $postedEntry = (string) $this->owner()->table('documents')->where('id', $posted)->value('journal_entry_id');
        foreach ([['invoice', $records['bill'][0]], ['bill', $records['invoice'][0]], ['quote', $records['sales_order'][0]], ['expense', $records['bill'][0]],
            ['supplier', $customer], ['customer', $supplier], ['product', $customer], ['journal_entry', $postedEntry], ['journal_entry', $records['invoice'][0]]] as [$type, $id]) {
            $send($type, $id)->assertNotFound();
        }
        $this->assertSame(0, $this->owner()->table('assist_events')->count());

        foreach ($records as $type => [$id, $subject]) {
            $send($type, $id)->assertCreated()->assertJsonPath('data.subject_type', $type)->assertJsonPath('data.subject_id', $id);
            $this->assertSame(1, $this->owner()->table('assist_events')->where(['company_id' => $company, 'kind' => 'prepared', 'subject_type' => $type, 'subject_id' => $id])->count());
            $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $company, 'action' => 'prepared_with_assistant',
                'subject_type' => $subject, 'subject_id' => $id, 'user_id' => $owner->getKey()])->count(), "{$type}: the audit record is on the record itself");
            $send($type, $id)->assertOk();
        }
        $this->assertSame(count($records), $this->owner()->table('assist_events')->count());
        $this->assertCount(count($records), $this->audits($company));

        // The journal's history shows it too, and who changed the journal last is as it was.
        $history = $this->getJson("/api/v1/journal-entries/{$entry}/history", $h)->assertOk();
        $this->assertContains('prepared_with_assistant', array_column($history->json('audit'), 'action'));
        $this->assertNotSame('prepared_with_assistant', $history->json('modified.action'));

        // A customer keeps no author, so only the time is checked: someone else who may see it logs a new one, not an old one.
        $second = $this->postJson('/api/v1/customers', ['name' => 'Kaldi'], $h)->assertCreated()->json('id');
        $old = $this->postJson('/api/v1/customers', ['name' => 'Yirgacheffe Union'], $h)->assertCreated()->json('id');
        $this->owner()->table('contacts')->where('id', $old)->update(['created_at' => now()->subMinutes(AssistEventController::FRESH_MINUTES + 1)]);
        $this->actingAs($this->member($company, 'accountant'), 'sanctum');
        $send('customer', $second)->assertCreated();
        $send('customer', $old)->assertUnprocessable()->assertJsonPath('type', 'SavedTooLongAgo');
    }

    public function test_the_time_allowed_is_the_same_whatever_zone_the_database_writes_in(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $account = fn (string $key) => $this->owner()->table('accounts')->where(['company_id' => $company, 'system_key' => $key])->value('id');
        $send = fn (string $type, string $id) => $this->postJson(self::ROUTE, ['kind' => 'prepared', 'subject_type' => $type, 'subject_id' => $id], $h);

        // The live database writes its times in Addis Ababa (+03:00) and the application keeps UTC. An invoice's, a
        // customer's and a product's time is written by the application, a journal entry's by the database: for each of
        // them the time allowed is the same fifteen minutes, not three hours more or less.
        DB::statement("SET TIME ZONE 'Africa/Addis_Ababa'");
        $saved = fn (): array => [
            'invoice' => $this->draft($company, 'invoices'),
            'journal_entry' => $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-04', 'memo' => 'Cash ' . Str::random(6), 'lines' => [
                ['account_id' => $account('bank'), 'debit' => '1000'], ['account_id' => $account('opening_balance_equity'), 'credit' => '1000'],
            ]], $h)->assertCreated()->json('id'),
            'customer' => $this->postJson('/api/v1/customers', ['name' => 'Customer ' . Str::random(6)], $h)->assertCreated()->json('id'),
            'product' => $this->postJson('/api/v1/items', ['name' => 'Service ' . Str::random(6), 'type' => 'service'], $h)->assertCreated()->json('id'),
        ];
        [$inTime, $late] = [$saved(), $saved()];

        $this->travel(AssistEventController::FRESH_MINUTES - 5)->minutes();
        foreach ($inTime as $type => $id) {
            $made = $send($type, $id)->assertCreated();
            // The event's own time is the moment the database logged it.
            $this->assertSame($this->owner()->table('assist_events')->where('id', $made->json('data.id'))
                ->selectRaw("to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at")->value('at'), $made->json('data.created_at'), $type);
        }
        $this->travel(10)->minutes();
        foreach ($late as $type => $id) {
            $send($type, $id)->assertUnprocessable()->assertJsonPath('type', 'SavedTooLongAgo');
        }
        $this->assertSame(count($inTime), $this->owner()->table('assist_events')->count());
        $this->assertCount(count($inTime), $this->audits($company));
    }

    /** @return list<object> the company's "prepared with the assistant" audit records, oldest first */
    private function audits(string $company): array
    {
        return $this->owner()->table('audit_log')->where(['company_id' => $company, 'action' => 'prepared_with_assistant'])->orderBy('id')->get()->all();
    }

    /**
     * A draft made through the API by whoever is signed in: an invoice, quote or sales order for a customer, or a bill
     * or expense from a supplier. Nothing is posted.
     *
     * @param 'invoices'|'quotes'|'sales-orders'|'bills'|'expenses' $path
     */
    private function draft(string $company, string $path): string
    {
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $sale = in_array($path, ['invoices', 'quotes', 'sales-orders'], true);
        $contact = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $contact, 'company_id' => $company, 'name' => 'Contact ' . Str::random(6), 'is_customer' => $sale, 'is_vendor' => ! $sale]);
        $accounts = $this->owner()->table('accounts')->where('company_id', $company);
        $line = ['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500',
            'account_id' => $sale ? (clone $accounts)->where('system_key', 'sales')->value('id') : (clone $accounts)->where('code', '6100')->value('id')];

        return (string) $this->postJson("/api/v1/{$path}", ['contact_id' => $contact, 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'lines' => [$line],
            ...match ($path) {
                'bills' => ['reference' => 'R-' . Str::random(6)],
                'expenses' => ['intent' => 'draft', 'payment_method' => 'cash', 'paid_from_account_id' => (clone $accounts)->where('system_key', 'bank')->value('id')],
                default => [],
            }], $h)->assertCreated()->json('id');
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }

    private function member(string $company, string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
