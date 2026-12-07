<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * A sub-account follows its main account (135): it takes the main account's kind with no choice, is never added under an
 * account the code reads on its own (receivables, VAT, undeposited funds ...), never makes a fifth level; a main
 * account's new kind carries down with an audit row each, unless a sub-account's entries were made as another kind; a
 * rename keeps a kind the list does not offer; an old chart is put in line once, and what cannot be is listed under
 * Needs attention; another company's accounts are never a main account here.
 */
final class SubAccountKindTest extends TestCase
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

    private function newAccount(array $body): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/accounts', [...['type' => 'asset', 'name' => 'Account ' . ($body['code'] ?? '')], ...$body], $this->h);
    }

    private function systemAccount(string $key): string
    {
        return (string) $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => $key])->value('id');
    }

    private function kindOf(string $id): ?string
    {
        return $this->owner()->table('accounts')->where('id', $id)->value('subtype');
    }

    /** Entries on the account: a journal against the bank. */
    private function entries(string $account, string $amount = '250'): void
    {
        $this->postJson('/api/v1/journal-entries', ['date' => '2026-11-20', 'memo' => 'Entries', 'lines' => [
            ['account_id' => $account, 'debit' => $amount], ['account_id' => $this->c['bank'], 'credit' => $amount]]], $this->h)->assertCreated();
    }

    public function test_a_sub_account_added_under_a_main_account_takes_its_kind(): void
    {
        $equipment = $this->newAccount(['code' => 'K150', 'name' => 'Equipment', 'kind' => 'fixed_asset'])->assertCreated()->json('id');
        $computers = $this->newAccount(['code' => 'K151', 'name' => 'Computers', 'parent_id' => $equipment])->assertCreated()->assertJsonPath('kind', 'fixed_asset')->json('id');
        $this->assertSame('fixed_asset', $this->owner()->table('audit_log')->where(['subject_id' => $computers, 'action' => 'created'])->value('after->kind'));
        $this->newAccount(['code' => 'K152', 'kind' => 'fixed_asset', 'parent_id' => $equipment])->assertCreated();   // the same kind, said: fine
        $this->newAccount(['code' => 'K153', 'kind' => 'prepayment', 'parent_id' => $equipment])->assertUnprocessable()
            ->assertJsonPath('errors.kind.0', 'K150 Equipment is a fixed asset account: an account under it is one too.');

        // Under a General main account the kind is chosen, never a bank kind.
        $other = $this->newAccount(['code' => 'K160', 'name' => 'Other assets'])->assertCreated()->json('id');
        $this->newAccount(['code' => 'K161', 'kind' => 'prepayment', 'parent_id' => $other])->assertCreated()->assertJsonPath('kind', 'prepayment');
        $this->newAccount(['code' => 'K162', 'kind' => 'bank', 'parent_id' => $other])->assertUnprocessable()->assertJsonValidationErrors('kind');

        // The chart says what each kind does, and which main accounts take no sub-account.
        $chart = $this->getJson('/api/v1/chart', $this->h)->assertOk();
        $this->assertNotEmpty($chart->json('kind_notes.fixed_asset'));
        $refused = collect($chart->json('no_sub_accounts'))->pluck('reason', 'id');
        $this->assertStringContainsString('ageing report', (string) $refused[$this->systemAccount('accounts_receivable')]);
        $this->assertTrue($refused->has($this->systemAccount('undeposited_funds')));
        $this->assertFalse($refused->has($equipment));
        $this->assertSame([], $chart->json('needs_attention'));
    }

    public function test_moving_an_account_gives_it_the_main_accounts_kind_unless_its_entries_were_made_as_another(): void
    {
        $equipment = $this->newAccount(['code' => 'K150', 'name' => 'Equipment', 'kind' => 'fixed_asset'])->assertCreated()->json('id');
        $spare = $this->newAccount(['code' => 'K170', 'name' => 'Spare parts'])->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$spare}", ['parent_id' => $equipment], $this->h)->assertOk()->assertJsonPath('kind', 'fixed_asset');
        $moved = $this->owner()->table('audit_log')->where(['subject_id' => $spare, 'action' => 'updated'])->first();
        $this->assertSame(['kind' => null, 'parent_id' => null], array_intersect_key(json_decode((string) $moved->before, true), ['kind' => 1, 'parent_id' => 1]));
        $this->assertSame('fixed_asset', json_decode((string) $moved->after, true)['kind']);

        // With entries and no kind it follows (as 134 does for banks); with entries made as a prepayment it does not.
        $general = $this->newAccount(['code' => 'K171', 'name' => 'Tools'])->assertCreated()->json('id');
        $this->entries($general);
        $this->putJson("/api/v1/accounts/{$general}", ['parent_id' => $equipment], $this->h)->assertOk()->assertJsonPath('kind', 'fixed_asset');
        $prepaid = $this->newAccount(['code' => 'K172', 'name' => 'Rent in advance', 'kind' => 'prepayment'])->assertCreated()->json('id');
        $this->entries($prepaid);
        $this->putJson("/api/v1/accounts/{$prepaid}", ['parent_id' => $equipment], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertSame(['prepayment', null], [$this->kindOf($prepaid), $this->owner()->table('accounts')->where('id', $prepaid)->value('parent_id')]);

        // A sub-account has no kind of its own to choose.
        $this->putJson("/api/v1/accounts/{$spare}", ['kind' => 'prepayment'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->putJson("/api/v1/accounts/{$spare}", ['name' => 'Spare machine parts', 'kind' => 'fixed_asset'], $this->h)->assertOk();
    }

    public function test_a_main_accounts_new_kind_carries_down_unless_a_sub_account_has_entries_of_another_kind(): void
    {
        $owner = $this->lastUser;
        $vehicles = $this->newAccount(['code' => 'K180', 'name' => 'Vehicles', 'kind' => 'fixed_asset'])->assertCreated()->json('id');
        $truck = $this->newAccount(['code' => 'K181', 'name' => 'Truck', 'parent_id' => $vehicles])->assertCreated()->json('id');
        $tyres = $this->newAccount(['code' => 'K182', 'name' => 'Tyres', 'parent_id' => $truck])->assertCreated()->json('id');

        $this->putJson("/api/v1/accounts/{$vehicles}", ['kind' => 'deposit'], $this->h)->assertOk()->assertJsonPath('kind', 'deposit');
        $this->assertSame(['deposit', 'deposit'], [$this->kindOf($truck), $this->kindOf($tyres)]);
        foreach ([$truck, $tyres] as $id) {
            $row = $this->owner()->table('audit_log')->where(['subject_id' => $id, 'action' => 'updated'])->first();
            $this->assertSame([$owner->getKey(), 'user', 'deposit'], [$row->user_id, $row->actor_type, json_decode((string) $row->after, true)['kind']]);
            $this->assertStringStartsWith('A sub-account takes the kind of its main account', (string) $row->reason);
        }

        // Tyres now has entries made as a deposit: Vehicles keeps its kind until Tyres is moved out.
        $this->entries($tyres);
        $this->putJson("/api/v1/accounts/{$vehicles}", ['kind' => 'fixed_asset'], $this->h)->assertUnprocessable()
            ->assertJsonPath('errors.kind.0', 'Sub-account K182 Tyres cannot become a fixed asset account: it has entries made as a deposit account. Move it out from under K180 first.');
        $this->assertSame(['deposit', 'deposit', 'deposit'], [$this->kindOf($vehicles), $this->kindOf($truck), $this->kindOf($tyres)]);
        // Back to General: nothing below changes.
        $this->putJson("/api/v1/accounts/{$vehicles}", ['kind' => null], $this->h)->assertOk()->assertJsonPath('kind', null);
        $this->assertSame('deposit', $this->kindOf($truck));
    }

    public function test_a_rename_keeps_a_kind_the_list_does_not_offer(): void
    {
        // Raw materials from an industry chart: an inventory account, a kind the chart's list does not offer.
        $raw = $this->newAccount(['code' => 'K190', 'name' => 'Raw materials'])->assertCreated()->json('id');
        $this->owner()->table('accounts')->where('id', $raw)->update(['subtype' => 'inventory']);
        $this->putJson("/api/v1/accounts/{$raw}", ['name' => 'Green coffee', 'kind' => 'inventory', 'parent_id' => null], $this->h)
            ->assertOk()->assertJsonPath('kind', 'inventory')->assertJsonPath('name', 'Green coffee');
        $this->putJson("/api/v1/accounts/{$raw}", ['code' => 'K191'], $this->h)->assertOk()->assertJsonPath('kind', 'inventory');
        // A system account's kind comes back unchanged with a rename too.
        $sales = $this->systemAccount('sales');
        $this->putJson("/api/v1/accounts/{$sales}", ['name' => 'Coffee sales', 'kind' => 'sales'], $this->h)->assertOk()->assertJsonPath('kind', 'sales');
        $this->putJson("/api/v1/accounts/{$sales}", ['kind' => 'other_income'], $this->h)->assertUnprocessable()->assertJsonValidationErrors('kind');
    }

    public function test_no_sub_account_goes_under_a_control_account(): void
    {
        $receivable = $this->systemAccount('accounts_receivable');
        $refused = $this->newAccount(['code' => 'K200', 'name' => 'Staff loans', 'parent_id' => $receivable])->assertUnprocessable()->json('errors.parent_id.0');
        $this->assertStringContainsString('is read on its own by invoices, customer payments and the ageing report: a sub-account under it would not be counted there', (string) $refused);
        $accrual = $this->newAccount(['code' => 'K201', 'name' => 'Accrued VAT', 'type' => 'liability'])->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$accrual}", ['parent_id' => $this->systemAccount('vat_payable')], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->postJson('/api/v1/bank-accounts', ['name' => 'Till float', 'kind' => 'cash', 'parent_id' => $this->systemAccount('undeposited_funds')], $this->h)
            ->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertSame(0, $this->owner()->table('accounts')->where('company_id', $this->c['company'])
            ->whereIn('parent_id', [$receivable, $this->systemAccount('vat_payable'), $this->systemAccount('undeposited_funds')])->count());
    }

    public function test_a_move_counts_the_moved_accounts_own_sub_accounts(): void
    {
        $one = $this->newAccount(['code' => 'K210', 'type' => 'expense'])->assertCreated()->json('id');
        $two = $this->newAccount(['code' => 'K211', 'type' => 'expense', 'parent_id' => $one])->assertCreated()->json('id');
        $three = $this->newAccount(['code' => 'K212', 'type' => 'expense', 'parent_id' => $two])->assertCreated()->json('id');
        $branch = $this->newAccount(['code' => 'K220', 'type' => 'expense'])->assertCreated()->json('id');
        $leaf = $this->newAccount(['code' => 'K221', 'type' => 'expense', 'parent_id' => $branch])->assertCreated()->json('id');

        $this->putJson("/api/v1/accounts/{$branch}", ['parent_id' => $three], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->assertNull($this->owner()->table('accounts')->where('id', $branch)->value('parent_id'));
        $this->putJson("/api/v1/accounts/{$branch}", ['parent_id' => $two], $this->h)->assertOk();
        $this->newAccount(['code' => 'K222', 'type' => 'expense', 'parent_id' => $leaf])->assertUnprocessable()->assertJsonValidationErrors('parent_id');
    }

    public function test_an_old_chart_is_put_in_line_once_and_what_cannot_be_is_listed(): void
    {
        $company = $this->c['company'];
        $equipment = $this->newAccount(['code' => 'K230', 'name' => 'Equipment', 'kind' => 'fixed_asset'])->assertCreated()->json('id');
        $prepaid = $this->oldSubAccount($company, 'K231', 'Machine on order', 'asset', 'prepayment', $equipment);
        $plain = $this->oldSubAccount($company, 'K232', 'Small tools', 'asset', null, $equipment);
        $stock = $this->oldSubAccount($company, 'K233', 'Spare parts stock', 'asset', 'inventory', $equipment);
        $receivable = $this->systemAccount('accounts_receivable');
        $staff = $this->oldSubAccount($company, 'K234', 'Staff advances', 'asset', null, $receivable);
        $this->entries($prepaid);

        $changed = (int) $this->owner()->selectOne('SELECT accounts_align_kinds() AS n')->n;
        $this->assertGreaterThanOrEqual(2, $changed);
        $this->assertSame(['fixed_asset', 'fixed_asset', 'inventory'], [$this->kindOf($prepaid), $this->kindOf($plain), $this->kindOf($stock)]);
        $row = $this->owner()->table('audit_log')->where(['company_id' => $company, 'subject_id' => $prepaid, 'action' => 'updated'])->first();
        $this->assertSame([null, 'system', 'prepayment', 'fixed_asset'],
            [$row->user_id, $row->actor_type, json_decode((string) $row->before, true)['kind'], json_decode((string) $row->after, true)['kind']]);
        $this->assertSame(0, (int) $this->owner()->selectOne('SELECT accounts_align_kinds() AS n')->n, 'once in line, nothing more to do');

        $attention = collect($this->getJson('/api/v1/chart', $this->h)->assertOk()->json('needs_attention'))->keyBy('id');
        $this->assertEqualsCanonicalizing([$stock, $staff], $attention->keys()->all());
        $this->assertStringContainsString('kept by their documents', $attention[$stock]['problem']);
        $this->assertStringContainsString('read on its own by invoices', $attention[$staff]['problem']);
        $this->assertNotEmpty($attention[$staff]['fix']);

        // A rename of one left out of line still saves, and leaves its kind.
        $this->putJson("/api/v1/accounts/{$stock}", ['name' => 'Machine spares stock'], $this->h)->assertOk()->assertJsonPath('kind', 'inventory');
    }

    public function test_another_companys_accounts_are_never_a_main_account_or_listed_here(): void
    {
        $owner = $this->lastUser;
        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        $theirs = $this->postJson('/api/v1/accounts', ['code' => 'K240', 'name' => 'Their equipment', 'type' => 'asset', 'kind' => 'fixed_asset'], $hb)->assertCreated()->json('id');
        $old = $this->oldSubAccount($b['company'], 'K241', 'Their old account', 'asset', 'inventory', $theirs);

        $this->actingAs($owner, 'sanctum');
        $this->newAccount(['code' => 'K242', 'parent_id' => $theirs])->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $mine = $this->newAccount(['code' => 'K243'])->assertCreated()->json('id');
        $this->putJson("/api/v1/accounts/{$mine}", ['parent_id' => $theirs], $this->h)->assertUnprocessable()->assertJsonValidationErrors('parent_id');
        $this->putJson("/api/v1/accounts/{$theirs}", ['kind' => 'prepayment'], $this->h)->assertNotFound();
        $chart = $this->getJson('/api/v1/chart', $this->h)->assertOk();
        $this->assertNotContains($old, array_column($chart->json('needs_attention'), 'id'));
        $this->assertNotContains($theirs, array_column($chart->json('no_sub_accounts'), 'id'));
        $this->assertSame('fixed_asset', $this->kindOf($theirs));
        $this->assertSame(0, $this->owner()->table('audit_log')->where('company_id', $this->c['company'])->whereIn('subject_id', [$theirs, $old])->count());
    }
}
