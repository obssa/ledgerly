<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 152: other balance sheet accounts that can pay bills. An owner or admin marks one (Owner's capital, a loan); a bill
 * paid from it settles as from the bank, with the account on the credit side and no bank taking part. Nobody else marks
 * one, no other kind of account is marked, and another company's account is never one.
 */
final class PayingAccountTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private string $supplier;

    private string $bill;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Addis Packaging PLC', 'tax_id' => '0001234567',
            'payout' => ['bank_name' => 'Commercial Bank of Ethiopia', 'account_number' => '1000123456789']], $this->h)->assertCreated()->json('id');
        $this->bill = $this->bill('1000');
    }

    public function test_a_bill_is_paid_from_a_marked_account_and_posts_to_it(): void
    {
        $capital = $this->account('3050');
        $refused = 'Choose a bank, cash or mobile-money account of this company, or one marked as an account that can pay bills.';
        $this->pay(['account_id' => $capital])->assertUnprocessable()->assertJsonPath('errors.account_id.0', $refused);

        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => true], $this->h)->assertOk()->assertJsonPath('pays_bills', true);
        $row = $this->owner()->table('audit_log')->where(['subject_id' => $capital, 'action' => 'updated'])->sole();
        $this->assertSame([['pays_bills' => false], ['pays_bills' => true]], [json_decode($row->before, true), json_decode($row->after, true)]);
        // Listed with the mark where the forms read the chart.
        $this->assertTrue(collect($this->getJson('/api/v1/accounts', $this->h)->json('data'))->firstWhere('id', $capital)['pays_bills']);

        // A payment planned for a later day still leaves from a bank, wallet or cash account.
        $this->postJson('/api/v1/scheduled-payments', ['contact_id' => $this->supplier, 'account_id' => $capital, 'pay_on' => '2099-01-05', 'method' => 'other',
            'currency' => 'ETB', 'bills' => [['bill_id' => $this->bill]]], $this->h)->assertUnprocessable()->assertJsonValidationErrors('account_id');

        // No cheque and no bank fee: no bank takes part.
        $this->pay(['account_id' => $capital, 'method' => 'cheque', 'cheque_number' => '000123'])->assertUnprocessable()->assertJsonValidationErrors('method');
        $this->pay(['account_id' => $capital, 'fee' => '10'])->assertUnprocessable()->assertJsonValidationErrors('fee');

        $paid = $this->pay(['account_id' => $capital])->assertCreated();
        $this->getJson("/api/v1/bills/{$this->bill}", $this->h)->assertJsonPath('status', 'paid')->assertJsonPath('amount_due', '0.00');
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $paid->json('journal_entry_id'))->get()->keyBy('account_id');
        $this->assertCount(2, $lines);
        $this->assertSame('1000.00', $lines[$this->account('2000')]->debit);
        $this->assertSame('1000.00', $lines[$capital]->credit);

        // It is not the bank's to carry out: the payment file leaves it out.
        $this->getJson('/api/v1/payments-made/bank-file?date=2026-11-12', $this->h)->assertOk()->assertJsonCount(0, 'rows')->assertJsonCount(0, 'missing');

        // The mark taken away, the payment stays as recorded and is reversed as any other; a new one is refused.
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => false], $this->h)->assertOk()->assertJsonPath('pays_bills', false);
        $this->postJson("/api/v1/payments-made/{$paid->json('id')}/reverse", ['date' => '2026-11-13', 'reason' => 'The owner did not pay it'], $this->h)->assertOk();
        $this->getJson("/api/v1/bills/{$this->bill}", $this->h)->assertJsonPath('amount_due', '1000.00');
        $this->pay(['account_id' => $capital])->assertUnprocessable()->assertJsonValidationErrors('account_id');
    }

    public function test_an_edited_payment_is_held_to_the_same_accounts_as_a_new_one(): void
    {
        // 147 + 152: editing a posted payment checks its account exactly as recording one does.
        $capital = $this->account('3050');
        $paid = $this->pay(['account_id' => $this->c['bank']])->assertCreated()->json('id');
        $edit = fn (array $over) => $this->putJson("/api/v1/payments-made/{$paid}", ['contact_id' => $this->supplier, 'account_id' => $capital,
            'payment_date' => '2026-11-12', 'method' => 'other', 'currency' => 'ETB', 'amount' => '1000',
            'allocations' => [['bill_id' => $this->bill, 'amount' => '1000']], 'reason' => 'The owner paid it', ...$over], $this->h);

        $edit([])->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => true], $this->h)->assertOk();
        $edit(['method' => 'cheque', 'cheque_number' => '000123'])->assertUnprocessable()->assertJsonValidationErrors('method');
        $edit(['fee' => '10'])->assertUnprocessable()->assertJsonValidationErrors('fee');
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $paid)->count(), 'refused edits write nothing');

        $edit([])->assertOk();
        $this->assertSame($capital, (string) $this->owner()->table('payments')->where('id', $paid)->value('account_id'));
        $entry = $this->owner()->table('payments')->where('id', $paid)->value('journal_entry_id');
        $this->assertSame('1000.00', $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $capital])->value('credit'));
        $this->assertSame(1, $this->owner()->table('payment_versions')->where('payment_id', $paid)->count());
    }

    public function test_several_bills_are_paid_from_a_marked_loan_in_one_run(): void
    {
        $loan = $this->postJson('/api/v1/accounts', ['code' => '2511', 'name' => 'Loan from Awash', 'type' => 'liability', 'kind' => 'loan', 'pays_bills' => true], $this->h)
            ->assertCreated()->assertJsonPath('pays_bills', true)->json('id');
        $second = $this->bill('500');
        $this->postJson('/api/v1/payments-made/batch', ['account_id' => $loan, 'payment_date' => '2026-11-12', 'method' => 'other', 'currency' => 'ETB',
            'bills' => [['bill_id' => $this->bill], ['bill_id' => $second]]], $this->h)->assertCreated();
        $this->assertSame('1500.00', (string) $this->owner()->table('journal_lines')->where('account_id', $loan)->sum('credit'));
    }

    public function test_only_kinds_it_makes_sense_for_are_marked(): void
    {
        $mark = fn (string $id) => $this->putJson("/api/v1/accounts/{$id}", ['pays_bills' => true], $this->h);
        foreach ([$this->account('6800'), $this->account('1200'), $this->account('2000'), $this->c['bank'], $this->account('1500')] as $id) {
            $mark($id)->assertUnprocessable()->assertJsonValidationErrors('pays_bills');
        }
        $this->postJson('/api/v1/accounts', ['code' => '6160', 'name' => 'Something', 'type' => 'expense', 'pays_bills' => true], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('pays_bills');

        // One that becomes another kind loses the mark, in the same audit record.
        $id = $this->postJson('/api/v1/accounts', ['code' => '1460', 'name' => 'Held by the agent', 'type' => 'asset', 'pays_bills' => true], $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$id}", ['kind' => 'tax_receivable'], $this->h)->assertOk()->assertJsonPath('pays_bills', false);
        $after = json_decode($this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'updated'])->value('after'), true);
        $this->assertEqualsCanonicalizing(['kind' => 'tax_receivable', 'pays_bills' => false], $after);
    }

    public function test_only_an_owner_or_admin_marks_one(): void
    {
        $capital = $this->account('3050');
        $this->getJson('/api/v1/chart', $this->h)->assertOk()->assertJsonPath('can.pays_bills', true);

        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->getJson('/api/v1/chart', $this->h)->assertOk()->assertJsonPath('can.manage', true)->assertJsonPath('can.pays_bills', false);
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => true], $this->h)->assertForbidden();
        $this->postJson('/api/v1/accounts', ['code' => '3060', 'name' => 'Partner', 'type' => 'equity', 'kind' => 'capital', 'pays_bills' => true], $this->h)->assertForbidden();
        // An accountant still renames it, the mark sent back as it is, and pays from one that is marked.
        $this->putJson("/api/v1/accounts/{$capital}", ['name' => "Owner's money", 'pays_bills' => false], $this->h)->assertOk();

        $this->actingAs($this->member('admin'), 'sanctum');
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => true], $this->h)->assertOk();

        $this->actingAs(User::query()->where('email', 'accountant@example.test')->sole(), 'sanctum');
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => false], $this->h)->assertForbidden();
        $this->pay(['account_id' => $capital])->assertCreated();
    }

    public function test_another_companys_marked_account_never_pays(): void
    {
        $capital = $this->account('3050');
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => true], $this->h)->assertOk();

        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $theirs = ['X-Company-Id' => $b['company']];
        $this->putJson("/api/v1/accounts/{$capital}", ['pays_bills' => false], $theirs)->assertNotFound();
        $this->postJson('/api/v1/payments-made', ['contact_id' => $b['supplier'], 'account_id' => $capital, 'payment_date' => '2026-11-12', 'method' => 'other',
            'currency' => 'ETB', 'amount' => '10'], $theirs)->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->assertSame([], collect($this->getJson('/api/v1/accounts', $theirs)->json('data'))->where('pays_bills', true)->all());
        $this->assertTrue((bool) $this->owner()->table('accounts')->where('id', $capital)->value('pays_bills'));
    }

    public function test_a_suppliers_default_account_is_what_bills_are_for(): void
    {
        $set = fn (string $id) => $this->putJson("/api/v1/suppliers/{$this->supplier}", ['default_expense_account_id' => $id], $this->h);
        foreach (['6800', '5000', '1300', '1500', '1400'] as $code) {
            $set($this->account($code))->assertOk();
        }
        foreach ([$this->account('1200'), $this->c['bank'], $this->account('2000')] as $id) {
            $set($id)->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
        }
        // One the database still keeps but the bill form no longer offers (here an account since archived) stays, and the
        // supplier is still saved with it. The database itself refuses a receivable, a bank or the payables account (167).
        $unused = $this->postJson('/api/v1/accounts', ['code' => '6985', 'name' => 'Old courier costs', 'type' => 'expense'], $this->h)->assertCreated()->json('id');
        $set($unused)->assertOk();
        $this->putJson("/api/v1/accounts/{$unused}", ['is_active' => false], $this->h)->assertOk();
        $this->putJson("/api/v1/suppliers/{$this->supplier}", ['default_expense_account_id' => $unused, 'phone' => '+251911000000'], $this->h)->assertOk();
        $set($this->account('5000'))->assertOk();
        $set($unused)->assertUnprocessable()->assertJsonValidationErrors('default_expense_account_id');
    }

    private function bill(string $amount): string
    {
        $id = $this->postJson('/api/v1/bills', ['contact_id' => $this->supplier, 'issue_date' => '2026-11-10', 'due_date' => '2026-11-25', 'currency' => 'ETB',
            'reference' => 'AP-' . Str::random(6), 'lines' => [['description' => 'Coffee bags', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->account('6800')]]],
            $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    /** @param array<string, mixed> $over */
    private function pay(array $over): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/payments-made', ['contact_id' => $this->supplier, 'payment_date' => '2026-11-12', 'method' => 'bank_transfer', 'currency' => 'ETB',
            'amount' => '1000', 'allocations' => [['bill_id' => $this->bill, 'amount' => '1000']], ...$over], $this->h);
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test");
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
