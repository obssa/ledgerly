<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * What a customer or supplier has open in each currency (open_by_currency on GET customers/{id} and suppliers/{id}):
 * one row per currency, the company's own first, every amount in that currency. Owed and credits are the open items the
 * ageing and the balance read (OpenItems); quotes and orders are the live ones (sent or accepted, a sent quote not past
 * its valid until date). The lists give, beside each other currency's net, how many items are owed in it; and the
 * invoice, bill, quote, sales order and purchase order lists take a currency filter, for the page's See them links.
 * Another company's documents never count, and its customers and suppliers are not found.
 */
final class OpenByCurrencyTest extends TestCase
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

    public function test_a_customer_shows_what_is_open_in_each_currency_with_live_quotes_and_orders(): void
    {
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Hamburg Kaffee Import GmbH'], $this->h)->assertCreated()->json('id');
        $ar = $this->system('accounts_receivable');

        // Owed: 1,000.00 ETB on an invoice and 250.00 ETB by journal; 500.00 and 700.00 USD on two invoices (at 150).
        $this->posted('invoices', $this->document($customer, 'ETB', '1000'));
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-12', 'memo' => 'Sample shipment charged', 'lines' => [
            ['account_id' => $ar, 'debit' => '250', 'contact_id' => $customer, 'description' => 'Sample shipment'],
            ['account_id' => $this->c['sales'], 'credit' => '250'],
        ]], $this->h)->assertCreated();
        $this->posted('invoices', $this->document($customer, 'USD', '500'));
        $this->posted('invoices', $this->document($customer, 'USD', '700'));
        // A credit: 100.00 USD received into the birr bank (15,000.00 ETB), not applied.
        $this->postJson('/api/v1/payments-received', ['acknowledge' => ['unallocated'], 'contact_id' => $customer, 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10',
            'method' => 'bank_transfer', 'reference' => 'TRF-USD-1', 'currency' => 'USD', 'amount' => '100', 'account_amount' => '15000'], $this->h)->assertCreated();

        // Quotes in USD: sent and still valid (300.00), accepted (250.00), sent but valid only until 20 Nov (400.00, past),
        // declined (80.00) and a draft (900.00). Only the first two are live.
        $later = now('Africa/Addis_Ababa')->addYear()->format('Y-m-d');
        $sent = $this->created('quotes', $this->document($customer, 'USD', '300', ['due_date' => $later]));
        $this->postJson("/api/v1/quotes/{$sent}/send", [], $this->h)->assertOk()->assertJsonPath('status', 'sent');
        $this->postJson('/api/v1/quotes/' . $this->created('quotes', $this->document($customer, 'USD', '250')) . '/accept', [], $this->h)->assertOk()->assertJsonPath('status', 'accepted');
        $past = $this->created('quotes', $this->document($customer, 'USD', '400', ['due_date' => '2026-11-20']));
        $this->postJson("/api/v1/quotes/{$past}/send", [], $this->h)->assertOk()->assertJsonPath('status', 'sent');
        $declined = $this->created('quotes', $this->document($customer, 'USD', '80', ['due_date' => $later]));
        $this->postJson("/api/v1/quotes/{$declined}/send", [], $this->h)->assertOk();
        $this->postJson("/api/v1/quotes/{$declined}/decline", [], $this->h)->assertOk()->assertJsonPath('status', 'declined');
        $this->created('quotes', $this->document($customer, 'USD', '900'));
        // Sales orders in USD: one confirmed (600.00), one draft (1,500.00).
        $order = $this->created('sales-orders', $this->document($customer, 'USD', '600'));
        $this->postJson("/api/v1/sales-orders/{$order}/accept", [], $this->h)->assertOk()->assertJsonPath('status', 'accepted');
        $this->created('sales-orders', $this->document($customer, 'USD', '1500'));

        $none = ['count' => 0, 'amount' => '0.00'];
        $this->getJson("/api/v1/customers/{$customer}", $this->h)->assertOk()
            ->assertJsonPath('open_by_currency', [
                ['currency' => 'ETB', 'owed' => ['count' => 2, 'amount' => '1250.00', 'by_journal' => 1], 'credits' => [...$none, 'by_journal' => 0],
                    'net' => '1250.00', 'quotes' => $none, 'orders' => $none],
                ['currency' => 'USD', 'owed' => ['count' => 2, 'amount' => '1200.00', 'by_journal' => 0], 'credits' => ['count' => 1, 'amount' => '100.00', 'by_journal' => 0],
                    'net' => '1100.00', 'quotes' => ['count' => 2, 'amount' => '550.00'], 'orders' => ['count' => 1, 'amount' => '600.00']],
            ])
            // The one balance is all of it in ETB, each item at its own rate: 1,250.00 + 1,200.00 x 150 - 100.00 x 150.
            ->assertJsonPath('open_balance', '166250.00')->assertJsonPath('owes', '181250.00')->assertJsonPath('not_applied', '15000.00')
            ->assertJsonPath('open_foreign', [['currency' => 'USD', 'amount' => '1100.00', 'count' => 2]])
            ->assertJsonPath('can.receive', true);

        // The list: the same net in USD, with how many items are owed in it.
        $listed = collect($this->getJson('/api/v1/customers', $this->h)->assertOk()->json('data'))->firstWhere('id', $customer);
        $this->assertSame([['currency' => 'USD', 'amount' => '1100.00', 'count' => 2]], $listed['open_foreign']);

        // See them: the invoices list for the customer in USD, open only; and the quotes and orders lists in USD.
        $invoices = $this->getJson("/api/v1/invoices?contact_id={$customer}&currency=USD&open=1", $this->h)->assertOk()->json('data');
        $this->assertSame([['USD', '500.00'], ['USD', '700.00']], array_map(fn (array $i) => [$i['currency'], $i['amount_due']], $invoices));
        $this->assertSame(['ETB'], array_column($this->getJson("/api/v1/invoices?contact_id={$customer}&currency=ETB", $this->h)->assertOk()->json('data'), 'currency'));
        $this->assertCount(5, $this->getJson("/api/v1/quotes?contact_id={$customer}&currency=USD", $this->h)->assertOk()->json('data'));
        $this->assertCount(0, $this->getJson("/api/v1/quotes?contact_id={$customer}&currency=ETB", $this->h)->assertOk()->json('data'));
        $this->assertCount(2, $this->getJson("/api/v1/sales-orders?contact_id={$customer}&currency=USD", $this->h)->assertOk()->json('data'));
        // Only a currency code the app knows, as written.
        foreach (['usd', 'XXX', "USD' OR '1'='1"] as $bad) {
            $this->getJson('/api/v1/invoices?currency=' . urlencode($bad), $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');
        }
        $this->getJson('/api/v1/quotes?currency=XXX', $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');

        // A role that cannot record payments or write invoices is not offered the buttons (the API refuses them anyway).
        $this->actingAs($this->member('purchasing'), 'sanctum');
        $this->getJson("/api/v1/customers/{$customer}", $this->h)->assertOk()->assertJsonPath('can.receive', false)->assertJsonPath('can.invoice', false)
            ->assertJsonPath('open_by_currency.1.currency', 'USD');
        // One that writes invoices and records payments (sales) is offered both.
        $this->actingAs($this->member('sales'), 'sanctum');
        $this->getJson("/api/v1/customers/{$customer}", $this->h)->assertOk()->assertJsonPath('can.receive', true)->assertJsonPath('can.invoice', true);
    }

    public function test_a_supplier_shows_what_is_open_in_each_currency_with_issued_purchase_orders(): void
    {
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Hamburg Freight GmbH'], $this->h)->assertCreated()->json('id');

        // Owed: 2,000.00 ETB on a bill; 800.00 and 200.00 USD on two bills (at 150). An advance of 50.00 USD not applied.
        $this->posted('bills', $this->document($supplier, 'ETB', '2000', ['reference' => 'HF-1'], $this->c['rent']));
        $this->posted('bills', $this->document($supplier, 'USD', '800', ['reference' => 'HF-2'], $this->c['rent']));
        $this->posted('bills', $this->document($supplier, 'USD', '200', ['reference' => 'HF-3'], $this->c['rent']));
        $this->postJson('/api/v1/payments-made', ['acknowledge' => ['unallocated'], 'contact_id' => $supplier, 'account_id' => $this->c['bank'], 'payment_date' => '2026-11-10',
            'method' => 'bank_transfer', 'reference' => 'TT-USD-1', 'currency' => 'USD', 'amount' => '50', 'account_amount' => '7500'], $this->h)->assertCreated();
        // Purchase orders: one issued in USD (400.00), one draft in ETB.
        $issued = $this->created('purchase-orders', $this->document($supplier, 'USD', '400', ['reference' => 'HF-PO-1'], $this->c['rent']));
        $this->postJson("/api/v1/purchase-orders/{$issued}/issue", [], $this->h)->assertOk()->assertJsonPath('status', 'accepted');
        $this->created('purchase-orders', $this->document($supplier, 'ETB', '3000', ['reference' => 'HF-PO-2'], $this->c['rent']));

        $none = ['count' => 0, 'amount' => '0.00'];
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()
            ->assertJsonPath('open_by_currency', [
                ['currency' => 'ETB', 'owed' => ['count' => 1, 'amount' => '2000.00', 'by_journal' => 0], 'credits' => [...$none, 'by_journal' => 0],
                    'net' => '2000.00', 'orders' => $none],
                ['currency' => 'USD', 'owed' => ['count' => 2, 'amount' => '1000.00', 'by_journal' => 0], 'credits' => ['count' => 1, 'amount' => '50.00', 'by_journal' => 0],
                    'net' => '950.00', 'orders' => ['count' => 1, 'amount' => '400.00']],
            ])
            // 2,000.00 + 1,000.00 x 150 - 50.00 x 150.
            ->assertJsonPath('open_balance', '144500.00')
            ->assertJsonPath('open_foreign', [['currency' => 'USD', 'amount' => '950.00', 'count' => 2]])
            ->assertJsonPath('can.pay', true);
        $listed = collect($this->getJson('/api/v1/suppliers', $this->h)->assertOk()->json('data'))->firstWhere('id', $supplier);
        $this->assertSame([['currency' => 'USD', 'amount' => '950.00', 'count' => 2]], $listed['open_foreign']);

        $bills = $this->getJson("/api/v1/bills?contact_id={$supplier}&currency=USD&open=1", $this->h)->assertOk()->json('data');
        $this->assertSame(['HF-2', 'HF-3'], collect($bills)->pluck('reference')->sort()->values()->all());
        $this->assertSame(['HF-PO-1'], array_column($this->getJson("/api/v1/purchase-orders?contact_id={$supplier}&currency=USD", $this->h)->assertOk()->json('data'), 'reference'));
        $this->getJson('/api/v1/bills?currency=XXX', $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');
        $this->getJson('/api/v1/purchase-orders?currency=XXX', $this->h)->assertUnprocessable()->assertJsonValidationErrors('currency');

        $this->actingAs($this->member('sales'), 'sanctum');
        $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->assertOk()->assertJsonPath('can.pay', false);
    }

    public function test_another_companys_documents_never_count_and_its_names_are_not_found(): void
    {
        $customer = fn () => $this->getJson("/api/v1/customers/{$this->c['contact']}", $this->h)->assertOk()->json('open_by_currency');
        $supplier = fn () => $this->getJson("/api/v1/suppliers/{$this->c['supplier']}", $this->h)->assertOk()->json('open_by_currency');
        [$customerBefore, $supplierBefore] = [$customer(), $supplier()];

        // Company B: dollar invoices, quotes, bills and purchase orders of its own customer and supplier.
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');   // signed in as B's owner now
        $hb = ['X-Company-Id' => $b['company']];
        $this->posted('invoices', $this->document($b['contact'], 'USD', '900', [], $b['sales']), $hb);
        $quote = $this->created('quotes', $this->document($b['contact'], 'USD', '450', [], $b['sales']), $hb);
        $this->postJson("/api/v1/quotes/{$quote}/accept", [], $hb)->assertOk();
        $this->posted('bills', $this->document($b['supplier'], 'USD', '300', ['reference' => 'B-1'], $b['rent']), $hb);
        $order = $this->created('purchase-orders', $this->document($b['supplier'], 'USD', '120', ['reference' => 'B-PO'], $b['rent']), $hb);
        $this->postJson("/api/v1/purchase-orders/{$order}/issue", [], $hb)->assertOk();
        $this->assertSame('USD', collect($this->getJson("/api/v1/customers/{$b['contact']}", $hb)->assertOk()->json('open_by_currency'))->last()['currency']);
        $this->getJson("/api/v1/customers/{$this->c['contact']}", $hb)->assertNotFound();
        $this->getJson("/api/v1/suppliers/{$this->c['supplier']}", $hb)->assertNotFound();

        // Company A: its figures are as they were, with no dollars, and B's customer and supplier are not found.
        $this->actingAs(User::query()->findOrFail($this->c['user']), 'sanctum');
        $this->assertSame($customerBefore, $customer());
        $this->assertSame($supplierBefore, $supplier());
        $this->assertNotContains('USD', array_column($customer(), 'currency'));
        $this->assertNotContains('USD', array_column($supplier(), 'currency'));
        $this->getJson("/api/v1/customers/{$b['contact']}", $this->h)->assertNotFound();
        $this->getJson("/api/v1/suppliers/{$b['supplier']}", $this->h)->assertNotFound();
        foreach (["invoices?contact_id={$b['contact']}&currency=USD", "quotes?contact_id={$b['contact']}&currency=USD",
            "bills?contact_id={$b['supplier']}&currency=USD", "purchase-orders?contact_id={$b['supplier']}&currency=USD"] as $list) {
            $this->assertSame([], $this->getJson("/api/v1/{$list}", $this->h)->assertOk()->json('data'), $list);
        }
    }

    /** @return array<string, mixed> a document of one line, issued 4 Nov 2026; another currency at 150 */
    private function document(string $contact, string $currency, string $price, array $over = [], ?string $account = null): array
    {
        return ['contact_id' => $contact, 'issue_date' => '2026-11-04', 'currency' => $currency, ...($currency === 'ETB' ? [] : ['fx_rate' => '150']),
            'lines' => [['description' => 'Roasted beans', 'quantity' => '1', 'unit_price' => $price, 'account_id' => $account ?? $this->c['sales']]], ...$over];
    }

    private function created(string $path, array $body, ?array $headers = null): string
    {
        return $this->postJson("/api/v1/{$path}", $body, $headers ?? $this->h)->assertCreated()->json('id');
    }

    /** An invoice or bill, approved (posted). */
    private function posted(string $path, array $body, ?array $headers = null): string
    {
        $id = $this->created($path, $body, $headers);
        $this->postJson("/api/v1/{$path}/{$id}/approve", [], $headers ?? $this->h)->assertOk();

        return $id;
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    private function member(string $role): User
    {
        $user = $this->createUser(ucfirst($role), "{$role}@example.test");
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $this->c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

        return $user;
    }
}
