<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Tenancy\Models\Membership;
use App\Models\User;
use App\Notifications\InvoiceReminder;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Who to chase first (the assistant, step 10), on 10 January 2027. Selam owes 20,000.00, 101 days late, and has only a
 * phone: a final-stage WhatsApp message. Tigist owes 8,000.00 on two invoices, the oldest 21 days late: a friendly
 * statement. Abebe owes 1,000.00, 41 days late though he usually pays five days late: a firm reminder. Hana holds a
 * credit note not applied: apply it first. Kebede was reminded today: wait a week. The list ranks them by amount times
 * days late (half as much again past their habit, half when just contacted), reads only, gives the words and links
 * only to a role that sends reminders, feeds What needs attention, and another company sees none of it.
 */
final class AssistCollectionTest extends TestCase
{
    use RefreshLedgerDatabase;

    private const ROUTE = '/api/v1/assist/collections';

    private string $company;

    /** @var array<string, string> */
    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2027-01-10 09:00:00', 'UTC'));
        $user = $this->createUser('Abyssinia Coffee', 'owner@example.test');
        $this->actingAs($user, 'sanctum');
        $this->company = (string) $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => 'Abyssinia Coffee',
            'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_overdue_customers_are_ranked_with_the_next_step_and_its_words(): void
    {
        Notification::fake();
        $selam = $this->customer('Selam Cafe', null, '+251 911 234567');
        $this->invoice($selam, '2026-09-01', '20000', '2026-10-01');
        $tigist = $this->customer('Tigist Traders', 'tigist@example.test');
        $this->invoice($tigist, '2026-11-20', '5000', '2026-12-20');
        $this->invoice($tigist, '2026-12-01', '3000', '2026-12-31');
        $abebe = $this->customer('Abebe Coffee', 'abebe@example.test');
        foreach ([['2026-07-01', '2026-07-31', '2026-08-05'], ['2026-08-01', '2026-08-31', '2026-09-05'], ['2026-09-01', '2026-09-30', '2026-10-04']] as [$issued, $due, $paid]) {
            $this->pay($abebe, $this->invoice($abebe, $issued, '1000', $due), $paid);
        }
        $late = $this->invoice($abebe, '2026-11-01', '1000', '2026-11-30');
        $hana = $this->customer('Hana Bakery', 'hana@example.test');
        $paidOne = $this->invoice($hana, '2026-10-01', '400', '2026-10-31');
        $this->pay($hana, $paidOne, '2026-10-20');
        $credit = (string) $this->postJson("/api/v1/invoices/{$paidOne}/credit-notes", ['issue_date' => '2026-10-25', 'notes' => 'Two loaves returned',
            'lines' => [['description' => 'Bread returned', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $this->system('sales')]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $this->invoice($hana, '2026-12-01', '600', '2026-12-26');
        $kebede = $this->customer('Kebede Shop', 'kebede@example.test');
        $kebedeInvoice = $this->invoice($kebede, '2026-12-05', '500', '2027-01-05');
        $this->postJson("/api/v1/invoices/{$kebedeInvoice}/remind", [], $this->h)->assertOk();
        $before = $this->written();

        $r = $this->getJson(self::ROUTE, $this->h)->assertOk()->json();
        $this->assertSame($before, $this->written(), 'reading the list writes nothing');
        $this->assertSame(['ETB', 5, '30100.00', true], [$r['currency'], $r['customers'], $r['total'], $r['can']['remind']]);
        // 20000×101, 8000×21, 1000×41×1.5, 600×15, 500×5×0.5.
        $this->assertSame(['Selam Cafe', 'Tigist Traders', 'Abebe Coffee', 'Hana Bakery', 'Kebede Shop'], array_column($r['data'], 'name'));
        $by = collect($r['data'])->keyBy('name');

        $s = $by['Selam Cafe'];
        $this->assertSame(['20000.00', 1, 101, 'final', 'whatsapp', false], [$s['overdue'], $s['invoices'], $s['days_late'], $s['stage'], $s['next'], $s['has_email']]);
        $this->assertStringStartsWith('https://wa.me/251911234567?text=', $s['whatsapp_url']);
        $text = rawurldecode(substr($s['whatsapp_url'], strpos($s['whatsapp_url'], '=') + 1));
        $this->assertStringStartsWith('Dear Selam Cafe, this is Abyssinia Coffee. ETB 20,000.00 is overdue on invoice ', $text);
        $this->assertStringContainsString('Please pay within seven days', $text);

        $t = $by['Tigist Traders'];
        $this->assertSame(['8000.00', 2, 21, 'friendly', 'statement', null], [$t['overdue'], $t['invoices'], $t['days_late'], $t['stage'], $t['next'], $t['whatsapp_url']]);
        $this->assertStringStartsWith('Payment reminder: invoice ', $t['email']['subject']);

        $a = $by['Abebe Coffee'];
        $number = (string) $this->owner()->table('documents')->where('id', $late)->value('number');
        $this->assertSame([41, 5, true, 'firm', 'remind', $late], [$a['days_late'], $a['usual_days_late'], $a['later_than_usual'], $a['stage'], $a['next'], $a['oldest']['id']]);
        $this->assertSame("Overdue: invoice {$number} from Abyssinia Coffee", $a['email']['subject']);
        $this->assertStringContainsString('is now 41 days overdue', $a['email']['lines'][0]);

        $this->assertSame(['apply', '100.00'], [$by['Hana Bakery']['next'], $by['Hana Bakery']['credit']]);
        $k = $by['Kebede Shop'];
        $this->assertSame(['wait', '2027-01-10', '2027-01-17'], [$k['next'], $k['last_reminder'], $k['wait_until']]);

        // What needs attention names the first, and opens the list.
        $chase = collect($this->getJson('/api/v1/assist/insights', $this->h)->assertOk()->json('data'))->firstWhere('key', 'chase');
        $this->assertSame(['Who to chase first: Selam Cafe', '/reports/ar-ageing?view=chase'], [$chase['title'] ?? null, $chase['href'] ?? null]);
        $this->assertStringContainsString('5 customers have overdue invoices, ETB 30100.00 in all', $chase['reason']);

        // The reminder goes in its stage's words through the existing route, and the audit says which.
        $this->postJson("/api/v1/invoices/{$late}/remind", ['stage' => 'severe'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('stage');
        $this->postJson("/api/v1/invoices/{$late}/remind", ['stage' => 'firm'], $this->h)->assertOk();
        Notification::assertSentOnDemand(InvoiceReminder::class, function (InvoiceReminder $n) use ($number) {
            $mail = $n->toMail(new AnonymousNotifiable());

            return $n->stage === 'firm' && $mail->subject === "Overdue: invoice {$number} from Abyssinia Coffee"
                && str_contains(implode(' ', $mail->introLines), 'Please arrange payment this week');
        });
        $after = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $this->company, 'subject_id' => $late, 'action' => 'invoice_reminder_sent'])->value('after'), true);
        $this->assertSame('firm', $after['stage']);
        $this->assertSame('wait', collect($this->getJson(self::ROUTE, $this->h)->assertOk()->json('data'))->firstWhere('name', 'Abebe Coffee')['next']);
        // A reminder sent without a stage reads as it always did.
        $this->postJson("/api/v1/invoices/{$kebedeInvoice}/remind", [], $this->h);   // within 24 hours: refused, wording untouched
        Notification::assertSentOnDemand(InvoiceReminder::class, fn (InvoiceReminder $n) => $n->stage === 'friendly'
            && str_starts_with($n->toMail(new AnonymousNotifiable())->subject, 'Payment reminder: invoice '));
    }

    public function test_a_role_that_does_not_send_reminders_sees_the_list_without_words_or_links(): void
    {
        $selam = $this->customer('Selam Cafe', 'selam@example.test', '+251 911 234567');
        $this->invoice($selam, '2026-09-01', '20000', '2026-10-01');
        $m = new Membership();
        $m->role = 'viewer';
        $this->assertTrue($m->can('invoices.view') && ! $m->can('invoices.create'));
        $this->actingAs($this->member('viewer'), 'sanctum');
        $r = $this->getJson(self::ROUTE, $this->h)->assertOk()->json();
        $this->assertSame([false, 'Selam Cafe', null, null], [$r['can']['remind'], $r['data'][0]['name'], $r['data'][0]['email'], $r['data'][0]['whatsapp_url']]);
    }

    public function test_it_follows_the_switch_and_another_company_sees_none_of_it(): void
    {
        $selam = $this->customer('Selam Cafe', 'selam@example.test');
        $invoice = $this->invoice($selam, '2026-09-01', '20000', '2026-10-01');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->getJson(self::ROUTE, $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        Notification::fake();
        $this->postJson("/api/v1/invoices/{$invoice}/remind", ['stage' => 'firm'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('stage');
        $this->postJson("/api/v1/invoices/{$invoice}/remind", [], $this->h)->assertOk();   // the reminder itself does not need the assistant
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => true]], $this->h)->assertOk();

        $other = $this->createUser('Blue Nile Traders', 'b@example.test');
        $this->actingAs($other, 'sanctum');
        $b = (string) $this->postJson('/api/v1/companies', ['tin' => '0098765432', 'phone' => '+251 11 000 0001', 'legal_name' => 'Blue Nile Traders',
            'country_code' => 'ET', 'fiscal_year_start_month' => 7])->assertCreated()->json('id');
        $this->getJson(self::ROUTE, $this->h)->assertForbidden();
        $theirs = $this->getJson(self::ROUTE, ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertOk()->json();
        $this->assertSame([0, '0.00', []], [$theirs['customers'], $theirs['total'], $theirs['data']]);
        $this->postJson("/api/v1/invoices/{$invoice}/remind", ['stage' => 'firm'], ['X-Company-Id' => $b, 'Accept' => 'application/json'])->assertNotFound();
    }

    private function customer(string $name, ?string $email = null, ?string $phone = null): string
    {
        return (string) $this->postJson('/api/v1/customers', ['name' => $name, ...($email ? ['email' => $email] : []), ...($phone ? ['phone' => $phone] : [])], $this->h)
            ->assertCreated()->json('id');
    }

    /** A posted invoice of one line on sales, with no tax. */
    private function invoice(string $customer, string $date, string $amount, string $due): string
    {
        $id = (string) $this->postJson('/api/v1/invoices', ['contact_id' => $customer, 'issue_date' => $date, 'due_date' => $due, 'currency' => 'ETB',
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => $amount, 'account_id' => $this->system('sales')]]], $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function pay(string $customer, string $invoice, string $date): void
    {
        $due = (string) $this->owner()->table('documents')->where('id', $invoice)->value('amount_due');
        $this->postJson('/api/v1/payments-received', ['contact_id' => $customer, 'account_id' => $this->system('bank'), 'payment_date' => $date, 'method' => 'cash',
            'currency' => 'ETB', 'amount' => $due, 'allocations' => [['invoice_id' => $invoice, 'amount' => $due]]], $this->h)->assertCreated();
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => $key])->value('id');
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['documents', 'journal_entries', 'audit_log', 'assist_events', 'invoice_reminders'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->company, 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
