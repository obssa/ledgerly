<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\AssistLookupController;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The assistant's lookup of a document by its number ("open invoice INV-0012", "bill 45"). It reads only: it names the
 * documents of this company that carry the number, of the kinds the person's role may open, and writes nothing. It
 * asks for assistant.use first, then for the permission of the kind's own page.
 */
final class AssistLookupTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/documents';

    public function test_a_document_is_found_by_its_number_as_typed_or_by_its_figure(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $twelve = $this->numbered($this->draft($company, 'invoices'), 'INV-2026-0012');
        $oneTwelve = $this->numbered($this->draft($company, 'invoices'), 'INV-2026-0112');
        $quote = $this->numbered($this->draft($company, 'quotes'), 'QUO-0012');
        $bill = $this->numbered($this->draft($company, 'bills'), 'BILL-2026-0007');
        $this->owner()->table('documents')->where('id', $bill)->update(['reference' => 'SUP/4471-b']);
        $before = $this->written();
        $ask = fn (array $q) => $this->getJson(self::ROUTE . '?' . http_build_query($q), $h)->assertOk();
        $ids = fn (array $q) => array_column($ask($q)->json('data'), 'id');

        // The number as the app writes it, capitals or not: that document and no other.
        $found = $ask(['number' => 'inv-2026-0012']);
        $this->assertSame([$twelve], array_column($found->json('data'), 'id'));
        $this->assertFalse($found->json('more'));
        $this->assertSame(['id', 'type', 'number', 'reference', 'issue_date', 'status', 'contact'], array_keys($found->json('data.0')));
        $this->assertSame(['invoice', 'INV-2026-0012', null, '2026-11-05', 'draft'],
            [$found->json('data.0.type'), $found->json('data.0.number'), $found->json('data.0.reference'), $found->json('data.0.issue_date'), $found->json('data.0.status')]);
        $this->assertStringStartsWith('Contact ', (string) $found->json('data.0.contact'));

        // Only the figure, as people say it: every kind whose number ends in that figure, and 0112 is not 12.
        $this->assertEqualsCanonicalizing([$twelve, $quote], $ids(['number' => '12']));
        $this->assertEqualsCanonicalizing([$twelve, $quote], $ids(['number' => '0012']));
        $this->assertSame([$oneTwelve], $ids(['number' => '112']));
        $this->assertSame([$bill], $ids(['number' => '7']));
        $this->assertSame([], $ids(['number' => '2']));         // part of a figure is not the figure
        $this->assertSame([], $ids(['number' => '2026']));      // nor is the year inside the number

        // The kind, when it was said.
        $this->assertSame([$twelve], $ids(['number' => '12', 'type' => 'invoice']));
        $this->assertSame([$quote], $ids(['number' => '12', 'type' => 'quote']));
        $this->assertSame([], $ids(['number' => '12', 'type' => 'bill']));

        // A document is also known by their number on it, as a whole: the supplier's invoice number on a bill, the
        // customer's reference on a quote. Never by a part of it, and a kind that was named is still the only kind.
        $byReference = $ask(['number' => 'sup/4471-B']);
        $this->assertSame([[$bill, 'bill', 'SUP/4471-b']], array_map(fn (array $d) => [$d['id'], $d['type'], $d['reference']], $byReference->json('data')));
        $this->owner()->table('documents')->where('id', $quote)->update(['reference' => 'ONLY-A-QUOTE']);
        $byTheirs = $ask(['number' => 'only-a-quote']);
        $this->assertSame([[$quote, 'quote', 'QUO-0012', 'ONLY-A-QUOTE']], array_map(fn (array $d) => [$d['id'], $d['type'], $d['number'], $d['reference']], $byTheirs->json('data')));
        $this->assertSame([], $ids(['number' => 'ONLY-A']));
        $this->assertSame([], $ids(['number' => 'ONLY-A-QUOTE', 'type' => 'invoice']));

        // Nothing in what was typed is a wildcard, and part of a number is not the number.
        $this->assertSame([], $ids(['number' => 'INV_2026_0012']));
        $this->assertSame([], $ids(['number' => 'INV-2026']));
        $this->assertSame([], $ids(['number' => 'NV-2026-0012']));
        $this->assertSame([], $ids(['number' => 'INV-9999']));

        // It only read: nothing was written anywhere it could have been.
        $this->assertSame($before, $this->written());
    }

    public function test_no_more_than_a_few_are_named_and_it_says_when_there_are_more(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $kinds = ['invoices' => 'INV', 'quotes' => 'QUO', 'sales-orders' => 'SO', 'bills' => 'BILL'];
        $made = 0;
        foreach ($kinds as $path => $prefix) {
            foreach (['A', 'B', 'C'] as $series) {
                $this->numbered($this->draft($company, $path), "{$prefix}-{$series}-0005");
                $made++;
            }
        }
        $this->assertGreaterThan(AssistLookupController::LIMIT, $made);

        $found = $this->getJson(self::ROUTE . '?number=5', $h)->assertOk();
        $this->assertCount(AssistLookupController::LIMIT, $found->json('data'));
        $this->assertTrue($found->json('more'));
        $one = $this->getJson(self::ROUTE . '?number=5&type=quote', $h)->assertOk();
        $this->assertCount(3, $one->json('data'));
        $this->assertFalse($one->json('more'));
    }

    public function test_what_is_sent_is_checked(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $this->numbered($this->draft($company, 'invoices'), 'INV-2026-0012');

        $bad = [
            [[], 'number'],
            [['number' => ''], 'number'],
            [['number' => '%'], 'number'],
            [['number' => 'INV-%'], 'number'],
            [['number' => 'INV 2026 0012'], 'number'],
            [['number' => "12' OR '1'='1"], 'number'],
            [['number' => '12; DROP TABLE documents'], 'number'],
            [['number' => '.*'], 'number'],
            [['number' => '(12|13)'], 'number'],
            [['number' => '-12'], 'number'],
            [['number' => str_repeat('1', 41)], 'number'],
            [['number' => ['12']], 'number'],
            [['number' => '12', 'type' => 'payment'], 'type'],
            [['number' => '12', 'type' => 'documents'], 'type'],
            [['number' => '12', 'type' => ['invoice']], 'type'],
        ];
        foreach ($bad as [$query, $field]) {
            $this->getJson(self::ROUTE . '?' . http_build_query($query), $h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        // The longest number allowed is read, and finds nothing.
        $this->getJson(self::ROUTE . '?number=' . str_repeat('1', 40), $h)->assertOk()->assertExactJson(['data' => [], 'more' => false]);
    }

    public function test_only_the_kinds_the_role_may_open_are_named(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->numbered($this->draft($company, 'invoices'), 'INV-0012');
        $quote = $this->numbered($this->draft($company, 'quotes'), 'QUO-0012');
        $bill = $this->numbered($this->draft($company, 'bills'), 'BILL-0012');
        $expense = $this->numbered($this->draft($company, 'expenses'), 'EXP-0012');
        $this->owner()->table('documents')->where('id', $bill)->update(['reference' => 'SUP-4471']);
        $ask = fn (array $q) => $this->getJson(self::ROUTE . '?' . http_build_query($q), $h);
        $ids = fn (array $q) => array_column($ask($q)->assertOk()->json('data'), 'id');

        // The owner may open every kind.
        $this->assertEqualsCanonicalizing([$invoice, $quote, $bill, $expense], $ids(['number' => '12']));

        // Sales: the sales documents and nothing of purchases, by number, by figure or by a supplier's reference.
        $this->actingAs($this->member($company, 'sales'), 'sanctum');
        $this->getJson("/api/v1/bills/{$bill}", $h)->assertForbidden();
        $this->assertEqualsCanonicalizing([$invoice, $quote], $ids(['number' => '12']));
        $this->assertSame([], $ids(['number' => 'BILL-0012']));
        $this->assertSame([], $ids(['number' => 'SUP-4471']));
        $this->assertSame([], $ids(['number' => 'EXP-0012']));
        // A kind that was named is refused as its own page refuses it, whether such a document exists or not.
        $refused = $ask(['number' => '12', 'type' => 'bill'])->assertForbidden();
        $this->assertStringContainsString('bills.view', (string) $refused->json('message'));
        $ask(['number' => '9999', 'type' => 'expense'])->assertForbidden();
        $this->assertStringNotContainsString($bill, (string) $refused->getContent());

        // Purchasing: bills, and nothing of sales or of expenses.
        $this->actingAs($this->member($company, 'purchasing'), 'sanctum');
        $this->getJson("/api/v1/invoices/{$invoice}", $h)->assertForbidden();
        $this->assertSame([$bill], $ids(['number' => '12']));
        $this->assertSame([$bill], $ids(['number' => 'SUP-4471']));
        $this->assertSame([], $ids(['number' => 'INV-0012']));
        $ask(['number' => '12', 'type' => 'invoice'])->assertForbidden();
        $ask(['number' => '12', 'type' => 'expense'])->assertForbidden();

        // A role that may open none of them is answered with nothing.
        $this->actingAs($this->member($company, 'custom'), 'sanctum');
        $ask(['number' => '12'])->assertOk()->assertExactJson(['data' => [], 'more' => false]);
        $ask(['number' => '12', 'type' => 'invoice'])->assertForbidden();
    }

    public function test_another_companys_documents_are_never_found(): void
    {
        [$ownerB, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $theirs = $this->numbered($this->draft($b, 'invoices'), 'INV-THEIRS-0077');
        $theirBill = $this->numbered($this->draft($b, 'bills'), 'BILL-THEIRS-0077');
        $this->owner()->table('documents')->where('id', $theirBill)->update(['reference' => 'ONLY-B-REF']);
        [, $a] = $this->company('a@example.test', 'Abyssinia Coffee');
        $ours = $this->numbered($this->draft($a, 'invoices'), 'INV-OURS-0077');
        $ha = ['X-Company-Id' => $a, 'Accept' => 'application/json'];
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];

        // Company A's owner, working in company A: B's numbers find nothing, and the figure both share finds A's alone.
        foreach (['INV-THEIRS-0077', 'BILL-THEIRS-0077', 'ONLY-B-REF'] as $number) {
            $this->getJson(self::ROUTE . '?number=' . $number, $ha)->assertOk()->assertExactJson(['data' => [], 'more' => false]);
        }
        $shared = $this->getJson(self::ROUTE . '?number=77', $ha)->assertOk();
        $this->assertSame([$ours], array_column($shared->json('data'), 'id'));
        foreach ([$theirs, $theirBill, 'THEIRS', 'ONLY-B-REF'] as $ofB) {
            $this->assertStringNotContainsString($ofB, (string) $shared->getContent());
        }
        // And A's owner has no place in company B at all.
        $this->getJson(self::ROUTE . '?number=77', $hb)->assertForbidden()->assertJsonPath('type', 'NotAMember');

        // Control: B's owner finds B's own, and nothing of A's.
        $this->actingAs($ownerB, 'sanctum');
        $own = $this->getJson(self::ROUTE . '?number=77', $hb)->assertOk();
        $this->assertEqualsCanonicalizing([$theirs, $theirBill], array_column($own->json('data'), 'id'));
        $this->assertStringNotContainsString($ours, (string) $own->getContent());
        $this->getJson(self::ROUTE . '?number=ONLY-B-REF', $hb)->assertOk()->assertJsonPath('data.0.id', $theirBill);
        $this->getJson(self::ROUTE . '?number=INV-OURS-0077', $hb)->assertOk()->assertExactJson(['data' => [], 'more' => false]);
    }

    public function test_nothing_is_looked_up_while_the_assistant_is_switched_off(): void
    {
        [, $company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $company, 'Accept' => 'application/json'];
        $invoice = $this->numbered($this->draft($company, 'invoices'), 'INV-0012');
        $ask = fn () => $this->getJson(self::ROUTE . '?number=12', $h);
        $switch = fn (bool $on) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $h)->json('version'), 'assistant' => ['enabled' => $on]], $h)->assertOk();

        // Switched off by the company: refused before anything is read, even a request that names nothing.
        $switch(false);
        $ask()->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->getJson(self::ROUTE, $h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');

        // Switched off for every company by the deployment, whatever the company chose.
        $switch(true);
        config(['assistant.enabled' => false]);
        $off = $ask()->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->assertStringNotContainsString($invoice, (string) $off->getContent());

        config(['assistant.enabled' => true]);
        $this->assertSame([$invoice], array_column($ask()->assertOk()->json('data'), 'id'));
    }

    /** @return array<string, int> how many rows there are wherever a lookup could have left something */
    private function written(): array
    {
        return collect(['documents', 'document_lines', 'contacts', 'audit_log', 'assist_events', 'journal_entries'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    /** Gives a draft the number the test asks about (arranged as the owner: a fixture, not something the app does). */
    private function numbered(string $id, string $number): string
    {
        $this->assertSame(1, $this->owner()->table('documents')->where('id', $id)->update(['number' => $number]));

        return $id;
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
