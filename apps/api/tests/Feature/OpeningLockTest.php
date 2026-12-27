<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 168: the opening balances are finished and locked once, by an owner or admin, for good. Opening balance equity may be
 * moved to another equity account as they are locked; from then on nothing dated on or before the conversion date is
 * posted, changed or voided, nothing only the opening balances enter is entered again (balances, open invoices and
 * bills, credits, opening stock, their imports), and the conversion date stays. Payments still settle what came in.
 * The database refuses the same for every caller (ledger_guards_test.sql, T210).
 */
final class OpeningLockTest extends TestCase
{
    use RefreshLedgerDatabase;

    private string $company;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->actingAs($this->createUser('Hana', 'hana@example.test'), 'sanctum');
        $this->company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $this->h = ['X-Company-Id' => $this->company];
    }

    public function test_an_owner_locks_them_moving_opening_balance_equity_and_nothing_on_or_before_the_date_changes_after(): void
    {
        $this->setConversionDate('2026-07-07');
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Kaldi Cafe'], $this->h)->assertCreated()->json('id');
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Addis Packaging'], $this->h)->assertCreated()->json('id');
        // Bank 50,000 Dr and VAT 5,000 Cr: 45,000 to Opening balance equity; the invoice adds 11,500 to it, the bill takes 4,000.
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $this->account('bank'), 'debit' => '50000'],
            ['account_id' => $this->account('vat_payable'), 'credit' => '5000']]], $this->h)->assertOk();
        $invoice = $this->postJson('/api/v1/opening-balances/invoices', ['contact_id' => $customer, 'number' => 'OLD-17', 'issue_date' => '2026-06-10',
            'currency' => 'ETB', 'amount' => '11500'], $this->h)->assertCreated()->json();
        $bill = $this->postJson('/api/v1/opening-balances/bills', ['contact_id' => $supplier, 'reference' => 'AP-55', 'issue_date' => '2026-06-20',
            'currency' => 'ETB', 'amount' => '4000'], $this->h)->assertCreated()->json();
        // A journal on the conversion date, before the lock: allowed then, never changed after.
        $journal = $this->postJson('/api/v1/journal-entries', ['date' => '2026-07-07', 'memo' => 'Bank charges of the old books', 'lines' => [
            ['account_id' => $this->account('bank_charges'), 'debit' => '100'], ['account_id' => $this->account('bank'), 'credit' => '100']]], $this->h)
            ->assertCreated()->json('id');

        $before = $this->getJson('/api/v1/opening-balances', $this->h)->assertOk()
            ->assertJsonPath('locked', null)->assertJsonPath('can.enter', true)->assertJsonPath('can.lock', true)
            ->assertJsonPath('equity_left', '52500.00')
            ->assertJsonPath('summary.lines', 2)->assertJsonPath('summary.nothing', false)
            ->assertJsonPath('summary.invoices.count', 1)->assertJsonPath('summary.invoices.open.0', ['currency' => 'ETB', 'amount' => '11500.00'])
            ->assertJsonPath('summary.bills.count', 1)->assertJsonPath('summary.bills.open.0.amount', '4000.00')
            ->assertJsonPath('equity_accounts.0.system_key', 'retained_earnings')->json();
        $this->assertNotContains($this->account('opening_balance_equity'), array_column($before['equity_accounts'], 'id'));

        // Ticked, and only to an equity account of the company's own, other than Opening balance equity.
        $this->lock([])->assertUnprocessable()->assertJsonValidationErrors('confirm');
        $this->lock(['confirm' => false])->assertUnprocessable()->assertJsonValidationErrors('confirm');
        $this->lock(['confirm' => true, 'move_equity_to' => $this->account('sales')])->assertUnprocessable()->assertJsonValidationErrors('move_equity_to');
        $this->lock(['confirm' => true, 'move_equity_to' => $this->account('opening_balance_equity')])->assertUnprocessable()->assertJsonValidationErrors('move_equity_to');
        $this->assertNull($this->owner()->table('companies')->where('id', $this->company)->value('opening_locked_at'));

        $this->lock(['confirm' => true, 'move_equity_to' => $this->account('retained_earnings')])->assertOk()
            ->assertJsonPath('locked.by.name', 'Hana')->assertJsonPath('equity_left', '0.00')
            ->assertJsonPath('can.enter', false)->assertJsonPath('can.lock', false)->assertJsonPath('equity_accounts', []);

        // One entry on the conversion date: Dr Opening balance equity, Cr Retained earnings, 52,500.
        $move = $this->owner()->table('journal_entries')->where(['company_id' => $this->company, 'source_type' => 'opening_equity'])->sole();
        $this->assertSame('2026-07-07', (string) $move->entry_date);
        $line = fn (string $key) => $this->owner()->table('journal_lines')->where(['journal_entry_id' => $move->id, 'account_id' => $this->account($key)])->first();
        $this->assertSame('52500.00', (string) $line('opening_balance_equity')->debit);
        $this->assertSame('52500.00', (string) $line('retained_earnings')->credit);
        $this->getJson('/api/v1/reports/balance-sheet?as_of=2026-07-07', $this->h)->assertOk()->assertJsonPath('equation.balanced', true);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'opening_balances_locked'])->sole();
        $after = json_decode((string) $audit->after, true);
        $this->assertSame(['2026-07-07', '52500.00', (int) $move->number], [$after['as_at'], $after['equity_left'], (int) $after['journal_entry']]);
        $this->assertSame(1, $after['summary']['invoices']['count']);

        // Nothing the opening balances enter comes in again, and the lock is not set twice.
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $this->account('bank'), 'debit' => '1']]], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/opening-balances/invoices', ['contact_id' => $customer, 'number' => 'OLD-18', 'issue_date' => '2026-06-11', 'currency' => 'ETB', 'amount' => '10'], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/opening-balances/bills', ['contact_id' => $supplier, 'reference' => 'AP-56', 'issue_date' => '2026-06-21', 'currency' => 'ETB', 'amount' => '10'], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/opening-balances/credits', ['side' => 'receivable', 'contact_id' => $customer, 'amount' => '10'], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->lock(['confirm' => true])->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/imports/open-invoices', ['csv' => "Customer,Invoice number,Date,Amount\nKaldi Cafe,OLD-19,2026-06-15,700\n"], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/imports/open-bills', ['csv' => "Supplier,Supplier invoice number,Date,Amount\nAddis Packaging,AP-57,2026-06-21,900\n"], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/imports/opening-balances', ['csv' => "Code,Debit,Credit\n1000,1,\n"], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/imports/stock-on-hand', ['csv' => "Item,Quantity,Unit cost\nCoffee,1,10\n"], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');

        // What came from the old books is never voided: a credit corrects it.
        $this->postJson("/api/v1/invoices/{$invoice['id']}/void", ['reason' => 'Entered twice'], $this->h)
            ->assertUnprocessable()->assertJsonPath('message', fn (string $m) => str_contains($m, 'came from the old books') && str_contains($m, 'credit note'));
        $this->postJson("/api/v1/bills/{$bill['id']}/void", ['reason' => 'Entered twice'], $this->h)
            ->assertUnprocessable()->assertJsonPath('message', fn (string $m) => str_contains($m, 'supplier credit'));

        // Nothing posts on or before the conversion date; the day after is open as before.
        $charge = fn (string $date) => $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Bank charges', 'lines' => [
            ['account_id' => $this->account('bank_charges'), 'debit' => '5'], ['account_id' => $this->account('bank'), 'credit' => '5']]], $this->h);
        $charge('2026-07-07')->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked')
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'locked as at 07/07/2026'));
        $charge('2026-06-30')->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $charge('2026-07-08')->assertCreated();

        // A journal dated on it is neither reversed nor edited; nor is the move itself.
        $this->postJson("/api/v1/journal-entries/{$journal}/reverse", ['date' => '2026-07-20', 'reason' => 'Not ours'], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->putJson("/api/v1/journal-entries/{$journal}", ['date' => '2026-07-20', 'memo' => 'Bank charges, moved', 'reason' => 'Wrong day', 'lines' => [
            ['account_id' => $this->account('bank_charges'), 'debit' => '100'], ['account_id' => $this->account('bank'), 'credit' => '100']]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('entry');
        $this->postJson("/api/v1/journal-entries/{$move->id}/reverse", ['date' => '2026-07-20', 'reason' => 'Not ours'], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->getJson("/api/v1/journal-entries/{$journal}", $this->h)->assertOk()->assertJsonPath('opening_locked', '2026-07-07')
            ->assertJsonPath('can.reverse', false)->assertJsonPath('can.edit', false);
        $this->getJson("/api/v1/invoices/{$invoice['id']}", $this->h)->assertJsonPath('opening_locked', true)->assertJsonPath('can.void', false)
            ->assertJsonPath('can.renumber', false);
        $this->getJson("/api/v1/bills/{$bill['id']}", $this->h)->assertJsonPath('opening_locked', true)->assertJsonPath('can.void', false);
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $journal)->value('status'));

        // Payments still settle the invoice brought in.
        $this->postJson('/api/v1/payments-received', ['contact_id' => $customer, 'account_id' => $this->account('bank'), 'payment_date' => '2026-07-15', 'method' => 'cash',
            'currency' => 'ETB', 'amount' => '1500', 'allocations' => [['invoice_id' => $invoice['id'], 'amount' => '1500']]], $this->h)->assertCreated();
        $this->getJson("/api/v1/invoices/{$invoice['id']}", $this->h)->assertJsonPath('status', 'part_paid')->assertJsonPath('amount_due', '10000.00');

        // The conversion date stays, and settings say so.
        $company = $this->getJson('/api/v1/company', $this->h)->assertOk()->assertJsonPath('locked_fields', fn (array $f) => in_array('conversion_date', $f, true))->json();
        $this->assertNotNull($company['opening_locked_at']);
        $this->putJson('/api/v1/company', ['version' => $company['version'], 'conversion_date' => '2026-07-01'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('conversion_date');

        // A new product's stock comes in with a bill or a count now, not against Opening balance equity.
        $this->postJson('/api/v1/items', ['name' => 'Laptop', 'type' => 'inventory', 'opening' => ['quantity' => '4', 'unit_cost' => '10', 'date' => '2026-11-10']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('opening.quantity');
        $item = $this->postJson('/api/v1/items', ['name' => 'Laptop', 'type' => 'inventory'], $this->h)->assertCreated()->json('id');
        $warehouse = $this->owner()->table('warehouses')->where('company_id', $this->company)->value('id');
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item, 'warehouse_id' => $warehouse, 'date' => '2026-11-10', 'quantity' => '4', 'unit_cost' => '10',
            'opening' => true, 'reason' => 'Opening count'], $this->h)->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item, 'warehouse_id' => $warehouse, 'date' => '2026-11-10', 'quantity' => '4', 'unit_cost' => '10',
            'reason' => 'Count found more'], $this->h)->assertCreated();
        $this->postJson('/api/v1/stock/adjustments', ['item_id' => $item, 'warehouse_id' => $warehouse, 'date' => '2026-07-07', 'quantity' => '1', 'unit_cost' => '10',
            'reason' => 'Count of the old books'], $this->h)->assertUnprocessable()->assertJsonPath('type', 'OpeningLocked');
    }

    public function test_they_lock_with_nothing_brought_in_or_leaving_opening_balance_equity_as_it_is(): void
    {
        $this->lock(['confirm' => true])->assertUnprocessable()->assertJsonValidationErrors('conversion_date');
        $this->setConversionDate('2026-07-07');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('summary.nothing', true)->assertJsonPath('equity_left', '0.00');
        // Nothing to move: no entry, whatever account is named.
        $this->lock(['confirm' => true, 'move_equity_to' => $this->account('retained_earnings')])->assertOk()->assertJsonPath('locked.by.name', 'Hana');
        $this->assertSame(0, $this->owner()->table('journal_entries')->where('company_id', $this->company)->count());

        // Another company, left on Opening balance equity: the amount stays and no entry is made.
        $this->actingAs($this->createUser('Selam', 'selam@example.test'), 'sanctum');
        $other = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Blue Nile Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $ho = ['X-Company-Id' => $other];
        $version = $this->getJson('/api/v1/company', $ho)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], $ho)->assertOk();
        $bank = $this->owner()->table('accounts')->where(['company_id' => $other, 'system_key' => 'bank'])->value('id');
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $bank, 'debit' => '1000']]], $ho)->assertOk();
        $this->postJson('/api/v1/opening-balances/lock', ['confirm' => true], $ho)->assertOk()->assertJsonPath('equity_left', '1000.00');
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $other, 'source_type' => 'opening_equity'])->count());
    }

    public function test_closed_books_are_opened_for_the_move_and_closed_again(): void
    {
        $this->setConversionDate('2026-07-07');
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $this->account('bank'), 'debit' => '1000']]], $this->h)->assertOk();
        $this->putJson('/api/v1/company/period-lock', ['books_closed_until' => '2026-07-31'], $this->h)->assertOk();

        $this->lock(['confirm' => true, 'move_equity_to' => $this->account('retained_earnings')])->assertOk()->assertJsonPath('equity_left', '0.00');
        $this->assertSame('2026-07-31', (string) $this->owner()->table('companies')->where('id', $this->company)->value('books_closed_until'));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'period_reopened'])->count());
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'action' => 'period_relocked'])->count());

        // In the old books and in closed books both: the lock is the reason given, since reopening would not help.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-07-07', 'memo' => 'Late', 'lines' => [
            ['account_id' => $this->account('bank_charges'), 'debit' => '10'], ['account_id' => $this->account('bank'), 'credit' => '10']]], $this->h)
            ->assertStatus(422)->assertJsonPath('type', 'OpeningLocked');
        // After the conversion date and in closed books: the closed books are the reason.
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-07-20', 'memo' => 'Late', 'lines' => [
            ['account_id' => $this->account('bank_charges'), 'debit' => '10'], ['account_id' => $this->account('bank'), 'credit' => '10']]], $this->h)
            ->assertStatus(422)->assertJsonPath('type', 'PeriodLocked');
    }

    public function test_an_accountant_prepares_them_but_only_an_owner_or_admin_locks_and_another_company_is_untouched(): void
    {
        $this->setConversionDate('2026-07-07');
        $accountant = $this->member('accountant');
        $this->actingAs($accountant, 'sanctum');
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $this->account('bank'), 'debit' => '1000']]], $this->h)->assertOk();
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('can.enter', true)->assertJsonPath('can.lock', false);
        $this->lock(['confirm' => true])->assertForbidden();

        $admin = $this->member('admin');
        $this->actingAs($admin, 'sanctum');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('can.lock', true);

        // Someone of another company cannot lock this one, and this one's lock leaves theirs open.
        $this->actingAs($this->createUser('Selam', 'selam@example.test'), 'sanctum');
        $other = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Blue Nile Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');
        $this->lock(['confirm' => true])->assertForbidden();
        $theirs = $this->owner()->table('accounts')->where(['company_id' => $other, 'system_key' => 'retained_earnings'])->value('id');

        // Nor is another company's equity account one to move this company's to.
        $this->actingAs($admin, 'sanctum');
        $this->lock(['confirm' => true, 'move_equity_to' => $theirs])->assertUnprocessable()->assertJsonValidationErrors('move_equity_to');
        $this->lock(['confirm' => true])->assertOk()->assertJsonPath('locked.by.name', 'Admin')->assertJsonPath('equity_left', '1000.00');
        $this->assertNull($this->owner()->table('companies')->where('id', $other)->value('opening_locked_at'));
        $this->actingAs(User::query()->where('email', 'selam@example.test')->firstOrFail(), 'sanctum');
        $version = $this->getJson('/api/v1/company', ['X-Company-Id' => $other])->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], ['X-Company-Id' => $other])->assertOk();
        $this->getJson('/api/v1/opening-balances', ['X-Company-Id' => $other])->assertJsonPath('locked', null)->assertJsonPath('can.lock', true);
        $bank = $this->owner()->table('accounts')->where(['company_id' => $other, 'system_key' => 'bank'])->value('id');
        $this->putJson('/api/v1/opening-balances', ['lines' => [['account_id' => $bank, 'debit' => '1000']]], ['X-Company-Id' => $other])->assertOk();
        $this->actingAs(User::query()->where('email', 'hana@example.test')->firstOrFail(), 'sanctum');
        $this->getJson('/api/v1/opening-balances', $this->h)->assertJsonPath('can.lock', false)->assertJsonPath('can.enter', false)
            ->assertJsonPath('locked.by.name', 'Admin');
    }

    /** @param array<string, mixed> $body */
    private function lock(array $body): TestResponse
    {
        return $this->postJson('/api/v1/opening-balances/lock', $body, $this->h);
    }

    private function setConversionDate(string $date): void
    {
        $version = $this->getJson('/api/v1/company', $this->h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => $date], $this->h)->assertOk();
    }

    private function account(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => $key])->value('id');
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test");
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
