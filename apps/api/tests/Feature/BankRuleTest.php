<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * Module 5: bank rules (076). A rule for the bank's SMS alert charge (out, up to 10.00) is suggested on the line it fits
 * and categorises it, with others like it, when the rules are applied: each through the same entry as categorising by
 * hand (Dr Bank charges, Cr Bank). A rule never goes to an account kept by its own documents, its range is the right way
 * round, and an archived or deleted rule fits nothing. Every change is audited; another company never sees a rule.
 */
final class BankRuleTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    public function test_rules_suggest_and_categorise_the_lines_they_fit(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // statement lines: fuel 115.00, SMS alert charge 2.50
        $h = ['X-Company-Id' => $c['company']];
        $system = fn (string $key) => (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => $key])->value('id');
        $charges = $system('bank_charges');
        $lines = fn () => collect($this->getJson("/api/v1/bank-accounts/{$c['bank']}/statement-lines", $h)->assertOk()->json('data'))->keyBy('description');
        $rule = ['name' => 'SMS charges', 'contains' => 'sms alert', 'direction' => 'out', 'amount_max' => '10', 'target_account_id' => $charges, 'bank_account_id' => $c['bank']];

        // Never to an account kept by its own documents, nor to the account it is for; a sound range; words to look for.
        $this->postJson('/api/v1/bank-rules', [...$rule, 'target_account_id' => $system('accounts_receivable')], $h)->assertUnprocessable()->assertJsonValidationErrors('target_account_id');
        $this->postJson('/api/v1/bank-rules', [...$rule, 'target_account_id' => $c['bank']], $h)->assertUnprocessable()->assertJsonValidationErrors('target_account_id');
        $this->postJson('/api/v1/bank-rules', [...$rule, 'amount_min' => '20'], $h)->assertUnprocessable()->assertJsonValidationErrors('amount_max');
        $this->postJson('/api/v1/bank-rules', [...$rule, 'contains' => '   '], $h)->assertUnprocessable();
        $id = $this->postJson('/api/v1/bank-rules', $rule, $h)->assertCreated()->assertJsonPath('direction', 'out')->json('id');

        // Suggested on the line it fits, not on the fuel.
        $this->assertSame($id, $lines()['SMS alert charge']['rule']['rule_id']);
        $this->assertNull($lines()['Fuel station R-7781']['rule']);

        // Applied: the SMS charge is categorised to bank charges; the fuel stays to review.
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/apply-rules", [], $h)->assertOk()->assertJsonPath('categorised', 1)->assertJsonPath('skipped', []);
        $sms = $this->owner()->table('bank_transactions')->where(['company_id' => $c['company'], 'description' => 'SMS alert charge'])->first(['status', 'journal_line_id']);
        $this->assertSame('categorised', $sms->status);
        $entry = $this->owner()->table('journal_lines')->where('id', $sms->journal_line_id)->value('journal_entry_id');
        $this->assertSame('2.50', (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $charges])->value('debit'));
        $audit = json_decode((string) $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'action' => 'statement_line_categorised'])->latest('id')->value('after'), true);
        $this->assertSame('SMS charges', $audit['rule']);

        // A new statement: another SMS charge fits; one above the range does not.
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/statements", ['csv' => "Date,Description,Amount\n12/11/2026,SMS ALERT CHARGE NOV,-3.00\n12/11/2026,SMS alert bundle,-25.00\n"], $h)->assertCreated();
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/apply-rules", [], $h)->assertOk()->assertJsonPath('categorised', 1);
        $this->assertSame('imported', $lines()['SMS alert bundle']['status']);

        // Archived, it fits nothing; deleted, it is gone, and both are audited.
        $this->putJson("/api/v1/bank-rules/{$id}", ['is_active' => false], $h)->assertOk()->assertJsonPath('is_active', false);
        $this->assertNull($lines()['SMS alert bundle']['rule']);
        $this->putJson("/api/v1/bank-rules/{$id}", ['amount_min' => '50'], $h)->assertUnprocessable()->assertJsonValidationErrors('amount_max');

        // Another company sees none of it.
        $hb = ['X-Company-Id' => $b['company']];
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->assertNotContains($id, array_column($this->getJson('/api/v1/bank-rules', $hb)->assertOk()->json('data'), 'id'));
        $this->putJson("/api/v1/bank-rules/{$id}", ['is_active' => true], $hb)->assertNotFound();
        $this->deleteJson("/api/v1/bank-rules/{$id}", [], $hb)->assertNotFound();
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/apply-rules", [], $hb)->assertNotFound();
        $this->postJson('/api/v1/bank-rules', [...$rule, 'bank_account_id' => null], $hb)->assertUnprocessable()->assertJsonValidationErrors('target_account_id');
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');

        $this->deleteJson("/api/v1/bank-rules/{$id}", [], $h)->assertOk();
        $actions = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id])->pluck('action')->all();
        foreach (['bank_rule_created', 'bank_rule_updated', 'bank_rule_deleted'] as $a) {
            $this->assertContains($a, $actions);
        }
    }

    /**
     * A saved rule is edited: every field, the contact too. The contact goes on the entry of each line the rule
     * categorises. A contact or account of another company is refused, a change never makes a rule categorise to the
     * account it is for, and the change is audited field by field.
     */
    public function test_a_saved_rule_is_edited_with_its_contact(): void
    {
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync']);
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');   // statement lines: fuel 115.00, SMS alert charge 2.50
        $h = ['X-Company-Id' => $c['company']];
        $charges = (string) $this->owner()->table('accounts')->where(['company_id' => $c['company'], 'system_key' => 'bank_charges'])->value('id');
        $id = $this->postJson('/api/v1/bank-rules', ['name' => 'Fuel', 'contains' => 'fuel', 'target_account_id' => $c['rent']], $h)->assertCreated()->json('id');

        // Everything changes in one save, the contact with it.
        $this->putJson("/api/v1/bank-rules/{$id}", ['name' => 'SMS charges', 'contains' => 'sms alert', 'direction' => 'out', 'bank_account_id' => $c['bank'],
            'amount_min' => '1', 'amount_max' => '10', 'target_account_id' => $charges, 'contact_id' => $c['supplier'], 'memo' => 'Bank SMS fee', 'priority' => 5], $h)
            ->assertOk()->assertJsonPath('name', 'SMS charges')->assertJsonPath('contains', 'sms alert')->assertJsonPath('direction', 'out')
            ->assertJsonPath('bank_account_id', $c['bank'])->assertJsonPath('target_account_id', $charges)->assertJsonPath('contact_id', $c['supplier'])
            ->assertJsonPath('memo', 'Bank SMS fee')->assertJsonPath('priority', 5);
        $listed = collect($this->getJson('/api/v1/bank-rules', $h)->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertSame('Abyssinia Coffee supplier', $listed['contact_name']);
        $audit = $this->owner()->table('audit_log')->where(['company_id' => $c['company'], 'subject_id' => $id, 'action' => 'bank_rule_updated'])->latest('id')->first(['before', 'after']);
        $this->assertNull(json_decode((string) $audit->before, true)['contact_id']);
        $this->assertSame($c['supplier'], json_decode((string) $audit->after, true)['contact_id']);

        // Applied: the SMS charge is categorised with the rule's contact on its entry.
        $this->postJson("/api/v1/bank-accounts/{$c['bank']}/apply-rules", [], $h)->assertOk()->assertJsonPath('categorised', 1);
        $line = $this->owner()->table('bank_transactions')->where(['company_id' => $c['company'], 'description' => 'SMS alert charge'])->value('journal_line_id');
        $entry = $this->owner()->table('journal_lines')->where('id', $line)->value('journal_entry_id');
        $this->assertSame($c['supplier'], (string) $this->owner()->table('journal_lines')->where(['journal_entry_id' => $entry, 'account_id' => $charges])->value('contact_id'));

        // Another company's contact or account is not this company's; the rule never goes to the account it is for.
        $this->putJson("/api/v1/bank-rules/{$id}", ['contact_id' => $b['contact']], $h)->assertUnprocessable()->assertJsonValidationErrors('contact_id');
        $this->putJson("/api/v1/bank-rules/{$id}", ['target_account_id' => $b['rent']], $h)->assertUnprocessable()->assertJsonValidationErrors('target_account_id');
        $this->putJson("/api/v1/bank-rules/{$id}", ['bank_account_id' => $charges], $h)->assertUnprocessable()->assertJsonValidationErrors('bank_account_id');
        $this->putJson("/api/v1/bank-rules/{$id}", ['target_account_id' => $c['bank']], $h)->assertUnprocessable()->assertJsonValidationErrors('target_account_id');
        // Nor when only the account it is for changes: a rule for any account that goes to the bank, then made the bank's.
        $toBank = $this->postJson('/api/v1/bank-rules', ['name' => 'Sweep', 'contains' => 'sweep', 'target_account_id' => $c['bank']], $h)->assertCreated()->json('id');
        $this->putJson("/api/v1/bank-rules/{$toBank}", ['bank_account_id' => $c['bank']], $h)->assertUnprocessable()->assertJsonValidationErrors('bank_account_id');

        // The contact and memo are cleared; what is not sent stays.
        $this->putJson("/api/v1/bank-rules/{$id}", ['contact_id' => null, 'memo' => null], $h)->assertOk()
            ->assertJsonPath('contact_id', null)->assertJsonPath('memo', null)->assertJsonPath('name', 'SMS charges')->assertJsonPath('priority', 5);

        // Another company cannot change it, nor see it.
        $this->actingAs(User::query()->findOrFail($b['user']), 'sanctum');
        $this->putJson("/api/v1/bank-rules/{$id}", ['name' => 'Taken over'], ['X-Company-Id' => $b['company']])->assertNotFound();
        $this->actingAs(User::query()->findOrFail($c['user']), 'sanctum');
        $this->assertSame('SMS charges', collect($this->getJson('/api/v1/bank-rules', $h)->assertOk()->json('data'))->firstWhere('id', $id)['name']);
    }
}
