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
 * Schema 150 at the endpoints, for documents and manual journals: an edit, a void or a reversal of something the
 * bank's statement agrees with, or dated in closed books, is asked about first. Without `acknowledge` the answer is
 * 409 NeedsConfirmation with the warnings and nothing is written; with it the change is made under the same number,
 * its audit record says what was confirmed, and the reconciliation's tick follows the entry or is released on record.
 * Closed books stay an owner's or admin's to open. The expense's own cases are in ExpenseEditTest.
 */
final class ConfirmedEditTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    private User $ownerUser;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->ownerUser = $this->lastUser;
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    public function test_documents_in_closed_books_are_changed_by_an_owner_once_the_closed_period_is_confirmed(): void
    {
        $invoiceBody = fn (string $price, array $with = []) => ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->c['sales']]], ...$with];
        $billBody = fn (string $price, array $with = []) => ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'reference' => 'R-101',
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->c['rent']]], ...$with];
        $noteBody = fn (string $price, array $with = []) => ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-05', 'currency' => 'ETB', 'notes' => 'Two bags returned, damaged in transit',
            'lines' => [['description' => 'Coffee returned', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $this->c['sales']]], ...$with];

        // While the books are open: an invoice, a bill, a credit note (un-applied, so it can be edited) and a supplier
        // credit (applied to its bill as it is posted), and an invoice and a bill to void.
        $invoice = (string) $this->postJson('/api/v1/invoices', $invoiceBody('500'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $this->h)->assertOk();
        $spare = (string) $this->postJson('/api/v1/invoices', $invoiceBody('700'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$spare}/approve", [], $this->h)->assertOk();
        $bill = $this->c['bill'];
        $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk();
        $note = (string) $this->postJson("/api/v1/invoices/{$this->c['invoice']}/credit-notes", $noteBody('200'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$note}/approve", [], $this->h)->assertOk();
        $applied = $this->owner()->table('credit_applications')->where(['credit_note_id' => $note, 'invoice_id' => $this->c['invoice']])->sole();
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $applied->id], $this->h)->assertOk();
        $credit = $this->c['supplier_credit'];
        $this->postJson("/api/v1/bills/{$credit}/approve", [], $this->h)->assertOk()->assertJsonPath('amount_due', '0.00');   // applied to its bill
        foreach (["/api/v1/invoices/{$invoice}", "/api/v1/bills/{$bill}", "/api/v1/invoices/{$note}", "/api/v1/bills/{$credit}"] as $url) {
            $this->getJson($url, $this->h)->assertOk()->assertJsonPath('edit_warnings', []);
        }

        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $closed = fn () => substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10);
        $moves = fn (string $action) => $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action])->count();
        $acknowledged = fn (string $id, string $action) => json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => $action])
            ->orderByDesc('id')->value('after'), true)['acknowledged'] ?? null;
        $yes = ['acknowledge' => ['closed_period']];
        $edits = [
            'invoice' => ["/api/v1/invoices/{$invoice}", $invoiceBody('550', ['reason' => 'The price was 550'])],
            'bill' => ["/api/v1/bills/{$bill}", $billBody('450', ['reason' => 'The rent was 450'])],
            'credit note' => ["/api/v1/invoices/{$note}", $noteBody('150', ['reason' => 'Only 150 came back'])],
        ];

        // A bookkeeper edits posted documents, but not in closed books: the page says so before they start, and the save
        // and the void refuse, confirmed or not.
        $this->as($this->member('bookkeeper'));
        foreach ($edits as $what => [$url, $body]) {
            $shown = $this->getJson($url, $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)
                ->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', false)->json('edit_warnings.0.ask');
            $this->assertStringContainsString('owner or admin', (string) $shown, $what);
            $this->putJson($url, $body, $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
            $this->putJson($url, [...$body, ...$yes], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        }
        foreach (["/api/v1/invoices/{$spare}/void", "/api/v1/bills/{$bill}/void", "/api/v1/bills/{$credit}/void"] as $url) {
            $this->postJson($url, ['reason' => 'Raised in error', ...$yes], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        }
        $this->assertSame(0, $moves('period_reopened'));

        // The owner is asked, and nothing is opened or written until the closed period is confirmed; then the edit is
        // saved under the same number, the books are closed again, and the record says what was confirmed.
        $this->as($this->ownerUser);
        foreach ($edits as $what => [$url, $body]) {
            $before = $this->getJson($url, $this->h)->assertOk()->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', true)->json();
            $reopened = $moves('period_reopened');
            $this->putJson($url, $body, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
                ->assertJsonCount(1, 'warnings')->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-11-30');
            $this->assertSame([$reopened, $before['journal_entry_id'], 0], [$moves('period_reopened'),
                (string) $this->owner()->table('documents')->where('id', $before['id'])->value('journal_entry_id'),
                $this->owner()->table('document_versions')->where('document_id', $before['id'])->count()], "{$what}: asked, and nothing written");
            // Read at an old version, it is refused however much is confirmed.
            $this->putJson($url, [...$body, ...$yes, 'lock_version' => (int) $before['lock_version'] + 7], $this->h)->assertStatus(409)->assertJsonPath('type', 'StaleDocument');
            $saved = $this->putJson($url, [...$body, ...$yes, 'lock_version' => $before['lock_version']], $this->h)->assertOk()->assertJsonPath('number', $before['number'])->json();
            $this->assertNotSame($before['total'], $saved['total'], $what);
            $this->assertSame(['closed_period'], $acknowledged($before['id'], 'edited_after_posting'), $what);
            $this->assertSame(['2026-11-30', $reopened + 1, $reopened + 1], [$closed(), $moves('period_reopened'), $moves('period_relocked')], $what);
            $this->assertSame('{closed_period}', $this->owner()->table('edit_overrides')->where('journal_entry_id', $before['journal_entry_id'])->value('kinds'), $what);
        }

        // A void in closed books: asked the same way, then dated the first open day as before. A supplier credit's
        // applications stay as they were until it is confirmed.
        $reversals = fn () => $this->owner()->table('credit_application_reversals')->where('company_id', $this->c['company'])->count();
        $unapplied = $reversals();   // the credit note taken off its invoice above
        foreach (['invoice' => ["/api/v1/invoices/{$spare}", $spare], 'bill' => ["/api/v1/bills/{$bill}", $bill], 'vendor_credit' => ["/api/v1/bills/{$credit}", $credit]] as $type => [$url, $id]) {
            $this->getJson($url, $this->h)->assertOk()->assertJsonPath('can.void', true)->assertJsonPath('edit_warnings.0.kind', 'closed_period');
            $status = $this->owner()->table('documents')->where('id', $id)->value('status');
            $this->postJson("{$url}/void", ['reason' => 'Raised in error'], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
                ->assertJsonPath('warnings.0.kind', 'closed_period');
            $this->assertSame([$status, $unapplied], [$this->owner()->table('documents')->where('id', $id)->value('status'), $reversals()], "{$type}: asked, and nothing written");
            $this->postJson("{$url}/void", ['reason' => 'Raised in error', ...$yes], $this->h)->assertOk()->assertJsonPath('status', 'void');
            $this->assertSame(['closed_period'], $acknowledged($id, 'voided'), $type);
            $reversal = $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'reversal', 'status' => 'posted'])
                ->orderByDesc('number')->first(['entry_date']);
            $this->assertSame('2026-12-01', substr((string) $reversal->entry_date, 0, 10), "{$type}: the void is dated the first open day");
        }
        $this->assertSame($unapplied + 1, $reversals(), 'the supplier credit came off its bill with the void');
        $this->assertSame('2026-11-30', $closed());
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_cash_sale_and_a_journal_the_bank_has_reconciled_are_voided_edited_and_reversed_once_confirmed(): void
    {
        $sale = $this->postJson('/api/v1/sales-receipts', ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash',
            'reference' => 'TB-1', 'issue_date' => '2026-11-06', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '300', 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json();
        [$first, $firstLine] = $this->journal('2026-11-05', '60', 'Cash banked');
        [$second, $secondLine] = $this->journal('2026-11-06', '40', 'More cash banked');
        $saleLine = $this->bankLine((string) $sale['journal_entry_id']);
        $r = $this->reconcile();
        $ticked = fn (string $line) => $this->owner()->table('reconciliation_lines')->where(['reconciliation_id' => $r, 'journal_line_id' => $line])->count();
        $changes = fn (string $line) => $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $line])->get();
        $after = fn (string $id, string $action) => json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => $action])->orderByDesc('id')->value('after'), true);
        $yes = ['acknowledge' => ['reconciled']];

        // The cash sale: the page says what a void will ask; unconfirmed nothing changes; confirmed it is voided and its
        // tick is released, with the reason on record.
        $this->getJson("/api/v1/sales-receipts/{$sale['id']}", $this->h)->assertOk()->assertJsonPath('can.void', true)
            ->assertJsonCount(1, 'edit_warnings')->assertJsonPath('edit_warnings.0.kind', 'reconciled')->assertJsonPath('edit_warnings.0.reconciliation_id', $r)
            ->assertJsonPath('edit_warnings.0.statement_date', '2026-11-08')->assertJsonPath('edit_warnings.0.can_proceed', true);
        $this->postJson("/api/v1/sales-receipts/{$sale['id']}/void", ['reason' => 'Rung up twice'], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonCount(1, 'warnings')->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(['posted', 1], [$this->owner()->table('journal_entries')->where('id', $sale['journal_entry_id'])->value('status'), $ticked($saleLine)]);
        $this->postJson("/api/v1/sales-receipts/{$sale['id']}/void", ['reason' => 'Rung up twice', ...$yes], $this->h)->assertOk()
            ->assertJsonPath('status', 'void')->assertJsonPath('number', $sale['number'])->assertJsonPath('edit_warnings', []);
        $this->assertSame(0, $ticked($saleLine));
        $gone = $changes($saleLine)->sole();
        $this->assertSame(['released', '300.00', null, 'Rung up twice'], [$gone->kind, $gone->old_amount, $gone->new_amount, $gone->reason]);
        $this->assertSame(['reconciled'], $after($sale['id'], 'voided')['acknowledged']);

        // The journal, edited with the bank's side as it was: asked, then saved under its number, the tick carried.
        $number = $this->getJson("/api/v1/journal-entries/{$first}", $this->h)->assertOk()->assertJsonPath('can.edit', true)->assertJsonPath('edit_blocked', null)
            ->assertJsonPath('edit_warnings.0.kind', 'reconciled')->assertJsonPath('edit_warnings.0.can_proceed', true)->json('number');
        $edit = fn (string $amount, array $with = []) => ['date' => '2026-11-05', 'memo' => 'Cash banked, slip 114', 'reason' => 'The slip number was missing',
            'lines' => [['account_id' => $this->c['bank'], 'debit' => $amount], ['account_id' => $this->c['equity'], 'credit' => $amount]], ...$with];
        $this->putJson("/api/v1/journal-entries/{$first}", $edit('60'), $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(['posted', 0], [$this->owner()->table('journal_entries')->where('id', $first)->value('status'),
            $this->owner()->table('journal_versions')->where('company_id', $this->c['company'])->count()]);
        $edited = $this->putJson("/api/v1/journal-entries/{$first}", $edit('60', $yes), $this->h)->assertOk()->assertJsonPath('number', $number)
            ->assertJsonPath('memo', 'Cash banked, slip 114')->json('id');
        $carried = $this->bankLine($edited);
        $this->assertSame([0, 1, 'carried'], [$ticked($firstLine), $ticked($carried), $changes($firstLine)->sole()->kind]);
        $this->assertSame(['reconciled'], $after($edited, 'journal_edited')['acknowledged']);
        // With another amount: the tick is released and the change is on record with both amounts.
        $again = $this->putJson("/api/v1/journal-entries/{$edited}", $edit('65', $yes), $this->h)->assertOk()->assertJsonPath('number', $number)->assertJsonPath('total', '65.00')->json('id');
        $released = $changes($carried)->sole();
        $this->assertSame(['released', '60.00', '65.00', $this->bankLine($again), 0], [$released->kind, $released->old_amount, $released->new_amount,
            (string) $released->new_journal_line_id, $ticked($carried) + $ticked($this->bankLine($again))]);

        // The other journal, reversed: asked whatever day the reversal is dated, because its line is ticked; confirmed,
        // the reversal posts and the tick is released.
        $this->postJson("/api/v1/journal-entries/{$second}/reverse", ['date' => '2026-11-10', 'reason' => 'Banked once only'], $this->h)->assertStatus(409)
            ->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(['posted', 1], [$this->owner()->table('journal_entries')->where('id', $second)->value('status'), $ticked($secondLine)]);
        $this->postJson("/api/v1/journal-entries/{$second}/reverse", ['date' => '2026-11-10', 'reason' => 'Banked once only', ...$yes], $this->h)->assertCreated();
        $this->assertSame(['reversed', 0, 'released'], [$this->owner()->table('journal_entries')->where('id', $second)->value('status'), $ticked($secondLine), $changes($secondLine)->sole()->kind]);
        $this->assertSame(['reconciled'], $after($second, 'journal_reversed')['acknowledged']);

        // A journal that touches no reconciled account is reversed unasked, and an acknowledgement sent with it records nothing.
        $plain = (string) $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-05', 'memo' => 'Accrued rent', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '25'], ['account_id' => $this->c['equity'], 'credit' => '25']]], $this->h)->assertCreated()->json('id');
        $this->getJson("/api/v1/journal-entries/{$plain}", $this->h)->assertOk()->assertJsonPath('edit_warnings', []);
        $overrides = $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count();
        $this->postJson("/api/v1/journal-entries/{$plain}/reverse", ['date' => '2026-11-10', 'reason' => 'Not owed', ...$yes], $this->h)->assertCreated();
        $this->assertSame($overrides, $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count());
        $this->assertArrayNotHasKey('acknowledged', $after($plain, 'journal_reversed'));
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_journal_in_closed_books_is_edited_by_an_owner_once_confirmed_and_reversed_on_an_open_day_unasked(): void
    {
        $journal = fn (string $date) => (string) $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => 'Accrued rent', 'lines' => [
            ['account_id' => $this->c['rent'], 'debit' => '25'], ['account_id' => $this->c['equity'], 'credit' => '25']]], $this->h)->assertCreated()->json('id');
        [$first, $second] = [$journal('2026-11-05'), $journal('2026-11-06')];
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-08']);
        $body = ['date' => '2026-11-05', 'memo' => 'Accrued rent, second floor', 'reason' => 'The floor was missing',
            'lines' => [['account_id' => $this->c['rent'], 'debit' => '25'], ['account_id' => $this->c['equity'], 'credit' => '25']]];

        // An accountant writes journals but does not open closed books: the page says so, the edit is refused.
        $this->as($this->member('accountant'));
        $this->getJson("/api/v1/journal-entries/{$first}", $this->h)->assertOk()->assertJsonPath('edit_warnings.0.kind', 'closed_period')->assertJsonPath('edit_warnings.0.can_proceed', false);
        $this->putJson("/api/v1/journal-entries/{$first}", [...$body, 'acknowledge' => ['closed_period']], $this->h)->assertUnprocessable();
        // A reversal is a new entry on the day chosen: on an open day it is theirs to post, unasked, as before; on a
        // closed day it is refused, as any new entry is.
        $this->postJson("/api/v1/journal-entries/{$second}/reverse", ['date' => '2026-11-07', 'reason' => 'Not owed'], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->postJson("/api/v1/journal-entries/{$second}/reverse", ['date' => '2026-11-10', 'reason' => 'Not owed'], $this->h)->assertCreated();

        // The owner is asked, then the edit is saved and the books close again.
        $this->as($this->ownerUser);
        $this->putJson("/api/v1/journal-entries/{$first}", $body, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-11-08');
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $first)->value('status'));
        $edited = $this->putJson("/api/v1/journal-entries/{$first}", [...$body, 'acknowledge' => ['closed_period']], $this->h)->assertOk()
            ->assertJsonPath('memo', 'Accrued rent, second floor')->json('id');
        $this->assertSame(['closed_period'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $edited, 'action' => 'journal_edited'])->value('after'), true)['acknowledged']);
        $this->assertSame('2026-11-08', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
    }

    public function test_an_edit_above_the_approval_limit_is_confirmed_by_who_asks_and_again_by_who_approves(): void
    {
        $accountant = $this->member('accountant');
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'approval' => ['journal_above' => '1000']], $this->h)->assertOk();
        [$journal, $line] = $this->journal('2026-11-05', '60', 'Cash banked');
        $r = $this->reconcile();
        $body = ['date' => '2026-11-05', 'memo' => 'Cash banked', 'reason' => 'The slip says 1,500',
            'lines' => [['account_id' => $this->c['bank'], 'debit' => '1500'], ['account_id' => $this->c['equity'], 'credit' => '1500']]];
        $requests = fn () => $this->owner()->table('journal_requests')->where(['company_id' => $this->c['company'], 'replaces_entry_id' => $journal]);
        $yes = ['acknowledge' => ['reconciled']];

        // Asked before anything is sent for approval: unconfirmed, there is no request.
        $this->putJson("/api/v1/journal-entries/{$journal}", $body, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(0, $requests()->count());
        $id = (string) $this->putJson("/api/v1/journal-entries/{$journal}", [...$body, ...$yes], $this->h)->assertStatus(202)->assertJsonPath('request.status', 'pending')->json('request.id');
        $this->assertSame(['reconciled'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $journal, 'action' => 'journal_edit_requested'])->value('after'), true)['acknowledged']);
        // Asking changed nothing in the books, and nothing is on record as confirmed for a change not yet made.
        $this->assertSame(['posted', 0], [$this->owner()->table('journal_entries')->where('id', $journal)->value('status'),
            $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count()]);

        // The approver makes the edit, so the approver is asked what it touches now: unconfirmed the request still waits.
        $this->as($accountant);
        $this->getJson("/api/v1/journal-requests/{$id}", $this->h)->assertOk()->assertJsonPath('can.approve', true)
            ->assertJsonPath('edit_warnings.0.kind', 'reconciled')->assertJsonPath('edit_warnings.0.can_proceed', true);
        $this->postJson("/api/v1/journal-requests/{$id}/approve", [], $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(['pending', 'posted'], [$requests()->value('status'), $this->owner()->table('journal_entries')->where('id', $journal)->value('status')]);
        $entry = $this->postJson("/api/v1/journal-requests/{$id}/approve", $yes, $this->h)->assertCreated()->assertJsonPath('total', '1500.00')->json('id');
        $this->assertSame('approved', $requests()->value('status'));
        // On record under the approver's name: the acknowledgement, and the tick released because the amount changed.
        $override = $this->owner()->table('edit_overrides')->where('journal_entry_id', $journal)->sole();
        $this->assertSame(['{reconciled}', 'The slip says 1,500', (string) $accountant->getKey()], [$override->kinds, $override->reason, (string) $override->user_id]);
        $change = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $line])->sole();
        $this->assertSame(['released', '60.00', '1500.00', (string) $accountant->getKey()], [$change->kind, $change->old_amount, $change->new_amount, (string) $change->user_id]);
        $this->assertSame(['reconciled'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $entry, 'action' => 'journal_edited'])->value('after'), true)['acknowledged']);
    }

    public function test_another_company_confirms_nothing_about_this_companys_records(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->as($this->ownerUser);
        [$journal] = $this->journal('2026-11-05', '60', 'Cash banked');
        $this->reconcile();
        $yes = ['acknowledge' => ['reconciled', 'matched', 'closed_period']];
        $expense = ['contact_id' => $b['supplier'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash', 'reference' => 'R-7781', 'issue_date' => '2026-11-07',
            'currency' => 'ETB', 'reason' => 'Planted', 'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '1', 'account_id' => $b['rent']]]];
        $entry = ['date' => '2026-11-05', 'memo' => 'Planted', 'reason' => 'Planted', 'lines' => [['account_id' => $b['bank'], 'debit' => '1'], ['account_id' => $b['equity'], 'credit' => '1']]];

        // Company B, confirming everything, reaches none of company A's records: each is not found.
        $this->as(User::query()->findOrFail($b['user']));
        $this->getJson("/api/v1/expenses/{$this->c['expense']}", $hb)->assertNotFound();
        $this->putJson("/api/v1/expenses/{$this->c['expense']}", [...$expense, ...$yes], $hb)->assertNotFound();
        $this->postJson("/api/v1/expenses/{$this->c['expense']}/void", ['reason' => 'Planted', ...$yes], $hb)->assertNotFound();
        $this->postJson("/api/v1/bills/{$this->c['posted_bill']}/void", ['reason' => 'Planted', ...$yes], $hb)->assertNotFound();
        $this->postJson("/api/v1/invoices/{$this->c['invoice']}/void", ['reason' => 'Planted', ...$yes], $hb)->assertNotFound();
        $this->putJson("/api/v1/journal-entries/{$journal}", [...$entry, ...$yes], $hb)->assertNotFound();
        $this->postJson("/api/v1/journal-entries/{$journal}/reverse", ['date' => '2026-11-10', 'reason' => 'Planted', ...$yes], $hb)->assertNotFound();
        $this->postJson("/api/v1/journal-requests/{$this->c['journal_request']}/approve", $yes, $hb)->assertNotFound();
        // And with company A's header it is not a member at all.
        $this->postJson("/api/v1/expenses/{$this->c['expense']}/void", ['reason' => 'Planted', ...$yes], $this->h)->assertForbidden();
        $this->assertSame(['posted', 0, 0], [$this->owner()->table('journal_entries')->where('id', $journal)->value('status'),
            $this->owner()->table('edit_overrides')->count(), $this->owner()->table('reconciliation_changes')->count()]);
        $this->assertNotSame('void', $this->owner()->table('documents')->where('id', $this->c['expense'])->value('status'));

        // Control: company A, with the same confirmation, voids its own reconciled expense and reverses its own journal
        // (so the not-found above is isolation), and what is on record is company A's alone.
        $this->as($this->ownerUser);
        $this->getJson("/api/v1/expenses/{$this->c['expense']}", $this->h)->assertOk()->assertJsonPath('edit_warnings.0.kind', 'reconciled');
        $this->postJson("/api/v1/expenses/{$this->c['expense']}/void", ['reason' => 'Entered twice', 'acknowledge' => ['reconciled']], $this->h)->assertOk()->assertJsonPath('status', 'void');
        $this->postJson("/api/v1/journal-entries/{$journal}/reverse", ['date' => '2026-11-10', 'reason' => 'Banked once only', 'acknowledge' => ['reconciled']], $this->h)->assertCreated();
        $this->assertSame([2, 0], [$this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count(),
            $this->owner()->table('edit_overrides')->where('company_id', $b['company'])->count()]);
        $this->assertSame([2, 0], [$this->owner()->table('reconciliation_changes')->where('company_id', $this->c['company'])->count(),
            $this->owner()->table('reconciliation_changes')->where('company_id', $b['company'])->count()]);
    }

    // ---------------------------------------------------------------------------------------------------

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }

    /** A cash journal into the bank, posted through the API. @return array{0: string, 1: string} the entry and its bank line */
    private function journal(string $date, string $amount, string $memo): array
    {
        $id = (string) $this->postJson('/api/v1/journal-entries', ['date' => $date, 'memo' => $memo, 'lines' => [
            ['account_id' => $this->c['bank'], 'debit' => $amount], ['account_id' => $this->c['equity'], 'credit' => $amount],
        ]], $this->h)->assertCreated()->json('id');

        return [$id, $this->bankLine($id)];
    }

    private function bankLine(string $entryId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entryId, 'account_id' => $this->c['bank']])->value('id');
    }

    /** Finishes the fixture's reconciliation of the bank to 8 Nov with every entry ticked. */
    private function reconcile(): string
    {
        $r = $this->c['reconciliation'];
        $lines = collect($this->getJson("/api/v1/reconciliations/{$r}", $this->h)->assertOk()->json('lines'));
        $balance = (string) $this->getJson("/api/v1/bank-accounts/{$this->c['bank']}/register?from=2026-01-01&to=2026-11-08", $this->h)->assertOk()->json('closing');
        $this->putJson("/api/v1/reconciliations/{$r}", ['ending_balance' => $balance, 'cleared' => $lines->pluck('journal_line_id')->all()], $this->h)->assertOk()
            ->assertJsonPath('difference', '0.00');
        $this->postJson("/api/v1/reconciliations/{$r}/complete", [], $this->h)->assertOk()->assertJsonPath('status', 'completed');

        return $r;
    }
}
