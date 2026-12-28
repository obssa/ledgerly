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
 * Bank deposits (131): payments waiting in undeposited funds and other money, banked together on one slip; edited as a
 * new version with the old one kept, voided with its payments waiting again; another company sees none of it.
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
}
