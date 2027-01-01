<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Compliance\ConnectorRegistry;
use App\Domain\Compliance\Jobs\SubmitEInvoice;
use App\Models\User;
use Illuminate\Bus\UniqueLock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A posted cash sale is edited in place, as a posted expense is (149, 155): it keeps its number and its entry number and
 * shows the new figures; the version before stays in its history, with one audit record of the edit. It stays posted
 * however often it is edited, and can still be voided. Its goods go back and leave again at the new quantity, the
 * take-back marked as undoing the sale (not a customer return). A cash sale registered with the tax authority, or one
 * a credit note was issued against, is corrected with a credit note instead. What the bank's statement agrees with and
 * closed books are confirmed first, as for every other edit.
 */
final class CashSaleEditTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    /** @var array<mixed> the countries e-invoicing runs in, as configured */
    private array $einvoiceCountries;

    protected function setUp(): void
    {
        parent::setUp();
        $this->einvoiceCountries = (array) config('einvoicing.countries');
        // No e-invoicing unless a test turns it on: a registered cash sale is corrected with a credit note (082).
        config(['einvoicing.force_sandbox' => false, 'einvoicing.countries' => [], 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // 20 bags at 50.00 in the main store
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> */
    private function sale(array $over = [], array $line = []): array
    {
        return ['contact_id' => $this->c['contact'], 'paid_from_account_id' => $this->c['bank'], 'payment_method' => 'cash',
            'reference' => 'TILL-0041', 'issue_date' => '2026-11-12', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '2', 'unit_price' => '1150', 'account_id' => $this->c['sales'],
                'item_id' => $this->c['stock_item'], ...$line]], ...$over];
    }

    public function test_a_posted_cash_sale_is_edited_in_place_with_its_goods_and_history(): void
    {
        $cash = $this->account('1000');
        $bankBefore = $this->net($this->c['bank']);
        $cashBefore = $this->net($cash);
        $salesBefore = $this->net($this->c['sales']);

        $first = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()
            ->assertJsonPath('status', 'posted')->assertJsonPath('total', '2300.00')
            ->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)->assertJsonPath('edit_warnings', [])->json();
        $id = $first['id'];
        $old = (string) $first['journal_entry_id'];
        $this->assertSame('18.00', $this->onHand());
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');

        // Three bags were sold, paid by mobile money: the same number, still posted, nothing due.
        $edited = $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['payment_method' => 'mobile_money', 'reference' => 'TB-88231',
            'lock_version' => $first['lock_version'], 'reason' => 'Three bags were sold, paid by mobile money'], ['quantity' => '3']), $this->h)->assertOk()
            ->assertJsonPath('number', $first['number'])->assertJsonPath('status', 'posted')->assertJsonPath('type', 'sales_receipt')
            ->assertJsonPath('total', '3450.00')->assertJsonPath('amount_due', '0.00')->assertJsonPath('payment_method', 'mobile_money')
            ->assertJsonPath('reference', 'TB-88231')->assertJsonPath('lines.0.quantity', '3.00')->assertJsonPath('can.correct', true)->json();
        $t = $this->trio($old, (string) $edited['journal_entry_id']);
        $this->assertSame(bcadd($bankBefore, '3450.00', 2), $this->net($this->c['bank']));
        $this->assertSame(bcsub($salesBefore, '3450.00', 2), $this->net($this->c['sales']));

        // The goods: the two bags came back as the edit's take-back of the sale, not as a return, and three left.
        $this->assertSame('17.00', $this->onHand());
        $moves = $this->owner()->table('stock_moves')->where(['company_id' => $this->c['company'], 'document_id' => $id])->get(['id', 'kind', 'quantity', 'undoes_id']);
        $takeBack = $moves->whereNotNull('undoes_id');
        $this->assertCount(1, $takeBack);
        $this->assertSame('sale', $moves->firstWhere('id', $takeBack->first()->undoes_id)->kind, 'it undoes the sale it took back');
        $this->assertSame(0, $moves->where('kind', 'sale_return')->whereNull('undoes_id')->count(), 'no customer return on the bin card');

        // One record of the edit, naming the three entries and the version it saved.
        $since = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->get(['action', 'subject_type', 'subject_id', 'after', 'reason']);
        $this->assertSame(1, $since->where('action', 'edited_after_posting')->count());
        $this->assertSame(0, $since->where('action', 'posted')->count());
        $record = $since->firstWhere('action', 'edited_after_posting');
        $this->assertSame(['sales_receipt', $id, 'Three bags were sold, paid by mobile money'], [$record->subject_type, (string) $record->subject_id, $record->reason]);
        $after = json_decode((string) $record->after, true);
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);
        $this->assertSame(1, $after['version_saved']);
        $this->assertSame(['2300.00', '3450.00'], [$after['changes']['total']['old'], $after['changes']['total']['new']]);
        $this->assertSame(['cash', 'mobile_money'], [$after['changes']['payment_method']['old'], $after['changes']['payment_method']['new']]);

        // The version before is in its history, as it was.
        $this->getJson("/api/v1/sales-receipts/{$id}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.version', 1)->assertJsonPath('versions.0.reason', 'Three bags were sold, paid by mobile money')
            ->assertJsonPath('versions.0.snapshot.total', '2300.00')->assertJsonPath('versions.0.snapshot.reference', 'TILL-0041')
            ->assertJsonPath('versions.0.snapshot.lines.0.quantity', '2.00');
        $this->assertCount(1, collect($this->getJson('/api/v1/sales-receipts', $this->h)->assertOk()->json('data'))->where('id', $id));

        // Edited again: received into the cash box, back to two bags. It stays posted, and is edited as often as it needs.
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['paid_from_account_id' => $cash, 'reason' => 'It went into the cash box, two bags']), $this->h)
            ->assertOk()->assertJsonPath('number', $first['number'])->assertJsonPath('status', 'posted')->assertJsonPath('total', '2300.00')
            ->assertJsonPath('paid_from.id', $cash)->assertJsonPath('can.correct', true);
        $second = $this->trio($t->new, (string) $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id'));
        $this->assertSame($t->number, $second->number);
        $this->assertSame('18.00', $this->onHand());
        $this->assertSame($bankBefore, $this->net($this->c['bank']));
        $this->assertSame(bcadd($cashBefore, '2300.00', 2), $this->net($cash));
        $this->getJson("/api/v1/sales-receipts/{$id}/history", $this->h)->assertOk()->assertJsonCount(2, 'versions')
            ->assertJsonPath('versions.0.reason', 'It went into the cash box, two bags')->assertJsonPath('versions.0.snapshot.total', '3450.00');
        $this->assertSame('posted', $this->owner()->table('documents')->where('id', $id)->value('status'));

        // Voided afterwards: the entry that stands is reversed and the goods come back.
        $this->postJson("/api/v1/sales-receipts/{$id}/void", ['reason' => 'Rang up twice'], $this->h)->assertOk()->assertJsonPath('status', 'void')
            ->assertJsonPath('can.correct', false);
        $this->assertSame('20.00', $this->onHand());
        $this->assertSame($cashBefore, $this->net($cash));
        $this->assertSame($salesBefore, $this->net($this->c['sales']));
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_an_edit_needs_a_reason_and_a_posted_cash_sale_never_goes_back_to_a_draft(): void
    {
        $first = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();
        $id = $first['id'];

        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale([], ['quantity' => '3']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'x'], ['quantity' => '3']), $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['intent' => 'draft', 'reason' => 'Back to a draft'], ['quantity' => '3']), $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        // Checked as a new cash sale is: a money account, a customer, an income account, a date not after today.
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Wrong account', 'paid_from_account_id' => $this->c['sales']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Wrong customer', 'contact_id' => $this->c['supplier']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Wrong account'], ['account_id' => $this->account('6200')]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Wrong date', 'issue_date' => '2099-01-01']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('issue_date');
        // Someone else saved it meanwhile.
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Read before the last change', 'lock_version' => $first['lock_version'] + 5]), $this->h)->assertStatus(409);

        // Nothing changed: the same entry, no version, no record of an edit, the goods as they were.
        $this->getJson("/api/v1/sales-receipts/{$id}", $this->h)->assertOk()->assertJsonPath('total', '2300.00')->assertJsonPath('journal_entry_id', $first['journal_entry_id']);
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->count());
        $this->assertSame('18.00', $this->onHand());
        // Its own number sent back with an edit, as the form does, is the number it keeps (another one typed: NumberChangeTest).
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'The same number', 'number' => $first['number']]), $this->h)
            ->assertOk()->assertJsonPath('number', $first['number']);

        // A void cash sale is not changed.
        $this->postJson("/api/v1/sales-receipts/{$id}/void", ['reason' => 'Entered twice'], $this->h)->assertOk();
        $this->putJson("/api/v1/sales-receipts/{$id}", $this->sale(['reason' => 'Bring it back'], ['quantity' => '3']), $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->getJson("/api/v1/sales-receipts/{$id}", $this->h)->assertOk()->assertJsonPath('status', 'void')->assertJsonPath('can.correct', false)->assertJsonPath('correct_blocked', null);
    }

    public function test_a_credited_or_registered_cash_sale_is_corrected_with_a_credit_note_and_one_still_waiting_is_sent_again(): void
    {
        $sale = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();

        // A credit note was issued against it: the sale is not changed under it, and the page says why.
        $credit = $this->postJson("/api/v1/sales-receipts/{$sale['id']}/credit-notes", ['issue_date' => '2026-11-13', 'notes' => 'One bag returned',
            'restock' => true, 'lines' => [['description' => 'Roasted coffee 1 kg', 'quantity' => '1', 'unit_price' => '1150', 'account_id' => $this->c['sales'],
                'item_id' => $this->c['stock_item']]]], $this->h)->assertCreated()->json();
        // A draft credit note is no reason yet.
        $this->getJson("/api/v1/sales-receipts/{$sale['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true);
        $this->postJson("/api/v1/invoices/{$credit['id']}/approve", [], $this->h)->assertOk();
        $number = (string) $this->owner()->table('documents')->where('id', $credit['id'])->value('number');
        $blocked = (string) $this->getJson("/api/v1/sales-receipts/{$sale['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->json('correct_blocked');
        $this->assertSame("Credit note {$number} was issued against {$sale['number']}: void the credit note first, or correct the sale with another credit note.", $blocked);
        $this->assertSame($blocked, (string) $this->putJson("/api/v1/sales-receipts/{$sale['id']}", $this->sale(['reason' => 'Three bags'], ['quantity' => '3']), $this->h)
            ->assertUnprocessable()->json('message'));
        // The credit note voided, the sale is edited again.
        $this->postJson("/api/v1/invoices/{$credit['id']}/void", ['reason' => 'Issued in error'], $this->h)->assertOk();
        $this->putJson("/api/v1/sales-receipts/{$sale['id']}", $this->sale(['reason' => 'Three bags'], ['quantity' => '3']), $this->h)->assertOk()
            ->assertJsonPath('total', '3450.00')->assertJsonPath('number', $sale['number']);

        // E-invoicing on (the tax authority's practice service). Registered: corrected with a credit note, never edited.
        config(['einvoicing.force_sandbox' => true, 'einvoicing.countries' => $this->einvoiceCountries]);
        $this->app->forgetInstance(ConnectorRegistry::class);   // a singleton, built from the settings when first used
        $cleared = $this->postJson('/api/v1/sales-receipts', $this->sale(['reference' => 'TILL-0043']), $this->h)->assertCreated()->json();
        $this->assertSame('cleared', $this->owner()->table('einvoice_submissions')->where('document_id', $cleared['id'])->value('status'));
        $why = (string) $this->getJson("/api/v1/sales-receipts/{$cleared['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', false)
            ->assertJsonPath('can.credit', true)->json('correct_blocked');
        $this->assertStringContainsString('registered with the tax authority', $why);
        $this->assertStringContainsString('credit note', $why);
        $this->putJson("/api/v1/sales-receipts/{$cleared['id']}", $this->sale(['reference' => 'TILL-0043', 'reason' => 'One bag only'], ['quantity' => '1']), $this->h)
            ->assertUnprocessable();
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $cleared['id'])->count());
        // Waiting to be registered (the queue held here): edited, and sent again with the figures as edited.
        Queue::fake();
        $waiting = $this->postJson('/api/v1/sales-receipts', $this->sale(['reference' => 'TILL-0042']), $this->h)->assertCreated()->json();
        $this->assertSame('queued', $this->owner()->table('einvoice_submissions')->where('document_id', $waiting['id'])->value('status'));
        $this->getJson("/api/v1/sales-receipts/{$waiting['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true);
        Queue::assertPushed(SubmitEInvoice::class, 1);
        // One job per submission waits at a time (ShouldBeUnique): a job still waiting reads the figures as they are when
        // it runs. Here the first attempt has been taken off the queue, so the edit puts the submission back on it.
        $submission = (string) $this->owner()->table('einvoice_submissions')->where('document_id', $waiting['id'])->value('id');
        (new UniqueLock(Cache::driver()))->release(new SubmitEInvoice($this->c['company'], $submission));
        $this->putJson("/api/v1/sales-receipts/{$waiting['id']}", $this->sale(['reference' => 'TILL-0042', 'reason' => 'One bag only'], ['quantity' => '1']), $this->h)
            ->assertOk()->assertJsonPath('total', '1150.00');
        $this->assertSame('queued', $this->owner()->table('einvoice_submissions')->where('document_id', $waiting['id'])->value('status'));
        Queue::assertPushed(SubmitEInvoice::class, 2);
    }

    public function test_a_sale_the_bank_statement_agrees_with_and_closed_books_are_confirmed_first(): void
    {
        $sale = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();
        $id = $sale['id'];
        $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/statements", ['csv' => "Date,Description,Reference,Debit,Credit,Balance\n"
            . "12/11/2026,Cash deposit TILL-0041,DP-1,,2300.00,\n"], $this->h)->assertCreated()->assertJsonPath('imported', 1);
        $statementLine = (string) $this->owner()->table('bank_transactions')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['bank'], 'amount' => '2300.00'])->value('id');
        $bankLine = (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $sale['journal_entry_id'], 'account_id' => $this->c['bank']])->value('id');
        $this->postJson("/api/v1/statement-lines/{$statementLine}/match", ['journal_line_id' => $bankLine], $this->h)->assertOk();

        // Matched to the bank's statement: the page says what an edit will ask, and the save asks.
        $this->getJson("/api/v1/sales-receipts/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)
            ->assertJsonCount(1, 'edit_warnings')->assertJsonPath('edit_warnings.0.kind', 'matched');
        $change = $this->sale(['reason' => 'The slip number was wrong', 'reference' => 'TILL-0040']);
        $this->putJson("/api/v1/sales-receipts/{$id}", $change, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'matched');
        $this->assertSame(0, $this->owner()->table('document_versions')->where('document_id', $id)->count());
        // Confirmed: saved under its number, and the statement match follows the entry.
        $this->putJson("/api/v1/sales-receipts/{$id}", [...$change, 'acknowledge' => ['matched']], $this->h)->assertOk()
            ->assertJsonPath('number', $sale['number'])->assertJsonPath('reference', 'TILL-0040');
        $carried = (string) $this->owner()->table('journal_lines')->where(['account_id' => $this->c['bank'],
            'journal_entry_id' => $this->owner()->table('documents')->where('id', $id)->value('journal_entry_id')])->value('id');
        $this->assertNotSame($bankLine, $carried);
        $this->assertSame($carried, (string) $this->owner()->table('bank_transactions')->where('id', $statementLine)->value('journal_line_id'));
        $this->assertSame(['matched'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])
            ->orderByDesc('id')->value('after'), true)['acknowledged']);

        // The books are closed through November: a bookkeeper cannot edit it; an owner can once confirmed, and they close again.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $other = $this->postJson('/api/v1/sales-receipts', $this->sale(['issue_date' => '2026-12-01', 'reference' => 'TILL-0050']), $this->h)->assertCreated()->json();
        $back = $this->sale(['issue_date' => '2026-11-28', 'reference' => 'TILL-0050', 'reason' => 'It was sold in November']);
        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        $this->getJson("/api/v1/sales-receipts/{$other['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('edit_warnings', []);
        $this->putJson("/api/v1/sales-receipts/{$other['id']}", [...$back, 'acknowledge' => ['closed_period']], $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->putJson("/api/v1/sales-receipts/{$other['id']}", $back, $this->h)->assertStatus(409)->assertJsonPath('warnings.0.kind', 'closed_period');
        $this->putJson("/api/v1/sales-receipts/{$other['id']}", [...$back, 'acknowledge' => ['closed_period']], $this->h)->assertOk()
            ->assertJsonPath('issue_date', '2026-11-28')->assertJsonPath('number', $other['number']);
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
    }

    public function test_who_may_edit_a_posted_cash_sale(): void
    {
        $posted = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();
        $change = $this->sale(['reason' => 'Three bags'], ['quantity' => '3']);

        foreach (['approver', 'viewer'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $this->assertStringContainsString('transactions.edit', (string) $this->putJson("/api/v1/sales-receipts/{$posted['id']}", $change, $this->h)->assertForbidden()->json('message'));
        }
        // Recording sales is not editing posted ones.
        $this->actingAs($this->member('custom', ['invoices.view', 'invoices.create', 'payments.receive']), 'sanctum');
        $this->putJson("/api/v1/sales-receipts/{$posted['id']}", $change, $this->h)->assertForbidden();

        // A bookkeeper edits it, and the record says who.
        $keeper = $this->member('bookkeeper');
        $this->actingAs($keeper, 'sanctum');
        $this->getJson("/api/v1/sales-receipts/{$posted['id']}", $this->h)->assertOk()->assertJsonPath('can.correct', true);
        $this->putJson("/api/v1/sales-receipts/{$posted['id']}", $change, $this->h)->assertOk()->assertJsonPath('total', '3450.00');
        $this->assertSame((string) $keeper->getKey(), (string) $this->owner()->table('audit_log')->where(['subject_id' => $posted['id'], 'action' => 'edited_after_posting'])->value('user_id'));
        $this->assertSame((string) $keeper->getKey(), (string) $this->owner()->table('document_versions')->where('document_id', $posted['id'])->value('edited_by'));
    }

    public function test_another_company_cannot_edit_the_cash_sale_and_nothing_of_theirs_goes_on_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirSale = fn (string $qty) => ['contact_id' => $b['contact'], 'paid_from_account_id' => $b['bank'], 'payment_method' => 'cash', 'issue_date' => '2026-11-12',
            'currency' => 'ETB', 'warehouse_id' => $b['store'], 'lines' => [['description' => 'Coffee', 'quantity' => $qty, 'unit_price' => '100', 'account_id' => $b['sales'],
                'item_id' => $b['stock_item']]]];
        $theirs = $this->postJson('/api/v1/sales-receipts', $theirSale('1'), $hb)->assertCreated()->json();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $ours = $this->postJson('/api/v1/sales-receipts', $this->sale(), $this->h)->assertCreated()->json();

        // Our own sale takes nothing of theirs: not their bank, customer, account, item or store.
        $reason = ['reason' => 'Planted'];
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale([...$reason, 'paid_from_account_id' => $b['bank']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('paid_from_account_id');
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale([...$reason, 'contact_id' => $b['contact']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale($reason, ['account_id' => $b['sales']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale($reason, ['item_id' => $b['stock_item']]), $this->h)->assertUnprocessable();
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale([...$reason, 'warehouse_id' => $b['store']]), $this->h)->assertUnprocessable();
        // Theirs is not found from here.
        $this->getJson("/api/v1/sales-receipts/{$theirs['id']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/sales-receipts/{$theirs['id']}/history", $this->h)->assertNotFound();
        $this->putJson("/api/v1/sales-receipts/{$theirs['id']}", $this->sale($reason), $this->h)->assertNotFound();
        $this->assertSame(0, $this->owner()->table('document_versions')->whereIn('document_id', [$ours['id'], $theirs['id']])->count());

        // The same edit on our own succeeds; they see none of it.
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", $this->sale(['reason' => 'Three bags'], ['quantity' => '3']), $this->h)->assertOk()->assertJsonPath('total', '3450.00');
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->getJson("/api/v1/sales-receipts/{$ours['id']}", $hb)->assertNotFound();
        $this->getJson("/api/v1/sales-receipts/{$ours['id']}/history", $hb)->assertNotFound();
        $this->putJson("/api/v1/sales-receipts/{$ours['id']}", [...$theirSale('5'), 'reason' => 'Taking it'], $hb)->assertNotFound();
        // Their own edit succeeds under their own number; ours stays as it was left.
        $this->putJson("/api/v1/sales-receipts/{$theirs['id']}", [...$theirSale('2'), 'reason' => 'Two were sold'], $hb)->assertOk()
            ->assertJsonPath('number', $theirs['number'])->assertJsonPath('total', '200.00');
        $this->assertSame('3450.00', (string) $this->owner()->table('documents')->where('id', $ours['id'])->value('total'));
    }

    /** The entry an edit replaced, the entry that cancels it and the entry that stands, checked as the database holds them. */
    private function trio(string $oldId, string $newId): object
    {
        $entries = $this->owner()->table('journal_entries');
        $old = (clone $entries)->where('id', $oldId)->sole();
        $new = (clone $entries)->where('id', $newId)->sole();
        $mirror = (clone $entries)->where(['company_id' => $old->company_id, 'source_type' => 'reversal', 'source_id' => $oldId])->sole();
        $this->assertNotSame($oldId, $newId);
        $this->assertSame(['replaced', 'replaced', 'posted'], [$old->status, $mirror->status, $new->status]);
        $this->assertSame([(int) $old->number, (int) $old->number], [(int) $mirror->number, (int) $new->number], 'one entry number through the edit');
        $this->assertSame($oldId, (string) $new->replaces_id);
        $this->assertSame([(string) $old->source_type, (string) $old->source_id], [(string) $new->source_type, (string) $new->source_id], 'the entry of the same sale');

        return (object) ['old' => $oldId, 'mirror' => (string) $mirror->id, 'new' => $newId, 'number' => (int) $old->number];
    }

    private function onHand(): string
    {
        return (string) $this->owner()->table('stock_balances')->where(['company_id' => $this->c['company'], 'item_id' => $this->c['stock_item'], 'warehouse_id' => $this->c['store']])
            ->selectRaw('quantity::numeric(18,2)::text AS q')->value('q');
    }

    private function net(string $accountId): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $accountId])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    /** @param list<string>|null $permissions grants stored on the membership (the custom role) */
    private function member(string $role, ?array $permissions = null): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]
            + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }
}
