<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Bank deposits (131): payments waiting in undeposited funds and other money, banked together on one slip; edited as a
 * new version with the old one kept, voided with its payments waiting again; another company sees none of it. Other
 * money may carry a VAT or turnover tax code (171), its tax line put where a journal's goes, the deposit on the VAT return.
 */
final class BankDepositTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /** @var array<string, string> */
    private array $c;

    private array $h;

    private User $ownerUser;

    private string $undeposited;

    private string $cash;

    protected function setUp(): void
    {
        parent::setUp();
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->ownerUser = $this->lastUser;
        $this->h = ['X-Company-Id' => $this->c['company']];
        $this->undeposited = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'undeposited_funds'])->value('id');
        $this->cash = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'code' => '1000'])->value('id');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function as(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'sanctum');
    }

    /** A payment from the fixture's customer into undeposited funds. */
    private function received(string $amount, array $more = []): string
    {
        return $this->postJson('/api/v1/payments-received', [...['contact_id' => $this->c['contact'], 'account_id' => $this->undeposited,
            'payment_date' => '2026-11-06', 'method' => 'cheque', 'reference' => 'CHQ-' . $amount, 'currency' => 'ETB', 'amount' => $amount,
            'acknowledge' => ['unallocated']], ...$more], $this->h)
            ->assertCreated()->json('id');
    }

    /** @param array<string, mixed> $more */
    private function deposit(array $more): TestResponse
    {
        return $this->postJson('/api/v1/bank-deposits', [...['date' => '2026-11-10', 'bank_account_id' => $this->c['bank']], ...$more], $this->h);
    }

    private function balance(string $account): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    private function plus(string $a, string $b): string
    {
        return (string) \Brick\Math\BigDecimal::of($a)->plus($b)->toScale(2);
    }

    /** What an account holds in its own currency: an account kept in another one sums its amounts in it (137). */
    private function held(string $account): string
    {
        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(amount_txn), 0)::numeric(20,2)::text AS b')->value('b');
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    /** A deposit's journal lines, by account: each line's [debit, credit, amount in the entry's currency]. */
    private function entryLines(string $entry): \Illuminate\Support\Collection
    {
        return $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'journal_entry_id' => $entry])->orderBy('line_no')
            ->get(['account_id', 'debit', 'credit', 'amount_txn'])
            ->map(fn ($l) => ['account' => $l->account_id, 'line' => [$this->plus((string) $l->debit, '0'), $this->plus((string) $l->credit, '0'), $this->plus((string) $l->amount_txn, '0')]]);
    }

    /** A dollar payment from the fixture's customer into undeposited funds: USD 100.00 less a USD 2.00 fee, ETB 15,500.00 received. */
    private function dollars(string $reference = 'CHQ-USD'): string
    {
        return $this->received('100', ['currency' => 'USD', 'account_amount' => '15500', 'fee' => '2', 'reference' => $reference]);
    }

    public function test_a_deposit_banks_waiting_payments_other_money_and_keeps_cash_back(): void
    {
        $first = $this->received('300');
        $second = $this->received('200', ['method' => 'cash', 'reference' => null, 'fee' => '5']);
        $options = $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonPath('next_number', 1);
        $this->assertSame(['300.00', '195.00'], array_column($options->json('waiting'), 'amount'), 'a payment waits for what it put in, less the fee');
        $this->assertNull(collect($options->json('bank_accounts'))->firstWhere('id', $this->undeposited), 'money is never deposited into undeposited funds');
        $bankBefore = $this->balance($this->c['bank']);

        $made = $this->deposit(['slip_number' => 'DS-0041', 'memo' => "Monday's takings\nTill 2", 'payments' => [$first, $second],
            'lines' => [['account_id' => $this->c['equity'], 'amount' => '100', 'description' => 'Owner put in', 'contact_id' => $this->c['contact'], 'method' => 'cash']],
            'cash_back_account_id' => $this->cash, 'cash_back_amount' => '20', 'cash_back_memo' => 'Change for the till'])
            ->assertCreated()->assertJsonPath('number', 1)->assertJsonPath('version', 1)->assertJsonPath('total', '575.00')
            ->assertJsonPath('memo', "Monday's takings\nTill 2")->assertJsonPath('lines.0.kind', 'payment')->assertJsonPath('lines.0.method', 'cheque')
            ->assertJsonPath('lines.0.received_from', 'Abyssinia Coffee customer')->assertJsonPath('lines.2.account.id', $this->c['equity'])
            ->assertJsonPath('cash_back.amount', '20.00')->assertJsonPath('can.edit', true);
        $this->assertSame($this->plus($bankBefore, '575'), $this->balance($this->c['bank']));
        // Each payment leaves undeposited funds on its own line, named.
        $out = collect($this->getJson("/api/v1/bank-accounts/{$this->undeposited}/register?from=2026-11-10&to=2026-11-10", $this->h)->assertOk()->json('lines'));
        $this->assertSame(['300.00', '195.00'], $out->pluck('out')->all());
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $made->json('id'), 'action' => 'deposit_made'])->count());

        // Banked once: the payments no longer wait, and a second deposit of one is refused.
        $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonCount(0, 'waiting');
        $this->deposit(['payments' => [$first]])->assertUnprocessable()->assertJsonValidationErrors('payments.0');
        $this->getJson('/api/v1/bank-deposits', $this->h)->assertOk()->assertJsonPath('data.0.number', 1)->assertJsonPath('data.0.lines', 3)
            ->assertJsonPath('waiting.count', 0);
        // A deposited payment is not reversed behind the deposit's back.
        $this->postJson("/api/v1/payments-received/{$first}/reverse", ['date' => '2026-11-11', 'reason' => 'Cheque bounced'], $this->h)
            ->assertUnprocessable()->assertJsonPath('message', 'This payment is on bank deposit 1: take it off the deposit (edit or void the deposit) first.');

        // What a deposit cannot be.
        $this->deposit([])->assertUnprocessable()->assertJsonValidationErrors('payments');
        $this->deposit(['bank_account_id' => $this->undeposited, 'lines' => [['account_id' => $this->c['equity'], 'amount' => '1']]])
            ->assertUnprocessable()->assertJsonValidationErrors('bank_account_id');
        $this->deposit(['lines' => [['account_id' => $this->c['equity'], 'amount' => '10']], 'cash_back_account_id' => $this->cash, 'cash_back_amount' => '10'])
            ->assertUnprocessable()->assertJsonValidationErrors('cash_back_amount');
        $receivable = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'accounts_receivable'])->value('id');
        $this->deposit(['lines' => [['account_id' => $receivable, 'amount' => '10']]])->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->deposit(['lines' => [['account_id' => $this->c['bank'], 'amount' => '10']]])->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
    }

    public function test_an_edit_keeps_the_deposit_as_it_was_and_a_void_lets_its_payments_wait_again(): void
    {
        $first = $this->received('300');
        $second = $this->received('200');
        $bankBefore = $this->balance($this->c['bank']);
        $old = $this->deposit(['payments' => [$first, $second], 'slip_number' => 'DS-1'])->assertCreated()->json('id');

        $this->putJson("/api/v1/bank-deposits/{$old}", ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'payments' => [$first]], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('reason');
        $new = $this->putJson("/api/v1/bank-deposits/{$old}", ['date' => '2026-11-11', 'bank_account_id' => $this->c['bank'], 'slip_number' => 'DS-1',
            'payments' => [$first], 'reason' => 'The second cheque was banked the next week'], $this->h)
            ->assertOk()->assertJsonPath('number', 1)->assertJsonPath('version', 2)->assertJsonPath('total', '300.00')
            ->assertJsonPath('edit_reason', 'The second cheque was banked the next week')->assertJsonCount(2, 'versions')->json('id');
        $this->getJson("/api/v1/bank-deposits/{$old}", $this->h)->assertOk()->assertJsonPath('status', 'replaced')
            ->assertJsonPath('replaced_by.id', $new)->assertJsonPath('can.edit', false)->assertJsonPath('total', '500.00');
        $this->putJson("/api/v1/bank-deposits/{$old}", ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'payments' => [$first], 'reason' => 'Again'], $this->h)
            ->assertUnprocessable();
        $this->assertSame($this->plus($bankBefore, '300'), $this->balance($this->c['bank']));
        $this->assertSame([$second], array_column($this->getJson('/api/v1/bank-deposits/options', $this->h)->json('waiting'), 'id'));
        $this->getJson('/api/v1/bank-deposits', $this->h)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $new);
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $new, 'action' => 'deposit_edited'])->first();
        $this->assertSame('500.00', json_decode($audit->before, true)['total']);
        $this->assertSame('300.00', json_decode($audit->after, true)['total']);

        // The books are closed through November: a bookkeeper cannot void it; an owner can once it is confirmed (150), and
        // the books close again.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['books_closed_until' => '2026-11-30']);
        $keeper = $this->createUser('Book Keeper', 'keeper@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $keeper->getKey(), 'role' => 'bookkeeper']);
        $this->as($keeper)->getJson("/api/v1/bank-deposits/{$new}", $this->h)->assertOk()->assertJsonPath('edit_warnings.0.kind', 'closed_period')
            ->assertJsonPath('edit_warnings.0.can_proceed', false)->assertJsonPath('edit_warnings.0.reopens', true);
        $this->as($keeper)->postJson("/api/v1/bank-deposits/{$new}/void", ['reason' => 'Wrong bank', 'acknowledge' => ['closed_period']], $this->h)
            ->assertUnprocessable()->assertJsonPath('type', 'PeriodLocked');
        $this->as($this->ownerUser)->postJson("/api/v1/bank-deposits/{$new}/void", ['reason' => 'Wrong bank'], $this->h)
            ->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')->assertJsonPath('warnings.0.closed_until', '2026-11-30');
        $this->as($this->ownerUser)->postJson("/api/v1/bank-deposits/{$new}/void", ['reason' => 'Wrong bank', 'acknowledge' => ['closed_period']], $this->h)
            ->assertOk()->assertJsonPath('status', 'voided')->assertJsonPath('voided.reason', 'Wrong bank')->assertJsonPath('can.void', false);
        $this->assertSame('2026-11-30', substr((string) $this->owner()->table('companies')->where('id', $this->c['company'])->value('books_closed_until'), 0, 10));
        $this->assertSame($bankBefore, $this->balance($this->c['bank']));
        $this->assertEqualsCanonicalizing([$first, $second], array_column($this->getJson('/api/v1/bank-deposits/options', $this->h)->json('waiting'), 'id'));
        $this->postJson("/api/v1/bank-deposits/{$new}/void", ['reason' => 'Twice'], $this->h)->assertUnprocessable();
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $new, 'action' => 'deposit_voided'])->count());
    }

    public function test_a_line_from_another_bank_account_moves_money_between_them_and_the_deposit_account_is_still_refused(): void
    {
        // The owner's case: a deposit into the bank with a line on another bank account. It is accepted (banking the cash
        // box is a normal deposit), and it records money moving from that account into this one.
        $nib = $this->postJson('/api/v1/bank-accounts', ['name' => 'NIB current', 'kind' => 'bank'], $this->h)->assertCreated()->json('id');
        $bankBefore = $this->balance($this->c['bank']);
        $nibBefore = $this->balance($nib);

        $made = $this->deposit(['lines' => [['account_id' => $nib, 'amount' => '250', 'description' => 'capital'],
            ['account_id' => $this->c['equity'], 'amount' => '100', 'description' => 'Owner put in']]])
            ->assertCreated()->assertJsonPath('total', '350.00')
            ->assertJsonPath('lines.0.account.id', $nib)->assertJsonPath('lines.0.account.kind', 'bank')
            ->assertJsonPath('lines.1.account.kind', null)->assertJsonPath('bank_account.kind', 'bank');
        $this->assertSame($this->plus($bankBefore, '350'), $this->balance($this->c['bank']));
        $this->assertSame($this->plus($nibBefore, '-250'), $this->balance($nib));
        $entry = $made->json('journal_entry.id');
        $lines = $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'journal_entry_id' => $entry])->get(['account_id', 'debit', 'credit']);
        $from = $lines->firstWhere('account_id', $nib);
        $into = $lines->firstWhere('account_id', $this->c['bank']);
        $this->assertSame('250.00', $this->plus((string) $from->credit, '0'), 'Cr the account the money came from');
        $this->assertSame('0.00', $this->plus((string) $from->debit, '0'));
        $this->assertSame('350.00', $this->plus((string) $into->debit, '0'), 'Dr the account deposited into');

        // The account deposited into is never a line of its own deposit.
        $this->deposit(['lines' => [['account_id' => $this->c['bank'], 'amount' => '10', 'description' => 'capital']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->deposit(['bank_account_id' => $nib, 'lines' => [['account_id' => $nib, 'amount' => '10']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
    }

    public function test_a_deposit_into_a_dollar_account_moves_dollar_payments_at_their_booked_value_and_other_money_at_its_rate(): void
    {
        // Booked in undeposited funds at the rate the payment was received at: 15,500 / 100 = 155; less the fee at that
        // rate (310.00), ETB 15,190.00 for USD 98.00.
        $usdPayment = $this->dollars();
        $birrPayment = $this->received('300');
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE dollars', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        $eur = $this->postJson('/api/v1/bank-accounts', ['name' => 'Euro wallet', 'kind' => 'mobile_money', 'currency' => 'EUR'], $this->h)->assertCreated()->json('id');

        $options = $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk();
        $waiting = collect($options->json('waiting'))->keyBy('id');
        $this->assertSame(['USD', '98.00', '15190.00'], [$waiting[$usdPayment]['currency'], $waiting[$usdPayment]['amount'], $waiting[$usdPayment]['booked']]);
        $this->assertSame(['ETB', '300.00', '300.00'], [$waiting[$birrPayment]['currency'], $waiting[$birrPayment]['amount'], $waiting[$birrPayment]['booked']]);
        $banks = collect($options->json('bank_accounts'))->keyBy('id');
        $this->assertSame(['USD', 'EUR', 'ETB'], [$banks[$usd]['currency'], $banks[$eur]['currency'], $banks[$this->c['bank']]['currency']], 'every account, with its currency');
        $this->assertSame('ETB', collect($options->json('accounts'))->firstWhere('id', $this->c['equity'])['currency']);
        $this->getJson('/api/v1/bank-deposits', $this->h)->assertOk()->assertJsonPath('waiting.total', '15490.00');   // what waits, in birr as booked

        // What a dollar deposit cannot take: a birr payment, an account in a third currency.
        $this->deposit(['bank_account_id' => $usd, 'fx_rate' => '156', 'payments' => [$birrPayment]])->assertUnprocessable()->assertJsonValidationErrors('payments.0');
        $this->deposit(['bank_account_id' => $usd, 'fx_rate' => '156', 'lines' => [['account_id' => $eur, 'amount' => '10']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->deposit(['bank_account_id' => $eur, 'fx_rate' => '170', 'payments' => [$usdPayment]])->assertUnprocessable()->assertJsonValidationErrors('payments.0');

        // USD 98.00 of payments, USD 50.00 the owner put in, USD 20.00 kept back in the till, at 156.
        $made = $this->deposit(['bank_account_id' => $usd, 'fx_rate' => '156', 'payments' => [$usdPayment],
            'lines' => [['account_id' => $this->c['equity'], 'amount' => '50', 'description' => 'Owner put in']],
            'cash_back_account_id' => $this->cash, 'cash_back_amount' => '20'])
            ->assertCreated()->assertJsonPath('currency', 'USD')->assertJsonPath('fx_rate', '156')->assertJsonPath('total', '128.00')
            ->assertJsonPath('total_base', '19870.00')->assertJsonPath('lines.0.amount', '98.00')->assertJsonPath('lines.0.payment', null);
        $lines = $this->entryLines($made->json('journal_entry.id'));
        // Dr the dollar account: what the lines are worth less the cash back (15,190 + 7,800 - 3,120); no exchange line.
        $this->assertEquals([
            ['account' => $usd, 'line' => ['19870.00', '0.00', '128.00']],
            ['account' => $this->cash, 'line' => ['3120.00', '0.00', '20.00']],
            ['account' => $this->undeposited, 'line' => ['0.00', '15190.00', '-98.00']],
            ['account' => $this->c['equity'], 'line' => ['0.00', '7800.00', '-50.00']],
        ], $lines->all());
        $this->assertSame('128.00', $this->held($usd));
        $this->assertSame('0.00', $this->balance($this->system('fx_gain_loss')));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $made->json('id'), 'action' => 'deposit_made'])->count());

        // Edited: no cash back, at 157; the payment keeps its booked value.
        $edited = $this->putJson('/api/v1/bank-deposits/' . $made->json('id'), ['date' => '2026-11-10', 'bank_account_id' => $usd, 'fx_rate' => '157',
            'payments' => [$usdPayment], 'lines' => [['account_id' => $this->c['equity'], 'amount' => '50']], 'reason' => 'Nothing was kept back'], $this->h)
            ->assertOk()->assertJsonPath('version', 2)->assertJsonPath('total', '148.00')->assertJsonPath('fx_rate', '157')->assertJsonPath('total_base', '23040.00');
        $this->assertSame('148.00', $this->held($usd));
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $edited->json('id'), 'action' => 'deposit_edited'])->first();
        $this->assertSame(['156', '157'], [json_decode($audit->before, true)['rate'], json_decode($audit->after, true)['rate']]);

        // Without a rate, the company's rate for the date.
        $this->postJson('/api/v1/exchange-rates', ['currency' => 'USD', 'rate_date' => '2026-11-12', 'rate' => '155.5'], $this->h)->assertCreated();
        $this->deposit(['date' => '2026-11-12', 'bank_account_id' => $usd, 'lines' => [['account_id' => $this->c['equity'], 'amount' => '10']]])
            ->assertCreated()->assertJsonPath('fx_rate', '155.5')->assertJsonPath('total_base', '1555.00');

        // Voided: the dollar payment waits again, and the account is back where it was before.
        $this->postJson('/api/v1/bank-deposits/' . $edited->json('id') . '/void', ['reason' => 'Wrong account'], $this->h)->assertOk()->assertJsonPath('status', 'voided');
        $this->assertSame('10.00', $this->held($usd));
        $this->assertContains($usdPayment, array_column($this->getJson('/api/v1/bank-deposits/options', $this->h)->json('waiting'), 'id'));

        // Another company sees neither the dollar deposit nor the dollar payment waiting.
        $b = $this->companyWithRecords('usd-b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson('/api/v1/bank-deposits/' . $made->json('id'), $hb)->assertNotFound();
        $this->assertNotContains($usdPayment, array_column($this->getJson('/api/v1/bank-deposits/options', $hb)->assertOk()->json('waiting'), 'id'));
        $this->assertNull(collect($this->getJson('/api/v1/bank-deposits/options', $hb)->json('bank_accounts'))->firstWhere('id', $usd));
    }

    public function test_a_birr_deposit_takes_a_dollar_payment_for_what_the_bank_gave_and_books_the_difference(): void
    {
        $payment = $this->dollars();
        $fx = $this->system('fx_gain_loss');
        $bankBefore = $this->balance($this->c['bank']);

        // "Banked" must be more than nothing.
        $this->deposit(['payments' => [$payment], 'banked' => [$payment => '0']])->assertUnprocessable()->assertJsonValidationErrors("banked.{$payment}");

        // The bank gave ETB 15,800.00 for the USD 98.00 booked at ETB 15,190.00: a gain of 610.00.
        $made = $this->deposit(['payments' => [$payment], 'banked' => [$payment => '15800']])
            ->assertCreated()->assertJsonPath('currency', 'ETB')->assertJsonPath('fx_rate', '1')->assertJsonPath('total', '15800.00')
            ->assertJsonPath('total_base', null)->assertJsonPath('lines.0.amount', '15800.00')
            ->assertJsonPath('lines.0.payment.currency', 'USD')->assertJsonPath('lines.0.payment.amount', '98.00');
        $this->assertEquals([
            ['account' => $this->c['bank'], 'line' => ['15800.00', '0.00', '15800.00']],
            ['account' => $this->undeposited, 'line' => ['0.00', '15190.00', '-15190.00']],
            ['account' => $fx, 'line' => ['0.00', '610.00', '-610.00']],
        ], $this->entryLines($made->json('journal_entry.id'))->all());
        $this->assertSame($this->plus($bankBefore, '15800'), $this->balance($this->c['bank']));
        $this->assertSame('-610.00', $this->balance($fx));

        // Edited to what the bank's slip really said, ETB 15,000.00: a loss of 190.00 instead.
        $edited = $this->putJson('/api/v1/bank-deposits/' . $made->json('id'), ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'],
            'payments' => [$payment], 'banked' => [$payment => '15000'], 'reason' => 'The slip said 15,000'], $this->h)
            ->assertOk()->assertJsonPath('version', 2)->assertJsonPath('total', '15000.00');
        $this->assertContains(['account' => $fx, 'line' => ['190.00', '0.00', '190.00']], $this->entryLines($edited->json('journal_entry.id'))->all());
        $this->assertSame('190.00', $this->balance($fx));
        $this->assertSame($this->plus($bankBefore, '15000'), $this->balance($this->c['bank']));

        // Voided: no gain or loss is left, and the payment waits again; then banked at its booked value, it has none.
        $this->postJson('/api/v1/bank-deposits/' . $edited->json('id') . '/void', ['reason' => 'Banked twice'], $this->h)->assertOk();
        $this->assertSame('0.00', $this->balance($fx));
        $this->deposit(['payments' => [$payment]])->assertCreated()->assertJsonPath('total', '15190.00');
        $this->assertSame('0.00', $this->balance($fx));
        $this->assertSame(1, $this->owner()->table('audit_log')->where(['subject_id' => $edited->json('id'), 'action' => 'deposit_voided'])->count());
    }

    public function test_viewers_see_deposits_and_cannot_make_one(): void
    {
        $id = $this->deposit(['lines' => [['account_id' => $this->c['equity'], 'amount' => '50']]])->assertCreated()->json('id');
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->as($viewer)->getJson("/api/v1/bank-deposits/{$id}", $this->h)->assertOk()->assertJsonPath('can.edit', false);
        $this->deposit(['lines' => [['account_id' => $this->c['equity'], 'amount' => '50']]])->assertForbidden();
        $this->postJson("/api/v1/bank-deposits/{$id}/void", ['reason' => 'Not mine'], $this->h)->assertForbidden();
    }

    public function test_a_bank_account_can_be_opened_as_a_sub_account_of_another(): void
    {
        $sub = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE savings', 'kind' => 'bank', 'parent_id' => $this->c['bank']], $this->h)
            ->assertCreated()->assertJsonPath('parent_id', $this->c['bank'])->assertJsonPath('currency', 'ETB')->json('id');
        $this->assertSame($this->c['bank'], $this->owner()->table('accounts')->where('id', $sub)->value('parent_id'));
        $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE dollars', 'kind' => 'bank', 'currency' => 'USD', 'parent_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('currency');
        $this->postJson('/api/v1/bank-accounts', ['name' => 'Wallet under a bank', 'kind' => 'mobile_money', 'parent_id' => $this->c['bank']], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        // A deposit goes into the sub-account like any other.
        $this->deposit(['bank_account_id' => $sub, 'lines' => [['account_id' => $this->c['equity'], 'amount' => '75']]])->assertCreated()
            ->assertJsonPath('bank_account.id', $sub);
    }

    public function test_another_company_neither_sees_nor_changes_these_deposits(): void
    {
        $payment = $this->received('300');
        $mine = $this->deposit(['payments' => [$payment]])->assertCreated()->json('id');
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson("/api/v1/bank-deposits/{$mine}", $hb)->assertNotFound();
        $this->getJson('/api/v1/bank-deposits', $hb)->assertOk()->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/bank-deposits/{$mine}/void", ['reason' => 'Taking it'], $hb)->assertNotFound();
        $this->putJson("/api/v1/bank-deposits/{$mine}", ['date' => '2026-11-10', 'bank_account_id' => $b['bank'], 'reason' => 'Taking it',
            'lines' => [['account_id' => $b['equity'], 'amount' => '1']]], $hb)->assertNotFound();
        // Company A's payment is not waiting in company B.
        $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $b['bank'], 'payments' => [$payment]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('payments.0');
        $this->assertSame('posted', $this->owner()->table('bank_deposits')->where('id', $mine)->value('status'));
    }

    /** The company registered for VAT from 8 July 2026, so the VAT on what a deposit pays out is reclaimed (171). */
    private function registerForVat(): void
    {
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678', 'vat_registered_on' => '2026-07-08'], $this->h)->assertOk();
    }

    private function rate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->c['company'], 'code' => $code])->value('id');
    }

    /** A deposit's journal lines' tax marks, in order: [the rate's code or null, whether the line is the tax]. */
    private function taxMarks(string $entry): array
    {
        return $this->owner()->table('journal_lines as l')->leftJoin('tax_rates as r', 'r.id', '=', 'l.tax_rate_id')
            ->where(['l.company_id' => $this->c['company'], 'l.journal_entry_id' => $entry])->orderBy('l.line_no')
            ->get(['r.code', 'l.tax_line'])->map(fn ($l) => [$l->code, (bool) $l->tax_line])->all();
    }

    /** @return array<string, mixed> November's VAT worksheet */
    private function vatSheet(array $headers = []): array
    {
        return $this->getJson('/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30', $headers ?: $this->h)->assertOk()->json();
    }

    public function test_other_money_with_a_tax_code_posts_its_tax_line_and_the_vat_return_names_the_deposit(): void
    {
        $this->registerForVat();
        $vat = $this->rate('VAT15');
        $payable = $this->system('vat_payable');
        $receivable = $this->system('vat_receivable');
        $options = $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonPath('amounts_are', 'exclusive');
        $codes = array_column($options->json('tax_rates'), 'code');
        $this->assertContains('VAT15', $codes);
        $this->assertNotContains('WHT3', $codes, 'withholding is recorded on payments');
        $this->assertNotContains('LOCAL5', $codes, 'only VAT and turnover tax');

        // Before tax: ETB 1,000.00 of takings at VAT 15%, and a generator repair of 200.00 at VAT 15% paid out of them:
        // 1,000.00 + 150.00 - 200.00 - 30.00 = 920.00 into the bank.
        $made = $this->deposit(['lines' => [
            ['account_id' => $this->c['sales'], 'amount' => '1000', 'description' => 'Market takings', 'tax_rate_id' => $vat],
            ['account_id' => $this->c['rent'], 'amount' => '-200', 'description' => 'Generator repair', 'tax_rate_id' => $vat],
        ]])->assertCreated()->assertJsonPath('amounts_are', 'exclusive')->assertJsonPath('total', '920.00')->assertJsonPath('subtotal', '800.00')
            ->assertJsonPath('tax_total', '120.00')->assertJsonPath('lines.0.amount', '1000.00')->assertJsonPath('lines.0.tax_amount', '150.00')
            ->assertJsonPath('lines.0.tax_code', 'VAT15')->assertJsonPath('lines.1.amount', '-200.00')->assertJsonPath('lines.1.tax_amount', '-30.00')
            ->assertJsonPath('taxes.0.code', 'VAT15')->assertJsonPath('taxes.0.taxable', '800.00')->assertJsonPath('taxes.0.tax', '120.00');
        $entry = $made->json('journal_entry.id');
        // The tax goes where a journal's goes: on the sale to VAT payable, on the purchase to VAT receivable.
        $this->assertEquals([
            ['account' => $this->c['bank'], 'line' => ['920.00', '0.00', '920.00']],
            ['account' => $this->c['sales'], 'line' => ['0.00', '1000.00', '-1000.00']],
            ['account' => $payable, 'line' => ['0.00', '150.00', '-150.00']],
            ['account' => $this->c['rent'], 'line' => ['200.00', '0.00', '200.00']],
            ['account' => $receivable, 'line' => ['30.00', '0.00', '30.00']],
        ], $this->entryLines($entry)->all());
        $this->assertSame([[null, false], ['VAT15', false], ['VAT15', true], ['VAT15', false], ['VAT15', true]], $this->taxMarks($entry));
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $made->json('id'), 'action' => 'deposit_made'])->value('after'), true);
        $this->assertSame(['Exclusive of tax', 'VAT15', '150.00'], [$after['amounts_are'], $after['lines'][0]['tax_code'], $after['lines'][0]['tax']]);

        // Including tax: ETB 1,150.00 is 1,000.00 and 150.00 of VAT; ETB 0.96 is 0.83 and 0.13.
        $inclusive = $this->deposit(['date' => '2026-11-11', 'amounts_are' => 'inclusive', 'lines' => [
            ['account_id' => $this->c['sales'], 'amount' => '1150', 'description' => 'Shop takings', 'tax_rate_id' => $vat],
            ['account_id' => $this->c['sales'], 'amount' => '0.96', 'description' => 'Coins', 'tax_rate_id' => $vat],
        ]])->assertCreated()->assertJsonPath('amounts_are', 'inclusive')->assertJsonPath('total', '1150.96')->assertJsonPath('subtotal', '1000.83')
            ->assertJsonPath('lines.0.amount', '1000.00')->assertJsonPath('lines.0.tax_amount', '150.00')
            ->assertJsonPath('lines.1.amount', '0.83')->assertJsonPath('lines.1.tax_amount', '0.13');

        // The VAT return names each deposit by its number and opens it; nothing of them is left unexplained.
        $sheet = $this->vatSheet();
        $rows = fn (string $side) => collect($sheet[$side]['documents'])->where('type', 'deposit')
            ->map(fn ($d) => [$d['id'], $d['number'], $d['taxable'], $d['tax']])->values()->all();
        $this->assertSame([[$made->json('id'), 'DEP-1', '1000.00', '150.00'], [$inclusive->json('id'), 'DEP-2', '1000.83', '150.13']], $rows('sales'));
        $this->assertSame([[$made->json('id'), 'DEP-1', '200.00', '30.00']], $rows('purchases'));
        $this->assertSame([], array_values(array_intersect([$entry, $inclusive->json('journal_entry.id')], array_column($sheet['other']['entries'], 'id'))));
        $this->assertSame($sheet['sales']['tax'], $sheet['output_tax']);

        // Another company sees no deposit on its return, and cannot use this company's rate.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->assertSame([], collect($this->vatSheet($hb)['sales']['documents'])->where('type', 'deposit')->values()->all());
        $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $b['bank'],
            'lines' => [['account_id' => $b['sales'], 'amount' => '100', 'tax_rate_id' => $vat]]], $hb)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.tax_rate_id');
        $this->getJson('/api/v1/bank-deposits/' . $made->json('id'), $hb)->assertNotFound();
    }

    /**
     * 182: a deposit out of scope of tax, the third choice a document has. No line keeps a tax code, whatever was sent,
     * so its entry names no rate and the VAT return never counts it. An edit says its own, a new deposit starts as the
     * company's documents do, a draft counts no tax for it, and another company sees none of it.
     */
    public function test_the_form_is_given_what_adding_a_customer_or_supplier_from_received_from_needs(): void
    {
        $options = $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()
            ->assertJsonPath('can.create', true)->assertJsonPath('can.add_contact', true)->assertJsonPath('country', 'ET')->assertJsonPath('currencies.0', 'ETB');
        // The terms in use, as the Terms list gives them.
        $listed = collect($this->getJson('/api/v1/payment-terms', $this->h)->assertOk()->json('data'))->pluck('id')->sort()->values()->all();
        $this->assertSame($listed, collect($options->json('payment_terms'))->pluck('id')->sort()->values()->all());
        foreach ($options->json('payment_terms') as $term) {
            $this->assertEqualsCanonicalizing(['id', 'name', 'kind', 'days', 'day_of_month', 'next_month_within', 'is_active'], array_keys($term));
            $this->assertTrue($term['is_active']);
        }

        // One added the way the form adds it is a name the next time, of its kind, and a line takes it.
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Walk-in depositor'], $this->h)->assertCreated()->json('id');
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Refunding supplier'], $this->h)->assertCreated()->json('id');
        $names = collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('names'))->keyBy('id');
        $this->assertSame(['Walk-in depositor', 'customer'], [$names[$customer]['name'], $names[$customer]['kind']]);
        $this->assertSame(['Refunding supplier', 'supplier'], [$names[$supplier]['name'], $names[$supplier]['kind']]);
        $this->deposit(['lines' => [['account_id' => $this->c['equity'], 'amount' => '250', 'contact_id' => $customer, 'description' => 'Paid in at the counter']]])
            ->assertCreated()->assertJsonPath('lines.0.contact_id', $customer)->assertJsonPath('total', '250.00');

        // A viewer opens the options and adds no one: the form offers them neither choice.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->as($viewer)->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonPath('can.create', false)->assertJsonPath('can.add_contact', false);
        $this->postJson('/api/v1/customers', ['name' => 'Not theirs to add'], $this->h)->assertForbidden();

        // Another company is given its own terms and names, and none of these.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $theirs = $this->getJson('/api/v1/bank-deposits/options', ['X-Company-Id' => $b['company']])->assertOk()->assertJsonPath('can.add_contact', true)->assertJsonPath('country', 'ET');
        $this->assertSame([], array_values(array_intersect($listed, array_column($theirs->json('payment_terms'), 'id'))));
        $this->assertSame([], array_values(array_intersect([$customer, $supplier], array_column($theirs->json('names'), 'id'))));
        $this->assertContains($b['contact'], array_column($theirs->json('names'), 'id'));
        $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $b['bank'],
            'lines' => [['account_id' => $b['equity'], 'amount' => '10', 'contact_id' => $customer]]], ['X-Company-Id' => $b['company']])->assertUnprocessable();
    }

    public function test_a_deposit_out_of_scope_of_tax_carries_no_tax_and_stays_off_the_vat_return(): void
    {
        $this->registerForVat();
        $vat = $this->rate('VAT15');
        $payable = $this->system('vat_payable');
        $before = $this->balance($payable);
        // Money the owner put in, less a bank charge: ETB 950.00 into the bank. The tax code sent with the line is not kept.
        $made = $this->deposit(['amounts_are' => 'out_of_scope', 'lines' => [
            ['account_id' => $this->c['equity'], 'amount' => '1000', 'description' => 'Money the owner put in', 'tax_rate_id' => $vat],
            ['account_id' => $this->c['rent'], 'amount' => '-50', 'description' => 'Bank charge'],
        ]])->assertCreated()->assertJsonPath('amounts_are', 'out_of_scope')->assertJsonPath('total', '950.00')->assertJsonPath('subtotal', '950.00')
            ->assertJsonPath('tax_total', '0.00')->assertJsonPath('taxes', [])->assertJsonPath('lines.0.amount', '1000.00')
            ->assertJsonPath('lines.0.tax_rate_id', null)->assertJsonPath('lines.0.tax_code', null)->assertJsonPath('lines.0.tax_amount', '0.00');
        $entry = $made->json('journal_entry.id');
        $this->assertEquals([
            ['account' => $this->c['bank'], 'line' => ['950.00', '0.00', '950.00']],
            ['account' => $this->c['equity'], 'line' => ['0.00', '1000.00', '-1000.00']],
            ['account' => $this->c['rent'], 'line' => ['50.00', '0.00', '50.00']],
        ], $this->entryLines($entry)->all());
        $this->assertSame([[null, false], [null, false], [null, false]], $this->taxMarks($entry));
        $this->assertSame($before, $this->balance($payable));
        $this->assertSame('out_of_scope', $this->owner()->table('bank_deposits')->where('id', $made->json('id'))->value('amounts_are'));
        $this->assertSame(0, $this->owner()->table('bank_deposit_lines')->where('deposit_id', $made->json('id'))->whereNotNull('tax_rate_id')->count());
        // Its history says so, and names no tax code.
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['subject_id' => $made->json('id'), 'action' => 'deposit_made'])->value('after'), true);
        $this->assertSame('Out of scope of tax', $after['amounts_are']);
        $this->assertArrayNotHasKey('tax_code', $after['lines'][0]);
        // The VAT return does not count it, and has nothing of it left unexplained.
        $sheet = $this->vatSheet();
        $this->assertSame([], collect([...$sheet['sales']['documents'], ...$sheet['purchases']['documents']])->where('type', 'deposit')->values()->all());
        $this->assertNotContains($entry, array_column($sheet['other']['entries'], 'id'));

        // An edit says its own: the same money as takings before tax, then out of scope of tax again.
        $body = fn (array $more) => [...['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'],
            'lines' => [['account_id' => $this->c['sales'], 'amount' => '1000', 'description' => 'Takings', 'tax_rate_id' => $vat]]], ...$more];
        $v2 = $this->putJson('/api/v1/bank-deposits/' . $made->json('id'), $body(['amounts_are' => 'exclusive', 'reason' => 'These were takings, with VAT']), $this->h)
            ->assertOk()->assertJsonPath('version', 2)->assertJsonPath('amounts_are', 'exclusive')->assertJsonPath('total', '1150.00')->json('id');
        $this->assertSame($this->plus($before, '-150'), $this->balance($payable));
        $v3 = $this->putJson("/api/v1/bank-deposits/{$v2}", $body(['amounts_are' => 'out_of_scope', 'reason' => 'Not takings after all']), $this->h)
            ->assertOk()->assertJsonPath('version', 3)->assertJsonPath('amounts_are', 'out_of_scope')->assertJsonPath('total', '1000.00')
            ->assertJsonPath('tax_total', '0.00')->assertJsonPath('lines.0.tax_rate_id', null)->json('id');
        $this->assertSame($this->plus($before, '0'), $this->balance($payable));
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $v3, 'action' => 'deposit_edited'])->first();
        $this->assertSame(['Exclusive of tax', 'Out of scope of tax'], [json_decode($audit->before, true)['amounts_are'], json_decode($audit->after, true)['amounts_are']]);

        // A new deposit starts as the company's documents do; an edit opens as its deposit says.
        $plain = $this->deposit(['date' => '2026-11-12', 'lines' => [['account_id' => $this->c['equity'], 'amount' => '500']]])->assertCreated()
            ->assertJsonPath('amounts_are', 'exclusive')->json('id');
        $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonPath('amounts_are', 'exclusive');
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'amounts_are' => 'out_of_scope'], $this->h)->assertOk();
        $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonPath('amounts_are', 'out_of_scope');
        $this->getJson("/api/v1/bank-deposits/options?deposit_id={$plain}", $this->h)->assertOk()->assertJsonPath('amounts_are', 'exclusive');
        $this->getJson("/api/v1/bank-deposits/options?deposit_id={$v3}", $this->h)->assertOk()->assertJsonPath('amounts_are', 'out_of_scope');

        // A saved draft counts no tax for it, and is posted as it says.
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => ['date' => '2026-11-13', 'bank_account_id' => $this->c['bank'],
            'amounts_are' => 'out_of_scope', 'lines' => [['account_id' => $this->c['sales'], 'amount' => '700', 'description' => 'A loan', 'tax_rate_id' => $vat]]]], $this->h)
            ->assertCreated()->assertJsonPath('amount', '700.00')->json('id');
        $this->postJson("/api/v1/transaction-drafts/{$draft}/post", [], $this->h)->assertCreated();
        $posted = $this->owner()->table('bank_deposits')->where(['company_id' => $this->c['company'], 'deposit_date' => '2026-11-13'])->first(['total', 'amounts_are']);
        $this->assertSame(['700.00', 'out_of_scope'], [(string) $posted->total, $posted->amounts_are]);
        $this->assertSame($this->plus($before, '0'), $this->balance($payable));

        // A viewer makes none; another company neither sees nor edits this one, and makes its own.
        $viewer = $this->createUser('Viewer', 'viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->as($viewer)->deposit(['amounts_are' => 'out_of_scope', 'lines' => [['account_id' => $this->c['equity'], 'amount' => '50']]])->assertForbidden();
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson("/api/v1/bank-deposits/{$v3}", $hb)->assertNotFound();
        $this->putJson("/api/v1/bank-deposits/{$v3}", ['date' => '2026-11-10', 'bank_account_id' => $b['bank'], 'amounts_are' => 'out_of_scope', 'reason' => 'Taking it',
            'lines' => [['account_id' => $b['equity'], 'amount' => '1']]], $hb)->assertNotFound();
        $own = $this->postJson('/api/v1/bank-deposits', ['date' => '2026-11-10', 'bank_account_id' => $b['bank'], 'amounts_are' => 'out_of_scope',
            'lines' => [['account_id' => $b['equity'], 'amount' => '100']]], $hb)->assertCreated()->assertJsonPath('amounts_are', 'out_of_scope')->json('id');
        $this->getJson("/api/v1/bank-deposits/{$own}", $hb)->assertOk()->assertJsonPath('total', '100.00');
        $this->assertSame(['out_of_scope', '3', 'posted'], array_values(array_map('strval', (array) $this->owner()->table('bank_deposits')->where('id', $v3)->first(['amounts_are', 'version', 'status']))));
    }

    public function test_a_deposit_line_takes_only_a_vat_or_turnover_tax_rate_in_force_and_never_on_a_tax_account(): void
    {
        $line = fn (array $more) => ['lines' => [['account_id' => $this->c['equity'], 'amount' => '500'], [...['account_id' => $this->c['sales'], 'amount' => '100'], ...$more]]];
        $error = fn (array $more) => (string) ($this->deposit($line($more))->assertUnprocessable()->assertJsonValidationErrors('lines.1.tax_rate_id')
            ->json('errors')['lines.1.tax_rate_id'][0] ?? '');
        $this->assertSame('Choose a tax rate of this company. Withholding is recorded on payments, not on deposits.', $error(['tax_rate_id' => $this->rate('WHT3')]));
        $this->assertSame('LOCAL5 is not VAT or turnover tax: a deposit line takes a VAT or turnover tax rate.', $error(['tax_rate_id' => $this->rate('LOCAL5')]));
        $this->assertStringContainsString('Put the tax code on the amount before tax', $error(['account_id' => $this->system('vat_payable'), 'tax_rate_id' => $this->rate('VAT15')]));
        $ended = (string) Str::uuid();
        $this->owner()->table('tax_rates')->insert(['id' => $ended, 'company_id' => $this->c['company'], 'country_code' => 'ET', 'code' => 'VAT10', 'name' => 'VAT 10%',
            'kind' => 'vat', 'rate' => '0.10', 'effective_from' => '2020-01-01', 'effective_to' => '2026-01-01']);
        $this->assertStringContainsString('VAT10 is not in effect on', $error(['tax_rate_id' => $ended]));
        $this->deposit($line(['tax_rate_id' => 'not-a-rate']))->assertUnprocessable()->assertJsonValidationErrors('lines.1.tax_rate_id');
        $this->deposit([...$line(['tax_rate_id' => $this->rate('VAT15')]), 'amounts_are' => 'gross'])->assertUnprocessable()->assertJsonValidationErrors('amounts_are');
        $this->assertSame(0, $this->owner()->table('bank_deposits')->where('company_id', $this->c['company'])->count(), 'nothing refused was kept');

        // Not registered for VAT: the VAT on a bank charge paid out of the deposit is part of what it cost.
        $made = $this->deposit(['lines' => [['account_id' => $this->c['equity'], 'amount' => '500'],
            ['account_id' => $this->c['rent'], 'amount' => '-100', 'description' => 'Bank charge', 'tax_rate_id' => $this->rate('VAT15')]]])
            ->assertCreated()->assertJsonPath('total', '385.00');
        $this->assertEquals([
            ['account' => $this->c['bank'], 'line' => ['385.00', '0.00', '385.00']],
            ['account' => $this->c['equity'], 'line' => ['0.00', '500.00', '-500.00']],
            ['account' => $this->c['rent'], 'line' => ['100.00', '0.00', '100.00']],
            ['account' => $this->c['rent'], 'line' => ['15.00', '0.00', '15.00']],
        ], $this->entryLines($made->json('journal_entry.id'))->all());
    }

    public function test_a_taxed_deposit_is_edited_and_voided_with_its_tax_and_a_filed_vat_return_keeps_it(): void
    {
        $this->registerForVat();
        $vat = $this->rate('VAT15');
        $payable = $this->system('vat_payable');
        $before = $this->balance($payable);
        $taxed = fn (string $amount, array $more = []) => [...['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'slip_number' => 'DS-7',
            'lines' => [['account_id' => $this->c['sales'], 'amount' => $amount, 'description' => 'Market takings', 'tax_rate_id' => $vat]]], ...$more];
        $made = $this->deposit($taxed('1000'))->assertCreated()->assertJsonPath('total', '1150.00')->json('id');
        $this->assertSame($this->plus($before, '-150'), $this->balance($payable));

        // Edited to amounts including tax: the 1,150.00 typed is the same 1,000.00 and 150.00. Then to 2,000.00 before tax.
        $v2 = $this->putJson("/api/v1/bank-deposits/{$made}", $taxed('1150', ['amounts_are' => 'inclusive', 'reason' => 'The slip shows the takings with VAT']), $this->h)
            ->assertOk()->assertJsonPath('version', 2)->assertJsonPath('amounts_are', 'inclusive')->assertJsonPath('total', '1150.00')
            ->assertJsonPath('lines.0.amount', '1000.00')->assertJsonPath('lines.0.tax_amount', '150.00')->json('id');
        $this->assertSame($this->plus($before, '-150'), $this->balance($payable));
        $v3 = $this->putJson("/api/v1/bank-deposits/{$v2}", $taxed('2000', ['reason' => 'Two days of takings']), $this->h)
            ->assertOk()->assertJsonPath('version', 3)->assertJsonPath('amounts_are', 'exclusive')->assertJsonPath('total', '2300.00')->json('id');
        $this->assertSame($this->plus($before, '-300'), $this->balance($payable));
        $audit = $this->owner()->table('audit_log')->where(['subject_id' => $v3, 'action' => 'deposit_edited'])->first();
        $this->assertSame(['Inclusive of tax', '150.00'], [json_decode($audit->before, true)['amounts_are'], json_decode($audit->before, true)['lines'][0]['tax']]);
        $this->assertSame(['Exclusive of tax', '300.00'], [json_decode($audit->after, true)['amounts_are'], json_decode($audit->after, true)['lines'][0]['tax']]);

        // Another deposit with tax, voided: its tax comes off VAT payable again.
        $other = $this->deposit(['date' => '2026-11-12', 'lines' => [['account_id' => $this->c['sales'], 'amount' => '500', 'tax_rate_id' => $vat]]])->assertCreated()->json('id');
        $this->assertSame($this->plus($before, '-375'), $this->balance($payable));
        $this->postJson("/api/v1/bank-deposits/{$other}/void", ['reason' => 'Entered twice'], $this->h)->assertOk()->assertJsonPath('status', 'voided');
        $this->assertSame($this->plus($before, '-300'), $this->balance($payable));

        // November's VAT return is filed: an edit that changes the tax in it is refused, one that keeps it goes through,
        // and a void (which would take the tax out of it) is refused, as for a journal.
        Carbon::setTestNow(Carbon::parse('2026-12-05 09:00:00', 'UTC'));
        $this->postJson('/api/v1/tax-returns', ['kind' => 'vat', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'filed_on' => '2026-12-04'], $this->h)->assertCreated();
        $message = (string) $this->putJson("/api/v1/bank-deposits/{$v3}", $taxed('2100', ['reason' => 'Another 100']), $this->h)->assertUnprocessable()->json('message');
        $this->assertStringContainsString('this edit changes the tax in it', $message);
        $v4 = $this->putJson("/api/v1/bank-deposits/{$v3}", $taxed('2000', ['slip_number' => 'DS-8', 'reason' => 'The slip number was wrong']), $this->h)
            ->assertOk()->assertJsonPath('version', 4)->assertJsonPath('slip_number', 'DS-8')->assertJsonPath('total', '2300.00')->json('id');
        $this->assertStringContainsString('correct it in a later return',
            (string) $this->postJson("/api/v1/bank-deposits/{$v4}/void", ['reason' => 'Banked twice'], $this->h)->assertUnprocessable()->json('message'));
        $this->assertSame('posted', $this->owner()->table('bank_deposits')->where('id', $v4)->value('status'));
        $this->assertSame($this->plus($before, '-300'), $this->balance($payable));
    }

    public function test_a_dollar_deposit_works_out_its_tax_in_dollars_and_values_it_at_its_rate(): void
    {
        $this->registerForVat();
        $usd = $this->postJson('/api/v1/bank-accounts', ['name' => 'CBE dollars', 'kind' => 'bank', 'currency' => 'USD'], $this->h)->assertCreated()->json('id');
        // USD 100.00 of sales at VAT 15%: USD 15.00 of tax; at 156, ETB 15,600.00 and 2,340.00.
        $made = $this->deposit(['bank_account_id' => $usd, 'fx_rate' => '156',
            'lines' => [['account_id' => $this->c['sales'], 'amount' => '100', 'description' => 'Sample sale', 'tax_rate_id' => $this->rate('VAT15')]]])
            ->assertCreated()->assertJsonPath('currency', 'USD')->assertJsonPath('total', '115.00')->assertJsonPath('total_base', '17940.00')
            ->assertJsonPath('lines.0.tax_amount', '15.00')->assertJsonPath('tax_total', '15.00');
        $this->assertEquals([
            ['account' => $usd, 'line' => ['17940.00', '0.00', '115.00']],
            ['account' => $this->c['sales'], 'line' => ['0.00', '15600.00', '-100.00']],
            ['account' => $this->system('vat_payable'), 'line' => ['0.00', '2340.00', '-15.00']],
        ], $this->entryLines($made->json('journal_entry.id'))->all());
        $row = collect($this->vatSheet()['sales']['documents'])->firstWhere('type', 'deposit');
        $this->assertSame(['DEP-1', '15600.00', '2340.00', 'USD'], [$row['number'], $row['taxable'], $row['tax'], $row['currency']]);
    }

    public function test_a_saved_draft_counts_the_tax_of_its_lines(): void
    {
        $line = ['account_id' => $this->c['sales'], 'amount' => '1000', 'description' => 'Takings', 'tax_rate_id' => $this->rate('VAT15')];
        $payload = ['date' => '2026-11-10', 'bank_account_id' => $this->c['bank'], 'memo' => 'Takings to the bank', 'lines' => [$line]];
        $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => $payload], $this->h)->assertCreated()->assertJsonPath('amount', '1150.00');
        $draft = $this->postJson('/api/v1/transaction-drafts', ['kind' => 'deposit', 'payload' => [...$payload, 'amounts_are' => 'inclusive',
            'lines' => [[...$line, 'amount' => '1150']]]], $this->h)->assertCreated()->assertJsonPath('amount', '1150.00')->json('id');
        $this->postJson("/api/v1/transaction-drafts/{$draft}/post", [], $this->h)->assertCreated();
        $deposit = $this->owner()->table('bank_deposits')->where('company_id', $this->c['company'])->first(['id', 'total', 'amounts_are']);
        $this->assertSame(['1150.00', 'inclusive'], [(string) $deposit->total, $deposit->amounts_are]);
        $this->assertSame(['1000.00', '150.00'], array_values(array_map('strval', (array) $this->owner()->table('bank_deposit_lines')->where('deposit_id', $deposit->id)->first(['amount', 'tax_amount']))));
    }

    /**
     * Step 8: the customer chosen on a deposit's line has an invoice open, and the form records a payment received
     * against it into undeposited funds, as Receive payment does. It then waits on the deposit, and is deposited.
     */
    public function test_a_payment_received_from_a_deposit_line_waits_in_undeposited_funds_and_is_deposited(): void
    {
        // What the form reads once the name is chosen: the fixture's invoice, 1,050.00 with 50.00 paid, owes 1,000.00.
        $owed = collect($this->getJson("/api/v1/customers/{$this->c['contact']}/open-items", $this->h)->assertOk()->json('owed'));
        $this->assertSame(['invoice', '1000.00'], [$owed->firstWhere('id', $this->c['invoice'])['kind'], $owed->firstWhere('id', $this->c['invoice'])['open']]);
        $payments = fn () => $this->owner()->table('payments')->where('company_id', $this->c['company'])->count();
        $before = $payments();

        // ETB 1,200.00 on a line: 1,000.00 to the invoice and 200.00 over, which is asked about first and writes nothing.
        $body = ['contact_id' => $this->c['contact'], 'account_id' => $this->undeposited, 'payment_date' => '2026-11-10', 'method' => 'cheque',
            'reference' => 'CHQ-77', 'currency' => 'ETB', 'amount' => '1200', 'allocations' => [['invoice_id' => $this->c['invoice'], 'amount' => '1000']]];
        $this->postJson('/api/v1/payments-received', $body, $this->h)->assertStatus(409)->assertJsonPath('type', 'NeedsConfirmation')
            ->assertJsonPath('warnings.0.kind', 'unallocated')->assertJsonPath('warnings.0.amount', '200.00');
        $this->assertSame($before, $payments(), 'asked, nothing is written');

        // Kept as a credit, as the dialog's tick sends it: the invoice is paid and the payment waits to be deposited.
        $paid = $this->postJson('/api/v1/payments-received', [...$body, 'acknowledge' => ['unallocated']], $this->h)->assertCreated()->json('id');
        $this->assertSame('0.00', (string) $this->owner()->table('documents')->where('id', $this->c['invoice'])->value('amount_due'));
        $waiting = collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('waiting'))->firstWhere('id', $paid);
        $this->assertSame(['1200.00', '1200.00', $this->c['contact'], 'Abyssinia Coffee customer', 'cheque', 'CHQ-77'],
            [$waiting['amount'], $waiting['booked'], $waiting['contact_id'], $waiting['received_from'], $waiting['method'], $waiting['reference']]);

        // Deposited with the deposit's other money: 1,200.00 and 50.00 reach the bank, and nothing waits any more.
        $bankBefore = $this->balance($this->c['bank']);
        $this->deposit(['payments' => [$paid], 'lines' => [['account_id' => $this->c['equity'], 'amount' => '50', 'description' => 'Owner put in']]])
            ->assertCreated()->assertJsonPath('total', '1250.00')->assertJsonPath('lines.0.kind', 'payment')->assertJsonPath('lines.0.reference', 'CHQ-77');
        $this->assertSame($this->plus($bankBefore, '1250'), $this->balance($this->c['bank']));
        $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonCount(0, 'waiting');
    }

    /**
     * Step 8: the supplier chosen on a deposit's line holds an advance of ours, and the form records their refund of it
     * into undeposited funds (an account of the cash kind, which a refund may take). It waits like a payment received, and
     * is deposited the same way (171 takes any posted money in through undeposited funds).
     */
    public function test_a_suppliers_refund_from_a_deposit_line_waits_in_undeposited_funds_and_is_deposited(): void
    {
        // The fixture's advance of 100.00 had 10.00 back on 8 Nov: the supplier holds 90.00.
        $credits = collect($this->getJson("/api/v1/suppliers/{$this->c['supplier']}/open-items", $this->h)->assertOk()->json('credits'));
        $this->assertSame(['payment_made', '90.00'], [$credits->firstWhere('id', $this->c['payment_made'])['kind'], $credits->firstWhere('id', $this->c['payment_made'])['open']]);
        $undepositedBefore = $this->balance($this->undeposited);

        $refund = $this->postJson('/api/v1/refunds/supplier', ['contact_id' => $this->c['supplier'], 'account_id' => $this->undeposited, 'payment_date' => '2026-11-10',
            'method' => 'cash', 'reference' => 'RF-60', 'currency' => 'ETB', 'amount' => '60', 'payment_id' => $this->c['payment_made']], $this->h)
            ->assertCreated()->json('id');
        $this->getJson("/api/v1/refunds/{$refund}", $this->h)->assertOk()->assertJsonPath('direction', 'in')->assertJsonPath('refunds_payment_id', $this->c['payment_made']);
        $this->getJson("/api/v1/payments-made/{$this->c['payment_made']}", $this->h)->assertJsonPath('unallocated', '30.00');
        $this->assertSame($this->plus($undepositedBefore, '60'), $this->balance($this->undeposited));

        $waiting = collect($this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->json('waiting'))->firstWhere('id', $refund);
        $this->assertSame(['60.00', '60.00', $this->c['supplier'], 'Abyssinia Coffee supplier', 'cash', 'RF-60'],
            [$waiting['amount'], $waiting['booked'], $waiting['contact_id'], $waiting['received_from'], $waiting['method'], $waiting['reference']]);

        $bankBefore = $this->balance($this->c['bank']);
        $this->deposit(['payments' => [$refund]])->assertCreated()->assertJsonPath('total', '60.00')->assertJsonPath('lines.0.kind', 'payment');
        $this->assertSame($this->plus($bankBefore, '60'), $this->balance($this->c['bank']));
        $this->assertSame($undepositedBefore, $this->balance($this->undeposited));
        $this->getJson('/api/v1/bank-deposits/options', $this->h)->assertOk()->assertJsonCount(0, 'waiting');
    }
}
