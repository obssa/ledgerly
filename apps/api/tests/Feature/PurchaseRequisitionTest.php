<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 3: purchase requisitions (084, 132), a purchase document. A salesperson writes a numbered draft asking for 4
 * boxes of paper cups at about 350.00 plus VAT and 10 packs of napkins, from the usual supplier, by a date; changes it
 * (prices with VAT included now); submits it. Nobody else sees the draft or changes it; once submitted it stays as
 * asked. The approver approves it, never their own; the purchasing officer turns it into a draft purchase order to its
 * supplier, each line with its account, VAT and class, in its tax mode, due when it is needed. A requisition asked for
 * before 132 (lines without an account) is ordered with the account chosen. Another company finds none of it.
 */
final class PurchaseRequisitionTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_the_list_is_searched_by_number_what_it_is_for_supplier_or_who_asked(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $owner = $this->lastUser;
        $h = ['X-Company-Id' => $c['company']];
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'code' => '6800'])->value('id');
        $member = function (string $name) use ($c) {
            $user = $this->createUser($name, strtolower(str_replace(' ', '.', $name)) . '@example.test');
            $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $user->getKey(), 'role' => 'sales']);

            return $user;
        };
        $ask = fn (string $number, string $reason, ?string $supplier, array $headers): string => $this->postJson('/api/v1/purchase-requisitions', ['number' => $number,
            'reason' => $reason, 'contact_id' => $supplier, 'currency' => 'ETB', 'submit' => true,
            'lines' => [['description' => 'Paper cups', 'quantity' => '4', 'unit_price' => '350', 'account_id' => $expense]]], $headers)->assertCreated()->json('id');
        $cups = $ask('REQ-CUPS-1', 'Cups for the counter', $c['supplier'], $h);
        [$selam, $dawit] = [$member('Selam Tesfaye'), $member('Dawit Bekele')];
        $this->actingAs($selam, 'sanctum');
        $ink = $ask('REQ-INK-2', 'Printer ink: 50% more', null, $h);

        // The owner sees every submitted requisition, and finds them by any of the four, capitals or not, part of it.
        $this->actingAs($owner, 'sanctum');
        $found = fn (string $search): array => array_column($this->getJson('/api/v1/purchase-requisitions?' . http_build_query(['search' => $search]), $h)->assertOk()->json('data'), 'id');
        $this->assertSame([$cups], $found('req-cups'));
        $this->assertSame([$ink], $found('printer INK'));
        $this->assertSame([$cups], $found('coffee supplier'));
        $this->assertSame([$ink], $found('selam'));
        $this->assertEqualsCanonicalizing([$cups, $ink], $found('REQ-'));
        // What is typed is only text: "50%" is itself, an underscore is itself; nothing found is said plainly.
        $this->assertSame([$ink], $found('50%'));
        $this->assertSame([], $found('5_%'));
        $this->assertSame([], $found('REQ_'));
        $this->getJson('/api/v1/purchase-requisitions?search=' . str_repeat('x', 61), $h)->assertUnprocessable()->assertJsonValidationErrors('search');
        // Nothing typed: the list as it was, the fixture's withdrawn requisition with them.
        $this->assertEqualsCanonicalizing([$cups, $ink, $c['requisition']], array_column($this->getJson('/api/v1/purchase-requisitions', $h)->assertOk()->json('data'), 'id'));

        // Someone who may only ask searches their own: Selam finds hers, Dawit finds nothing.
        $this->actingAs($selam, 'sanctum');
        $this->assertSame([$ink], $found('REQ-'));
        $this->actingAs($dawit, 'sanctum');
        $this->assertSame([], $found('REQ-'));
        // A viewer may not list them at all, searched or not.
        $viewer = $this->createUser('Vera Viewer', 'vera.viewer@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $viewer->getKey(), 'role' => 'viewer']);
        $this->actingAs($viewer, 'sanctum');
        $this->getJson('/api/v1/purchase-requisitions?search=REQ-', $h)->assertForbidden();

        // Another company's owner finds none of them, in their own company or asking in this one.
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->assertSame([], array_column($this->getJson('/api/v1/purchase-requisitions?search=REQ-', ['X-Company-Id' => $b['company']])->assertOk()->json('data'), 'id'));
        $this->getJson('/api/v1/purchase-requisitions?search=REQ-', $h)->assertForbidden();
    }

    public function test_a_requisition_is_drafted_submitted_approved_and_ordered_as_asked(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        // Classes are kept per line.
        $retail = $this->postJson('/api/v1/dimensions', ['kind' => 'class', 'code' => 'RETAIL', 'name' => 'Retail'], $h)->assertCreated()->json('id');
        $version = $this->getJson('/api/v1/company', $h)->assertOk()->json('version');
        $this->putJson('/api/v1/company', ['version' => $version, 'form_content' => ['track_classes' => 'line']], $h)->assertOk();
        $member = function (string $role, string $name) use ($c) {
            $user = $this->createUser($name, strtolower(str_replace(' ', '.', $name)) . '@example.test');
            $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $user->getKey(), 'role' => $role]);

            return $user;
        };
        [$sales, $other, $approver, $buyer, $viewer] = [$member('sales', 'Selam Tesfaye'), $member('sales', 'Dawit Bekele'), $member('approver', 'Abebe Approver'),
            $member('purchasing', 'Pawlos Buyer'), $member('viewer', 'Vera Viewer')];
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'code' => '6800'])->value('id');
        $vat = (string) $this->owner()->table('tax_rates')->where(['company_id' => $c['company'], 'code' => 'VAT15'])->value('id');
        $neededBy = now()->addDays(20)->format('Y-m-d');
        $ask = ['reason' => 'For the cafe counter', 'contact_id' => $c['supplier'], 'currency' => 'ETB', 'needed_by' => $neededBy, 'tax_mode' => 'exclusive',
            'lines' => [
                ['description' => 'Paper cups, box of 1,000', 'quantity' => '4', 'unit_price' => '350', 'account_id' => $expense, 'tax_rate_id' => $vat, 'class_id' => $retail],
                ['description' => 'Napkins', 'quantity' => '10', 'unit_price' => '25', 'account_id' => $expense, 'item_id' => $c['item']],
            ]];

        $this->actingAs($viewer, 'sanctum');
        $this->postJson('/api/v1/purchase-requisitions', $ask, $h)->assertForbidden();
        $this->getJson('/api/v1/purchase-requisitions/options', $h)->assertForbidden();

        // The form offers the company's own suppliers and purchase accounts to someone who may only ask.
        $this->actingAs($sales, 'sanctum');
        $options = $this->getJson('/api/v1/purchase-requisitions/options', $h)->assertOk()->json();
        $this->assertContains($c['supplier'], array_column($options['suppliers'], 'id'));
        $this->assertNotContains($b['supplier'], array_column($options['suppliers'], 'id'));
        $this->assertContains($expense, array_column($options['accounts'], 'id'));
        $this->assertContains($vat, array_column($options['tax_rates'], 'id'));
        $this->assertSame('ETB', $options['base_currency']);
        $this->assertStringStartsWith('PR-', $options['numbering']['next_number']);

        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'reason' => ''], $h)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'lines' => [[...$ask['lines'][1], 'item_id' => $b['item']]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.item_id');   // another company's item
        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'lines' => [[...$ask['lines'][1], 'account_id' => null]]], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.account_id');
        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'contact_id' => $b['supplier']], $h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');

        // A numbered draft, its amounts worked out as a bill's: 4 x 350 + 10 x 25 = 1,650.00, VAT 15% on the cups 210.00.
        $draft = $this->postJson('/api/v1/purchase-requisitions', $ask, $h)->assertCreated()
            ->assertJsonPath('status', 'draft')->assertJsonPath('requested_by_name', 'Selam Tesfaye')->assertJsonPath('supplier_name', 'Abyssinia Coffee supplier')
            ->assertJsonPath('subtotal', '1650.00')->assertJsonPath('tax_total', '210.00')->assertJsonPath('total', '1860.00')
            ->assertJsonPath('lines.0.account_id', $expense)->assertJsonPath('lines.0.tax_rate_id', $vat)->assertJsonPath('lines.0.class_id', $retail)
            ->assertJsonPath('lines.1.item_id', $c['item'])
            ->assertJsonPath('can.edit', true)->assertJsonPath('can.submit', true)->assertJsonPath('can.withdraw', true)->assertJsonPath('can.decide', false)->json();
        $r = $draft['id'];
        $this->assertMatchesRegularExpression('/^PR-/', $draft['number']);

        // A number of one's own, once whatever its letter case.
        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'number' => 'REQ-OWN-1'], $h)->assertCreated()->assertJsonPath('number', 'REQ-OWN-1');
        $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'number' => 'req-own-1'], $h)->assertUnprocessable()->assertJsonValidationErrors('number');

        // Nobody else sees or changes the draft: not another salesperson, not the approver.
        $this->actingAs($other, 'sanctum');
        $this->getJson("/api/v1/purchase-requisitions/{$r}", $h)->assertNotFound();
        $this->putJson("/api/v1/purchase-requisitions/{$r}", $ask, $h)->assertNotFound();
        $this->actingAs($approver, 'sanctum');
        $this->getJson("/api/v1/purchase-requisitions/{$r}", $h)->assertNotFound();
        $this->postJson("/api/v1/purchase-requisitions/{$r}/approve", [], $h)->assertNotFound();
        $this->assertNotContains($r, array_column($this->getJson('/api/v1/purchase-requisitions', $h)->assertOk()->json('data'), 'id'));

        // Its requester changes it: the cups at 345 with VAT included, so 4 x 345 = 1,380.00 of which VAT 180.00.
        $this->actingAs($sales, 'sanctum');
        $ask = [...$ask, 'tax_mode' => 'inclusive', 'lines' => [[...$ask['lines'][0], 'unit_price' => '345'], $ask['lines'][1]]];
        $this->putJson("/api/v1/purchase-requisitions/{$r}", $ask, $h)->assertOk()->assertJsonPath('number', $draft['number'])
            ->assertJsonPath('tax_mode', 'inclusive')->assertJsonPath('subtotal', '1450.00')->assertJsonPath('tax_total', '180.00')->assertJsonPath('total', '1630.00')
            ->assertJsonCount(2, 'lines');

        // Submitted, it stays as it was asked for.
        $this->postJson("/api/v1/purchase-requisitions/{$r}/submit", [], $h)->assertOk()->assertJsonPath('status', 'requested')
            ->assertJsonPath('can.edit', false)->assertJsonPath('can.withdraw', true);
        $this->putJson("/api/v1/purchase-requisitions/{$r}", $ask, $h)->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->postJson("/api/v1/purchase-requisitions/{$r}/submit", [], $h)->assertUnprocessable();
        $this->postJson("/api/v1/purchase-requisitions/{$r}/approve", [], $h)->assertForbidden();   // a salesperson does not approve
        $this->getJson('/api/v1/purchase-requisitions', $h)->assertOk()->assertJsonPath('can.see_all', false)->assertJsonFragment(['id' => $r, 'lines' => 2, 'total' => '1630.00']);

        // The approver sees it now, and approves it.
        $this->actingAs($approver, 'sanctum');
        $this->getJson("/api/v1/purchase-requisitions/{$r}", $h)->assertOk()->assertJsonPath('can.decide', true)->assertJsonPath('can.order', false);
        $this->postJson("/api/v1/purchase-requisitions/{$r}/order", [], $h)->assertForbidden();
        $this->postJson("/api/v1/purchase-requisitions/{$r}/approve", ['note' => 'Fine'], $h)->assertOk()->assertJsonPath('status', 'approved')
            ->assertJsonPath('decided_by_name', 'Abebe Approver');
        $this->postJson("/api/v1/purchase-requisitions/{$r}/reject", ['note' => 'Changed my mind'], $h)->assertUnprocessable();   // decided already

        // The buyer orders it: to its supplier, each line as asked, the napkins at the price the buyer gives.
        $this->actingAs($buyer, 'sanctum');
        $this->getJson("/api/v1/purchase-requisitions/{$r}", $h)->assertOk()->assertJsonPath('can.order', true)->assertJsonPath('options.needs_account', false);
        // Its account list says what each account sits under, for the list to show it there.
        $ordering = $this->getJson("/api/v1/purchase-requisitions/{$r}", $h)->json('options');
        $this->assertArrayHasKey('parent_id', collect($ordering['accounts'])->firstWhere('id', $expense) ?? []);
        $this->assertIsArray($ordering['accounts_above']);
        $this->postJson("/api/v1/purchase-requisitions/{$r}/order", ['contact_id' => $c['contact']], $h)
            ->assertUnprocessable()->assertJsonValidationErrors('contact_id');   // a customer, not a supplier
        $done = $this->postJson("/api/v1/purchase-requisitions/{$r}/order", ['prices' => [null, '30']], $h)
            ->assertOk()->assertJsonPath('status', 'ordered')->json();
        $po = $this->owner()->table('documents')->where('id', $done['purchase_order_id'])->first();
        $this->assertSame(['purchase_order', 'draft', $c['supplier'], true, $neededBy, '1500.00', '180.00'],
            [$po->type, $po->status, $po->contact_id, (bool) $po->prices_include_tax, substr((string) $po->due_date, 0, 10), (string) $po->subtotal, (string) $po->tax_total]);
        $poLines = $this->owner()->table('document_lines')->where('document_id', $po->id)->orderBy('line_no')->get();
        $this->assertSame([$expense, $vat, $retail], [$poLines[0]->account_id, $poLines[0]->tax_rate_id, $poLines[0]->class_id]);
        $this->assertSame([$c['item'], '30.00'], [$poLines[1]->item_id, (string) $poLines[1]->unit_price]);
        $this->postJson("/api/v1/purchase-requisitions/{$r}/order", [], $h)->assertUnprocessable();

        // Saved and submitted at once; a draft withdrawn by its requester; a rejection says why.
        $this->actingAs($sales, 'sanctum');
        $second = $this->postJson('/api/v1/purchase-requisitions', [...$ask, 'submit' => true], $h)->assertCreated()->assertJsonPath('status', 'requested')->json('id');
        $third = $this->postJson('/api/v1/purchase-requisitions', $ask, $h)->assertCreated()->json('id');
        $this->postJson("/api/v1/purchase-requisitions/{$third}/withdraw", [], $h)->assertOk()->assertJsonPath('status', 'withdrawn');
        $this->actingAs($approver, 'sanctum');
        $this->postJson("/api/v1/purchase-requisitions/{$second}/reject", [], $h)->assertUnprocessable()->assertJsonValidationErrors('note');
        $this->postJson("/api/v1/purchase-requisitions/{$second}/reject", ['note' => 'We have cups in the store'], $h)->assertOk()->assertJsonPath('status', 'rejected');

        $actions = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $r])->pluck('action')->all();
        foreach (['requisition_drafted', 'requisition_edited', 'requisition_requested', 'requisition_approved', 'requisition_ordered'] as $action) {
            $this->assertContains($action, $actions);
        }

        // Another company finds none of it.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $hb = ['X-Company-Id' => $b['company']];
        $this->getJson("/api/v1/purchase-requisitions/{$r}", $hb)->assertNotFound();
        $this->putJson("/api/v1/purchase-requisitions/{$third}", $ask, $hb)->assertNotFound();
        $this->postJson("/api/v1/purchase-requisitions/{$third}/submit", [], $hb)->assertNotFound();
        $this->getJson('/api/v1/purchase-requisitions', $hb)->assertOk()->assertJsonMissing(['id' => $r]);
    }

    public function test_a_requisition_asked_for_before_132_is_ordered_with_the_account_chosen(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $h = ['X-Company-Id' => $c['company']];
        $sales = $this->createUser('Selam Tesfaye', 'selam@example.test');
        $this->owner()->table('memberships')->insert(['id' => (string) Str::uuid(), 'company_id' => $c['company'], 'user_id' => $sales->getKey(), 'role' => 'sales']);
        $expense = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'code' => '6800'])->value('id');
        // Written as before 132: a request with its lines in the row, no number, no currency.
        $old = (string) Str::uuid7();
        $this->owner()->table('purchase_requisitions')->insert(['id' => $old, 'company_id' => $c['company'], 'requested_by' => $sales->getKey(), 'reason' => 'Old request',
            'status' => 'requested', 'lines' => json_encode([['description' => 'Cups', 'quantity' => '4', 'estimated_price' => '350'], ['description' => 'Napkins', 'quantity' => '10']])]);
        $this->assertMatchesRegularExpression('/^PR-[0-9]{4,}$/', (string) $this->owner()->table('purchase_requisitions')->where('id', $old)->value('number'));

        // The owner approves it (someone else asked) and orders it.
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');
        $this->getJson("/api/v1/purchase-requisitions/{$old}", $h)->assertOk()->assertJsonPath('currency', 'ETB')->assertJsonCount(2, 'lines')
            ->assertJsonPath('lines.0.unit_price', '350')->assertJsonPath('lines.0.account_id', null);
        $this->postJson("/api/v1/purchase-requisitions/{$old}/approve", [], $h)->assertOk()->assertJsonPath('options.needs_account', true);
        $this->postJson("/api/v1/purchase-requisitions/{$old}/order", ['contact_id' => $c['supplier']], $h)->assertUnprocessable()->assertJsonValidationErrors('account_id');
        $this->postJson("/api/v1/purchase-requisitions/{$old}/order", ['account_id' => $expense], $h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $po = $this->postJson("/api/v1/purchase-requisitions/{$old}/order", ['contact_id' => $c['supplier'], 'account_id' => $expense, 'prices' => [null, '25']], $h)
            ->assertOk()->assertJsonPath('status', 'ordered')->json('purchase_order_id');
        $this->assertSame('1650.00', (string) $this->owner()->table('documents')->where('id', $po)->value('subtotal'));   // 4 x 350 + 10 x 25
    }
}
