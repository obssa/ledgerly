<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * 169: a credit note or a supplier credit in another currency applied to an invoice or a bill at another rate books the
 * exchange difference, as a payment applied later does, so the trial balance, the aged reports and the payables and
 * receivables check keep agreeing; un-applying it or voiding the credit reverses that entry. A credit applied before
 * 169 is listed on the check, and "Post the difference" posts it (accounting.revalue, audited, dated the day it was
 * applied or the first open day). Roles: PermissionMatrixTest. Other companies: TenantIsolationTest and below.
 * Database rules: T211, T212.
 */
final class CreditExchangeDifferenceTest extends TestCase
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

    public function test_a_credit_note_applied_to_an_invoice_at_another_rate_books_the_difference_and_un_applying_takes_it_back(): void
    {
        [$credit, $invoice] = $this->creditLeftAndInvoice();

        // USD 30.00 of the credit (booked at 130: 3,900.00) settles USD 30.00 of the invoice (at 128: 3,840.00): 60.00 gained.
        $this->postJson("/api/v1/credit-notes/{$credit}/apply", ['invoice_id' => $invoice, 'amount' => '30'], $this->h)->assertOk()
            ->assertJsonPath('invoice.amount_due', '70.00')->assertJsonPath('credit_note.amount_due', '10.00');
        $application = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $invoice])->sole();
        $this->assertNotNull($application->fx_entry_id);
        $entry = $this->owner()->table('journal_entries')->where('id', $application->fx_entry_id)->sole();
        $this->assertSame(['credit_application', $application->id, 'posted'], [$entry->source_type, (string) $entry->source_id, $entry->status]);
        $this->assertSame(['3900.00', '3840.00', '60.00'], [$this->onEntry($entry->id, 'accounts_receivable', 'debit'), $this->onEntry($entry->id, 'accounts_receivable', 'credit'),
            $this->onEntry($entry->id, 'fx_gain_loss', 'credit')]);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'credit_applied', 'subject_id' => $credit])->orderByDesc('created_at')->first();
        $this->assertSame((int) $entry->number, (int) json_decode((string) $audit->after, true)['exchange_difference_entry']);
        $this->assertAgrees('receivable');

        // Un-applied: the entry is reversed with it, and named on the reversal.
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $application->id], $this->h)->assertOk();
        $reversal = $this->owner()->table('credit_application_reversals')->where('application_id', $application->id)->sole();
        $this->assertNotNull($reversal->fx_reversal_entry_id);
        $mirror = $this->owner()->table('journal_entries')->where('id', $reversal->fx_reversal_entry_id)->sole();
        $this->assertSame(['reversal', $application->fx_entry_id], [$mirror->source_type, (string) $mirror->source_id]);
        $this->assertSame('reversed', $this->owner()->table('journal_entries')->where('id', $application->fx_entry_id)->value('status'));
        $this->assertSame(['100.00', '40.00'], [$this->due($invoice), $this->due($credit)]);
        $this->assertAgrees('receivable');
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_supplier_credit_applied_at_another_rate_books_the_difference_and_its_void_reverses_it(): void
    {
        // A USD bill of 100.00 at 130 and its supplier credit of 40.00 (at 130), applied, then taken off to be used elsewhere.
        $first = $this->postedBill('130', '2026-11-10');
        $credit = $this->postJson("/api/v1/bills/{$first}/credits", ['issue_date' => '2026-11-12', 'reference' => 'RC-USD', 'notes' => 'Short delivery',
            'lines' => [['description' => 'Short delivery', 'quantity' => '1', 'unit_price' => '40', 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk();
        $auto = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $first])->sole();
        $this->assertNull($auto->fx_entry_id, 'at its own bill\'s rate there is no difference');
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $auto->id, 'date' => '2026-11-13'], $this->h)->assertOk();
        $this->assertNull($this->owner()->table('credit_application_reversals')->where('application_id', $auto->id)->value('fx_reversal_entry_id'));

        // Applied to a bill at 135: credit booked at 5,200.00 settles 5,400.00 owed, 200.00 gained.
        $second = $this->postedBill('135', '2026-11-14');
        $this->postJson("/api/v1/supplier-credits/{$credit}/apply", ['bill_id' => $second, 'amount' => '40'], $this->h)->assertOk();
        $application = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $second])->sole();
        $this->assertSame(['5400.00', '5200.00', '200.00'], [$this->onEntry($application->fx_entry_id, 'accounts_payable', 'debit'),
            $this->onEntry($application->fx_entry_id, 'accounts_payable', 'credit'), $this->onEntry($application->fx_entry_id, 'fx_gain_loss', 'credit')]);
        $this->assertAgrees('payable');

        // Voided: the application comes off with its exchange difference.
        $this->postJson("/api/v1/bills/{$credit}/void", ['reason' => 'Entered against the wrong supplier'], $this->h)->assertOk()->assertJsonPath('status', 'void');
        $reversal = $this->owner()->table('credit_application_reversals')->where('application_id', $application->id)->sole();
        $this->assertSame((string) $application->fx_entry_id, (string) $this->owner()->table('journal_entries')->where('id', $reversal->fx_reversal_entry_id)->value('source_id'));
        $this->assertSame('100.00', $this->due($second));
        $this->assertAgrees('payable');
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_credit_applied_before_169_is_listed_on_the_check_and_posted_only_when_asked(): void
    {
        [$credit, $invoice] = $this->creditLeftAndInvoice();
        // As it was before 169: applied with no exchange difference (the rule set aside as the owner, then restored).
        $id = (string) Str::uuid7();
        $this->owner()->statement('ALTER TABLE credit_applications DISABLE TRIGGER credit_applications_fx');
        try {
            $this->owner()->table('credit_applications')->insert(['id' => $id, 'company_id' => $this->c['company'], 'credit_note_id' => $credit,
                'invoice_id' => $invoice, 'amount' => '30', 'applied_on' => '2026-11-15']);
        } finally {
            $this->owner()->statement('ALTER TABLE credit_applications ENABLE TRIGGER credit_applications_fx');
        }

        // The check names it, with what it would post and when; the customer's balance differs by that much.
        $check = $this->getJson('/api/v1/reports/payables-receivables-check', $this->h)->assertOk()->assertJsonPath('can.post_difference', true);
        $ar = collect($check->json('accounts'))->firstWhere('side', 'receivable');
        $listed = $ar['credits_without_difference'];
        $this->assertCount(1, $listed);
        $this->assertSame([$id, $this->c['contact'], 'USD', '30.00', '2026-11-15', '2026-11-15', '60.00', 'gain', '60.00'],
            [$listed[0]['id'], $listed[0]['contact_id'], $listed[0]['currency'], $listed[0]['amount'], $listed[0]['applied_on'], $listed[0]['posts_on'], $listed[0]['effect'], $listed[0]['exchange'], $listed[0]['size']]);
        $this->assertSame('-60.00', collect($ar['contacts'])->firstWhere('contact_id', $this->c['contact'])['difference']);
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'credit_application'])->count(), 'nothing posted unasked');

        // The books closed to the end of November: it would post on the first open day.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $ar = collect($this->getJson('/api/v1/reports/payables-receivables-check', $this->h)->json('accounts'))->firstWhere('side', 'receivable');
        $this->assertSame('2026-12-01', $ar['credits_without_difference'][0]['posts_on']);

        // Posted when asked, once; the application names it, the record says who and what.
        $posted = $this->postJson("/api/v1/credit-applications/{$id}/exchange-difference", [], $this->h)->assertCreated()
            ->assertJsonPath('date', '2026-12-01')->assertJsonPath('exchange', 'gain')->assertJsonPath('amount', '60.00')->assertJsonPath('currency', 'ETB')->json();
        $fx = (string) $this->owner()->table('credit_applications')->where('id', $id)->value('fx_entry_id');
        $this->assertSame([$posted['entry']['id'], '2026-12-01', 'credit_application', $id], [$fx, (string) $this->owner()->table('journal_entries')->where('id', $fx)->value('entry_date'),
            $this->owner()->table('journal_entries')->where('id', $fx)->value('source_type'), (string) $this->owner()->table('journal_entries')->where('id', $fx)->value('source_id')]);
        $record = $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => 'exchange_difference_posted'])->sole();
        $after = json_decode((string) $record->after, true);
        $this->assertSame(['credit_note', $credit, '30.00', '2026-11-15', '2026-12-01', '60.00'],
            [$record->subject_type, (string) $record->subject_id, $after['applied'], $after['applied_on'], $after['date'], $after['exchange_gain']]);
        $this->postJson("/api/v1/credit-applications/{$id}/exchange-difference", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('id');
        $this->assertAgrees('receivable');

        // Un-applied later, the difference goes back with it, never dated before the entry itself.
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $id], $this->h)->assertOk();
        $mirror = $this->owner()->table('credit_application_reversals')->where('application_id', $id)->value('fx_reversal_entry_id');
        $this->assertGreaterThanOrEqual('2026-12-01', (string) $this->owner()->table('journal_entries')->where('id', $mirror)->value('entry_date'));
        $this->assertAgrees('receivable');
        // Nothing left to post for an application that is no longer applied, or for another company's.
        $this->postJson("/api/v1/credit-applications/{$id}/exchange-difference", [], $this->h)->assertUnprocessable();
        $b = $this->companyWithRecords('b@example.test', 'Company B');
        $this->actingAs($this->lastUser, 'sanctum');
        $this->postJson("/api/v1/credit-applications/{$id}/exchange-difference", [], ['X-Company-Id' => $b['company']])->assertNotFound();
    }

    public function test_in_the_companys_currency_there_is_never_a_difference(): void
    {
        $this->postJson("/api/v1/credit-applications/{$this->otherApplication()}/exchange-difference", [], $this->h)->assertUnprocessable()->assertJsonValidationErrors('id');
        $this->assertSame([], collect($this->getJson('/api/v1/reports/payables-receivables-check', $this->h)->json('accounts'))->firstWhere('side', 'receivable')['credits_without_difference']);
    }

    /**
     * A USD invoice of 100.00 at 130 with its credit note of 40.00 (at 130), taken off that invoice; and a second USD
     * invoice of 100.00 at 128 for the credit to settle.
     *
     * @return array{0: string, 1: string}
     */
    private function creditLeftAndInvoice(): array
    {
        $first = $this->postedInvoice('130', '2026-11-10');
        $credit = $this->postJson("/api/v1/invoices/{$first}/credit-notes", ['issue_date' => '2026-11-12', 'notes' => 'Two bags returned',
            'lines' => [['description' => 'Coffee returned', 'quantity' => '1', 'unit_price' => '40', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $auto = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $first])->sole();
        $this->assertNull($auto->fx_entry_id, 'at its own invoice\'s rate there is no difference');
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $auto->id, 'date' => '2026-11-13'], $this->h)->assertOk();

        return [$credit, $this->postedInvoice('128', '2026-11-14')];
    }

    private function postedInvoice(string $rate, string $date): string
    {
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $this->c['contact'], 'issue_date' => $date, 'currency' => 'USD', 'fx_rate' => $rate,
            'lines' => [['description' => 'Coffee for export', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    private function postedBill(string $rate, string $date): string
    {
        $id = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => $date, 'currency' => 'USD', 'fx_rate' => $rate, 'reference' => "USD-{$rate}",
            'lines' => [['description' => 'Jute bags', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    /** A credit note of the company's currency applied to the fixture's invoice: its application id. */
    private function otherApplication(): string
    {
        $credit = $this->postJson("/api/v1/invoices/{$this->c['invoice']}/credit-notes", ['issue_date' => '2026-11-05', 'notes' => 'Allowance',
            'lines' => [['description' => 'Allowance', 'quantity' => '1', 'unit_price' => '5', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();

        return (string) $this->owner()->table('credit_applications')->where('credit_note_id', $credit)->value('id');
    }

    /** The control account and its open items agree, and the aged report adds up to the trial balance, today. */
    private function assertAgrees(string $side): void
    {
        $account = collect($this->getJson('/api/v1/reports/payables-receivables-check', $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
        $this->assertSame(['0.00', []], [$account['difference'], $account['credits_without_difference']], "{$side}: the check agrees");
        $aged = $this->getJson('/api/v1/reports/' . ($side === 'payable' ? 'ap' : 'ar') . '-ageing', $this->h)->assertOk()->json();
        $this->assertSame(['0.00', $aged['ledger']], [$aged['totals']['other'], $aged['totals']['total']], "{$side}: the aged report agrees with the ledger");
        $list = $this->getJson('/api/v1/' . ($side === 'payable' ? 'suppliers' : 'customers'), $this->h)->assertOk()->json('agreement');
        $this->assertSame('0.00', $list['difference'], "{$side}: the list agrees with the ledger");
    }

    private function onEntry(string $entryId, string $system, string $column): string
    {
        $account = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $system])->value('id');

        return bcadd((string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entryId, 'account_id' => $account])->sum($column), '0', 2);
    }

    private function due(string $document): string
    {
        return (string) $this->owner()->table('documents')->where('id', $document)->value('amount_due');
    }
}
