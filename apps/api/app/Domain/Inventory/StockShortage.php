<?php

declare(strict_types=1);

namespace App\Domain\Inventory;

use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\Models\StockBalance;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Sales\DeliveredGoods;
use App\Domain\Sales\Models\Document;

/**
 * What a sale wants against what its warehouse holds. A quote or a sales order for more than is on hand is warned
 * about and never refused (the owner's choice, 11 Dec 2026): goods are often sold before they arrive. Nothing leaves
 * stock that is not there all the same: the delivery note, the invoice and the cash sale are refused by StockLedger
 * and the database. Read only, through the company-scoped models.
 */
final class StockShortage
{
    public function __construct(private readonly DeliveredGoods $delivered, private readonly Reservations $reservations)
    {
    }

    /**
     * For each stock product or bundle given: on hand in the warehouse, on hand in the others, and reserved by the open
     * sales orders (across the company). A bundle's are how many its stock parts make; nothing is reserved as a bundle.
     * An id that is not the company's, or is neither, is left out.
     *
     * @param list<string> $itemIds
     * @return array<string, array{on_hand: string, elsewhere: string, reserved: string}> by item id
     */
    public function onHand(string $warehouseId, array $itemIds): array
    {
        $types = Item::query()->whereIn('id', $itemIds)->whereIn('type', ['inventory', 'bundle'])->pluck('type', 'id');
        $stock = $types->filter(fn ($t) => $t === 'inventory')->keys()->map(fn ($id) => (string) $id)->all();
        $parts = $this->delivered->stockParts($types->filter(fn ($t) => $t === 'bundle')->keys()->map(fn ($id) => (string) $id)->values()->all());
        $partIds = array_merge([], ...array_map(fn (array $p) => array_column($p, 'item_id'), array_values($parts)));

        [$here, $others] = $this->balances($warehouseId, array_values(array_unique([...$stock, ...$partIds])));
        $reserved = $stock === [] ? [] : $this->reservations->byItem($stock);

        $out = [];
        foreach ($stock as $id) {
            $out[$id] = ['on_hand' => $here[$id] ?? '0.00', 'elsewhere' => $others[$id] ?? '0.00', 'reserved' => $reserved[$id]['reserved'] ?? '0.00'];
        }
        foreach ($parts as $id => $made) {
            $out[(string) $id] = ['on_hand' => self::bundles($made, $here), 'elsewhere' => self::bundles($made, $others), 'reserved' => '0.00'];
        }

        return $out;
    }

    /**
     * The warning of a saved quote, order, invoice or cash sale that wants more than its warehouse holds; none when it
     * has what it needs. $quantities gives an order's lines still to leave (by line id); else every line counts whole.
     *
     * @param array<string, string>|null $quantities
     * @return list<array{type: string, message: string}>
     */
    public function warnings(Document $doc, ?array $quantities = null): array
    {
        $warehouse = $doc->warehouse_id ? Warehouse::query()->find($doc->warehouse_id) : null;
        if ($warehouse === null) {
            return [];
        }
        // An invoice bills, without moving it, what its order's delivery notes already took out (071).
        $gone = $doc->type === 'invoice' && $doc->source_document_id !== null ? $this->delivered->items((string) $doc->source_document_id) : [];
        $bundled = $this->delivered->stockParts($doc->lines->pluck('item_id')->filter()->map(fn ($id) => (string) $id)->unique()->values()->all());

        $needs = [];
        foreach ($doc->lines as $line) {
            $quantity = $quantities === null ? (string) $line->quantity : ($quantities[(string) $line->getKey()] ?? null);
            if ($line->item_id === null || $quantity === null) {
                continue;
            }
            $wanted = DocumentStock::baseQuantity((object) ['quantity' => $quantity, 'unit_factor' => $line->unit_factor ?? '1']);
            $id = (string) $line->item_id;
            foreach ($bundled[$id] ?? [['item_id' => $id, 'quantity' => '1']] as $part) {
                if (! in_array($part['item_id'], $gone, true)) {
                    $needs[$part['item_id']] = bcadd($needs[$part['item_id']] ?? '0', bcmul($wanted, $part['quantity'], 2), 2);
                }
            }
        }
        $names = Item::query()->whereIn('id', array_keys($needs))->where('type', 'inventory')->orderBy('name')->pluck('name', 'id');
        [$here, $others] = $this->balances((string) $warehouse->getKey(), $names->keys()->map(fn ($id) => (string) $id)->all());

        $short = [];
        foreach ($names as $id => $name) {
            $have = $here[(string) $id] ?? '0.00';
            if (bccomp($needs[(string) $id], $have, 2) > 0) {
                $other = $others[(string) $id] ?? '0.00';
                $short[] = "{$name}, {$needs[(string) $id]} needed and {$have} on hand" . (bccomp($other, '0', 2) > 0 ? " ({$other} in other warehouses)" : '');
            }
        }
        if ($short === []) {
            return [];
        }

        return [['type' => 'StockShort', 'message' => "Not enough in {$warehouse->name}: " . implode('; ', $short) . '. The goods cannot leave until they are in stock.']];
    }

    /**
     * @param list<string> $itemIds
     * @return array{array<string, string>, array<string, string>} on hand in the warehouse, and in the others, by item id
     */
    private function balances(string $warehouseId, array $itemIds): array
    {
        $here = [];
        $others = [];
        foreach (StockBalance::query()->whereIn('item_id', $itemIds)->get(['item_id', 'warehouse_id', 'quantity']) as $b) {
            $id = (string) $b->item_id;
            if ((string) $b->warehouse_id === $warehouseId) {
                $here[$id] = bcadd((string) $b->quantity, '0', 2);
            } else {
                $others[$id] = bcadd($others[$id] ?? '0', (string) $b->quantity, 2);
            }
        }

        return [$here, $others];
    }

    /**
     * How many whole bundles the parts on hand make.
     *
     * @param list<array{item_id: string, quantity: string}> $parts
     * @param array<string, string> $onHand
     */
    private static function bundles(array $parts, array $onHand): string
    {
        $make = null;
        foreach ($parts as $p) {
            $have = $onHand[$p['item_id']] ?? '0';
            $can = bccomp($have, '0', 2) > 0 && bccomp($p['quantity'], '0', 4) > 0 ? bcdiv($have, $p['quantity'], 0) : '0';
            $make = $make === null || bccomp($can, $make, 0) < 0 ? $can : $make;
        }

        return ($make ?? '0') . '.00';
    }
}
