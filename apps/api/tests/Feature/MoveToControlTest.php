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
 * An old balance on a sub-account under accounts payable or receivable, moved onto the control account for one supplier
 * or customer (MoveToControl).
 *
 * The case it was built for: a bill of 2,000,000.00 from Global CARS dealers, and 1,000,000.00 paid by a journal that
 * debited sub-account 20001 under accounts payable, where the supplier's account never read it. The move posts one
 * manual journal (Cr 20001, Dr accounts payable for the supplier), which shows as 1,000,000.00 not applied; applied to
 * the bill, the bill owes 1,000,000.00. Sub-accounts under a control account are refused since 135, so the old one is
 * arranged as the owner (CompanyFixtures::oldSubAccount).
 */
final class MoveToControlTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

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

    private function system(string $key, ?string $company = null): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $company ?? $this->c['company'], 'system_key' => $key])->value('id');
    }

    /** An old sub-account under a control account, holding $amount on the $column side (a journal of 12 Nov against equity). */
    private function oldBalance(string $control, string $code, string $name, string $column, string $amount): string
    {
        $id = $this->oldSubAccount($this->c['company'], $code, $name, $control === 'accounts_payable' ? 'liability' : 'asset', null, $this->system($control));
        if ($amount !== '0') {
            $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => "Entered on {$code} by journal", 'lines' => [
                ['account_id' => $id, $column => $amount], ['account_id' => $this->c['equity'], ($column === 'debit' ? 'credit' : 'debit') => $amount],
            ]], $this->h)->assertCreated();
        }

        return $id;
    }

    private function supplierNamed(string $name): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name], $this->h)->assertCreated()->json('id');
    }

    /** @param array<string, mixed> $body */
    private function move(string $account, array $body, ?array $headers = null): TestResponse
    {
        return $this->postJson("/api/v1/accounts/{$account}/move-to-control", $body, $headers ?? $this->h);
    }

    /** @return array<string, mixed> one side of the payables and receivables check at the date */
    private function check(string $side, string $asOf = '2026-11-30'): array
    {
        return collect($this->getJson("/api/v1/reports/payables-receivables-check?as_of={$asOf}", $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
    }

    /** @return array<string, mixed> the supplier's or customer's row of the ageing at the date */
    private function ageing(string $report, string $contact, string $asOf = '2026-11-30'): array
    {
        return collect($this->getJson("/api/v1/reports/{$report}?as_of={$asOf}", $this->h)->assertOk()->json('rows'))->firstWhere('contact_id', $contact) ?? [];
    }

    private function balanceOf(string $account): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    public function test_a_payment_entered_on_a_sub_account_is_moved_to_the_supplier_and_applied_to_the_bill(): void
    {
        $supplier = $this->supplierNamed('Global CARS dealers');
        $bill = $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'reference' => 'GC-1',
            'lines' => [['description' => 'Vehicles', 'quantity' => '1', 'unit_price' => '2000000', 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();
        $sub = $this->oldBalance('accounts_payable', '20001', 'Global CARS dealers', 'debit', '1000000');

        // Before: the supplier's account shows the whole bill, and the sub-account is a finding of the check and the chart.
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()->assertJsonPath('owes', '2000000.00')->assertJsonPath('not_applied', '0.00')
            ->assertJsonPath('open_balance', '2000000.00');
        $before = $this->check('payable');
        $this->assertSame([[$sub, '-1000000.00']], array_map(fn ($a) => [$a['account_id'], $a['balance']], $before['sub_accounts']));
        $attention = collect($this->getJson('/api/v1/chart', $this->h)->assertOk()->json('needs_attention'))->firstWhere('id', $sub);
        $this->assertSame('payable', $attention['move_to']);
        $this->assertStringContainsString('Move to Accounts payable', $attention['fix']);

        // What the form is offered: the balance, what it becomes, and the supplier called exactly what the sub-account is.
        $this->getJson("/api/v1/accounts/{$sub}/move-to-control", $this->h)->assertOk()->assertJsonPath('side', 'payable')->assertJsonPath('label', 'Accounts payable')
            ->assertJsonPath('balance', '1000000.00')->assertJsonPath('amount', '1000000.00')->assertJsonPath('direction', 'credit')->assertJsonPath('contact.id', $supplier);

        $moved = $this->move($sub, ['contact_id' => $supplier, 'date' => '2026-11-15'])->assertCreated()
            ->assertJsonPath('source_type', 'manual')->assertJsonPath('date', '2026-11-15')->assertJsonPath('total', '1000000.00')
            ->assertJsonPath('memo', 'Moved from 20001 Global CARS dealers to Accounts payable for Global CARS dealers')
            ->assertJsonPath('moved.status', 'posted')->assertJsonPath('moved.amount', '1000000.00')->assertJsonPath('moved.balance_left', '0.00')
            ->assertJsonPath('moved.side', 'payable')->assertJsonPath('moved.direction', 'credit')->assertJsonPath('moved.contact.id', $supplier)
            ->assertJsonPath('moved.item.amount_open', '1000000.00');
        // One journal: the amount leaves 20001 and goes on accounts payable for the supplier, on the same side.
        $lines = collect($moved->json('lines'))->map(fn ($l) => [$l['account_id'], $l['debit'], $l['credit'], $l['contact_id']])->all();
        $this->assertSame([[$sub, '0.00', '1000000.00', null], [$this->system('accounts_payable'), '1000000.00', '0.00', $supplier]], $lines);
        $this->assertSame($moved->json('id'), $moved->json('moved.entry_id'));
        $item = $this->owner()->table('journal_open_items')->where('id', $moved->json('moved.item.id'))->sole();
        $this->assertSame([$supplier, 'payable', 'credit', '1000000.00', '2026-11-15'], [$item->contact_id, $item->side, $item->direction, (string) $item->amount_open, (string) $item->item_date]);
        $this->assertSame('0.00', $this->balanceOf($sub));

        // After: not applied on the supplier's account, in the ageing and on the supplier; the check has no sub-account left.
        $row = $this->ageing('ap-ageing', $supplier);
        $this->assertSame(['-1000000.00', '0.00', '1000000.00'], [$row['not_applied'], $row['other'], $row['total']]);
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()->assertJsonPath('owes', '2000000.00')->assertJsonPath('not_applied', '1000000.00')
            ->assertJsonPath('open_balance', '1000000.00');
        $listed = collect($this->getJson('/api/v1/suppliers', $this->h)->assertOk()->json('data'))->firstWhere('id', $supplier);
        $this->assertSame(['2000000.00', '1000000.00', '1000000.00'], [$listed['owes'], $listed['not_applied'], $listed['open_balance']]);
        $after = $this->check('payable');
        $this->assertSame([[], $before['difference'], $before['contacts']], [$after['sub_accounts'], $after['difference'], $after['contacts']]);
        $this->assertNotContains($supplier, array_column($after['contacts'], 'contact_id'), 'the ledger and the open items of the supplier agree');

        // The audit record, on the account.
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'moved_to_control', 'subject_id' => $sub])->sole();
        $said = json_decode((string) $audit->after, true);
        $this->assertSame(['account', '1000000.00', 'Global CARS dealers', $moved->json('id'), 'posted', '0.00'],
            [$audit->subject_type, $said['amount'], $said['contact'], $said['journal_entry_id'], $said['status'], $said['balance']]);
        $this->assertNotEmpty($said['journal_entry']);

        // Applied to the bill: the bill owes 1,000,000.00 and nothing waits.
        $this->postJson('/api/v1/open-items/apply', ['credit' => ['type' => 'journal', 'id' => $moved->json('moved.item.id')],
            'targets' => [['type' => 'bill', 'id' => $bill, 'amount' => '1000000']], 'date' => '2026-11-16'], $this->h)->assertOk();
        $this->assertSame('1000000.00', (string) $this->owner()->table('documents')->where('id', $bill)->value('amount_due'));
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()->assertJsonPath('owes', '1000000.00')->assertJsonPath('not_applied', '0.00')
            ->assertJsonPath('open_balance', '1000000.00');

        // While the journal's item is applied, the bill is neither voided nor edited, and says which journal to un-apply.
        $refused = $this->postJson("/api/v1/bills/{$bill}/void", ['reason' => 'Entered twice'], $this->h)->assertUnprocessable();
        $this->assertStringContainsString('has 1,000,000.00 applied from journal ', (string) $refused->json('message'));
        $this->assertStringEndsWith(': un-apply it first.', (string) $refused->json('message'));
        $this->assertSame($refused->json('message'), $this->getJson("/api/v1/bills/{$bill}", $this->h)->assertOk()->json('correct_blocked'));

        // Nothing is left on 20001, so it archives.
        $this->putJson("/api/v1/accounts/{$sub}", ['is_active' => false], $this->h)->assertOk();
        $this->assertFalse((bool) $this->owner()->table('accounts')->where('id', $sub)->value('is_active'));
    }

    public function test_part_of_a_balance_is_moved_and_never_more_than_it_holds(): void
    {
        $supplier = $this->c['supplier'];
        $sub = $this->oldBalance('accounts_payable', '20002', 'Old supplier balances', 'debit', '1000');
        // No supplier is called that and its lines name no one: nothing is suggested.
        $this->getJson("/api/v1/accounts/{$sub}/move-to-control", $this->h)->assertOk()->assertJsonPath('contact', null);

        $this->move($sub, ['contact_id' => $supplier, 'amount' => '1000.01'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->move($sub, ['contact_id' => $supplier, 'amount' => '0'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->move($sub, ['contact_id' => $supplier, 'amount' => '400', 'date' => '2026-11-15', 'memo' => 'Part of the old balance'])->assertCreated()
            ->assertJsonPath('memo', 'Part of the old balance')->assertJsonPath('moved.amount', '400.00')->assertJsonPath('moved.balance_left', '600.00');
        $this->assertSame('600.00', $this->balanceOf($sub));
        $this->assertSame([[$sub, '-600.00']], array_map(fn ($a) => [$a['account_id'], $a['balance']], $this->check('payable')['sub_accounts']));
        $this->move($sub, ['contact_id' => $supplier, 'amount' => '600.01'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        // The rest, with no amount given: the whole balance.
        $this->move($sub, ['contact_id' => $supplier, 'date' => '2026-11-15'])->assertCreated()->assertJsonPath('moved.amount', '600.00')->assertJsonPath('moved.balance_left', '0.00');
        // The fixture's supplier is owed 400.00 and held 90.00 not applied: now 1,090.00 waits.
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()->assertJsonPath('owes', '400.00')->assertJsonPath('not_applied', '1090.00')
            ->assertJsonPath('open_balance', '-690.00');
        // Nothing is left to move.
        $this->move($sub, ['contact_id' => $supplier])->assertUnprocessable()->assertJsonValidationErrors('account');
    }

    public function test_a_balance_the_other_way_and_one_under_accounts_receivable_keep_their_side(): void
    {
        // A credit balance under accounts payable is owed to the supplier.
        $owed = $this->oldBalance('accounts_payable', '20003', 'Owed by journal', 'credit', '250');
        $this->getJson("/api/v1/accounts/{$owed}/move-to-control", $this->h)->assertOk()->assertJsonPath('balance', '-250.00')->assertJsonPath('amount', '250.00')->assertJsonPath('direction', 'owed');
        $moved = $this->move($owed, ['contact_id' => $this->c['supplier'], 'date' => '2026-11-15'])->assertCreated()->assertJsonPath('moved.direction', 'owed');
        $this->assertSame([[$owed, '250.00', '0.00'], [$this->system('accounts_payable'), '0.00', '250.00']],
            collect($moved->json('lines'))->map(fn ($l) => [$l['account_id'], $l['debit'], $l['credit']])->all());
        $this->getJson("/api/v1/suppliers/{$this->c['supplier']}", $this->h)->assertOk()->assertJsonPath('owes', '650.00')->assertJsonPath('not_applied', '90.00');

        // A debit balance under accounts receivable is owed by the customer; the customer's one balance takes it in.
        $staff = $this->oldBalance('accounts_receivable', '11001', 'Customer balances by journal', 'debit', '500');
        $this->getJson("/api/v1/accounts/{$staff}/move-to-control", $this->h)->assertOk()->assertJsonPath('side', 'receivable')->assertJsonPath('label', 'Accounts receivable')
            ->assertJsonPath('direction', 'owed');
        // A supplier is not a customer.
        $this->move($staff, ['contact_id' => $this->c['supplier']])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->move($staff, ['contact_id' => $this->c['contact'], 'date' => '2026-11-15'])->assertCreated()->assertJsonPath('moved.side', 'receivable')
            ->assertJsonPath('moved.direction', 'owed')->assertJsonPath('memo', 'Moved from 11001 Customer balances by journal to Accounts receivable for Abyssinia Coffee customer');
        $this->getJson("/api/v1/customers/{$this->c['contact']}", $this->h)->assertOk()->assertJsonPath('owes', '1500.00')->assertJsonPath('not_applied', '0.00')
            ->assertJsonPath('open_balance', '1500.00');
        $row = $this->ageing('ar-ageing', $this->c['contact']);
        $this->assertSame(['0.00', '1500.00'], [$row['other'], $row['total']]);
        $this->assertSame([], $this->check('receivable')['sub_accounts']);
    }

    public function test_what_a_move_refuses(): void
    {
        $supplier = $this->c['supplier'];
        $sub = $this->oldBalance('accounts_payable', '20004', 'Paid by journal', 'debit', '1000');

        // The name: one is needed, an active supplier of this company for a balance under accounts payable.
        $this->move($sub, [])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $wrong = $this->move($sub, ['contact_id' => $this->c['contact']])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->assertStringContainsString('is not a supplier', (string) $wrong->json('errors.contact_id.0'));
        $this->move($sub, ['contact_id' => (string) Str::uuid()])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $archived = $this->supplierNamed('Closed supplier');
        $this->putJson("/api/v1/suppliers/{$archived}", ['is_active' => false], $this->h)->assertOk();
        $this->move($sub, ['contact_id' => $archived])->assertUnprocessable()->assertJsonValidationErrors('contact_id');

        // The account: a sub-account under accounts receivable or payable, with a balance.
        $this->move($this->c['rent'], ['contact_id' => $supplier])->assertUnprocessable()->assertJsonValidationErrors('account');
        $this->move($this->system('accounts_payable'), ['contact_id' => $supplier])->assertUnprocessable()->assertJsonValidationErrors('account');
        $elsewhere = $this->oldSubAccount($this->c['company'], '6109', 'Rent of the store', 'expense',
            $this->owner()->table('accounts')->where('id', $this->c['rent'])->value('subtype'), $this->c['rent']);
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Store rent', 'lines' => [
            ['account_id' => $elsewhere, 'debit' => '75'], ['account_id' => $this->c['equity'], 'credit' => '75']]], $this->h)->assertCreated();
        $this->move($elsewhere, ['contact_id' => $supplier])->assertUnprocessable()->assertJsonValidationErrors('account');
        $this->getJson("/api/v1/accounts/{$elsewhere}/move-to-control", $this->h)->assertUnprocessable()->assertJsonValidationErrors('account');
        $empty = $this->oldBalance('accounts_payable', '20005', 'Never used', 'debit', '0');
        $nothing = $this->move($empty, ['contact_id' => $supplier])->assertUnprocessable()->assertJsonValidationErrors('account');
        $this->assertStringContainsString('has no balance', (string) $nothing->json('errors.account.0'));

        // The date: not after today, and not in closed books.
        $this->move($sub, ['contact_id' => $supplier, 'date' => '2999-01-01'])->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-20']);
        $this->move($sub, ['contact_id' => $supplier, 'date' => '2026-11-20'])->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->move($sub, ['contact_id' => $supplier, 'date' => '2026-11-21'])->assertCreated();
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => null]);

        // Nothing was posted or recorded by any refusal: one move, one record.
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'moved_to_control'])->count());
        $this->assertSame(1, $this->owner()->table('journal_open_items')->where(['company_id' => $this->c['company']])->count());
    }

    public function test_above_the_approval_limit_the_move_waits_for_approval(): void
    {
        $sub = $this->oldBalance('accounts_payable', '20006', 'Paid by journal', 'debit', '5000');
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'approval' => ['journal_above' => '1000']], $this->h)->assertOk();

        $asked = $this->move($sub, ['contact_id' => $this->c['supplier'], 'date' => '2026-11-15'])->assertStatus(202)
            ->assertJsonPath('request.status', 'pending')->assertJsonPath('request.total', '5000.00')
            ->assertJsonPath('moved.status', 'waiting for approval')->assertJsonPath('moved.entry_id', null)->assertJsonPath('moved.item', null)->assertJsonPath('moved.balance_left', '5000.00');
        $this->assertSame('5000.00', $this->balanceOf($sub));
        $audit = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'moved_to_control', 'subject_id' => $sub])->sole()->after, true);
        $this->assertSame(['waiting for approval', $asked->json('request.id')], [$audit['status'], $audit['journal_request_id']]);

        // Approved by someone else, it posts as any journal: the supplier's item is made then.
        $this->actingAs($this->member('accountant'), 'sanctum');
        $this->postJson("/api/v1/journal-requests/{$asked->json('request.id')}/approve", [], $this->h)->assertCreated();
        $this->assertSame('0.00', $this->balanceOf($sub));
        $item = $this->owner()->table('journal_open_items')->where(['company_id' => $this->c['company'], 'contact_id' => $this->c['supplier']])->sole();
        $this->assertSame(['credit', '5000.00'], [$item->direction, (string) $item->amount_open]);
    }

    public function test_only_who_writes_journals_moves_and_never_across_companies(): void
    {
        $owner = $this->lastUser;
        $sub = $this->oldBalance('accounts_payable', '20007', 'Paid by journal', 'debit', '1000');

        // A bookkeeper and a viewer do not write journals.
        foreach (['bookkeeper', 'viewer'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $this->move($sub, ['contact_id' => $this->c['supplier']])->assertForbidden();
            $this->getJson("/api/v1/accounts/{$sub}/move-to-control", $this->h)->assertForbidden();
        }

        // Another company: its owner never reaches this company's account, and its supplier is no supplier here.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->move($sub, ['contact_id' => $b['supplier']], $hb)->assertNotFound();
        $this->getJson("/api/v1/accounts/{$sub}/move-to-control", $hb)->assertNotFound();
        $this->move($sub, ['contact_id' => $b['supplier']], $this->h)->assertForbidden();   // not a member of the first company
        $this->actingAs($owner, 'sanctum');
        $this->move($sub, ['contact_id' => $b['supplier']])->assertUnprocessable()->assertJsonValidationErrors('contact_id');

        $this->assertSame('1000.00', $this->balanceOf($sub));
        $this->assertSame(0, $this->owner()->table('audit_log')->where('action', 'moved_to_control')->count());
        // The owner's own move still works, and company B sees none of it.
        $this->move($sub, ['contact_id' => $this->c['supplier'], 'date' => '2026-11-15'])->assertCreated();
        $this->assertSame(0, $this->owner()->table('journal_open_items')->where('company_id', $b['company'])->count());
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['company_id' => $b['company'], 'action' => 'moved_to_control'])->count());
    }
}
