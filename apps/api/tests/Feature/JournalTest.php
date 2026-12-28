<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/** Module 6: manual journal entries, and every entry the books hold. */
final class JournalTest extends TestCase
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

    private ?string $accrued = null;

    private function accrual(): string
    {
        return $this->accrued ??= $this->postJson('/api/v1/accounts', ['code' => '2150', 'name' => 'Accrued expenses', 'type' => 'liability', 'kind' => 'accrual'], $this->h)
            ->assertCreated()->json('id');
    }

    private function journal(array $over = [], ?array $lines = null): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/journal-entries', [...['date' => '2026-11-10', 'memo' => 'November rent accrued', 'lines' => $lines ?? [
            ['account_id' => $this->c['rent'], 'debit' => '500', 'description' => 'Rent, November'],
            ['account_id' => $over['credit_account'] ?? $this->accrual(), 'credit' => '500'],
        ]], ...$over], $this->h);
    }

    public function test_a_manual_journal_is_posted_shown_found_and_reversed_with_a_reason(): void
    {
        $accrued = $this->accrual();
        $entry = $this->journal(['credit_account' => $accrued])->assertCreated()
            ->assertJsonPath('source_type', 'manual')->assertJsonPath('source_label', 'manual journal')->assertJsonPath('total', '500.00')
            ->assertJsonPath('lines.0.code', '6100')->assertJsonPath('lines.0.description', 'Rent, November')->assertJsonPath('lines.1.account', 'Accrued expenses')
            ->assertJsonPath('can.reverse', true);
        $id = $entry->json('id');
        $this->assertNotNull($entry->json('posted_by'));

        $list = $this->getJson('/api/v1/journal-entries?source=manual&search=rent', $this->h)->assertOk()->assertJsonPath('can.create', true);
        $this->assertSame([$id], collect($list->json('data'))->pluck('id')->all());
        $this->assertSame('500.00', $list->json('data.0.total'));
        $this->getJson('/api/v1/journal-entries?search=' . urlencode('100%'), $this->h)->assertOk()->assertJsonCount(0, 'data');

        // Reversed on or after its date, with a reason; then it says so, and the reversal says what it reverses.
        $this->postJson("/api/v1/journal-entries/{$id}/reverse", ['date' => '2026-11-10'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson("/api/v1/journal-entries/{$id}/reverse", ['date' => '2026-11-09', 'reason' => 'Paid in cash instead'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('date');
        $reversal = $this->postJson("/api/v1/journal-entries/{$id}/reverse", ['date' => '2026-11-12', 'reason' => 'Paid in cash instead'], $this->h)->assertCreated()
            ->assertJsonPath('source_type', 'reversal')->assertJsonPath('reverses.id', $id)->assertJsonPath('can.reverse', false);
        $this->getJson("/api/v1/journal-entries/{$id}", $this->h)->assertOk()->assertJsonPath('status', 'reversed')
            ->assertJsonPath('reversed_by.number', $reversal->json('number'))->assertJsonPath('can.reverse', false);
        $this->postJson("/api/v1/journal-entries/{$id}/reverse", ['date' => '2026-11-12', 'reason' => 'Again'], $this->h)->assertUnprocessable();
        $this->assertSame('Paid in cash instead', $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'journal_reversed'])->value('reason'));
    }

    public function test_entries_made_by_documents_link_to_them_and_are_corrected_there(): void
    {
        $invoiceEntry = $this->owner()->table('documents')->where('id', $this->c['invoice'])->value('journal_entry_id');
        $this->getJson("/api/v1/journal-entries/{$invoiceEntry}", $this->h)->assertOk()
            ->assertJsonPath('source_label', 'invoice')->assertJsonPath('document.id', $this->c['invoice'])->assertJsonPath('can.reverse', false);
        $this->postJson("/api/v1/journal-entries/{$invoiceEntry}/reverse", ['date' => '2026-11-12', 'reason' => 'Wrong'], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('date');
        $paymentEntry = $this->owner()->table('payments')->where('id', $this->c['payment'])->value('journal_entry_id');
        $this->getJson("/api/v1/journal-entries/{$paymentEntry}", $this->h)->assertOk()->assertJsonPath('payment.id', $this->c['payment']);
    }

    /**
     * The entry's own number is internal: every entry shows its journal number. A manual journal its own (given, or the
     * next one when left blank); an entry made by a bill the bill's number; a bank deposit's DEP- and the deposit's
     * number; anything else none (the screens show JE- and the entry's number).
     */
    public function test_every_entry_shows_its_journal_number(): void
    {
        $typed = $this->journal(['reference' => 'JV-1809-001'])->assertCreated()
            ->assertJsonPath('reference', 'JV-1809-001')->assertJsonPath('display_number', 'JV-1809-001')
            // No record of its own behind a manual journal: its kind, no id (the screens open the entry itself).
            ->assertJsonPath('source.type', 'manual')->assertJsonPath('source.id', null)->json('id');
        // Left blank (an older client, an import): the next free number is given as it posts.
        $blank = $this->journal(['memo' => 'Second accrual'])->assertCreated()
            ->assertJsonPath('reference', 'JV-1809-002')->assertJsonPath('display_number', 'JV-1809-002')->json('id');
        $this->journal(['reference' => '   '])->assertCreated()->assertJsonPath('reference', 'JV-1809-003');
        // A number already used is refused, suggesting the next free one, never naming an entry's own number.
        $this->assertSame('Journal no. jv-1809-001 is already used. Use JV-1809-004?',
            $this->journal(['reference' => 'jv-1809-001'])->assertUnprocessable()->json('errors.reference.0'));

        // A bill's entry: the bill's number, and the bill it came from.
        $bill = $this->owner()->table('documents')->where('id', $this->c['posted_bill'])->first(['number', 'journal_entry_id']);
        $this->assertNotNull($bill->number);
        $this->getJson("/api/v1/journal-entries/{$bill->journal_entry_id}", $this->h)->assertOk()
            ->assertJsonPath('display_number', $bill->number)->assertJsonPath('source.type', 'bill')
            ->assertJsonPath('source.id', $this->c['posted_bill'])->assertJsonPath('source.number', $bill->number);

        // A bank deposit's entry: DEP- and the deposit's number.
        $undeposited = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'undeposited_funds'])->value('id');
        $payment = $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $this->c['contact'], 'account_id' => $undeposited, 'payment_date' => '2026-11-06',
            'method' => 'cash', 'currency' => 'ETB', 'amount' => '300'], $this->h)->assertCreated()->json('id');
        $deposit = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'payments' => [$payment]], $this->h)
            ->assertCreated()->json();
        $depositEntry = $this->owner()->table('bank_deposits')->where('id', $deposit['id'])->value('journal_entry_id');
        $this->getJson("/api/v1/journal-entries/{$depositEntry}", $this->h)->assertOk()
            ->assertJsonPath('display_number', "DEP-{$deposit['number']}")->assertJsonPath('source.type', 'deposit')->assertJsonPath('source.id', $deposit['id']);

        // A reversal has no number of its own; its link back names the journal it reverses.
        $reversal = $this->postJson("/api/v1/journal-entries/{$blank}/reverse", ['date' => '2026-11-12', 'reason' => 'Entered twice'], $this->h)->assertCreated()
            ->assertJsonPath('display_number', null)->assertJsonPath('reverses.display_number', 'JV-1809-002');
        $this->assertSame('Reversal of JV-1809-002: Second accrual', $reversal->json('memo'));
        $this->getJson("/api/v1/journal-entries/{$blank}", $this->h)->assertOk()->assertJsonPath('reversed_by.display_number', null)
            ->assertJsonPath('reversed_by.id', $reversal->json('id'));
        $this->postJson("/api/v1/journal-entries/{$blank}/reverse", ['date' => '2026-11-12', 'reason' => 'Again'], $this->h)->assertUnprocessable()
            ->assertJsonPath('errors.date.0', 'Journal JV-1809-002 is already reversed.');

        // The list says the same, and the general ledger's lines carry the journal number.
        $manual = collect($this->getJson('/api/v1/journal-entries?source=manual', $this->h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('JV-1809-001', $manual[$typed]['display_number']);
        $bills = collect($this->getJson('/api/v1/journal-entries?source=bill', $this->h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame($bill->number, $bills[$bill->journal_entry_id]['display_number']);
        $this->assertSame(['type' => 'bill', 'id' => $this->c['posted_bill'], 'number' => $bill->number], $bills[$bill->journal_entry_id]['source']);
        $deposits = collect($this->getJson('/api/v1/journal-entries?source=deposit', $this->h)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame("DEP-{$deposit['number']}", $deposits[$depositEntry]['display_number']);
        $gl = collect($this->getJson("/api/v1/reports/general-ledger?from=2026-11-01&to=2026-11-30&account_id={$this->c['rent']}", $this->h)->assertOk()
            ->json('accounts.0.lines'))->keyBy('entry_id');
        $this->assertSame('JV-1809-001', $gl[$typed]['journal_no']);

        // Another company sees none of it, and its numbers are its own.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = collect($this->getJson('/api/v1/journal-entries', $hb)->assertOk()->json('data'));
        $this->assertFalse($theirs->pluck('id')->contains($typed));
        $this->assertFalse($theirs->pluck('display_number')->contains('JV-1809-001'));
        $this->getJson("/api/v1/journal-entries/{$typed}", $hb)->assertNotFound();
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'Their journal', 'reference' => 'JV-1809-001', 'lines' => [
            ['account_id' => $b['rent'], 'debit' => '1'], ['account_id' => $b['equity'], 'credit' => '1']]], $hb)->assertCreated()->assertJsonPath('display_number', 'JV-1809-001');
    }

    public function test_what_a_manual_journal_may_not_do(): void
    {
        $receivable = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'accounts_receivable'])->value('id');
        $accrued = $this->accrual();
        // 140: accounts receivable takes a line only with the customer it is for (JournalOpenItemsTest); without one it is refused.
        $this->journal(['credit_account' => $receivable])->assertUnprocessable()->assertJsonValidationErrors('lines.1.contact_id')->assertJsonMissingValidationErrors('lines.1.account_id');
        // Every other account kept by its documents stays closed, with a name or without.
        foreach (['inventory', 'grni', 'undeposited_funds', 'retained_earnings'] as $key) {
            $kept = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
            if ($kept === null) {
                continue;
            }
            $this->journal([], [['account_id' => $this->c['rent'], 'debit' => '500'], ['account_id' => $kept, 'credit' => '500', 'contact_id' => $this->c['contact']]])
                ->assertUnprocessable()->assertJsonValidationErrors('lines.1.account_id');
        }
        $this->assertNotNull($this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'inventory'])->value('id'));
        $this->journal(['memo' => ''])->assertUnprocessable()->assertJsonValidationErrors('memo');
        $this->journal(['date' => '2099-01-01', 'credit_account' => $accrued])->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->journal([], [['account_id' => $this->c['rent'], 'debit' => '500'], ['account_id' => $accrued, 'credit' => '499.99']])
            ->assertUnprocessable()->assertJsonValidationErrors('lines');
        $this->journal([], [['account_id' => $this->c['rent'], 'debit' => '5', 'credit' => '5'], ['account_id' => $accrued, 'credit' => '0']])
            ->assertUnprocessable()->assertJsonValidationErrors(['lines.0.debit', 'lines.1.debit']);
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'USD', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $this->journal([], [['account_id' => $usd, 'debit' => '5'], ['account_id' => $accrued, 'credit' => '5']])->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->assertSame(0, $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'memo' => 'November rent accrued'])->count());
    }

    public function test_bookkeepers_read_the_journal_and_do_not_post_to_it(): void
    {
        $user = $this->createUser('Bookkeeper', 'bk@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => 'bookkeeper']);
        $this->actingAs($user, 'sanctum');
        $this->getJson('/api/v1/journal-entries', $this->h)->assertOk()->assertJsonPath('can.create', false);
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-10', 'memo' => 'x', 'lines' => []], $this->h)->assertForbidden();
    }
}
