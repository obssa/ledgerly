<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Assist\BankLearning;
use App\Domain\Assist\Suggestions;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Suggestions learned from the company's own books (step 5 of the assistant): for a customer or supplier, the account
 * and tax their posted documents usually go to, the terms, the size of their documents and the last one; and for a
 * bank statement line, the account lines like it went to before. Read only, each part only when most documents agree,
 * the contact's own saved default first, only what the role may see, and only the company's own.
 */
final class AssistSuggestionTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/suggestions';

    private string $company;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        [, $this->company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
    }

    public function test_a_suppliers_usual_account_tax_and_amounts_come_from_their_posted_bills(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $this->bill($supplier, '2026-08-10', [['6300', '1000']]);
        $this->bill($supplier, '2026-09-10', [['6300', '1200']]);
        // One big line and a small one: the bill counts once, as its big line.
        $this->bill($supplier, '2026-10-10', [['6200', '100'], ['6300', '900']]);
        $this->bill($supplier, '2026-07-10', [['6100', '5000']]);
        $last = $this->bill($supplier, '2026-11-10', [['6300', '1100', 'Internet, November']]);
        // A draft and a void bill teach nothing.
        $this->bill($supplier, '2026-11-20', [['6100', '700']], post: false);
        $void = $this->bill($supplier, '2026-11-21', [['6100', '800']]);
        $this->postJson("/api/v1/bills/{$void}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $before = $this->written();

        $got = $this->ask('bill', $supplier)->json('data');
        $this->assertSame(5, $got['documents']);
        $this->assertSame(['id' => $this->account('6300'), 'uses' => 4, 'of' => 5, 'code' => '6300'], array_intersect_key($got['account'], array_flip(['id', 'uses', 'of', 'code'])));
        $this->assertSame(['id' => null, 'uses' => 5, 'of' => 5, 'name' => 'No tax'], $got['tax']);
        $this->assertSame(['currency' => 'ETB', 'low' => '1000.00', 'typical' => '1100.00', 'high' => '5000.00', 'of' => 5], $got['amounts']);
        $this->assertSame([$last, 'bill', '2026-11-10', '1100.00'], [$got['last']['id'], $got['last']['type'], $got['last']['date'], $got['last']['total']]);
        $this->assertSame([['item_id' => null, 'unit_id' => null, 'description' => 'Internet, November', 'quantity' => '1.00', 'unit_price' => '1100.00',
            'account_id' => $this->account('6300'), 'tax_rate_id' => null]], $got['last']['lines']);
        $this->assertNull($got['saved']['account']);
        $this->assertNull($got['terms']);

        // It only read.
        $this->assertSame($before, $this->written());
    }

    public function test_something_is_suggested_only_when_most_documents_agree(): void
    {
        $supplier = $this->supplier('Addis Packaging PLC');
        $this->bill($supplier, '2026-10-01', [['6800', '400']]);
        $one = $this->ask('bill', $supplier)->json('data');
        $this->assertSame(1, $one['documents']);
        $this->assertNull($one['account'], 'one bill is not a habit');
        $this->assertNull($one['amounts']);
        $this->assertNotNull($one['last'], 'the last one can still be copied');

        $this->bill($supplier, '2026-10-02', [['6100', '400']]);
        $this->assertNull($this->ask('bill', $supplier)->json('data.account'), 'half is not most');
        $this->bill($supplier, '2026-10-03', [['6800', '400']]);
        $this->assertSame([2, 3], [$this->ask('bill', $supplier)->json('data.account.uses'), $this->ask('bill', $supplier)->json('data.account.of')]);

        // Nothing at all from a supplier with no posted bill.
        $none = $this->ask('bill', $this->supplier('New supplier'))->json('data');
        $this->assertSame([0, null, null, null, null], [$none['documents'], $none['account'], $none['tax'], $none['amounts'], $none['last']]);
    }

    public function test_the_suppliers_saved_account_comes_first(): void
    {
        $supplier = $this->supplier('TotalEnergies Bole');
        foreach (['2026-09-01', '2026-10-01', '2026-11-01'] as $date) {
            $this->bill($supplier, $date, [['6100', '900']]);
        }
        $this->assertSame($this->account('6100'), $this->ask('bill', $supplier)->json('data.account.id'));

        $this->putJson("/api/v1/suppliers/{$supplier}", ['default_expense_account_id' => $this->account('6400')], $this->h)->assertOk();
        $got = $this->ask('bill', $supplier)->json('data');
        $this->assertNull($got['account'], 'the form already uses the saved one');
        $this->assertSame([$this->account('6400'), '6400'], [$got['saved']['account']['id'], $got['saved']['account']['code']]);
    }

    public function test_a_sales_form_learns_tax_and_terms_but_no_account(): void
    {
        $customer = $this->customer('Sheger Grand Hotel');
        $terms = $this->postJson('/api/v1/payment-terms', ['name' => 'Net 45', 'kind' => 'days', 'days' => 45], $this->h)->assertCreated()->json('id');
        foreach (['2026-09-01', '2026-10-01', '2026-11-01'] as $date) {
            $this->invoice($customer, $date, ['payment_terms_id' => $terms]);
        }
        $got = $this->ask('invoice', $customer)->json('data');
        $this->assertSame(3, $got['documents']);
        $this->assertNull($got['account'], 'a product brings its own account on a sale');
        $this->assertSame(['id' => $terms, 'uses' => 3, 'of' => 3, 'name' => 'Net 45'], $got['terms']);
        $this->assertSame('No tax', $got['tax']['name']);
        // A quote learns from the customer's invoices too.
        $this->assertSame(3, $this->ask('quote', $customer)->json('data.documents'));

        // The usual terms already being the customer's own, there is nothing to suggest.
        $this->putJson("/api/v1/customers/{$customer}", ['payment_terms_id' => $terms], $this->h)->assertOk();
        $this->assertNull($this->ask('invoice', $customer)->json('data.terms'));
    }

    public function test_a_part_dismissed_three_times_more_than_used_is_no_longer_offered(): void
    {
        $supplier = $this->supplier('Ethiopian Electric Utility');
        foreach (['2026-09-01', '2026-10-01', '2026-11-01'] as $date) {
            $this->bill($supplier, $date, [['6200', '2500']]);
        }
        $answer = fn (string $part, string $answer) => $this->postJson(self::ROUTE . '/answer', ['form' => 'bill', 'contact_id' => $supplier, 'part' => $part, 'answer' => $answer], $this->h);

        $answer('account', 'dismissed')->assertCreated()->assertExactJson(['data' => ['part' => 'account', 'answer' => 'dismissed']]);
        $answer('account', 'dismissed')->assertCreated();
        $this->assertNotNull($this->ask('bill', $supplier)->json('data.account'), 'twice is not enough');
        $answer('account', 'used')->assertCreated();
        $answer('account', 'dismissed')->assertCreated();
        $this->assertNotNull($this->ask('bill', $supplier)->json('data.account'), 'used once in between');
        $answer('account', 'dismissed')->assertCreated();
        $got = $this->ask('bill', $supplier)->json('data');
        $this->assertNull($got['account']);
        $this->assertNotNull($got['tax'], 'only the part dismissed');

        // Kept as the person's own events, naming the supplier and the part, never anything typed.
        $events = $this->owner()->table('assist_events')->where(['company_id' => $this->company, 'subject_id' => $supplier])->get();
        $this->assertCount(5, $events);
        $this->assertSame(['contact'], $events->pluck('subject_type')->unique()->values()->all());
        $this->assertSame(['{"part": "account"}'], $events->pluck('detail')->unique()->values()->all());
        $this->assertSame(0, $this->owner()->table('audit_log')->where('subject_id', $supplier)->where('action', 'like', '%suggest%')->count());

        // Someone else in the company is not affected by this person's answers.
        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->assertNotNull($this->ask('bill', $supplier)->json('data.account'));

        // What is sent is checked.
        foreach ([[['part' => 'total'], 'part'], [['answer' => 'maybe'], 'answer'], [['part' => ['account']], 'part']] as [$over, $field]) {
            $this->postJson(self::ROUTE . '/answer', ['form' => 'bill', 'contact_id' => $supplier, 'part' => 'tax', 'answer' => 'used', ...$over], $this->h)
                ->assertUnprocessable()->assertJsonValidationErrors($field);
        }
    }

    public function test_what_is_asked_is_checked_and_the_contact_must_be_of_the_right_kind(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $customer = $this->customer('Tomoca Cafe Bole');
        foreach ([[[], 'form'], [['form' => 'payment'], 'form'], [['form' => 'bill'], 'contact_id'], [['form' => 'bill', 'contact_id' => 'abc'], 'contact_id'],
            [['form' => ['bill'], 'contact_id' => $supplier], 'form']] as [$query, $field]) {
            $this->getJson(self::ROUTE . '?' . http_build_query($query), $this->h)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $customer]), $this->h)->assertNotFound();
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'invoice', 'contact_id' => $supplier]), $this->h)->assertNotFound();
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => (string) Str::uuid()]), $this->h)->assertNotFound();
    }

    public function test_only_what_the_role_may_see_and_write(): void
    {
        $supplier = $this->supplier('Yirgacheffe Coffee Farmers');
        $this->bill($supplier, '2026-10-01', [['6100', '300']]);
        $this->bill($supplier, '2026-10-02', [['6100', '300']]);
        foreach (['2026-10-03', '2026-10-04', '2026-10-05'] as $date) {
            $this->expense($supplier, $date, '6800', '50');
        }
        // The owner sees bills and expenses: five documents, most to office supplies.
        $this->assertSame([5, '6800'], [$this->ask('bill', $supplier)->json('data.documents'), $this->ask('bill', $supplier)->json('data.account.code')]);

        // Purchasing may write bills and see them, not expenses: only the two bills are read.
        $this->actingAs($this->member('purchasing'), 'sanctum');
        $this->assertSame([2, '6100'], [$this->ask('bill', $supplier)->json('data.documents'), $this->ask('bill', $supplier)->json('data.account.code')]);
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'expense', 'contact_id' => $supplier]), $this->h)->assertForbidden();
        $this->postJson(self::ROUTE . '/answer', ['form' => 'expense', 'contact_id' => $supplier, 'part' => 'tax', 'answer' => 'used'], $this->h)->assertForbidden();

        // Sales may not write a bill; a role with nothing but the assistant may write nothing.
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $supplier]), $this->h)->assertForbidden();
        $this->actingAs($this->member('custom'), 'sanctum');
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $supplier]), $this->h)->assertForbidden();
        $this->assertSame(0, $this->owner()->table('assist_events')->where('company_id', $this->company)->count());
    }

    public function test_nothing_is_suggested_while_the_assistant_is_switched_off(): void
    {
        $supplier = $this->supplier('Ethio Telecom');
        $switch = fn (bool $on) => $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => $on]], $this->h)->assertOk();
        $switch(false);
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $supplier]), $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->postJson(self::ROUTE . '/answer', ['form' => 'bill', 'contact_id' => $supplier, 'part' => 'tax', 'answer' => 'used'], $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $switch(true);
        config(['assistant.enabled' => false]);
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $supplier]), $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        config(['assistant.enabled' => true]);
        $this->ask('bill', $supplier);
    }

    public function test_another_companys_contacts_and_documents_are_never_read(): void
    {
        $ours = $this->supplier('Ethio Telecom');
        foreach (['2026-09-01', '2026-10-01'] as $date) {
            $this->bill($ours, $date, [['6300', '1000']]);
        }
        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $theirs = $this->postJson('/api/v1/suppliers', ['name' => 'Ethio Telecom'], $hb)->assertCreated()->json('id');

        // B's owner asking about A's supplier, in B: not found. In A: not a member.
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $ours]), $hb)->assertNotFound();
        $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $ours]), $this->h)->assertForbidden()->assertJsonPath('type', 'NotAMember');
        $this->postJson(self::ROUTE . '/answer', ['form' => 'bill', 'contact_id' => $ours, 'part' => 'tax', 'answer' => 'dismissed'], $hb)->assertNotFound();
        // B's own supplier of the same name: none of A's bills.
        $own = $this->getJson(self::ROUTE . '?' . http_build_query(['form' => 'bill', 'contact_id' => $theirs]), $hb)->assertOk();
        $this->assertSame(0, $own->json('data.documents'));
        $this->assertNull($own->json('data.last'));
        $this->assertSame(0, $this->owner()->table('assist_events')->count());
    }

    public function test_a_statement_line_is_given_the_account_lines_like_it_went_to(): void
    {
        $bank = $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => 'bank'])->value('id');
        $csv = "Date,Description,Amount\n"
            . "01/09/2026,TELEBIRR ETHIO TELECOM 0911,-900.00\n"
            . "01/10/2026,Telebirr Ethio Telecom 0912,-950.00\n"
            . "01/11/2026,TELEBIRR ETHIO TELECOM 0913,-910.00\n"
            . "02/11/2026,Transfer ETHIO TELECOM refund,300.00\n"
            . "03/11/2026,TOTAL BOLE FUEL 55,-2000.00\n"
            . "05/12/2026,TELEBIRR ETHIO TELECOM 0914,-930.00\n"
            . "06/12/2026,TOTAL BOLE FUEL 56,-2100.00\n"
            . "07/12/2026,Transfer from Sheger Grand Hotel,5000.00\n";
        $this->postJson("/api/v1/bank-accounts/{$bank}/statements", ['csv' => $csv], $this->h)->assertCreated();
        $lines = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines", $this->h)->assertOk()->json('data'))->keyBy('description');
        foreach (['TELEBIRR ETHIO TELECOM 0911', 'Telebirr Ethio Telecom 0912', 'TELEBIRR ETHIO TELECOM 0913'] as $d) {
            $this->postJson("/api/v1/statement-lines/{$lines[$d]['id']}/categorise", ['account_id' => $this->account('6300')], $this->h)->assertOk();
        }
        $this->postJson("/api/v1/statement-lines/{$lines['Transfer ETHIO TELECOM refund']['id']}/categorise", ['account_id' => $this->account('6300')], $this->h)->assertOk();
        $this->postJson("/api/v1/statement-lines/{$lines['TOTAL BOLE FUEL 55']['id']}/categorise", ['account_id' => $this->account('6400')], $this->h)->assertOk();

        $now = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines?status=all", $this->h)->assertOk()->json('data'))->keyBy('description');
        // Three lines like it went out to 6300; the refund came in, so it is not counted.
        $learned = $now['TELEBIRR ETHIO TELECOM 0914']['learned'];
        $this->assertSame([$this->account('6300'), '6300', 3, 3, 'telebirr ethio telecom'],
            [$learned['account']['id'], $learned['account']['code'], $learned['uses'], $learned['of'], $learned['words']]);
        // One fuel line is not a habit; nothing like the hotel's transfer was categorised before.
        $this->assertNull($now['TOTAL BOLE FUEL 56']['learned']);
        $this->assertNull($now['Transfer from Sheger Grand Hotel']['learned']);
        // A line already explained carries none.
        $this->assertNull($now['TELEBIRR ETHIO TELECOM 0911']['learned']);

        // A bank rule that fits the line comes first: no learned account beside it.
        $this->postJson('/api/v1/bank-rules', ['name' => 'Telecom', 'contains' => 'ethio telecom', 'direction' => 'out', 'target_account_id' => $this->account('6300')], $this->h)->assertCreated();
        $ruled = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines", $this->h)->json('data'))->keyBy('description')['TELEBIRR ETHIO TELECOM 0914'];
        $this->assertNotNull($ruled['rule']);
        $this->assertNull($ruled['learned']);

        // Switched off, the list is as before, with nothing learned.
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->owner()->table('bank_rules')->where('company_id', $this->company)->update(['is_active' => false]);
        $off = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines", $this->h)->assertOk()->json('data'))->keyBy('description');
        $this->assertNull($off['TELEBIRR ETHIO TELECOM 0914']['learned']);
    }

    public function test_a_categorisation_undone_or_split_teaches_nothing(): void
    {
        $bank = $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => 'bank'])->value('id');
        $csv = "Date,Description,Amount\n01/09/2026,ADDIS PACKAGING 1,-400.00\n01/10/2026,ADDIS PACKAGING 2,-400.00\n01/11/2026,ADDIS PACKAGING 3,-400.00\n05/12/2026,ADDIS PACKAGING 4,-400.00\n";
        $this->postJson("/api/v1/bank-accounts/{$bank}/statements", ['csv' => $csv], $this->h)->assertCreated();
        $lines = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines", $this->h)->json('data'))->keyBy('description');
        $this->postJson("/api/v1/statement-lines/{$lines['ADDIS PACKAGING 1']['id']}/categorise", ['account_id' => $this->account('6800')], $this->h)->assertOk();
        $this->postJson("/api/v1/statement-lines/{$lines['ADDIS PACKAGING 2']['id']}/categorise", ['account_id' => $this->account('6800')], $this->h)->assertOk();
        $this->postJson("/api/v1/statement-lines/{$lines['ADDIS PACKAGING 2']['id']}/undo", ['reason' => 'Wrong account'], $this->h)->assertOk();
        $this->postJson("/api/v1/statement-lines/{$lines['ADDIS PACKAGING 3']['id']}/split", ['parts' => [
            ['account_id' => $this->account('6800'), 'amount' => '300.00'], ['account_id' => $this->account('6100'), 'amount' => '100.00']]], $this->h)->assertOk();

        $now = collect($this->getJson("/api/v1/bank-accounts/{$bank}/statement-lines", $this->h)->json('data'))->keyBy('description');
        $this->assertNull($now['ADDIS PACKAGING 4']['learned'], 'one plain categorisation is left, and one is not a habit');
    }

    public function test_payee_words_are_compared_without_what_every_bank_line_says(): void
    {
        $this->assertSame(['ethio', 'telebirr', 'telecom'], BankLearning::words('TELEBIRR Payment to ETHIO TELECOM ref 0912, Nov'));
        $this->assertSame([], BankLearning::words('Transfer 12/11 ref 99'));
        $this->assertTrue(BankLearning::sameWords(['ethio', 'telecom'], ['ethio', 'telebirr', 'telecom']));
        $this->assertFalse(BankLearning::sameWords(['electric', 'ethio'], ['ethio', 'telecom']));
        $this->assertSame('ethio telecom', BankLearning::shared('Ethio Telecom 0914', ['telebirr ethio telecom 0911', 'ethio telecom monthly']));
        $this->assertNull(BankLearning::shared('ABC 1', ['abc 2']));
        $this->assertSame(Suggestions::AT_LEAST, 2);
    }

    // ---- fixtures ----

    private function ask(string $form, string $contact): TestResponse
    {
        return $this->getJson(self::ROUTE . '?' . http_build_query(['form' => $form, 'contact_id' => $contact]), $this->h)->assertOk();
    }

    private function supplier(string $name): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    private function customer(string $name): string
    {
        return (string) $this->postJson('/api/v1/customers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    /** A bill with the lines given (account code, amount, description), posted unless asked not to. */
    private function bill(string $supplier, string $date, array $lines, bool $post = true): string
    {
        $id = (string) $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'reference' => 'R-' . Str::random(8),
            'lines' => array_map(fn (array $l) => ['description' => $l[2] ?? 'Line', 'quantity' => '1', 'unit_price' => $l[1], 'account_id' => $this->account($l[0])], $lines)], $this->h)
            ->assertCreated()->json('id');
        if ($post) {
            $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();
        }

        return $id;
    }

    private function expense(string $supplier, string $date, string $code, string $amount): string
    {
        return (string) $this->postJson('/api/v1/expenses', ['contact_id' => $supplier, 'issue_date' => $date, 'currency' => 'ETB', 'payment_method' => 'cash',
            'paid_from_account_id' => $this->account('1000'),
            'lines' => [['description' => 'Supplies', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account($code)]]], $this->h)
            ->assertCreated()->json('id');
    }

    private function invoice(string $customer, string $date, array $over = []): string
    {
        $sales = $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => 'sales'])->value('id');
        $id = (string) $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => $date, 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '2', 'unit_price' => '500', 'account_id' => $sales]], ...$over], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'code' => $code])->value('id');
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['documents', 'document_lines', 'contacts', 'audit_log', 'assist_events', 'journal_entries'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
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

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
