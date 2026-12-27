<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * The assistant's look over a tax period before filing (step 8): VAT claimed from suppliers with no tax number, sales
 * at 0% or exempt, documents of the period not posted, payments above the withholding threshold with nothing withheld.
 * Shown with the worksheet, only while the assistant is offered; it reads only, and says which findings rest on a rule
 * the tax adviser is to confirm.
 */
final class TaxPreCheckTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    private const SHEET = '/api/v1/tax/worksheet?kind=vat&from=2026-11-01&to=2026-11-30';

    private string $company;

    /** @var array<string, string> */
    private array $h;

    private ?User $first = null;

    protected function setUp(): void
    {
        parent::setUp();
        [, $this->company] = $this->company('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->company, 'Accept' => 'application/json'];
        $version = $this->getJson('/api/v1/company', $this->h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'vat_registered' => true, 'vat_number' => '0012345678'], $this->h)->assertOk();
    }

    public function test_the_period_is_looked_over_before_filing(): void
    {
        $this->assertSame([], $this->getJson(self::SHEET, $this->h)->assertOk()->json('pre_check.findings'));

        $noTin = $this->supplier('Merkato Traders');
        $withTin = $this->supplier('Addis Packaging PLC', '0001234567');
        $claimed = $this->bill($noTin, $this->rate('VAT15'));
        $this->bill($withTin, $this->rate('VAT15'));
        $customer = (string) $this->postJson('/api/v1/customers', ['name' => 'Export Buyer'], $this->h)->assertCreated()->json('id');
        $sale = ['contact_id' => $customer, 'issue_date' => '2026-11-12', 'currency' => 'ETB',
            'lines' => [['description' => 'Green coffee, exported', 'quantity' => '1', 'unit_price' => '2000', 'account_id' => $this->system('sales'), 'tax_rate_id' => $this->rate('VAT0')]]];
        $invoice = (string) $this->postJson('/api/v1/invoices', $sale, $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $this->h)->assertOk();
        $this->postJson('/api/v1/invoices', [...$sale, 'issue_date' => '2026-11-20'], $this->h)->assertCreated();   // left a draft
        $paid = (string) $this->postJson('/api/v1/payments-made', ['acknowledge' => ['unallocated'], 'contact_id' => $withTin, 'account_id' => $this->system('bank'), 'payment_date' => '2026-11-25',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '15000'], $this->h)->assertCreated()->json('id');
        $this->postJson('/api/v1/payments-made', ['acknowledge' => ['unallocated'], 'contact_id' => $withTin, 'account_id' => $this->system('bank'), 'payment_date' => '2026-11-26',
            'method' => 'bank_transfer', 'currency' => 'ETB', 'amount' => '900'], $this->h)->assertCreated();   // below the threshold
        $before = $this->written();

        $sheet = $this->getJson(self::SHEET, $this->h)->assertOk()->json();
        $found = collect($sheet['pre_check']['findings'])->keyBy('key');
        $this->assertSame(['vat_without_tin', 'zero_or_exempt', 'drafts', 'withholding'], $found->keys()->all());
        $this->assertSame('150.00 ETB of VAT is claimed on 1 bill or expense from suppliers with no tax number recorded.', $found['vat_without_tin']['message']);
        $this->assertSame([['label' => (string) $this->owner()->table('documents')->where('id', $claimed)->value('number') . ' Merkato Traders', 'note' => '150.00 ETB VAT', 'link' => "/bills/{$claimed}"]],
            $found['vat_without_tin']['items']);
        $this->assertSame(['1 sale is at a 0% or exempt VAT rate.', true], [$found['zero_or_exempt']['message'], $found['zero_or_exempt']['adviser']]);
        $this->assertSame('1 document, 2000.00 ETB', $found['zero_or_exempt']['items'][0]['note']);
        $this->assertSame(['1 document is dated in the period and not posted.', '1 invoice'], [$found['drafts']['message'], $found['drafts']['items'][0]['label']]);
        $this->assertSame(['1 payment to suppliers above 10000.00 ETB had nothing withheld.', "/payments-made/{$paid}", true],
            [$found['withholding']['message'], $found['withholding']['items'][0]['link'], $found['withholding']['adviser']]);
        $this->assertSame('From the country pack: your tax adviser is to confirm this rule.', $sheet['pre_check']['adviser']);
        $this->assertSame($before, $this->written());

        // Another kind of return has its own: no VAT findings on the withholding worksheet.
        $wht = collect($this->getJson('/api/v1/tax/worksheet?kind=withholding&from=2026-11-01&to=2026-11-30', $this->h)->assertOk()->json('pre_check.findings'))->pluck('key')->all();
        $this->assertSame(['drafts', 'withholding'], $wht);

        // Once the supplier's TIN is on file the claim is in order.
        $this->putJson("/api/v1/suppliers/{$noTin}", ['tax_id' => '0098765432'], $this->h)->assertOk();
        $this->assertNotContains('vat_without_tin', collect($this->getJson(self::SHEET, $this->h)->json('pre_check.findings'))->pluck('key')->all());
    }

    public function test_only_while_the_assistant_is_offered_and_never_another_companys(): void
    {
        $this->bill($this->supplier('Merkato Traders'), $this->rate('VAT15'));
        $this->assertNotNull($this->getJson(self::SHEET, $this->h)->json('pre_check'));
        $version = $this->getJson('/api/v1/company', $this->h)->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'assistant' => ['enabled' => false]], $this->h)->assertOk();
        $sheet = $this->getJson(self::SHEET, $this->h)->assertOk();
        $this->assertNull($sheet->json('pre_check'));
        $this->assertNotNull($sheet->json('can'));   // the worksheet itself is unchanged

        [, $b] = $this->company('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b, 'Accept' => 'application/json'];
        $this->assertSame([], collect($this->getJson(self::SHEET, $hb)->assertOk()->json('pre_check.findings'))->where('key', 'vat_without_tin')->values()->all());
    }

    // ---- fixtures ----

    private function supplier(string $name, ?string $tin = null): string
    {
        return (string) $this->postJson('/api/v1/suppliers', ['name' => $name, ...($tin ? ['tax_id' => $tin] : [])], $this->h)->assertCreated()->json('id');
    }

    /** A posted bill of one line of 1,000.00 on 6100, at the rate given. */
    private function bill(string $supplier, string $rate): string
    {
        $id = (string) $this->postJson('/api/v1/bills', ['contact_id' => $supplier, 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'reference' => 'R-' . Str::random(8),
            'lines' => [['description' => 'Fuel', 'quantity' => '1', 'unit_price' => '1000', 'account_id' => $this->account('6100'), 'tax_rate_id' => $rate]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function rate(string $code): string
    {
        return (string) $this->owner()->table('tax_rates')->where(['company_id' => $this->company, 'code' => $code])->value('id');
    }

    private function account(string $code): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'code' => $code])->value('id');
    }

    private function system(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->company, 'system_key' => $key])->value('id');
    }

    /** @return array<string, int> */
    private function written(): array
    {
        return collect(['documents', 'journal_entries', 'journal_lines', 'audit_log', 'assist_events'])
            ->mapWithKeys(fn (string $t) => [$t => $this->owner()->table($t)->count()])->all();
    }

    /** @return array{0: User, 1: string} the owner and their new company's id */
    private function company(string $email, string $name): array
    {
        $user = $this->createUser($name, $email);
        $this->actingAs($user, 'sanctum');
        $this->first ??= $user;
        $company = $this->postJson('/api/v1/companies', ['tin' => '0012345678', 'phone' => '+251 11 000 0000', 'legal_name' => $name, 'country_code' => 'ET', 'fiscal_year_start_month' => 7])
            ->assertCreated()->json('id');

        return [$user, (string) $company];
    }
}
