<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * QuickBooks' class tracking wherever it belongs (114): a stock product sold with a class takes its cost of goods sold
 * to that class (gross profit by class is right); a statement line categorised by hand or by a bank rule carries the
 * class chosen; a recurring invoice keeps the class of the invoice it repeats. Another company's class, or a location
 * given as a class, is refused.
 */
final class ClassTrackingTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_class_goes_with_the_cost_of_goods_sold_bank_lines_and_recurring_invoices(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $otherClass = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'BLUE', 'name' => 'Blue retail'], ['X-Company-Id' => $b['company']])->assertCreated()->json('id');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $retail = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RETAIL', 'name' => 'Retail'], $h)->assertCreated()->json('id');
        $version = $this->getJson('/api/v1/company', $h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'form_content' => ['track_classes' => 'transaction']], $h)->assertOk();
        $lineOf = fn (string $entry, string $account) => $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $account])->first();
        $system = fn (string $key) => (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => $key])->value('id');

        // A stock product sold to the Retail class: its income and its cost of goods sold both go to Retail.
        $invoice = $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'class_id' => $retail, 'lines' => [['description' => 'Roasted coffee', 'quantity' => '2', 'unit_price' => '900', 'account_id' => $c['sales'], 'item_id' => $c['stock_item']]]], $h)
            ->assertCreated()->assertJsonPath('class_id', $retail)->json('id');
        $entry = $this->postJson("/api/v1/invoices/{$invoice}/approve", [], $h)->assertOk()->json('journal_entry_id');
        $this->assertSame($retail, $lineOf($entry, $c['sales'])->class_id);
        $this->assertSame($retail, $lineOf($entry, $system('cogs'))->class_id);
        $this->assertSame($retail, $lineOf($entry, $system('inventory'))->class_id);

        // Another company's class, or a location, is not this company's class.
        $this->postJson('/api/v1/invoices', ['contact_id' => $c['contact'], 'issue_date' => '2026-11-06', 'currency' => 'ETB', 'class_id' => $otherClass,
            'lines' => [['description' => 'Coffee', 'quantity' => '1', 'unit_price' => '100', 'account_id' => $c['sales']]]], $h)->assertUnprocessable()->assertJsonValidationErrors('class_id');

        // A statement line categorised by hand to Retail: the expense line carries the class, the bank line none.
        $lines = collect($this->getJson("/api/v1/bank-accounts/{$c['bank']}/statement-lines", $h)->assertOk()->json('data'))->keyBy('description');
        $fuel = $lines['Fuel station R-7781']['id'];
        $vehicle = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'code' => '6400'])->value('id');
        $this->postJson("/api/v1/statement-lines/{$fuel}/categorise", ['account_id' => $vehicle, 'class_id' => $c['dimension']], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('class_id');   // a location, not a class
        $this->postJson("/api/v1/statement-lines/{$fuel}/categorise", ['account_id' => $vehicle, 'class_id' => $otherClass], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('class_id');
        $this->postJson("/api/v1/statement-lines/{$fuel}/categorise", ['account_id' => $vehicle, 'class_id' => $retail], $h)->assertOk();
        $bankLine = $this->owner()->table('bank_transactions')->where(['company_id' => $c['company'], 'description' => 'Fuel station R-7781'])->value('journal_line_id');
        $fuelEntry = $this->owner()->table('journal_lines')->where('id', $bankLine)->value('journal_entry_id');
        $this->assertSame($retail, $lineOf($fuelEntry, $vehicle)->class_id);
        $this->assertNull($lineOf($fuelEntry, $c['bank'])->class_id);

        // A bank rule with a class categorises its lines to that class.
        $charges = $system('bank_charges');
        $rule = ['name' => 'SMS charges', 'contains' => 'sms alert', 'direction' => 'out', 'target_account_id' => $charges];
        $this->postJson('/api/v1/bank-rules', [...$rule, 'class_id' => $otherClass], $h)->assertUnprocessable()->assertJsonValidationErrors('class_id');
        $this->postJson('/api/v1/bank-rules', [...$rule, 'class_id' => $retail], $h)->assertCreated()->assertJsonPath('class_id', $retail);
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/apply-rules", [], $h)->assertOk()->assertJsonPath('categorised', 1);
        $sms = $this->owner()->table('bank_transactions')->where(['company_id' => $c['company'], 'description' => 'SMS alert charge'])->value('journal_line_id');
        $smsEntry = $this->owner()->table('journal_lines')->where('id', $sms)->value('journal_entry_id');
        $this->assertSame($retail, $lineOf($smsEntry, $charges)->class_id);

        // A recurring invoice keeps the class of the invoice it repeats, and so does each invoice it makes.
        $template = $this->postJson("/api/v1/invoices/{$invoice}/repeat", ['frequency' => 'monthly', 'next_on' => now()->addDays(2)->format('Y-m-d')], $h)
            ->assertCreated()->json('id');
        $this->assertSame($retail, $this->owner()->table('recurring_invoices')->where('id', $template)->value('class_id'));

        // Another company never sees this company's classes on its rules.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->assertSame([], array_values(array_filter(array_column($this->getJson('/api/v1/bank-rules', ['X-Company-Id' => $b['company']])->assertOk()->json('data'), 'class_id'))));
    }
}
