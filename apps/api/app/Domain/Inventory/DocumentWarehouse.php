<?php

declare(strict_types=1);

namespace App\Domain\Inventory;

use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Sales\Models\Document;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The warehouse of a document with stock lines (151). Such a document always names one from the moment it is saved:
 * the one chosen, or the company's main warehouse when none was. Before this a quote or an order could be saved,
 * sent and confirmed with none, and was refused only when its goods moved, on a form with no warehouse to choose.
 *
 * Every lookup goes through the company-scoped models: an id from the client that is another company's is not found.
 */
final class DocumentWarehouse
{
    /** The company's main warehouse: the one marked, else its oldest active one; none only when every one is archived. */
    public function main(): ?Warehouse
    {
        return Warehouse::query()->where('is_active', true)->orderByDesc('is_default')->orderBy('created_at')->orderBy('id')->first();
    }

    /** A warehouse carried over from another document: itself while it is in use, else none (the main one is then taken). */
    public function usable(?string $warehouseId): ?string
    {
        return $warehouseId !== null && Warehouse::query()->where('is_active', true)->whereKey($warehouseId)->exists() ? $warehouseId : null;
    }

    /**
     * The warehouse a document being saved takes. Without a stock line: what was given, unchanged. With one: the
     * warehouse given, which must be in use; none given, the main warehouse.
     *
     * @param list<array<string, mixed>> $lines the lines as sent (each may name an item_id)
     */
    public function resolve(array $lines, ?string $warehouseId): ?string
    {
        if (! $this->movesStock(array_column($lines, 'item_id'))) {
            return $warehouseId;
        }
        if ($warehouseId !== null) {
            $given = Warehouse::query()->find($warehouseId);
            if ($given === null) {
                throw ValidationException::withMessages(['warehouse_id' => ['Choose a warehouse of this company.']]);
            }
            if (! $given->is_active) {
                throw ValidationException::withMessages(['warehouse_id' => ["{$given->name} is archived: choose another warehouse."]]);
            }

            return (string) $given->getKey();
        }
        $main = $this->main();
        if ($main === null) {
            throw ValidationException::withMessages(['warehouse_id' => ['This has stock products and the company has no warehouse in use: add or restore one under Stock on hand, Warehouses.']]);
        }

        return (string) $main->getKey();
    }

    /**
     * The warehouse goods move through on a delivery note or a goods received note: the one chosen on the note, which
     * must be in use; none chosen, the order's while it is in use, else the main warehouse.
     */
    public function forMove(?string $chosen, ?string $orders): ?Warehouse
    {
        if ($chosen !== null) {
            return Warehouse::query()->where('is_active', true)->find($chosen);
        }

        return ($orders !== null ? Warehouse::query()->where('is_active', true)->find($orders) : null) ?? $this->main();
    }

    /** A saved document moving on with stock lines and no warehouse (made before 151) takes the main one. */
    public function fill(Document $document): void
    {
        if ($document->warehouse_id !== null || ! $this->movesStock($document->lines()->pluck('item_id')->all())) {
            return;
        }
        $main = $this->main();
        if ($main !== null) {
            $document->warehouse_id = $main->getKey();
        }
    }

    /**
     * Whether any of the items is a stock product, or a bundle with a stock part (as DocumentStock moves them).
     *
     * @param array<int, mixed> $itemIds
     */
    private function movesStock(array $itemIds): bool
    {
        $ids = array_values(array_unique(array_filter(array_map(fn ($id) => $id === null ? null : (string) $id, $itemIds))));
        if ($ids === []) {
            return false;
        }
        $types = Item::query()->whereIn('id', $ids)->whereIn('type', ['inventory', 'bundle'])->pluck('type', 'id');
        if ($types->contains('inventory')) {
            return true;
        }
        $bundles = $types->keys()->all();

        return $bundles !== [] && DB::table('item_components as c')->join('items as p', 'p.id', '=', 'c.component_id')
            ->where('p.type', 'inventory')->whereIn('c.bundle_id', $bundles)->exists();
    }
}
