<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Opening balances: a customer's credit, or an advance paid to a supplier, standing on the conversion date (140). It
 * posts on that date as a manual journal against opening balance equity; its line on the control account is the name's
 * open item, a credit not applied, used against an invoice or a bill like any other. Entered by who enters opening
 * balances, for this company's own customers and suppliers only, with an audit record.
 */
final class OpeningCreditTest extends TestCase
{
    use RefreshLedgerDatabase;

    public function test_a_customers_credit_and_a_suppliers_advance_come_in_at_conversion_as_open_items(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->actingAs($this->createUser('Selam', 'selam@example.test'), 'sanctum');
        $b = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Blue Nile Traders', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $bCustomer = $this->postJson('/api/v1/customers', ['name' => 'B customer'], ['X-Company-Id' => $b])->assertCreated()->json('id');

        $hana = $this->createUser('Hana', 'hana@example.test');
        $this->actingAs($hana, 'sanctum');
        $c = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee', 'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $h = ['X-Company-Id' => $c];
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Kaldi Cafe'], $h)->assertCreated()->json('id');
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Addis Packaging'], $h)->assertCreated()->json('id');
        $account = fn (string $key) => $this->owner()->table('accounts')->where(['company_id' => $c, 'system_key' => $key])->value('id');
        $enter = fn (array $body, ?array $headers = null) => $this->postJson('/api/v1/opening-balances/credits', $body, $headers ?? $h);

        // As at the conversion date, so one is needed first.
        $enter(['side' => 'receivable', 'contact_id' => $customer, 'amount' => '300'])->assertUnprocessable()->assertJsonValidationErrors('conversion_date');
        $version = $this->getJson('/api/v1/company', $h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'conversion_date' => '2026-07-07'], $h)->assertOk();

        // This company's own customer for a customer's credit, its own supplier for an advance; an amount above zero.
        $enter(['side' => 'receivable', 'contact_id' => $bCustomer, 'amount' => '300'])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $enter(['side' => 'receivable', 'contact_id' => $supplier, 'amount' => '300'])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $enter(['side' => 'payable', 'contact_id' => $customer, 'amount' => '300'])->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $enter(['side' => 'receivable', 'contact_id' => $customer, 'amount' => '0'])->assertUnprocessable()->assertJsonValidationErrors('amount');
        $enter(['side' => 'both', 'contact_id' => $customer, 'amount' => '300'])->assertUnprocessable()->assertJsonValidationErrors('side');
        $this->assertSame(0, $this->owner()->table('journal_open_items')->where('company_id', $c)->count());

        // A customer's credit of 300.00: Dr opening balance equity, Cr accounts receivable for the customer, on the conversion date.
        $made = $enter(['side' => 'receivable', 'contact_id' => $customer, 'amount' => '300'])->assertCreated()
            ->assertJsonPath('side', 'receivable')->assertJsonPath('amount', '300.00')->assertJsonPath('contact.name', 'Kaldi Cafe')
            ->assertJsonPath('item.direction', 'credit')->assertJsonPath('item.amount_open', '300.00')->json();
        $entry = $this->owner()->table('journal_entries')->where('id', $made['journal_entry_id'])->first();
        $this->assertSame(['2026-07-07', 'manual', 'Opening credit of Kaldi Cafe'], [(string) $entry->entry_date, $entry->source_type, $entry->memo]);
        $lines = $this->owner()->table('journal_lines')->where('journal_entry_id', $entry->id)->get();
        $this->assertCount(2, $lines);
        $this->assertSame(['300.00', $customer], [(string) $lines->firstWhere('account_id', $account('accounts_receivable'))->credit, (string) $lines->firstWhere('account_id', $account('accounts_receivable'))->contact_id]);
        $this->assertSame('300.00', (string) $lines->firstWhere('account_id', $account('opening_balance_equity'))->debit);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c, 'action' => 'opening_credit_entered', 'subject_id' => $made['journal_entry_id']])->sole();
        $this->assertSame(['receivable', 'Kaldi Cafe', '300.00', '2026-07-07'], array_map(fn ($k) => json_decode((string) $audit->after, true)[$k], ['side', 'contact', 'amount', 'as_at']));

        // An advance of 500.00 paid to a supplier: Dr accounts payable for the supplier, Cr opening balance equity.
        $advance = $enter(['side' => 'payable', 'contact_id' => $supplier, 'amount' => '500', 'memo' => 'Deposit paid for cartons'])->assertCreated()->assertJsonPath('item.direction', 'credit')->json();
        $this->assertSame('500.00', (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $advance['journal_entry_id'], 'account_id' => $account('accounts_payable')])->value('debit'));
        $this->assertSame('Deposit paid for cartons', $this->owner()->table('journal_entries')->where('id', $advance['journal_entry_id'])->value('memo'));

        // The opening balances screen lists both; each name's one balance shows it as not applied.
        $shown = $this->getJson('/api/v1/opening-balances', $h)->assertOk()->assertJsonCount(2, 'credits')->json('credits');
        $this->assertEqualsCanonicalizing([['receivable', 'Kaldi Cafe', '300.00', '300.00'], ['payable', 'Addis Packaging', '500.00', '500.00']],
            array_map(fn ($r) => [$r['side'], $r['contact']['name'], $r['amount'], $r['amount_open']], $shown));
        $this->getJson("/api/v1/customers/{$customer}", $h)->assertOk()->assertJsonPath('owes', '0.00')->assertJsonPath('not_applied', '300.00')->assertJsonPath('open_balance', '-300.00');
        $this->getJson("/api/v1/suppliers/{$supplier}", $h)->assertOk()->assertJsonPath('owes', '0.00')->assertJsonPath('not_applied', '500.00')->assertJsonPath('open_balance', '-500.00');
        $ar = collect($this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-07-31', $h)->assertOk()->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame(['0.00', '-300.00'], [$ar['difference'], $ar['ledger']]);

        // Used against a later invoice like any credit.
        $invoice = $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => '2026-07-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $account('sales')]]], $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $h)->assertOk();
        $total = (string) $this->owner()->table('documents')->where('id', $invoice)->value('total');
        $this->postJson('/api/v1/open-items/apply', ['credit' => ['type' => 'journal', 'id' => $made['item']['id']],
            'targets' => [['type' => 'invoice', 'id' => $invoice, 'amount' => '300']], 'date' => '2026-07-12'], $h)->assertOk();
        $this->assertSame(bcsub($total, '300.00', 2), (string) $this->owner()->table('documents')->where('id', $invoice)->value('amount_due'));
        $this->getJson("/api/v1/customers/{$customer}", $h)->assertOk()->assertJsonPath('not_applied', '0.00')->assertJsonPath('open_balance', bcsub($total, '300.00', 2));

        // Company B sees none of it, and its owner cannot enter one here.
        $this->assertSame(0, $this->owner()->table('journal_open_items')->where('company_id', $b)->count());
        // A viewer and a bookkeeper do not enter opening balances.
        foreach (['viewer', 'bookkeeper'] as $role) {
            $user = $this->createUser(ucfirst($role), "{$role}@example.test");
            $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c, 'user_id' => $user->getKey(), 'role' => $role]);
            $this->actingAs($user, 'sanctum');
            $enter(['side' => 'receivable', 'contact_id' => $customer, 'amount' => '10'])->assertForbidden();
        }
        $this->actingAs($hana, 'sanctum');
        $enter(['side' => 'receivable', 'contact_id' => $customer, 'amount' => '10'], ['X-Company-Id' => $b])->assertForbidden();
        $this->assertSame(2, $this->owner()->table('audit_log')->where('action', 'opening_credit_entered')->count());
    }
}
