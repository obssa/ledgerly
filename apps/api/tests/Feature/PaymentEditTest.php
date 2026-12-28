<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A posted payment received, payment made or refund is edited in place (142, 147): its entry keeps its number and shows
 * the new figures, the invoices or bills it settles end as if it had been entered that way, the version before stays
 * in its history, and one audit record tells of the edit. The customer or supplier and the currency never change. What
 * a bank deposit, a filed withholding return, what others say of the payment (a presented cheque, a refund out of it)
 * and closed books stop the edit or part of it; a reversed payment is not changed. What the bank's statement agrees with
 * is edited once the person confirms the warning (150).
 */
final class PaymentEditTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @return array<string, mixed> a payment from the fixture's customer: 300.00 in cash on 12 Nov */
    private function received(array $over = []): array
    {
        return ['contact_id' => $this->c['contact'], 'account_id' => $this->account('1000'), 'payment_date' => '2026-11-12', 'method' => 'cash',
            'reference' => 'RC-1', 'currency' => 'ETB', 'amount' => '300', 'acknowledge' => ['unallocated'], ...$over];
    }

    /** @return array<string, mixed> a payment to the fixture's supplier: 150.00 from the bank on 12 Nov */
    private function paid(array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-12', 'method' => 'bank_transfer',
            'reference' => 'TT-1', 'currency' => 'ETB', 'amount' => '150', 'acknowledge' => ['unallocated'], ...$over];
    }

    public function test_a_posted_payment_is_edited_in_place_and_listed_once_everywhere(): void
    {
        $cash = $this->account('1000');
        $bank = $this->c['bank'];
        $receivable = $this->systemAccount('accounts_receivable');
        $a = $this->c['invoice'];
        $b = $this->invoice('400');
        $dueA = $this->due($a);
        $this->assertSame('400.00', $this->due($b));
        $checkBefore = $this->check('receivable');
        [$cashBefore, $bankBefore, $receivableBefore] = [$this->net($cash), $this->net($bank), $this->net($receivable)];

        $first = $this->postJson('/api/v1/payments-received', $this->received(['allocations' => [['invoice_id' => $a, 'amount' => '300']]]), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $old = (string) $first['journal_entry_id'];
        $this->assertSame(bcsub($dueA, '300.00', 2), $this->due($a));
        $shown = $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)->json();
        $this->assertNotEmpty($shown['lock_version']);
        $auditBefore = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->max('id');

        // The date, the account, how it came, the reference, the amount, and what it settles: 100.00 of the first invoice
        // and the whole of the second.
        $edited = $this->putJson("/api/v1/payments-received/{$id}", $this->received([
            'payment_date' => '2026-11-13', 'account_id' => $bank, 'method' => 'bank_transfer', 'reference' => 'RC-2', 'amount' => '500',
            'allocations' => [['invoice_id' => $a, 'amount' => '100'], ['invoice_id' => $b, 'amount' => '400']],
            'lock_version' => $shown['lock_version'], 'reason' => 'The bank shows 500, on the 13th',
        ]), $this->h)->assertOk()
            ->assertJsonPath('id', $id)->assertJsonPath('status', 'posted')->assertJsonPath('amount', '500.00')->assertJsonPath('payment_date', '2026-11-13')
            ->assertJsonPath('account_id', $bank)->assertJsonPath('method', 'bank_transfer')->assertJsonPath('reference', 'RC-2')
            ->assertJsonPath('unallocated', '0.00')->assertJsonPath('can.correct', true)->assertJsonCount(2, 'allocations')->json();
        $new = (string) $edited['journal_entry_id'];
        $t = $this->trio($old, $new);
        $this->assertNotSame($shown['lock_version'], $edited['lock_version']);

        // The invoices are as if the payment had been entered this way.
        $this->assertSame([bcsub($dueA, '100.00', 2), 'part_paid'], [$this->due($a), $this->statusOf($a)]);
        $this->assertSame(['0.00', 'paid'], [$this->due($b), $this->statusOf($b)]);

        // The entry that stands: 500.00 into the bank on the new date, off the customer's account.
        $this->assertSame('500.00', (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $new, 'account_id' => $bank])->value('debit'));
        $this->assertSame(bcadd($bankBefore, '500.00', 2), $this->net($bank));
        $this->assertSame($cashBefore, $this->net($cash), 'the cash account it was first received into holds nothing of it');
        $this->assertSame(bcsub($receivableBefore, '500.00', 2), $this->net($receivable));
        $this->assertSame('2026-11-13', substr((string) $this->owner()->table('journal_entries')->where('id', $new)->value('entry_date'), 0, 10));

        // One record of the edit, naming the three entries and the version it saved; nothing is "posted" a second time.
        $since = $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->where('id', '>', $auditBefore)->get(['action', 'subject_type', 'subject_id', 'after', 'reason']);
        $this->assertSame(1, $since->where('action', 'edited_after_posting')->count());
        $this->assertSame(0, $since->where('action', 'posted')->count());
        $record = $since->firstWhere('action', 'edited_after_posting');
        $this->assertSame(['payment', $id, 'The bank shows 500, on the 13th'], [$record->subject_type, (string) $record->subject_id, $record->reason]);
        $after = json_decode((string) $record->after, true);
        $this->assertSame([$t->old, $t->mirror, $t->new], [$after['replaced_entry_id'], $after['mirror_entry_id'], $after['entry_id']]);
        $this->assertSame(1, $after['version_saved']);
        $this->assertSame(['300.00', '500.00'], [$after['changes']['amount']['old'], $after['changes']['amount']['new']]);
        $this->assertSame(['cash', 'bank_transfer'], [$after['changes']['method']['old'], $after['changes']['method']['new']]);
        $this->assertCount(1, $after['changes']['allocations']['old']);
        $this->assertCount(2, $after['changes']['allocations']['new']);

        // The version before is in its history, as it was.
        $history = $this->getJson("/api/v1/payments-received/{$id}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.version', 1)->assertJsonPath('versions.0.reason', 'The bank shows 500, on the 13th')
            ->assertJsonPath('versions.0.snapshot.amount', '300.00')->assertJsonPath('versions.0.snapshot.reference', 'RC-1')
            ->assertJsonPath('versions.0.snapshot.account_id', $cash)->assertJsonPath('versions.0.snapshot.allocations.0.amount', '300.00')
            ->assertJsonPath('modified.action', 'edited_after_posting');
        $this->assertTrue(collect($history->json('audit'))->pluck('action')->contains('edited_after_posting'));
        $this->assertSame($old, (string) $this->owner()->table('payment_versions')->where(['company_id' => $this->c['company'], 'payment_id' => $id])->value('journal_entry_id'));

        // One row in the payments list, the journal list, the transaction list, the general ledger, the bank register and
        // the customer's statement.
        $listed = collect($this->getJson('/api/v1/payments-received', $this->h)->assertOk()->json('data'))->where('id', $id);
        $this->assertCount(1, $listed);
        $this->assertSame('500.00', $listed->first()['amount']);
        $journals = collect($this->getJson('/api/v1/journal-entries?from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('data'))->where('number', $t->number);
        $this->assertSame([$t->new], $journals->pluck('id')->values()->all());
        $rows = collect($this->getJson('/api/v1/reports/transactions?report=transactions&from=2026-11-12&to=2026-11-13', $this->h)->assertOk()->json('rows'))->pluck('id');
        $this->assertTrue($rows->contains($t->new));
        $this->assertFalse($rows->contains($t->old) || $rows->contains($t->mirror));
        $ledger = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-12&to=2026-11-13&account_id={$bank}", $this->h)->assertOk()->json('accounts.0.lines'));
        $this->assertSame([$t->new], $ledger->where('entry', $t->number)->pluck('entry_id')->unique()->values()->all());
        $this->assertCount(1, $this->register($bank)->where('entry', $t->number));
        $this->assertCount(0, $this->register($cash)->where('entry', $t->number), 'the cash account shows nothing');
        $statement = collect($this->getJson("/api/v1/customers/{$this->c['contact']}/statement?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()->json('lines'))->where('payment_id', $id);
        $this->assertSame([$t->new], $statement->pluck('entry_id')->unique()->values()->all());
        $this->assertSame('500.00', number_format((float) $statement->sum(fn (array $l) => (float) $l['credit']), 2, '.', ''));

        // The receivable control account still equals what customers owe, document by document.
        $check = $this->check('receivable');
        $this->assertSame($checkBefore['difference'], $check['difference']);
        $this->assertSame(bcsub((string) $checkBefore['ledger'], '500.00', 2), bcadd((string) $check['ledger'], '0', 2));

        // Moved from one invoice to the other: the whole 500.00 on the first, the second owes again.
        $moved = $this->putJson("/api/v1/payments-received/{$id}", $this->received([
            'payment_date' => '2026-11-13', 'account_id' => $bank, 'method' => 'bank_transfer', 'reference' => 'RC-2', 'amount' => '500',
            'allocations' => [['invoice_id' => $a, 'amount' => '500']], 'lock_version' => $edited['lock_version'], 'reason' => 'It was all for the first invoice',
        ]), $this->h)->assertOk()->assertJsonPath('unallocated', '0.00')->assertJsonCount(1, 'allocations')->json();
        $this->assertSame([bcsub($dueA, '500.00', 2), 'part_paid'], [$this->due($a), $this->statusOf($a)]);
        $this->assertSame(['400.00', 'posted'], [$this->due($b), $this->statusOf($b)]);
        $again = $this->trio($new, (string) $moved['journal_entry_id']);
        $this->assertSame($t->number, $again->number);
        $this->assertSame($checkBefore['difference'], $this->check('receivable')['difference']);

        // A smaller amount, part of it left as the customer's credit.
        $this->putJson("/api/v1/payments-received/{$id}", $this->received([
            'payment_date' => '2026-11-13', 'account_id' => $bank, 'method' => 'bank_transfer', 'reference' => 'RC-2', 'amount' => '200',
            'allocations' => [['invoice_id' => $a, 'amount' => '150']], 'reason' => 'Only 200 arrived',
        ]), $this->h)->assertOk()->assertJsonPath('amount', '200.00')->assertJsonPath('unallocated', '50.00');
        $this->assertSame(bcsub($dueA, '150.00', 2), $this->due($a));
        $this->assertSame('400.00', $this->due($b));
        $this->assertSame(bcadd($bankBefore, '200.00', 2), $this->net($bank));
        $this->assertSame(bcsub($receivableBefore, '200.00', 2), $this->net($receivable));
        $this->assertSame($checkBefore['difference'], $this->check('receivable')['difference']);
        $this->getJson("/api/v1/payments-received/{$id}/history", $this->h)->assertOk()->assertJsonCount(3, 'versions')
            ->assertJsonPath('versions.0.version', 3)->assertJsonPath('versions.0.snapshot.amount', '500.00');
        // The log of settlements comes to what stands: 150.00 on the first invoice, nothing on the second.
        $logged = fn (string $doc) => (string) $this->owner()->table('application_log')->where(['company_id' => $this->c['company'], 'payment_id' => $id, 'document_id' => $doc])
            ->selectRaw('coalesce(sum(amount), 0)::numeric(20,2)::text AS s')->value('s');
        $this->assertSame(['150.00', '0.00'], [$logged($a), $logged($b)]);

        // Reversed afterwards: a reversal someone asked for, of the entry that stands; it is not edited again.
        $this->postJson("/api/v1/payments-received/{$id}/reverse", ['date' => '2026-11-14', 'reason' => 'The transfer came back'], $this->h)->assertOk();
        $this->assertSame($dueA, $this->due($a));
        $this->assertSame([$cashBefore, $bankBefore, $receivableBefore], [$this->net($cash), $this->net($bank), $this->net($receivable)]);
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('status', 'reversed')->assertJsonPath('can.correct', false)->assertJsonPath('correct_blocked', null);
        $this->putJson("/api/v1/payments-received/{$id}", $this->received(['reason' => 'Bring it back']), $this->h)->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
    }

    public function test_an_edit_needs_a_reason_keeps_the_customer_and_is_checked_as_a_new_payment_is(): void
    {
        $a = $this->c['invoice'];
        $dueA = $this->due($a);
        $first = $this->postJson('/api/v1/payments-received', $this->received(['allocations' => [['invoice_id' => $a, 'amount' => '300']]]), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $lock = $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->json('lock_version');
        $keep = ['allocations' => [['invoice_id' => $a, 'amount' => '300']]];
        // Another customer of the company, with an invoice of their own.
        $other = (string) Str::uuid();
        $this->owner()->table('contacts')->insert(['id' => $other, 'company_id' => $this->c['company'], 'name' => 'Another customer', 'is_customer' => true]);
        $theirs = $this->invoice('250', $other);

        $put = fn (array $over) => $this->putJson("/api/v1/payments-received/{$id}", $this->received([...$keep, ...$over]), $this->h);
        $put([])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $put(['reason' => 'x'])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $reason = ['reason' => 'Checked as a new one'];
        // More allocated than it brings; more than the invoice owes; another customer's invoice; an account that is not money;
        // a date after today; a fee above the amount; an amount owed by journal.
        $put([...$reason, 'amount' => '200'])->assertUnprocessable()->assertJsonValidationErrors('allocations');
        $put([...$reason, 'amount' => '99999', 'allocations' => [['invoice_id' => $a, 'amount' => '99999']]])->assertUnprocessable()->assertJsonValidationErrors('allocations.0.amount');
        $put([...$reason, 'allocations' => [['invoice_id' => $theirs, 'amount' => '100']]])->assertUnprocessable()->assertJsonValidationErrors('allocations.0.invoice_id');
        $put([...$reason, 'account_id' => $this->account('6200')])->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $put([...$reason, 'payment_date' => '2099-01-01'])->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $put([...$reason, 'fee' => '301'])->assertUnprocessable()->assertJsonValidationErrors('fee');
        $put([...$reason, 'items' => [['item_id' => (string) Str::uuid(), 'amount' => '1']]])->assertUnprocessable()->assertJsonValidationErrors('items');
        // Each kind is edited through its own route: a payment received is not a payment made, nor a refund.
        $this->putJson("/api/v1/payments-made/{$id}", $this->paid($reason), $this->h)->assertNotFound();
        $this->putJson("/api/v1/refunds/{$id}", $this->received($reason), $this->h)->assertNotFound();
        $this->putJson("/api/v1/payments-received/{$this->c['refund']}", $this->received($reason), $this->h)->assertNotFound();
        $this->putJson("/api/v1/payments-received/{$this->c['payment_made']}", $this->received($reason), $this->h)->assertNotFound();
        // Read before someone else changed it.
        $put([...$reason, 'lock_version' => 'not-what-stands'])->assertStatus(409);

        // Refused every time, it is as it was: the same entry, no version, no record, and the invoice owes what it did.
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('amount', '300.00')->assertJsonPath('journal_entry_id', $first['journal_entry_id'])
            ->assertJsonPath('lock_version', $lock)->assertJsonCount(1, 'allocations');
        $this->assertSame('posted', $this->owner()->table('journal_entries')->where('id', $first['journal_entry_id'])->value('status'));
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $id)->count());
        $this->assertSame(0, $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->count());
        $this->assertSame(bcsub($dueA, '300.00', 2), $this->due($a));

        // The customer and the currency are the payment's own, whatever is sent.
        $this->putJson("/api/v1/payments-received/{$id}", $this->received([...$keep, ...$reason, 'contact_id' => $other, 'currency' => 'USD', 'reference' => 'RC-9', 'lock_version' => $lock]), $this->h)
            ->assertOk()->assertJsonPath('contact_id', $this->c['contact'])->assertJsonPath('currency', 'ETB')->assertJsonPath('reference', 'RC-9')->assertJsonPath('amount', '300.00');
        $this->assertSame(bcsub($dueA, '300.00', 2), $this->due($a));
        $this->assertSame('250.00', $this->due($theirs));
    }

    public function test_what_the_bank_a_deposit_a_cheque_and_a_filed_return_say_is_not_edited_away(): void
    {
        // The fixture's payment: 50.00 into the bank on 3 Nov. The bank's statement line for it, matched.
        $id = $this->c['payment'];
        $entry = (string) $this->owner()->table('payments')->where('id', $id)->value('journal_entry_id');
        $body = $this->received(['account_id' => $this->c['bank'], 'payment_date' => '2026-11-03', 'reference' => null, 'amount' => '60',
            'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '60']], 'reason' => 'The slip says 60']);
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true);
        $this->postJson("/api/v1/bank-accounts/{$this->c['bank']}/statements", ['csv' => "Date,Description,Reference,Debit,Credit,Balance\n03/11/2026,Cash deposit,DP-1,,50.00,\n"], $this->h)
            ->assertCreated();
        $line = (string) $this->owner()->table('bank_transactions')->where(['company_id' => $this->c['company'], 'account_id' => $this->c['bank'], 'amount' => '50'])->value('id');
        $bankLine = (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $this->c['bank']])->value('id');
        $this->postJson("/api/v1/statement-lines/{$line}/match", ['journal_line_id' => $bankLine], $this->h)->assertOk();
        // 150: not a refusal. The page says it before anything is typed, the save asks first and changes nothing.
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)
            ->assertJsonPath('edit_warnings.0.kind', 'matched')->assertJsonPath('edit_warnings.0.statement_date', '2026-11-03');
        $this->putJson("/api/v1/payments-received/{$id}", $body, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'matched');
        $this->assertSame($entry, (string) $this->owner()->table('payments')->where('id', $id)->value('journal_entry_id'));
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $id)->count());
        // Confirmed: saved. 60 is not what the bank showed, so the statement line is let go and waits to be matched again.
        $this->putJson("/api/v1/payments-received/{$id}", [...$body, 'acknowledge' => ['matched']], $this->h)->assertOk()->assertJsonPath('amount', '60.00');
        $this->assertNull($this->owner()->table('bank_transactions')->where('id', $line)->value('journal_line_id'));
        $this->assertSame('{matched}', $this->owner()->table('edit_overrides')->where('journal_entry_id', $entry)->value('kinds'));
        $this->assertSame(['matched'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->value('after'), true)['acknowledged']);

        // A payment banked on a deposit: the deposit lets it go first.
        $undeposited = $this->systemAccount('undeposited_funds');
        $waiting = $this->postJson('/api/v1/payments-received', $this->received(['account_id' => $undeposited, 'method' => 'cheque', 'payment_date' => '2026-11-09']), $this->h)->assertCreated()->json('id');
        $this->putJson("/api/v1/payments-received/{$waiting}", $this->received(['account_id' => $undeposited, 'method' => 'cheque', 'payment_date' => '2026-11-09', 'amount' => '320', 'reason' => 'The cheque says 320']), $this->h)
            ->assertOk()->assertJsonPath('amount', '320.00');
        $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'payments' => [$waiting]], $this->h)->assertCreated();
        $shown = (string) $this->getJson("/api/v1/payments-received/{$waiting}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->json('correct_blocked');
        $this->assertStringContainsString('is on bank deposit', $shown);
        $this->assertSame($shown, $this->putJson("/api/v1/payments-received/{$waiting}", $this->received(['account_id' => $undeposited, 'method' => 'cheque', 'payment_date' => '2026-11-09',
            'amount' => '330', 'reason' => 'The cheque says 330']), $this->h)->assertUnprocessable()->json('message'));
        $this->assertSame('320.00', (string) $this->owner()->table('payments')->where('id', $waiting)->value('amount'));

        // A post-dated cheque presented: the payment it became keeps the cheque's amount and day; its reference may change.
        $this->travelTo(Carbon::parse('2026-11-10 12:00'));
        $cheque = $this->postJson('/api/v1/post-dated-cheques', ['direction' => 'in', 'contact_id' => $this->c['contact'], 'account_id' => $this->c['bank'],
            'cheque_number' => 'CH-78', 'drawn_on' => 'Dashen Bank', 'handed_on' => '2026-11-10', 'cheque_date' => '2026-11-20', 'currency' => 'ETB', 'amount' => '500'], $this->h)->assertCreated()->json('id');
        $this->travelTo(Carbon::parse('2026-11-21 12:00'));
        $presented = $this->postJson("/api/v1/post-dated-cheques/{$cheque}/present", ['date' => '2026-11-21'], $this->h)->assertOk()->json('payment_id');
        $this->travelBack();
        $asCheque = ['account_id' => $this->c['bank'], 'method' => 'cheque', 'cheque_number' => 'CH-78', 'payment_date' => '2026-11-21', 'amount' => '500', 'reference' => null];
        $this->putJson("/api/v1/payments-received/{$presented}", $this->received([...$asCheque, 'amount' => '450', 'reason' => 'It was 450']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $this->putJson("/api/v1/payments-received/{$presented}", $this->received([...$asCheque, 'payment_date' => '2026-11-22', 'reason' => 'A day later']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $this->putJson("/api/v1/payments-received/{$presented}", $this->received([...$asCheque, 'reference' => 'Slip 88', 'reason' => 'The slip number']), $this->h)
            ->assertOk()->assertJsonPath('reference', 'Slip 88')->assertJsonPath('amount', '500.00');

        // A scheduled payment confirmed: the payment it became keeps the plan's account and day; its reference may change.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->travelTo(Carbon::parse('2026-11-10 09:00', 'UTC'));
        $plan = $this->postJson('/api/v1/scheduled-payments', ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'currency' => 'ETB', 'pay_on' => '2026-11-20',
            'method' => 'bank_transfer', 'reference' => 'November rent', 'bills' => [['bill_id' => $this->c['posted_bill'], 'amount' => '200']]], $this->h)->assertCreated()->json('id');
        $this->travelTo(Carbon::parse('2026-11-21 09:00', 'UTC'));
        $confirmed = $this->postJson("/api/v1/scheduled-payments/{$plan}/confirm", ['reference' => 'TRF-1'], $this->h)->assertOk()->json('payment_id');
        $this->travelBack();
        $asPlanned = ['payment_date' => '2026-11-21', 'amount' => '200', 'reference' => 'TRF-1', 'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '200']]];
        $this->getJson("/api/v1/payments-made/{$confirmed}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('payment_date', '2026-11-21');
        $this->putJson("/api/v1/payments-made/{$confirmed}", $this->paid([...$asPlanned, 'payment_date' => '2026-11-22', 'reason' => 'A day later']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $this->putJson("/api/v1/payments-made/{$confirmed}", $this->paid([...$asPlanned, 'account_id' => $this->account('1000'), 'method' => 'cash', 'reason' => 'Paid in cash']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('payment_date');
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $confirmed)->count());
        $this->putJson("/api/v1/payments-made/{$confirmed}", $this->paid([...$asPlanned, 'reference' => 'TRF-2', 'reason' => 'The transfer number']), $this->h)
            ->assertOk()->assertJsonPath('reference', 'TRF-2')->assertJsonPath('payment_date', '2026-11-21')->assertJsonPath('amount', '200.00');

        // Tax withheld inside a filed withholding return: the return is corrected, not the payment.
        $withheld = $this->postJson('/api/v1/payments-made', $this->paid(['amount' => '98', 'withholding' => '2', 'withholding_certificate' => 'WHT-0001',
            'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '100']]]), $this->h)->assertCreated()->json('id');
        $this->getJson("/api/v1/payments-made/{$withheld}", $this->h)->assertOk()->assertJsonPath('can.correct', true);
        Carbon::setTestNow(Carbon::parse('2026-12-05 09:00:00', 'UTC'));
        $this->postJson('/api/v1/tax-returns', ['kind' => 'withholding', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-04'], $this->h)->assertCreated();
        $shown = (string) $this->getJson("/api/v1/payments-made/{$withheld}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->json('correct_blocked');
        $this->assertStringContainsString('withholding tax return for 2026-11-01 to 2026-11-30', $shown);
        $this->putJson("/api/v1/payments-made/{$withheld}", $this->paid(['amount' => '97', 'withholding' => '3', 'withholding_certificate' => 'WHT-0001',
            'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '100']], 'reason' => 'Three was withheld']), $this->h)->assertUnprocessable()->assertJsonPath('type', 'LedgerException');
        $this->assertSame('2.00', (string) $this->owner()->table('payments')->where('id', $withheld)->value('withholding'));
    }

    public function test_a_payment_made_and_a_refund_are_edited_in_place(): void
    {
        $bank = $this->c['bank'];
        $payable = $this->systemAccount('accounts_payable');
        $a = $this->c['posted_bill'];
        $b = $this->bill('R-200', '300');
        [$dueA, $dueB] = [$this->due($a), $this->due($b)];
        $checkBefore = $this->check('payable');
        [$bankBefore, $payableBefore] = [$this->net($bank), $this->net($payable)];

        $first = $this->postJson('/api/v1/payments-made', $this->paid(['allocations' => [['bill_id' => $a, 'amount' => '150']]]), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $this->assertSame(bcsub($dueA, '150.00', 2), $this->due($a));
        $shown = $this->getJson("/api/v1/payments-made/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null)->json();

        // A larger amount, moved onto the other bill, the rest an advance.
        $edited = $this->putJson("/api/v1/payments-made/{$id}", $this->paid(['amount' => '350', 'reference' => 'TT-2', 'payment_date' => '2026-11-13',
            'allocations' => [['bill_id' => $b, 'amount' => '300']], 'lock_version' => $shown['lock_version'], 'reason' => 'It paid the other bill']), $this->h)
            ->assertOk()->assertJsonPath('amount', '350.00')->assertJsonPath('unallocated', '50.00')->assertJsonPath('reference', 'TT-2')->assertJsonCount(1, 'allocations')->json();
        $t = $this->trio((string) $first['journal_entry_id'], (string) $edited['journal_entry_id']);
        $this->assertSame([$dueA, '0.00', 'paid'], [$this->due($a), $this->due($b), $this->statusOf($b)]);
        $this->assertSame(bcsub($bankBefore, '350.00', 2), $this->net($bank));
        $this->assertSame(bcadd($payableBefore, '350.00', 2), $this->net($payable));
        $this->assertSame($checkBefore['difference'], $this->check('payable')['difference']);
        $listed = collect($this->getJson('/api/v1/payments-made', $this->h)->assertOk()->json('data'))->where('id', $id);
        $this->assertSame(['350.00'], $listed->pluck('amount')->values()->all());
        $this->assertCount(1, $this->register($bank)->where('entry', $t->number));
        $statement = collect($this->getJson("/api/v1/suppliers/{$this->c['supplier']}/statement?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()->json('lines'))->where('payment_id', $id);
        $this->assertSame([$t->new], $statement->pluck('entry_id')->unique()->values()->all());
        $this->getJson("/api/v1/payments-made/{$id}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')->assertJsonPath('versions.0.snapshot.amount', '150.00')
            ->assertJsonPath('modified.action', 'edited_after_posting');

        // The fixture's advance of 100.00, 10.00 of it given back: it is not edited below what was refunded.
        $advance = $this->c['payment_made'];
        $asAdvance = ['payment_date' => '2026-11-06', 'reference' => null];
        $this->putJson("/api/v1/payments-made/{$advance}", $this->paid([...$asAdvance, 'amount' => '5', 'reason' => 'It was 5']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->putJson("/api/v1/payments-made/{$advance}", $this->paid([...$asAdvance, 'amount' => '100', 'allocations' => [['bill_id' => $a, 'amount' => '95']], 'reason' => 'For the rent']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->assertSame('100.00', (string) $this->owner()->table('payments')->where('id', $advance)->value('amount'));

        // The refund itself: 25.00 came back, a day later. What it gives back (the advance) stays, whatever is sent.
        $refund = $this->c['refund'];
        $was = (string) $this->owner()->table('payments')->where('id', $refund)->value('journal_entry_id');
        $shown = $this->getJson("/api/v1/refunds/{$refund}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->json();
        $asRefund = ['contact_id' => $this->c['supplier'], 'account_id' => $bank, 'payment_date' => '2026-11-09', 'method' => 'bank_transfer', 'currency' => 'ETB'];
        $this->putJson("/api/v1/refunds/{$refund}", [...$asRefund, 'amount' => '25'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->putJson("/api/v1/refunds/{$refund}", [...$asRefund, 'amount' => '500', 'reason' => 'More than was left'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('amount');
        $changed = $this->putJson("/api/v1/refunds/{$refund}", [...$asRefund, 'amount' => '25', 'reference' => 'RF-1', 'payment_id' => $id, 'lock_version' => $shown['lock_version'],
            'reason' => 'The supplier sent back 25'], $this->h)->assertOk()->assertJsonPath('amount', '25.00')->assertJsonPath('payment_date', '2026-11-09')
            ->assertJsonPath('reference', 'RF-1')->assertJsonPath('refunds_payment_id', $advance)->assertJsonPath('kind', 'refund')->json();
        $this->trio($was, (string) $changed['journal_entry_id']);
        $this->getJson("/api/v1/payments-made/{$advance}", $this->h)->assertOk()->assertJsonPath('unallocated', '75.00');
        $this->getJson("/api/v1/refunds/{$refund}/history", $this->h)->assertOk()->assertJsonCount(1, 'versions')->assertJsonPath('versions.0.snapshot.amount', '10.00');
        $this->assertSame($checkBefore['difference'], $this->check('payable')['difference']);
        $this->assertCount(1, collect($this->getJson('/api/v1/refunds', $this->h)->assertOk()->json('data'))->where('id', $refund));
    }

    public function test_a_refund_keeps_its_fee_and_a_method_does_not_take_a_provider_number_twice(): void
    {
        // A refund of the fixture's advance (100.00, 10.00 already given back), with the bank's fee of 3.00.
        $bank = $this->c['bank'];
        $base = ['contact_id' => $this->c['supplier'], 'account_id' => $bank, 'payment_date' => '2026-11-09', 'method' => 'bank_transfer', 'currency' => 'ETB'];
        $refund = $this->postJson('/api/v1/refunds/supplier', [...$base, 'amount' => '20', 'fee' => '3', 'payment_id' => $this->c['payment_made']], $this->h)
            ->assertCreated()->assertJsonPath('fee', '3.00')->json();
        $charges = $this->systemAccount('bank_charges');
        $feeBefore = $this->net($charges);
        // Edited as the refund form sends it, with no fee: the fee stays, on the row and in the entry.
        $edited = $this->putJson("/api/v1/refunds/{$refund['id']}", ['account_id' => $bank, 'payment_date' => '2026-11-09', 'method' => 'bank_transfer', 'amount' => '25',
            'reference' => 'RF-7', 'reason' => 'The supplier sent 25'], $this->h)->assertOk()->assertJsonPath('amount', '25.00')->assertJsonPath('fee', '3.00')->assertJsonPath('reference', 'RF-7')->json();
        $this->trio((string) $refund['journal_entry_id'], (string) $edited['journal_entry_id']);
        $this->assertSame($feeBefore, $this->net($charges), 'the fee is in the books once, as before');
        $this->assertSame('3.00', (string) $this->owner()->table('payments')->where('id', $refund['id'])->value('fee'));
        // Sent, it changes; sent as nothing, it is cleared.
        $this->putJson("/api/v1/refunds/{$refund['id']}", ['account_id' => $bank, 'payment_date' => '2026-11-09', 'method' => 'bank_transfer', 'amount' => '25', 'fee' => '0',
            'reason' => 'The bank kept nothing'], $this->h)->assertOk()->assertJsonPath('fee', '0.00');

        // Two payments with the provider's number TX-1, by different methods: neither takes the other's method.
        $one = $this->postJson('/api/v1/payments-received', $this->received(['method' => 'mobile_money', 'provider_txn_id' => 'TX-1']), $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/payments-received', $this->received(['method' => 'card', 'provider_txn_id' => 'TX-1', 'reference' => 'RC-2']), $this->h)->assertCreated();
        $this->putJson("/api/v1/payments-received/{$one}", $this->received(['method' => 'card', 'reason' => 'It was a card']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('method');
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $one)->count());
        $this->putJson("/api/v1/payments-received/{$one}", $this->received(['method' => 'bank_transfer', 'reason' => 'It was a transfer']), $this->h)
            ->assertOk()->assertJsonPath('method', 'bank_transfer');
        $this->assertSame('TX-1', (string) $this->owner()->table('payments')->where('id', $one)->value('provider_txn_id'));
    }

    public function test_a_payment_in_an_account_made_inactive_says_so_and_no_edit_moves_it_to_an_inactive_account(): void
    {
        // A till that took 300.00 and paid 300.00 out again, then was made inactive (an account with a balance is not).
        $till = (string) Str::uuid();
        $spare = (string) Str::uuid();
        $this->owner()->table('accounts')->insert([
            ['id' => $till, 'company_id' => $this->c['company'], 'code' => '1091', 'name' => 'Old till', 'type' => 'asset', 'subtype' => 'cash', 'bank_details' => '{}'],
            ['id' => $spare, 'company_id' => $this->c['company'], 'code' => '1092', 'name' => 'Spare till', 'type' => 'asset', 'subtype' => 'cash', 'bank_details' => '{}'],
        ]);
        $first = $this->postJson('/api/v1/payments-received', $this->received(['account_id' => $till]), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $this->postJson('/api/v1/payments-made', $this->paid(['account_id' => $till, 'method' => 'cash', 'amount' => '300']), $this->h)->assertCreated();
        $this->owner()->table('accounts')->whereIn('id', [$till, $spare])->update(['is_active' => false]);

        // Even the reference alone is not edited: the page says why before the form opens, and the save says the same.
        $shown = (string) $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->json('correct_blocked');
        $this->assertStringContainsString('1091 Old till, which is now inactive', $shown);
        $change = $this->received(['account_id' => $till, 'reference' => 'RC-7', 'reason' => 'The receipt number']);
        $this->assertSame($shown, $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertUnprocessable()->assertJsonPath('type', 'LedgerException')->json('message'));
        $this->assertSame((string) $first['journal_entry_id'], (string) $this->owner()->table('payments')->where('id', $id)->value('journal_entry_id'));
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('payment_id', $id)->count());

        // Active again, it is edited in its own account; moved to another inactive account, it is refused as a new payment is.
        $this->owner()->table('accounts')->where('id', $till)->update(['is_active' => true]);
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', true)->assertJsonPath('correct_blocked', null);
        $this->putJson("/api/v1/payments-received/{$id}", $this->received(['account_id' => $spare, 'reason' => 'It was the spare till']), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertOk()->assertJsonPath('reference', 'RC-7')->assertJsonPath('account_id', $till);
    }

    public function test_closed_books_stop_the_edit_for_all_but_an_admin(): void
    {
        $first = $this->postJson('/api/v1/payments-received', $this->received(), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $moves = fn (string $action) => $this->owner()->table('audit_log')->where(['company_id' => $this->c['company'], 'action' => $action])->count();
        [$reopened, $relocked] = [$moves('period_reopened'), $moves('period_relocked')];
        $change = $this->received(['amount' => '310', 'reason' => 'The receipt says 310']);

        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->assertSame('300.00', (string) $this->owner()->table('payments')->where('id', $id)->value('amount'));
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        // An owner is asked first (150): nothing changes, and the books are not touched, until it is confirmed.
        $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'closed_period')->assertJsonPath('warnings.0.closed_until', '2026-11-30');
        $this->assertSame([$reopened, $relocked], [$moves('period_reopened'), $moves('period_relocked')]);
        $this->putJson("/api/v1/payments-received/{$id}", [...$change, 'acknowledge' => ['closed_period', 'unallocated']], $this->h)->assertOk()->assertJsonPath('amount', '310.00');
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame([$reopened + 1, $relocked + 1], [$moves('period_reopened'), $moves('period_relocked')], 'the reopening and the closing again are both on record');
    }

    public function test_who_may_edit_a_posted_payment(): void
    {
        $first = $this->postJson('/api/v1/payments-received', $this->received(), $this->h)->assertCreated()->json();
        $id = $first['id'];
        $change = $this->received(['amount' => '310', 'reason' => 'The receipt says 310']);

        // An approver or a viewer reads payments and edits none.
        foreach (['approver', 'viewer'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', false)->assertJsonPath('correct_blocked', null);
            $this->assertStringContainsString('transactions.edit', (string) $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertForbidden()->json('message'));
        }
        // Receiving payments is not editing posted ones.
        $this->actingAs($this->member('custom', ['payments.view', 'payments.receive', 'payments.pay']), 'sanctum');
        $this->getJson("/api/v1/payments-received/{$id}", $this->h)->assertOk()->assertJsonPath('can.correct', false);
        $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertForbidden();
        $this->putJson("/api/v1/payments-made/{$this->c['payment_made']}", $this->paid(['reason' => 'Mine to change']), $this->h)->assertForbidden();
        $this->putJson("/api/v1/refunds/{$this->c['refund']}", ['reason' => 'Mine to change'], $this->h)->assertForbidden();
        $this->assertSame('300.00', (string) $this->owner()->table('payments')->where('id', $id)->value('amount'));

        // transactions.edit does, and the record says who.
        $editor = $this->member('custom', ['payments.view', 'transactions.edit']);
        $this->actingAs($editor, 'sanctum');
        $this->putJson("/api/v1/payments-received/{$id}", $change, $this->h)->assertOk()->assertJsonPath('amount', '310.00')->assertJsonPath('can.correct', true);
        $last = $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'edited_after_posting'])->orderByDesc('id')->first();
        $this->assertSame((string) $editor->getKey(), (string) $last->user_id);
        $this->assertSame((string) $editor->getKey(), (string) $this->owner()->table('payment_versions')->where('payment_id', $id)->value('edited_by'));
        $this->actingAs($this->member('bookkeeper'), 'sanctum');
        $this->putJson("/api/v1/payments-received/{$id}", $this->received(['reason' => 'Back to 300']), $this->h)->assertOk()->assertJsonPath('amount', '300.00');
    }

    public function test_another_company_cannot_edit_the_payment_and_nothing_of_theirs_goes_on_it(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        // A real payment in each company, so the same request on one's own succeeds.
        $theirs = $this->postJson('/api/v1/payments-received', ['contact_id' => $b['contact'], 'account_id' => $b['bank'], 'payment_date' => '2026-11-12', 'method' => 'cash',
            'currency' => 'ETB', 'amount' => '80', 'acknowledge' => ['unallocated']], $hb)->assertCreated()->json();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $ours = $this->postJson('/api/v1/payments-received', $this->received(), $this->h)->assertCreated()->json();

        // Our own payment takes nothing of theirs: not their bank, their invoice or their customer.
        $reason = ['reason' => 'Planted'];
        $this->putJson("/api/v1/payments-received/{$ours['id']}", $this->received([...$reason, 'account_id' => $b['bank']]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->putJson("/api/v1/payments-received/{$ours['id']}", $this->received([...$reason, 'allocations' => [['invoice_id' => $b['invoice'], 'amount' => '10']]]), $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('allocations.0.invoice_id');
        $this->putJson("/api/v1/payments-received/{$ours['id']}", $this->received([...$reason, 'contact_id' => $b['contact']]), $this->h)
            ->assertOk()->assertJsonPath('contact_id', $this->c['contact']);
        $standing = (string) $this->owner()->table('payments')->where('id', $ours['id'])->value('journal_entry_id');
        // Their payment, their advance and their refund are not found from here, whatever is sent.
        $this->getJson("/api/v1/payments-received/{$theirs['id']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/payments-received/{$theirs['id']}/history", $this->h)->assertNotFound();
        $this->putJson("/api/v1/payments-received/{$theirs['id']}", $this->received($reason), $this->h)->assertNotFound();
        $this->putJson("/api/v1/payments-made/{$b['payment_made']}", $this->paid($reason), $this->h)->assertNotFound();
        $this->putJson("/api/v1/refunds/{$b['refund']}", ['account_id' => $this->c['bank'], 'payment_date' => '2026-11-08', 'method' => 'cash', 'amount' => '1', ...$reason], $this->h)->assertNotFound();
        $this->assertSame((string) $theirs['journal_entry_id'], (string) $this->owner()->table('payments')->where('id', $theirs['id'])->value('journal_entry_id'));
        $this->assertSame(0, $this->owner()->table('payment_versions')->where('company_id', $b['company'])->count());

        // They see none of ours: not the payment, not its versions, not its entries.
        $t = $this->trio((string) $ours['journal_entry_id'], $standing);
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->getJson("/api/v1/payments-received/{$ours['id']}", $hb)->assertNotFound();
        $this->getJson("/api/v1/payments-received/{$ours['id']}/history", $hb)->assertNotFound();
        $this->putJson("/api/v1/payments-received/{$ours['id']}", ['account_id' => $b['bank'], 'payment_date' => '2026-11-12', 'method' => 'cash', 'amount' => '1', 'reason' => 'Taking it'], $hb)->assertNotFound();
        foreach ([$t->old, $t->mirror, $t->new] as $entry) {
            $this->getJson("/api/v1/journal-entries/{$entry}", $hb)->assertNotFound();
        }
        $this->assertNotContains($ours['id'], array_column($this->getJson('/api/v1/payments-received', $hb)->assertOk()->json('data'), 'id'));

        // Their own edit succeeds, and ours stays as it was left.
        $this->putJson("/api/v1/payments-received/{$theirs['id']}", ['account_id' => $b['bank'], 'payment_date' => '2026-11-12', 'method' => 'cash', 'amount' => '90',
            'reason' => 'The receipt says 90', 'acknowledge' => ['unallocated']], $hb)->assertOk()->assertJsonPath('amount', '90.00')->assertJsonPath('contact_id', $b['contact']);
        $this->assertSame(1, $this->owner()->table('payment_versions')->where('company_id', $b['company'])->count());
        $this->assertSame($standing, (string) $this->owner()->table('payments')->where('id', $ours['id'])->value('journal_entry_id'));
        $this->assertSame('300.00', (string) $this->owner()->table('payments')->where('id', $ours['id'])->value('amount'));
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
        $this->assertSame((string) $old->entry_date, (string) $mirror->entry_date, 'cancelled on its own date');
        $this->assertSame($oldId, (string) $new->replaces_id);
        $this->assertSame(['payment', 'payment'], [$old->source_type, $new->source_type]);
        $this->assertSame((string) $old->source_id, (string) $new->source_id, 'the entry of the same payment');

        return (object) ['old' => $oldId, 'mirror' => (string) $mirror->id, 'new' => $newId, 'number' => (int) $old->number];
    }

    /** A posted invoice of one line without tax, for the fixture's customer or the one given. */
    private function invoice(string $amount, ?string $contact = null): string
    {
        $id = $this->postJson('/api/v1/invoices', ['contact_id' => $contact ?? $this->c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['sales']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    /** A posted bill of one line without tax from the fixture's supplier. */
    private function bill(string $reference, string $amount): string
    {
        $id = $this->postJson('/api/v1/bills', ['contact_id' => $this->c['supplier'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'reference' => $reference,
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->c['rent']]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return (string) $id;
    }

    private function due(string $documentId): string
    {
        return (string) $this->owner()->table('documents')->where('id', $documentId)->value('amount_due');
    }

    private function statusOf(string $documentId): string
    {
        return (string) $this->owner()->table('documents')->where('id', $documentId)->value('status');
    }

    /** @return array<string, mixed> one side of the payables and receivables check at the end of November */
    private function check(string $side): array
    {
        return collect($this->getJson('/api/v1/reports/payables-receivables-check?as_of=2026-11-30', $this->h)->assertOk()->json('accounts'))->firstWhere('side', $side);
    }

    /** @return Collection<int, array<string, mixed>> the account's register lines for November */
    private function register(string $accountId): Collection
    {
        return collect($this->getJson("/api/v1/bank-accounts/{$accountId}/register?from=2026-11-01&to=2026-11-30", $this->h)->assertOk()->json('lines'));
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

    private function systemAccount(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }
}
