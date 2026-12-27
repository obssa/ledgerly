<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Schema 150 for money moved (step 3): a payment received or made, a refund, a transfer and a bank deposit the bank's
 * statement agrees with are edited, voided or reversed once the person confirms the warning. Without `acknowledge` the
 * answer is 409 NeedsConfirmation and nothing is written; with it the change is made, its audit record says what was
 * confirmed, and the reconciliation's tick follows the entry when the bank's side is what it was, or is released on
 * record. Transfers' own cases are in TransferTest, a payment's closed books and matched line in PaymentEditTest.
 */
final class ConfirmedMoneyEditTest extends TestCase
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

    public function test_a_reconciled_payment_is_reversed_and_a_reconciled_payment_made_edited_once_confirmed(): void
    {
        // 150.00 paid to the supplier from the bank on 5 Nov; then the bank reconciled to 8 Nov with everything ticked,
        // the fixture's 50.00 received on 3 Nov too.
        $made = (string) $this->postJson('/api/v1/payments-made', $this->paid(), $this->h)->assertCreated()->json('id');
        $received = $this->c['payment'];
        $receivedLine = $this->bankLine((string) $this->owner()->table('payments')->where('id', $received)->value('journal_entry_id'));
        $madeEntry = (string) $this->owner()->table('payments')->where('id', $made)->value('journal_entry_id');
        $madeLine = $this->bankLine($madeEntry);
        $r = $this->reconcile();
        $ticked = fn (string $line) => $this->owner()->table('reconciliation_lines')->where(['reconciliation_id' => $r, 'journal_line_id' => $line])->count();
        $after = fn (string $id, string $action) => json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => $action])->orderByDesc('id')->value('after'), true);
        $yes = ['acknowledge' => ['reconciled']];

        // The payment received: its page says what a reversal will ask; unconfirmed nothing changes.
        $this->getJson("/api/v1/payments-received/{$received}", $this->h)->assertOk()->assertJsonPath('can.reverse', true)
            ->assertJsonPath('edit_warnings.0.kind', 'reconciled')->assertJsonPath('edit_warnings.0.reconciliation_id', $r)->assertJsonPath('edit_warnings.0.can_proceed', true);
        $reverse = ['date' => '2026-11-10', 'reason' => 'The customer\'s transfer came back'];
        $this->postJson("/api/v1/payments-received/{$received}/reverse", $reverse, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->assertSame(['posted', 1], [$this->owner()->table('payments')->where('id', $received)->value('status'), $ticked($receivedLine)]);

        // Confirmed: reversed, the tick released on record, the confirmation in the audit record.
        $this->postJson("/api/v1/payments-received/{$received}/reverse", [...$reverse, ...$yes], $this->h)->assertOk()->assertJsonPath('status', 'reversed');
        $released = $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $receivedLine])->sole();
        $this->assertSame(['released', '50.00', 0], [$released->kind, (string) $released->old_amount, $ticked($receivedLine)]);
        $this->assertSame(['reconciled'], $after($received, 'payment_reversed')['acknowledged']);

        // The payment made, edited with the bank's side as it was (another reference): asked first, then saved, and the
        // tick moves to the line written in its place.
        $lock = (string) $this->getJson("/api/v1/payments-made/{$made}", $this->h)->assertOk()->assertJsonPath('can.correct', true)
            ->assertJsonPath('edit_warnings.0.kind', 'reconciled')->json('lock_version');
        $edit = $this->paid(['reference' => 'TT-2', 'reason' => 'The bank\'s reference', 'lock_version' => $lock]);
        $this->putJson("/api/v1/payments-made/{$made}", $edit, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation');
        $this->assertSame([0, 1], [$this->owner()->table('payment_versions')->where('payment_id', $made)->count(), $ticked($madeLine)]);
        $this->putJson("/api/v1/payments-made/{$made}", [...$edit, ...$yes], $this->h)->assertOk()->assertJsonPath('reference', 'TT-2')->assertJsonPath('amount', '150.00');
        $now = $this->bankLine((string) $this->owner()->table('payments')->where('id', $made)->value('journal_entry_id'));
        $this->assertSame([0, 1], [$ticked($madeLine), $ticked($now)]);
        $this->assertSame('carried', $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $madeLine])->value('kind'));
        $this->assertSame(['reconciled'], $after($made, 'edited_after_posting')['acknowledged']);
        $this->assertSame('{reconciled}', $this->owner()->table('edit_overrides')->where('journal_entry_id', $madeEntry)->value('kinds'));
    }

    public function test_a_reconciled_bank_deposit_is_edited_and_voided_once_confirmed(): void
    {
        // A cheque into undeposited funds on 4 Nov, banked on a deposit on 5 Nov; then the bank reconciled to 8 Nov.
        $undeposited = (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'undeposited_funds'])->value('id');
        $cheque = (string) $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $undeposited, 'payment_date' => '2026-11-04',
            'method' => 'cheque', 'cheque_number' => 'CH-1', 'currency' => 'ETB', 'amount' => '300'], $this->h)->assertCreated()->json('id');
        $body = ['date' => '2026-11-05', 'bank_account_id' => $this->c['bank'], 'payments' => [$cheque], 'slip_number' => 'SL-1'];
        $deposit = $this->postJson('/api/v1/bank-deposits', $body, $this->h)->assertCreated()->json();
        $line = $this->bankLine((string) $deposit['journal_entry']['id']);
        $r = $this->reconcile();
        $ticked = fn (string $l) => $this->owner()->table('reconciliation_lines')->where(['reconciliation_id' => $r, 'journal_line_id' => $l])->count();

        // Its page says it; an edit and a void ask first and change nothing.
        $this->getJson("/api/v1/bank-deposits/{$deposit['id']}", $this->h)->assertOk()->assertJsonPath('can.edit', true)->assertJsonPath('blocked', null)
            ->assertJsonPath('edit_warnings.0.kind', 'reconciled')->assertJsonPath('edit_warnings.0.statement_date', '2026-11-08');
        $edit = [...$body, 'slip_number' => 'SL-2', 'reason' => 'The slip\'s number'];
        $this->putJson("/api/v1/bank-deposits/{$deposit['id']}", $edit, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'reconciled');
        $this->postJson("/api/v1/bank-deposits/{$deposit['id']}/void", ['reason' => 'Banked twice'], $this->h)->assertStatus(409);
        $this->assertSame(1, $this->owner()->table('bank_deposits')->where(['company_id' => $this->c['company'], 'number' => $deposit['number']])->count());

        // Confirmed, the same 300.00 into the same bank: the tick follows the deposit's corrected entry.
        $edited = $this->putJson("/api/v1/bank-deposits/{$deposit['id']}", [...$edit, 'acknowledge' => ['reconciled']], $this->h)->assertOk()
            ->assertJsonPath('slip_number', 'SL-2')->assertJsonPath('number', $deposit['number'])->json();
        $carried = $this->bankLine((string) $edited['journal_entry']['id']);
        $this->assertSame([0, 1], [$ticked($line), $ticked($carried)]);
        $this->assertSame(['reconciled'], json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $edited['id'], 'action' => 'deposit_edited'])->value('after'), true)['acknowledged']);

        // Voided, confirmed: the tick is let go, on record, and the cheque waits to be banked again.
        $this->postJson("/api/v1/bank-deposits/{$edited['id']}/void", ['reason' => 'Banked twice', 'acknowledge' => ['reconciled']], $this->h)->assertOk()
            ->assertJsonPath('status', 'voided');
        $this->assertSame(['released', 0], [(string) $this->owner()->table('reconciliation_changes')->where(['reconciliation_id' => $r, 'old_journal_line_id' => $carried])->value('kind'), $ticked($carried)]);
        $this->assertContains($cheque, array_column($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('waiting'), 'id'));
    }

    public function test_a_confirmation_is_checked_and_reaches_nothing_of_another_company(): void
    {
        $this->reconcile();
        $received = $this->c['payment'];

        // Only the known kinds are confirmed: a typing mistake is not read as "nothing confirmed".
        $this->postJson("/api/v1/payments-received/{$received}/reverse", ['date' => '2026-11-10', 'reason' => 'Came back', 'acknowledge' => ['reconcilled']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('acknowledge.0');
        $this->assertSame('posted', $this->owner()->table('payments')->where('id', $received)->value('status'));

        // Another company's member, in their own company, finds none of this company's payments or deposits, confirmed or not.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->as($this->lastUser);
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson("/api/v1/payments-received/{$received}", $hb)->assertNotFound();
        $this->postJson("/api/v1/payments-received/{$received}/reverse", ['date' => '2026-11-10', 'reason' => 'Came back', 'acknowledge' => ['reconciled']], $hb)->assertNotFound();
        $this->putJson("/api/v1/payments-made/{$received}", [...$this->paid(), 'reason' => 'Not theirs', 'acknowledge' => ['reconciled']], $hb)->assertNotFound();
        // And in this company, where they are no member, nothing at all.
        $this->postJson("/api/v1/payments-received/{$received}/reverse", ['date' => '2026-11-10', 'reason' => 'Came back', 'acknowledge' => ['reconciled']], $this->h)->assertForbidden();
        $this->assertSame(['posted', 0], [$this->owner()->table('payments')->where('id', $received)->value('status'),
            $this->owner()->table('edit_overrides')->where('company_id', $this->c['company'])->count()]);

        // Their own payment is theirs to reverse (their bank is not reconciled, so nothing is asked).
        $theirs = $b['payment'];
        $this->postJson("/api/v1/payments-received/{$theirs}/reverse", ['date' => '2026-11-10', 'reason' => 'Came back'], $hb)->assertOk();
        $this->assertSame(1, $this->owner()->table('payments')->where(['company_id' => $b['company'], 'status' => 'reversed'])->count());
    }

    /** @return array<string, mixed> a payment to the fixture's supplier: 150.00 from the bank on 5 Nov, for its posted bill */
    private function paid(array $over = []): array
    {
        return ['contact_id' => $this->c['supplier'], 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-05', 'method' => 'bank_transfer',
            'reference' => 'TT-1', 'currency' => 'ETB', 'amount' => '150', 'allocations' => [['bill_id' => $this->c['posted_bill'], 'amount' => '150']], ...$over];
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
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
