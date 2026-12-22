<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * "What will this do to my books?" (the assistant, step 11). For a draft invoice selling two bags of stock, the
 * fixture's draft bill, a draft expense and a draft cash sale, the preview is balanced, writes nothing (no stock move,
 * entry, number or audit row), and equals, account by account, what approving or posting the draft then posts. The cost
 * of goods sold is the stock's average cost (50.00 a bag), marked as an estimate. A posted document is not previewed;
 * the permission is the one that approves or posts; the switch and another company's ids are respected.
 */
final class AssistPreviewTest extends TestCase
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
        Carbon::setTestNow(Carbon::parse('2026-12-02 09:00:00', 'UTC'));
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company'], 'Accept' => 'application/json'];
        // 120: a sale carries VAT only for a VAT-registered company.
        $this->owner()->table('companies')->where('id', $this->c['company'])->update(['vat_registered' => true, 'vat_number' => '0012345678']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_the_preview_is_what_each_kind_of_draft_then_posts_and_nothing_is_kept(): void
    {
        $c = $this->c;
        $vat = (string) $this->owner()->table('tax_rates')->where(['company_id' => $c['company'], 'code' => 'VAT15'])->value('id');
        $sold = fn (string $qty) => [['description' => 'Roasted coffee', 'quantity' => $qty, 'unit_price' => '1150', 'account_id' => $c['sales'],
            'item_id' => $c['stock_item'], 'tax_rate_id' => $vat]];

        $invoice = (string) $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-20', 'currency' => 'ETB',
            'warehouse_id' => $c['store'], 'lines' => $sold('2')], $this->h)->assertCreated()->json('id');
        $p = $this->previewThenPost("invoices/{$invoice}", fn () => $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $this->h)->assertOk(), $invoice);
        $cogs = collect($p['lines'])->firstWhere('account.system_key', 'cogs');
        $this->assertSame(['100.00', true, true], [$cogs['debit'], $cogs['estimate'], $p['estimate']]);
        $this->assertFalse(collect($p['lines'])->firstWhere('account.system_key', 'accounts_receivable')['estimate']);

        $bill = $c['bill'];
        $p = $this->previewThenPost("bills/{$bill}", fn () => $this->postJson("/api/v1/bills/{$bill}/approve", [], $this->h)->assertOk(), $bill);
        $this->assertFalse($p['estimate']);
        $this->assertSame('400.00', collect($p['lines'])->firstWhere('account.system_key', 'accounts_payable')['credit']);

        $expense = (string) $this->postJson('/api/v1/expenses', ['contact_id' => $c['supplier'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-20', 'currency' => 'ETB', 'intent' => 'draft',
            'lines' => [['description' => 'Office rent', 'quantity' => '1', 'unit_price' => '300', 'account_id' => $c['rent']]]], $this->h)->assertCreated()->json('id');
        $p = $this->previewThenPost("expenses/{$expense}", fn () => $this->postJson("/api/v1/expenses/{$expense}/post", [], $this->h)->assertOk(), $expense);
        $this->assertSame('300.00', collect($p['lines'])->firstWhere('account.id', $c['bank'])['credit']);

        $sale = (string) $this->postJson('/api/v1/sales-receipts', ['contact_id' => $c['contact'], 'paid_from_account_id' => $c['bank'], 'payment_method' => 'cash',
            'issue_date' => '2026-11-21', 'currency' => 'ETB', 'warehouse_id' => $c['store'], 'intent' => 'draft', 'lines' => $sold('1')], $this->h)->assertCreated()->json('id');
        $p = $this->previewThenPost("sales-receipts/{$sale}", fn () => $this->postJson("/api/v1/sales-receipts/{$sale}/post", [], $this->h)->assertOk(), $sale);
        $this->assertSame('50.00', collect($p['lines'])->firstWhere('account.system_key', 'cogs')['debit']);

        // A draft with no lines yet (the fixture's cash sale): nothing to post, said so.
        $this->getJson("/api/v1/sales-receipts/{$c['sales_receipt']}/posting-preview", $this->h)->assertOk()
            ->assertJsonPath('data.ready', false)->assertJsonPath('data.problem', 'There is nothing on it to post yet: add a line with an amount.');
        // Posted now: nothing more to preview.
        $this->getJson("/api/v1/invoices/{$invoice}/posting-preview", $this->h)->assertUnprocessable()->assertJsonValidationErrors('status');
        // The route of the kind: a bill is not found as an invoice.
        $this->getJson("/api/v1/invoices/{$c['bill']}/posting-preview", $this->h)->assertNotFound();
    }

    public function test_it_asks_for_the_permission_that_posts_and_follows_the_switch_and_the_company(): void
    {
        $draft = $this->c['draft'];
        $this->actingAs($this->member('sales'), 'sanctum');   // creates invoices, does not approve them
        $this->getJson("/api/v1/invoices/{$draft}/posting-preview", $this->h)->assertForbidden();
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->getJson("/api/v1/invoices/{$draft}/posting-preview", $this->h)->assertOk()->assertJsonPath('data.ready', true);

        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $this->getJson("/api/v1/invoices/{$draft}/posting-preview", $this->h)->assertForbidden()->assertJsonPath('type', 'AssistantOff');
        $this->putJson('/api/v1/company', ['version' => $this->getJson('/api/v1/company', $this->h)->json('version'), 'assistant' => ['enabled' => true]], $this->h)->assertOk();

        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company'], 'Accept' => 'application/json'];
        $this->getJson("/api/v1/invoices/{$draft}/posting-preview", $hb)->assertNotFound();
        $this->getJson("/api/v1/bills/{$this->c['bill']}/posting-preview", $hb)->assertNotFound();
        $this->getJson("/api/v1/invoices/{$b['draft']}/posting-preview", $hb)->assertOk()->assertJsonPath('data.ready', true);
    }

    /**
     * The preview, checked to write nothing, then the posting, checked to post the same: each account's net debit.
     *
     * @return array<string, mixed>
     */
    private function previewThenPost(string $route, callable $post, string $doc): array
    {
        $before = $this->written();
        $number = $this->owner()->table('documents')->where('id', $doc)->value('number');
        $p = $this->getJson("/api/v1/{$route}/posting-preview", $this->h)->assertOk()->json('data');
        $this->assertSame($before, $this->written(), "{$route}: the preview keeps nothing");
        $this->assertSame($number, $this->owner()->table('documents')->where('id', $doc)->value('number'));
        $this->assertTrue($p['ready'], (string) $p['problem']);
        $this->assertSame($p['debit'], $p['credit'], "{$route}: balanced");

        $post();
        $entry = (string) $this->owner()->table('documents')->where('id', $doc)->value('journal_entry_id');
        $posted = [];
        foreach ($this->owner()->table('journal_lines')->where('journal_entry_id', $entry)->get(['account_id', 'debit', 'credit']) as $l) {
            $posted[(string) $l->account_id] = bcadd($posted[(string) $l->account_id] ?? '0', bcsub((string) $l->debit, (string) $l->credit, 2), 2);
        }
        $previewed = [];
        foreach ($p['lines'] as $l) {
            $previewed[$l['account']['id']] = bcadd($previewed[$l['account']['id']] ?? '0', bcsub($l['debit'], $l['credit'], 2), 2);
        }
        ksort($posted);
        ksort($previewed);
        $this->assertSame(array_filter($posted, fn ($v) => bccomp($v, '0', 2) !== 0), array_filter($previewed, fn ($v) => bccomp($v, '0', 2) !== 0), "{$route}: the preview is what posted");

        return $p;
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['journal_entries', 'journal_lines', 'stock_moves', 'audit_log', 'outbox_events', 'documents', 'credit_applications'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
