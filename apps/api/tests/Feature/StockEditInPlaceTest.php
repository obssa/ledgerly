<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Support\Collection;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * An edit is not a return, on the stock card (143). Editing a posted invoice or bill with stock items takes its goods
 * back on its own date and moves them again; the move that takes one back names it. The bin card and the stock movement
 * report then show the document's goods once, as edited. Goods sold come back at the cost they left with, so nothing
 * else shows; goods bought leave at the day's average, so what that does not cancel shows as one line of value. The
 * quantity on hand, the average cost and the value are the sums of every move, with the pair or without. A void and a
 * credit note's goods are listed as they always were. The fixture holds 20 bags at 50.00 in the main store.
 */
final class StockEditInPlaceTest extends TestCase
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
        // No sandbox connector: an invoice registered with the tax authority is neither edited nor voided.
        config(['einvoicing.force_sandbox' => false, 'queue.default' => 'sync']);
        $this->c = $this->companyWithRecords('owner@example.test', 'Abyssinia Coffee');
        $this->h = ['X-Company-Id' => $this->c['company']];
    }

    /** @param array<string, string>|null $c another company's records @return array<string, mixed> */
    private function invoiceBody(string $qty, ?string $item = null, string $date = '2026-11-09', ?array $c = null): array
    {
        $c ??= $this->c;

        return ['contact_id' => $c['contact'], 'issue_date' => $date, 'currency' => 'ETB', 'warehouse_id' => $c['store'],
            'lines' => [['description' => 'Roasted coffee', 'quantity' => $qty, 'unit_price' => '1150', 'account_id' => $c['sales'], 'item_id' => $item ?? $c['stock_item']]]];
    }

    private function invoice(string $qty, ?string $item = null, string $date = '2026-11-09'): string
    {
        $id = $this->postJson('/api/v1/invoices', $this->invoiceBody($qty, $item, $date), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function editInvoice(string $id, string $qty, ?string $item = null, string $date = '2026-11-09'): void
    {
        $version = $this->getJson("/api/v1/invoices/{$id}", $this->h)->assertOk()->json('lock_version');
        $this->putJson("/api/v1/invoices/{$id}", ['reason' => "It was {$qty}, not what was written", 'lock_version' => $version, ...$this->invoiceBody($qty, $item, $date)], $this->h)->assertOk();
    }

    /** @return array<string, mixed> */
    private function billBody(string $reference, string $qty, string $price, ?string $warehouse = null, ?string $item = null, string $date = '2026-11-08'): array
    {
        return ['contact_id' => $this->c['supplier'], 'issue_date' => $date, 'currency' => 'ETB', 'reference' => $reference, 'warehouse_id' => $warehouse ?? $this->c['store'],
            'lines' => [['description' => 'Roasted coffee', 'quantity' => $qty, 'unit_price' => $price, 'account_id' => $this->c['rent'], 'item_id' => $item ?? $this->c['stock_item']]]];
    }

    private function bill(string $reference, string $qty, string $price, ?string $warehouse = null, ?string $item = null, string $date = '2026-11-08'): string
    {
        $id = $this->postJson('/api/v1/bills', $this->billBody($reference, $qty, $price, $warehouse, $item, $date), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/bills/{$id}/approve", [], $this->h)->assertOk();

        return $id;
    }

    private function editBill(string $id, string $reference, string $qty, string $price, ?string $warehouse = null): void
    {
        $version = $this->getJson("/api/v1/bills/{$id}", $this->h)->assertOk()->json('lock_version');
        $this->putJson("/api/v1/bills/{$id}", ['reason' => 'The supplier delivered another quantity', 'lock_version' => $version,
            ...$this->billBody($reference, $qty, $price, $warehouse)], $this->h)->assertOk();
    }

    /** @param array<string, string>|null $h @return array{opening: array<string, string>, moves: list<array<string, mixed>>} */
    private function card(?string $item = null, ?string $warehouse = null, ?array $h = null): array
    {
        $item ??= $this->c['stock_item'];
        $warehouse ??= $this->c['store'];

        return $this->getJson("/api/v1/reports/bin-card?item_id={$item}&warehouse_id={$warehouse}&from=2026-11-01&to=2026-11-30", $h ?? $this->h)->assertOk()->json();
    }

    /** @param array{moves: list<array<string, mixed>>} $card @return Collection<int, array<string, mixed>> the card's lines of one document */
    private function linesOf(array $card, string $document): Collection
    {
        return collect($card['moves'])->where('document_id', $document)->values();
    }

    /** @return Collection<int, object> every move the database holds for a document, in the order written */
    private function moves(string $document): Collection
    {
        return $this->owner()->table('stock_moves')->where(['company_id' => $this->c['company'], 'document_id' => $document])->orderBy('seq')->get();
    }

    /** @return array{0: string, 1: string} quantity and value on hand, as the balance kept by the database says */
    private function onHand(?string $item = null, ?string $warehouse = null): array
    {
        $b = $this->owner()->table('stock_balances')->where(['item_id' => $item ?? $this->c['stock_item'], 'warehouse_id' => $warehouse ?? $this->c['store']])->first();

        return [(string) $b->quantity, (string) $b->value];
    }

    /** @return array{0: string, 1: string} quantity and value on hand, as the sum of every move */
    private function summed(?string $item = null, ?string $warehouse = null): array
    {
        $s = $this->owner()->table('stock_moves')->where(['company_id' => $this->c['company'], 'item_id' => $item ?? $this->c['stock_item'], 'warehouse_id' => $warehouse ?? $this->c['store']])
            ->selectRaw('sum(quantity)::numeric(18,2)::text AS quantity, sum(amount)::numeric(20,2)::text AS value')->first();

        return [(string) $s->quantity, (string) $s->value];
    }

    /** The card ends on what is on hand, which is the sum of every move: nothing is hidden from a balance. */
    private function assertCardAgrees(array $card, ?string $item = null, ?string $warehouse = null): void
    {
        $last = end($card['moves']);
        $this->assertSame($this->summed($item, $warehouse), [$last['balance_qty'], $last['balance_value']], 'the card ends on the sum of every move');
        $this->assertSame($this->onHand($item, $warehouse), [$last['balance_qty'], $last['balance_value']], 'and on the balance the database keeps');
    }

    private function inventoryAccount(): string
    {
        $account = $this->owner()->table('accounts')->where(['company_id' => $this->c['company'], 'system_key' => 'inventory'])->value('id');

        return (string) $this->owner()->table('journal_lines')->where(['company_id' => $this->c['company'], 'account_id' => $account])
            ->selectRaw('coalesce(sum(debit - credit), 0)::numeric(20,2)::text AS b')->value('b');
    }

    /** @return array<string, mixed> the item's row on the stock movement report of November */
    private function movement(?string $warehouse = null): array
    {
        $r = $this->getJson('/api/v1/reports/stock-movement?from=2026-11-05&to=2026-11-30' . ($warehouse ? "&warehouse_id={$warehouse}" : ''), $this->h)->assertOk();

        return collect($r->json('rows'))->firstWhere('item.id', $this->c['stock_item']);
    }

    public function test_an_edited_invoice_shows_one_move_on_the_stock_card_and_the_stock_is_the_same(): void
    {
        $id = $this->invoice('5');
        $this->assertSame(['15.00', '750.00'], $this->onHand());
        $this->assertCount(1, $this->linesOf($this->card(), $id));

        // 5 sold becomes 8 sold. Underneath: the 5 back at the 250.00 they left with, then 8 out.
        $this->editInvoice($id, '8');
        $this->assertSame(['12.00', '600.00'], $this->onHand());
        $moves = $this->moves($id);
        $this->assertSame(['sale', 'sale_return', 'sale'], $moves->pluck('kind')->all());
        $this->assertSame([null, (string) $moves[0]->id, null], $moves->map(fn ($m) => $m->undoes_id === null ? null : (string) $m->undoes_id)->all(), 'the move that takes one back names it');
        $this->assertStringStartsWith('Edit of ', (string) $moves[1]->reference);
        $this->assertSame(0, bccomp(bcadd((string) $moves[0]->amount, (string) $moves[1]->amount, 2), '0', 2), 'goods sold come back at the cost they left with');

        // The card: the invoice once, as it stands. No return, no line for the edit.
        $card = $this->card();
        $lines = $this->linesOf($card, $id);
        $this->assertCount(1, $lines);
        $this->assertSame(['sale', '0.00', '8.00', '-400.00'], [$lines[0]['kind'], $lines[0]['qty_in'], $lines[0]['qty_out'], $lines[0]['value']]);
        $this->assertSame([], collect($card['moves'])->whereIn('kind', ['sale_return', 'edit'])->all());
        $this->assertCardAgrees($card);
        $this->assertSame(['12.00', '600.00'], [end($card['moves'])['balance_qty'], end($card['moves'])['balance_value']]);

        // Quantity on hand, average cost and value: as the sums say, and as the ledger says.
        $this->getJson('/api/v1/stock', $this->h)->assertOk()->assertJsonPath('data.0.quantity', '12.00')->assertJsonPath('data.0.value', '600.00')->assertJsonPath('data.0.average_cost', '50.00');
        $this->assertSame('600.00', $this->inventoryAccount());
        $this->getJson('/api/v1/reports/inventory-valuation?as_of=2026-11-30', $this->h)->assertOk()->assertJsonPath('stock_value', '600.00')->assertJsonPath('difference', '0.00');

        // The stock movement report: 8 out, nothing in.
        $row = $this->movement();
        $this->assertSame(['20.00', '1000.00', '0.00', '0.00', '8.00', '400.00', '8.00', '12.00', '600.00'], [$row['opening_qty'], $row['opening_value'],
            $row['in_qty'], $row['in_value'], $row['out_qty'], $row['out_value'], $row['sold_qty'], $row['closing_qty'], $row['closing_value']]);

        // Edited again, down to 2: still one line, and five moves kept underneath.
        $this->editInvoice($id, '2');
        $this->assertSame(['18.00', '900.00'], $this->onHand());
        $this->assertSame(['sale', 'sale_return', 'sale', 'sale_return', 'sale'], $this->moves($id)->pluck('kind')->all());
        $card = $this->card();
        $lines = $this->linesOf($card, $id);
        $this->assertCount(1, $lines);
        $this->assertSame(['sale', '2.00', '-100.00'], [$lines[0]['kind'], $lines[0]['qty_out'], $lines[0]['value']]);
        $this->assertCardAgrees($card);
        $row = $this->movement();
        $this->assertSame(['0.00', '2.00', '100.00', '18.00', '900.00'], [$row['in_qty'], $row['out_qty'], $row['out_value'], $row['closing_qty'], $row['closing_value']]);
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_void_and_a_credit_notes_goods_are_listed_as_they_always_were(): void
    {
        // Goods a customer really sent back, on a credit note.
        $sold = $this->invoice('5');
        $credit = $this->postJson("/api/v1/invoices/{$sold}/credit-notes", ['issue_date' => '2026-11-10', 'notes' => 'Two bags came back', 'restock' => true,
            'lines' => [['description' => 'Roasted coffee', 'quantity' => '2', 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']]]], $this->h)
            ->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        // An invoice voided: its goods come back, and that is shown.
        $void = $this->invoice('3');
        $this->postJson("/api/v1/invoices/{$void}/void", ['reason' => 'Sent to the wrong customer'], $this->h)->assertOk();

        $card = $this->card();
        $returned = $this->linesOf($card, $credit);
        $this->assertSame([['sale_return', '2.00', '100.00']], $returned->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['value']])->all());
        $voided = $this->linesOf($card, $void);
        $this->assertSame([['sale', '0.00', '3.00'], ['sale_return', '3.00', '0.00']], $voided->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['qty_out']])->all());
        $this->assertStringStartsWith('Void of ', (string) $voided[1]['reference']);
        $this->assertSame([], collect($card['moves'])->where('kind', 'edit')->all());
        $this->assertSame(0, $this->owner()->table('stock_moves')->where('company_id', $this->c['company'])->whereNotNull('undoes_id')->count(), 'neither is an edit');
        $this->assertCardAgrees($card);
        $this->assertSame(['17.00', '850.00'], $this->onHand());

        // The stock movement report counts them as before: 8 out, 5 back in.
        $row = $this->movement();
        $this->assertSame(['5.00', '250.00', '8.00', '400.00', '3.00', '17.00', '850.00'], [$row['in_qty'], $row['in_value'], $row['out_qty'], $row['out_value'], $row['sold_qty'],
            $row['closing_qty'], $row['closing_value']]);
    }

    public function test_an_edited_credit_note_takes_its_goods_back_once_and_shows_one_move(): void
    {
        // 5 sold, 2 back on a credit note: 17 on hand worth 850.00.
        $sold = $this->invoice('5');
        $body = fn (string $qty) => ['contact_id' => $this->c['contact'], 'issue_date' => '2026-11-10', 'currency' => 'ETB', 'warehouse_id' => $this->c['store'],
            'notes' => 'Bags came back', 'restock' => true,
            'lines' => [['description' => 'Roasted coffee', 'quantity' => $qty, 'unit_price' => '1150', 'account_id' => $this->c['sales'], 'item_id' => $this->c['stock_item']]]];
        $credit = $this->postJson("/api/v1/invoices/{$sold}/credit-notes", $body('2'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$credit}/approve", [], $this->h)->assertOk();
        $this->assertSame(['17.00', '850.00'], $this->onHand());
        // Approving applied the credit to its invoice, and a credit note that is applied is not edited: it is un-applied first.
        $applied = $this->owner()->table('credit_applications')->where(['credit_note_id' => $credit, 'invoice_id' => $sold])->sole();
        $this->postJson('/api/v1/open-items/unapply', ['kind' => 'credit_application', 'id' => $applied->id], $this->h)->assertOk();
        $edit = function (string $qty) use ($credit, $body): void {
            $version = $this->getJson("/api/v1/invoices/{$credit}", $this->h)->assertOk()->json('lock_version');
            $this->putJson("/api/v1/invoices/{$credit}", ['reason' => "{$qty} bags came back, not what was written", 'lock_version' => $version, ...$body($qty)], $this->h)->assertOk();
        };

        // It was 3, not 2. The 2 go out again and 3 come in: 18 on hand, not 20 (the 2 were never taken back before).
        $edit('3');
        $this->assertSame(['18.00', '900.00'], $this->onHand());
        $this->assertSame('900.00', $this->inventoryAccount(), 'the inventory account equals the stock on hand');
        $moves = $this->moves($credit);
        $this->assertSame(['sale_return', 'sale', 'sale_return'], $moves->pluck('kind')->all());
        $this->assertSame((string) $moves[0]->id, (string) $moves[1]->undoes_id, 'the move that takes the first back names it');
        $this->assertNull($moves[2]->undoes_id);

        // Edited again, to 1: only the 3 that stand are taken back.
        $edit('1');
        $this->assertSame(['16.00', '800.00'], $this->onHand());
        $this->assertSame(['sale_return', 'sale', 'sale_return', 'sale', 'sale_return'], $this->moves($credit)->pluck('kind')->all());

        // The card: the credit note's goods once, as they stand.
        $card = $this->card();
        $this->assertSame([['sale_return', '1.00', '0.00']], $this->linesOf($card, $credit)->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['qty_out']])->all());
        $this->assertCardAgrees($card);

        // Voided: the 1 that stands goes out again, and that is shown. All 5 sold can then come back on another note.
        $this->postJson("/api/v1/invoices/{$credit}/void", ['reason' => 'The bags were not ours'], $this->h)->assertOk();
        $this->assertSame(['15.00', '750.00'], $this->onHand());
        $this->assertSame('750.00', $this->inventoryAccount(), 'the inventory account equals the stock on hand');
        $voided = $this->moves($credit)->last();
        $this->assertSame(['sale', '-1.00', null], [$voided->kind, number_format((float) $voided->quantity, 2, '.', ''), $voided->undoes_id]);
        $this->assertCardAgrees($this->card());
        $all = $this->postJson("/api/v1/invoices/{$sold}/credit-notes", $body('5'), $this->h)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$all}/approve", [], $this->h)->assertOk();
        $this->assertSame(['20.00', '1000.00'], $this->onHand());
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_void_after_an_edit_takes_back_the_goods_as_edited_and_no_more(): void
    {
        // 5 sold, edited to 8, then voided: the 8 come back, not the 5 and the 8.
        $id = $this->invoice('5');
        $this->editInvoice($id, '8');
        $this->postJson("/api/v1/invoices/{$id}/void", ['reason' => 'Sent to the wrong customer'], $this->h)->assertOk();
        $this->assertSame(['20.00', '1000.00'], $this->onHand());
        $this->assertSame('1000.00', $this->inventoryAccount(), 'the inventory account equals the stock on hand');
        $this->assertSame(['sale', 'sale_return', 'sale', 'sale_return'], $this->moves($id)->pluck('kind')->all());
        // The card: the invoice as it stood, and its void. The edit before is not a third and fourth line.
        $card = $this->card();
        $lines = $this->linesOf($card, $id);
        $this->assertSame([['sale', '0.00', '8.00'], ['sale_return', '8.00', '0.00']], $lines->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['qty_out']])->all());
        $this->assertStringStartsWith('Void of ', (string) $lines[1]['reference']);
        $this->assertCardAgrees($card);

        // 10 bought at 80.00, edited to 12, then voided: the 12 go out, and the account follows the stock.
        $bill = $this->bill('SUP-VOID-1', '10', '80');
        $this->editBill($bill, 'SUP-VOID-1', '12', '80');
        $this->assertSame('32.00', $this->onHand()[0]);
        $this->postJson("/api/v1/bills/{$bill}/void", ['reason' => 'Goods sent back'], $this->h)->assertOk();
        $this->assertSame('20.00', $this->onHand()[0]);
        $this->assertSame($this->onHand()[1], $this->inventoryAccount(), 'the inventory account equals the stock on hand');
        $this->assertSame(['purchase', 'purchase_return', 'purchase', 'purchase_return'], $this->moves($bill)->pluck('kind')->all());
        $this->assertCardAgrees($this->card());
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_an_edited_bill_shows_its_goods_once_and_the_cost_the_edit_moved_as_one_line(): void
    {
        // 10 at 80.00 onto 20 at 50.00: 30 on hand worth 1,800.00, an average of 60.00.
        $bill = $this->bill('SUP-EDIT-1', '10', '80');
        $this->assertSame(['30.00', '1800.00'], $this->onHand());

        // 10 becomes 12. Underneath: the 10 out at the day's average (600.00, not the 800.00 they came in at), 12 in at 960.00.
        $this->editBill($bill, 'SUP-EDIT-1', '12', '80');
        $this->assertSame(['32.00', '2160.00'], $this->onHand());
        $this->assertSame('2160.00', $this->inventoryAccount(), 'the inventory account equals the stock on hand');
        $moves = $this->moves($bill);
        $this->assertSame(['purchase', 'purchase_return', 'purchase'], $moves->pluck('kind')->all());
        $this->assertSame((string) $moves[0]->id, (string) $moves[1]->undoes_id);
        $this->assertSame(['800.00', '-600.00', '960.00'], $moves->map(fn ($m) => (string) $m->amount)->all());

        // The card: the 200.00 the two did not cancel, as one line of value, then the bill's goods as they stand.
        $card = $this->card();
        $lines = $this->linesOf($card, $bill);
        $this->assertSame([['edit', '0.00', '0.00', '200.00'], ['purchase', '12.00', '0.00', '960.00']],
            $lines->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['qty_out'], $l['value']])->all());
        $this->assertStringStartsWith('Edit of ', (string) $lines[0]['reference']);
        $this->assertSame([], collect($card['moves'])->where('kind', 'purchase_return')->all());
        $this->assertCardAgrees($card);
        $this->assertSame(['32.00', '2160.00'], [end($card['moves'])['balance_qty'], end($card['moves'])['balance_value']]);

        // The stock movement report: 12 in, nothing out; the value in is what the stock gained.
        $row = $this->movement();
        $this->assertSame(['20.00', '1000.00', '12.00', '1160.00', '0.00', '0.00', '32.00', '2160.00'], [$row['opening_qty'], $row['opening_value'],
            $row['in_qty'], $row['in_value'], $row['out_qty'], $row['out_value'], $row['closing_qty'], $row['closing_value']]);
        $this->getJson('/api/v1/reports/inventory-valuation?as_of=2026-11-30', $this->h)->assertOk()->assertJsonPath('stock_value', '2160.00')->assertJsonPath('difference', '0.00');
        // The entry for that 200.00 says what it is for.
        $memo = (string) $this->owner()->table('journal_entries')->where(['company_id' => $this->c['company'], 'source_type' => 'stock_adjustment', 'source_id' => $bill])->value('memo');
        $this->assertStringStartsWith('Stock on edit of ', $memo);

        // Where the goods leave at what they came in at (the only stock in a van), the bill is one line and nothing else.
        $van = $this->postJson('/api/v1/warehouses', ['name' => 'Van'], $this->h)->assertCreated()->json('id');
        $second = $this->bill('SUP-EDIT-2', '4', '70', $van);
        $this->editBill($second, 'SUP-EDIT-2', '6', '70', $van);
        $card = $this->card(null, $van);
        $this->assertSame([['purchase', '6.00', '420.00']], collect($card['moves'])->map(fn ($l) => [$l['kind'], $l['qty_in'], $l['value']])->all());
        $this->assertCardAgrees($card, null, $van);
        $inVan = $this->movement($van);
        $this->assertSame(['6.00', '420.00', '0.00', '6.00', '420.00'], [$inVan['in_qty'], $inVan['in_value'], $inVan['out_qty'], $inVan['closing_qty'], $inVan['closing_value']]);
        $this->assertSame([], $this->owner()->select('select * from ledger_verify(?)', [$this->c['company']]));
    }

    public function test_a_fifo_items_layers_and_value_are_as_the_moves_say(): void
    {
        $beans = $this->postJson('/api/v1/items', ['name' => 'Sidamo green beans', 'type' => 'inventory', 'unit' => 'kg', 'costing' => 'fifo'], $this->h)
            ->assertCreated()->assertJsonPath('costing', 'fifo')->json('id');
        $this->bill('GB-1', '10', '10', null, $beans, '2026-11-03');
        $this->bill('GB-2', '10', '20', null, $beans, '2026-11-04');
        $id = $this->invoice('15', $beans, '2026-11-05');   // 10 at 10.00 and 5 at 20.00: 200.00
        $this->assertSame(['5.00', '100.00'], $this->onHand($beans));

        $this->editInvoice($id, '12', $beans, '2026-11-05');
        $moves = $this->moves($id);
        $this->assertSame(['sale', 'sale_return', 'sale'], $moves->pluck('kind')->all());
        $this->assertSame(['-200.00', '200.00'], [(string) $moves[0]->amount, (string) $moves[1]->amount], 'back at the cost they left with');
        $this->assertSame((string) $moves[0]->id, (string) $moves[1]->undoes_id);

        // One line for the invoice, at the cost the layers gave its 12; the card, the balance, the layers and the ledger agree.
        $card = $this->card($beans);
        $lines = $this->linesOf($card, $id);
        $this->assertCount(1, $lines);
        $this->assertSame(['sale', '12.00', (string) $moves[2]->amount], [$lines[0]['kind'], $lines[0]['qty_out'], $lines[0]['value']]);
        $this->assertSame([], collect($card['moves'])->whereIn('kind', ['sale_return', 'edit'])->all());
        $this->assertCardAgrees($card, $beans);
        $this->assertSame('8.00', $this->onHand($beans)[0]);
        $layers = $this->owner()->table('stock_layers')->where(['company_id' => $this->c['company'], 'item_id' => $beans, 'warehouse_id' => $this->c['store']])
            ->selectRaw('sum(remaining)::numeric(18,2)::text AS quantity, sum(value_remaining)::numeric(20,2)::text AS value')->first();
        $this->assertSame($this->onHand($beans), [(string) $layers->quantity, (string) $layers->value], 'the layers are the stock on hand');
        $this->assertSame(bcadd('1000.00', $this->onHand($beans)[1], 2), $this->inventoryAccount(), 'the inventory account is the coffee and the beans on hand');
    }

    public function test_another_company_sees_none_of_the_moves(): void
    {
        $id = $this->invoice('5');
        $this->editInvoice($id, '8');
        $this->assertCount(1, $this->linesOf($this->card(), $id));

        $b = $this->companyWithRecords('b@example.test', 'Blue Nile Traders');
        $hb = ['X-Company-Id' => $b['company']];
        // The first company's item and warehouse, asked for by the second: nothing, not even a balance.
        $theirs = $this->card($this->c['stock_item'], $this->c['store'], $hb);
        $this->assertSame([], $theirs['moves']);
        $this->assertSame(['0.00', '0.00'], [$theirs['opening']['quantity'], $theirs['opening']['value']]);
        $report = collect($this->getJson('/api/v1/reports/stock-movement?from=2026-11-05&to=2026-11-30', $hb)->assertOk()->json('rows'));
        $this->assertFalse($report->pluck('item.id')->contains($this->c['stock_item']));
        $this->getJson("/api/v1/reports/stock-movement?from=2026-11-05&to=2026-11-30&warehouse_id={$this->c['store']}", $hb)->assertStatus(422);

        // Their own edit shows their own invoice once, and names their own move.
        $own = $this->postJson('/api/v1/invoices', $this->invoiceBody('4', null, '2026-11-09', $b), $hb)->assertCreated()->json('id');
        $this->postJson("/api/v1/invoices/{$own}/approve", [], $hb)->assertOk();
        $version = $this->getJson("/api/v1/invoices/{$own}", $hb)->assertOk()->json('lock_version');
        $this->putJson("/api/v1/invoices/{$own}", ['reason' => 'Six were delivered', 'lock_version' => $version, ...$this->invoiceBody('6', null, '2026-11-09', $b)], $hb)->assertOk();
        $ownCard = $this->card($b['stock_item'], $b['store'], $hb);
        $lines = $this->linesOf($ownCard, $own);
        $this->assertSame([['sale', '6.00']], $lines->map(fn ($l) => [$l['kind'], $l['qty_out']])->all());
        $this->assertFalse(collect($ownCard['moves'])->pluck('document_id')->contains($id));
        $marked = $this->owner()->table('stock_moves')->whereNotNull('undoes_id')->get(['company_id', 'document_id']);
        $this->assertEqualsCanonicalizing([[$this->c['company'], $id], [$b['company'], $own]], $marked->map(fn ($m) => [(string) $m->company_id, (string) $m->document_id])->all());
        // And the first company's moves are as they were.
        $this->assertSame(['sale', 'sale_return', 'sale'], $this->moves($id)->pluck('kind')->all());
    }
}
