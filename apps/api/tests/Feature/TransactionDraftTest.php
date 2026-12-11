<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Save as draft (E2, 138): a journal, bank deposit, payment received, payment of bills, refund or transfer kept as the
 * form's values in transaction_drafts. A draft posts nothing; posting it sends its payload through the endpoint its form
 * posts to (the same validation and domain service), and removes it in the same transaction. A draft is seen by its
 * author and by whoever may post its kind; another company never finds it. The audit log never holds a payload.
 */
final class TransactionDraftTest extends TestCase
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

    /**
     * Each kind's payload, as its form's post action sends it, and the endpoint that form posts to.
     *
     * @return array<string, array{0: array<string, mixed>, 1: string}>
     */
    private function payloads(array $c = []): array
    {
        $c = $c ?: $this->c;
        $cash = $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'cash_on_hand'])->value('id');

        return [
            'journal' => [['date' => '2026-11-10', 'memo' => 'Owner put in more', 'reference' => 'JV-DRAFT-1',
                'lines' => [['account_id' => $c['bank'], 'debit' => '250'], ['account_id' => $c['equity'], 'credit' => '250']]], '/api/v1/journal-entries'],
            'deposit' => [['date' => '2026-11-10', 'bank_account_id' => $c['bank'], 'memo' => 'Owner money banked',
                'lines' => [['account_id' => $c['equity'], 'amount' => '75', 'description' => 'Owner put in']]], '/api/v1/bank-deposits'],
            'receive_payment' => [['contact_id' => $c['contact'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer',
                'currency' => 'ETB', 'amount' => '20', 'reference' => 'TRF-SECRET-7731', 'allocations' => [['invoice_id' => $c['invoice'], 'amount' => '20']]], '/api/v1/payments-received'],
            'pay_bills' => [['contact_id' => $c['supplier'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-10', 'method' => 'bank_transfer',
                'currency' => 'ETB', 'amount' => '40', 'allocations' => [['bill_id' => $c['posted_bill'], 'amount' => '40']]], '/api/v1/payments-made'],
            'refund' => [['side' => 'supplier', 'contact_id' => $c['supplier'], 'account_id' => $c['bank'], 'payment_date' => '2026-11-10', 'method' => 'cash',
                'currency' => 'ETB', 'amount' => '5', 'payment_id' => $c['payment_made']], '/api/v1/refunds/supplier'],
            'transfer' => [['date' => '2026-11-10', 'from_account_id' => $c['bank'], 'to_account_id' => $cash, 'amount' => '30', 'memo' => 'Float for the till'], '/api/v1/banking/transfers'],
        ];
    }

    public function test_each_kind_is_kept_as_a_draft_and_posted_through_its_own_form(): void
    {
        foreach ($this->payloads() as $kind => [$payload]) {
            $entries = $this->entries();
            $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => $kind, 'payload' => $payload], $this->h)->assertCreated()
                ->assertJsonPath('kind', $kind)->assertJsonPath('date', '2026-11-10')->assertJsonPath('lock_version', 1)
                ->assertJsonPath('mine', true)->assertJsonPath('can.post', true)->json();
            $this->assertNotNull($draft['amount'], "{$kind}: a draft shows its amount");
            $this->assertNotNull($draft['label'], "{$kind}: a draft shows what it is");
            $this->assertSame($entries, $this->entries(), "{$kind}: a draft posts nothing");
            $this->assertSame(1, $this->audits($draft['id'], 'draft_saved'));
            $this->assertContains($draft['id'], array_column($this->getJson("/api/v1/transaction-drafts?kind={$kind}", $this->h)->assertOk()->json('data'), 'id'));
            $this->assertEquals($payload, $this->getJson("/api/v1/transaction-drafts/{$draft['id']}", $this->h)->assertOk()->json('payload'), "{$kind}: reopened as saved");

            $posted = $this->postJson("/api/v1/transaction-drafts/{$draft['id']}/post", [], $this->h)->assertCreated()->assertJsonPath('kind', $kind)->json('document');
            $this->assertNotEmpty($posted['id'], "{$kind}: the document made is answered");
            $this->assertGreaterThan($entries, $this->entries(), "{$kind}: posted, it is in the books");
            $this->getJson("/api/v1/transaction-drafts/{$draft['id']}", $this->h)->assertNotFound();
            $this->assertSame(0, $this->owner()->table('transaction_drafts')->where('id', $draft['id'])->count());
            $this->assertSame(1, $this->audits($draft['id'], 'draft_posted'));
        }
        $journal = $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'reference' => 'JV-DRAFT-1', 'source_type' => 'manual'])->value('id');
        $this->assertSame('250.00', (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $journal, 'account_id' => $this->c['bank']])->value('debit'));
    }

    public function test_a_draft_is_saved_again_with_its_version_and_a_stale_save_is_refused(): void
    {
        [$payload] = $this->payloads()['transfer'];
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'transfer', 'payload' => $payload], $this->h)->assertCreated()->json();

        $saved = $this->putJson("/api/v1/transaction-drafts/{$draft['id']}", ['payload' => [...$payload, 'amount' => '45'], 'lock_version' => 1], $this->h)->assertOk()
            ->assertJsonPath('lock_version', 2)->assertJsonPath('amount', '45.00')->assertJsonPath('payload.amount', '45')->json();
        $this->putJson("/api/v1/transaction-drafts/{$draft['id']}", ['payload' => $payload, 'lock_version' => 1], $this->h)->assertStatus(409);
        $this->postJson("/api/v1/transaction-drafts/{$draft['id']}/post", ['payload' => $payload, 'lock_version' => 1], $this->h)->assertStatus(409);
        $this->postJson("/api/v1/transaction-drafts/{$draft['id']}/post", ['lock_version' => 1], $this->h)->assertStatus(409);
        $this->putJson("/api/v1/transaction-drafts/{$draft['id']}", ['payload' => $payload], $this->h)->assertUnprocessable()->assertJsonValidationErrors('lock_version');
        $this->putJson("/api/v1/transaction-drafts/{$draft['id']}", ['kind' => 'journal', 'payload' => $payload, 'lock_version' => 2], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->assertSame('45.00', (string) $this->owner()->table('transaction_drafts')->where('id', $draft['id'])->value('amount'));

        // Posted from the reopened form: saved as it stands now and posted, in one step.
        $entry = $this->postJson("/api/v1/transaction-drafts/{$draft['id']}/post", ['payload' => [...$payload, 'amount' => '60', 'memo' => 'Float topped up'],
            'lock_version' => $saved['lock_version']], $this->h)->assertCreated()->json('document');
        // What it made is the transfer (148), which names its entry.
        $this->assertSame('Float topped up', $this->owner()->table('journal_entries')->where('id', $entry['journal_entry']['id'])->value('memo'));
        $this->assertSame('Float topped up', $entry['memo']);
        $this->assertSame(0, $this->owner()->table('transaction_drafts')->where('id', $draft['id'])->count());
    }

    public function test_a_draft_that_no_longer_validates_gives_the_same_answer_as_the_form(): void
    {
        // A payment of more than the invoice still owes, into an account that is not money, on a day still to come.
        $payload = [...$this->payloads()['receive_payment'][0], 'payment_date' => '2099-01-01', 'account_id' => $this->c['rent'], 'amount' => '0'];
        $id = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'receive_payment', 'payload' => $payload], $this->h)->assertCreated()->json('id');
        $entries = $this->entries();

        $form = $this->postJson('/api/v1/payments-received', $payload, $this->h)->assertUnprocessable();
        $draft = $this->postJson("/api/v1/transaction-drafts/{$id}/post", [], $this->h)->assertUnprocessable();
        $this->assertSame($form->json('errors'), $draft->json('errors'));
        $this->assertEqualsCanonicalizing(['payment_date', 'amount'], array_keys($draft->json('errors')));

        // Posted from the form with a change that is refused: nothing is kept of the change, the draft stays as it was.
        $this->postJson("/api/v1/transaction-drafts/{$id}/post", ['payload' => [...$payload, 'amount' => '-3', 'reference' => 'CHANGED'], 'lock_version' => 1], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('amount');
        $kept = $this->getJson("/api/v1/transaction-drafts/{$id}", $this->h)->assertOk()->assertJsonPath('lock_version', 1)->json('payload');
        $this->assertSame($payload['reference'], $kept['reference']);
        $this->assertSame($entries, $this->entries());
        $this->assertSame(0, $this->audits($id, 'draft_posted'));
    }

    public function test_what_a_draft_must_be(): void
    {
        $bad = [
            'no kind' => ['payload' => ['memo' => 'x']],
            'another kind' => ['kind' => 'invoice', 'payload' => ['memo' => 'x']],
            'nothing in it' => ['kind' => 'journal', 'payload' => []],
            'a list, not fields' => ['kind' => 'journal', 'payload' => ['a', 'b']],
            'a refund with no side' => ['kind' => 'refund', 'payload' => ['amount' => '5']],
            'a refund of another side' => ['kind' => 'refund', 'payload' => ['side' => 'both', 'amount' => '5']],
            'too large' => ['kind' => 'journal', 'payload' => ['memo' => str_repeat('x', 170_000)]],
        ];
        foreach ($bad as $what => $body) {
            $this->assertSame(422, $this->postJson('/api/v1/transaction-drafts', $body, $this->h)->getStatusCode(), $what);
        }
        $this->assertSame(0, $this->owner()->table('transaction_drafts')->count());
        $this->getJson('/api/v1/transaction-drafts?kind=invoice', $this->h)->assertUnprocessable();

        // Unfinished is fine: only what is posted is checked, and then by the form's own rules.
        $this->postJson('/api/v1/transaction-drafts', ['kind' => 'journal', 'payload' => ['memo' => 'Accrual, to finish', 'lines' => [['account_id' => 'not yet']]]], $this->h)
            ->assertCreated()->assertJsonPath('amount', null)->assertJsonPath('date', null)->assertJsonPath('label', 'Accrual, to finish');
    }

    public function test_a_discarded_draft_is_gone_and_the_audit_log_never_holds_a_payload(): void
    {
        [$payload] = $this->payloads()['receive_payment'];
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'receive_payment', 'payload' => $payload], $this->h)->assertCreated()
            ->assertJsonPath('label', 'Abyssinia Coffee customer')->assertJsonPath('amount', '20.00')->assertJsonPath('currency', 'ETB')->json();
        $this->putJson("/api/v1/transaction-drafts/{$draft['id']}", ['payload' => $payload, 'lock_version' => 1], $this->h)->assertOk();
        $this->deleteJson("/api/v1/transaction-drafts/{$draft['id']}", [], $this->h)->assertOk()->assertJsonPath('removed', true);
        $this->getJson("/api/v1/transaction-drafts/{$draft['id']}", $this->h)->assertNotFound();
        $this->postJson("/api/v1/transaction-drafts/{$draft['id']}/post", [], $this->h)->assertNotFound();

        $this->assertSame(2, $this->audits($draft['id'], 'draft_saved'));
        $this->assertSame(1, $this->audits($draft['id'], 'draft_discarded'));
        $logged = $this->owner()->table('audit_log')->where('subject_id', $draft['id'])->get()->map(fn ($r) => json_encode($r))->implode("\n");
        $this->assertStringContainsString('transaction_draft', $logged);
        $this->assertStringNotContainsString('TRF-SECRET-7731', $logged, 'a payload went into the audit log');
        $this->assertStringNotContainsString($this->c['invoice'], $logged, 'a payload went into the audit log');
    }

    public function test_another_company_never_finds_a_draft_nor_posts_one_onto_its_accounts(): void
    {
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        [$payload] = $this->payloads()['deposit'];
        $id = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => $payload], $this->h)->assertCreated()->json('id');

        // A's own draft, holding B's bank: posting it is refused as the form refuses it, and nothing is written.
        $planted = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => [...$payload, 'bank_account_id' => $b['bank']]], $this->h)
            ->assertCreated()->assertJsonPath('label', 'Owner money banked')->json('id');
        $entries = $this->entries();
        $this->assertContains($this->postJson("/api/v1/transaction-drafts/{$planted}/post", [], $this->h)->getStatusCode(), [404, 422]);
        $this->assertSame($entries, $this->entries());
        $this->assertSame(1, $this->owner()->table('transaction_drafts')->where('id', $planted)->count());

        // B's owner finds none of A's drafts, whatever they try.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson("/api/v1/transaction-drafts/{$id}", $hb)->assertNotFound();
        $this->putJson("/api/v1/transaction-drafts/{$id}", ['payload' => $payload, 'lock_version' => 1], $hb)->assertNotFound();
        $this->postJson("/api/v1/transaction-drafts/{$id}/post", [], $hb)->assertNotFound();
        $this->deleteJson("/api/v1/transaction-drafts/{$id}", [], $hb)->assertNotFound();
        $this->assertSame([], $this->getJson('/api/v1/transaction-drafts', $hb)->assertOk()->json('data'));
        // Nor through A's header.
        $this->getJson("/api/v1/transaction-drafts/{$id}", $this->h)->assertForbidden();
        $this->assertEquals(1, $this->owner()->table('transaction_drafts')->where('id', $id)->value('lock_version'));
    }

    public function test_a_draft_is_seen_by_its_author_and_by_whoever_may_post_its_kind(): void
    {
        $p = $this->payloads();
        $bookkeeper = $this->member('bookkeeper');   // banking.*, payments.receive; no journals, no payments.pay
        $sales = $this->member('sales');             // payments.receive only
        $accountant = $this->member('accountant');   // all six kinds

        // The bookkeeper keeps a deposit and a supplier's refund (payments.receive).
        $this->actingAs($bookkeeper, 'sanctum');
        $deposit = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => $p['deposit'][0]], $this->h)->assertCreated()->json('id');
        $refundIn = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'refund', 'payload' => $p['refund'][0]], $this->h)->assertCreated()->json('id');
        // Not a journal or a bill payment: those are not theirs to post.
        $this->postJson('/api/v1/transaction-drafts', ['kind' => 'journal', 'payload' => $p['journal'][0]], $this->h)->assertForbidden();
        $this->postJson('/api/v1/transaction-drafts', ['kind' => 'pay_bills', 'payload' => $p['pay_bills'][0]], $this->h)->assertForbidden();
        $this->postJson('/api/v1/transaction-drafts', ['kind' => 'refund', 'payload' => [...$p['refund'][0], 'side' => 'customer']], $this->h)->assertForbidden();

        // The accountant keeps a journal and a customer's refund (payments.pay).
        $this->actingAs($accountant, 'sanctum');
        $journal = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'journal', 'payload' => $p['journal'][0]], $this->h)->assertCreated()->json('id');
        $refundOut = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'refund', 'payload' => [...$p['refund'][0], 'side' => 'customer']], $this->h)->assertCreated()->json('id');
        $this->assertEqualsCanonicalizing([$deposit, $refundIn, $journal, $refundOut], $this->ids());
        $this->getJson("/api/v1/transaction-drafts/{$deposit}", $this->h)->assertOk()->assertJsonPath('mine', false)->assertJsonPath('can.post', true);

        // Sales staff save receipts: one of their own. The deposit, the journal and the customer's refund are not theirs to see.
        $this->actingAs($sales, 'sanctum');
        $receipt = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'receive_payment', 'payload' => $p['receive_payment'][0]], $this->h)->assertCreated()->json('id');
        $this->assertEqualsCanonicalizing([$refundIn, $receipt], $this->ids());
        foreach ([$deposit, $journal, $refundOut] as $hidden) {
            $this->getJson("/api/v1/transaction-drafts/{$hidden}", $this->h)->assertNotFound();
            $this->postJson("/api/v1/transaction-drafts/{$hidden}/post", [], $this->h)->assertNotFound();
            $this->deleteJson("/api/v1/transaction-drafts/{$hidden}", [], $this->h)->assertNotFound();
        }

        // The bookkeeper sees their own, the sales receipt (payments.receive), and not the accountant's journal or customer refund.
        $this->actingAs($bookkeeper, 'sanctum');
        $this->assertEqualsCanonicalizing([$deposit, $refundIn, $receipt], $this->ids());
        $this->getJson("/api/v1/transaction-drafts/{$journal}", $this->h)->assertNotFound();
        $this->postJson("/api/v1/transaction-drafts/{$receipt}/post", [], $this->h)->assertCreated();

        // Its author still sees a draft once their role no longer posts it; posting it is then refused as the form refuses it.
        $other = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => $p['deposit'][0]], $this->h)->assertCreated()->json('id');
        $this->owner()->table('memberships')->where(['company_id' => $this->c['company'], 'user_id' => $bookkeeper->getKey()])->update(['role' => 'sales']);
        $this->getJson("/api/v1/transaction-drafts/{$other}", $this->h)->assertOk()->assertJsonPath('can.post', false);
        $this->postJson("/api/v1/transaction-drafts/{$other}/post", [], $this->h)->assertForbidden();
        $this->deleteJson("/api/v1/transaction-drafts/{$other}", [], $this->h)->assertOk();

        // Approvers, purchasing staff and viewers post none of the six: drafts are closed to them.
        foreach (['approver', 'purchasing', 'viewer'] as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $this->getJson('/api/v1/transaction-drafts', $this->h)->assertForbidden();
            $this->getJson("/api/v1/transaction-drafts/{$deposit}", $this->h)->assertForbidden();
            $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => $p['deposit'][0]], $this->h)->assertForbidden();
        }
    }

    /** @return list<string> the drafts the signed-in member sees */
    private function ids(): array
    {
        return array_column($this->getJson('/api/v1/transaction-drafts', $this->h)->assertOk()->json('data'), 'id');
    }

    private function entries(): int
    {
        return $this->owner()->table('journal_entries')->where('company_id', $this->c['company'])->count();
    }

    private function audits(string $id, string $action): int
    {
        return $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => $action])->count();
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
