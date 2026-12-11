<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Inventory\Models\StockBalance;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Module 4, warehouses: where stock is kept (warehouses, shops, vans). Archived once empty, never deleted. */
final class WarehouseController extends Controller
{
    public function __construct(private readonly AuditLogger $audit, private readonly CurrentCompany $current)
    {
    }

    public function index(): JsonResponse
    {
        $this->authorizeCompany('inventory.view');

        return response()->json(['data' => Warehouse::query()->orderByDesc('is_default')->orderBy('name')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('inventory.items');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120', Rule::unique('warehouses', 'name')->where('company_id', $this->current->id())],
        ]);
        // 151: a company's main warehouse is the one a document with stock lines takes when none is named.
        $data['is_default'] = ! Warehouse::query()->where('is_default', true)->exists();
        $warehouse = Warehouse::query()->create($data);
        $this->audit->record($this->current->id(), 'created', 'warehouse', $warehouse->getKey(), null, $data, userId: $request->user()->getKey());

        return response()->json($warehouse->refresh(), 201);
    }

    public function update(Request $request, Warehouse $warehouse): JsonResponse
    {
        $this->authorizeCompany('inventory.items');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120', Rule::unique('warehouses', 'name')->where('company_id', $this->current->id())->ignore($warehouse->getKey())],
            'is_active' => ['sometimes', 'boolean'],
            'is_default' => ['sometimes', 'accepted'],   // 151: make it the main warehouse (the mark moves, it is never just taken off)
        ]);
        $archiving = array_key_exists('is_active', $data) && ! $data['is_active'] && $warehouse->is_active;
        if ($archiving && ! empty($data['is_default'])) {
            throw ValidationException::withMessages(['is_default' => ['The main warehouse is one in use: it cannot be archived in the same step.']]);
        }
        if ($archiving && $warehouse->is_default) {
            throw ValidationException::withMessages(['is_active' => ["{$warehouse->name} is the main warehouse: make another warehouse the main one first."]]);
        }
        if ($archiving && ! Warehouse::query()->where('is_active', true)->whereKeyNot($warehouse->getKey())->exists()) {
            throw ValidationException::withMessages(['is_active' => ["{$warehouse->name} is the only warehouse in use: add another first."]]);
        }
        if (! empty($data['is_default']) && ! ($data['is_active'] ?? $warehouse->is_active)) {
            throw ValidationException::withMessages(['is_default' => ["{$warehouse->name} is archived: restore it first."]]);
        }
        // Archived only once nothing is on hand in it (batches included); restoring is always allowed.
        if (array_key_exists('is_active', $data) && ! $data['is_active'] && $warehouse->is_active) {
            $held = StockBalance::query()->where('warehouse_id', $warehouse->getKey())->where('quantity', '<>', 0)
                ->selectRaw('count(*) AS items, coalesce(sum(value), 0)::numeric(20,2)::text AS value')->first();
            if ($held !== null && (int) $held->items > 0) {
                $what = (int) $held->items === 1 ? '1 product' : "{$held->items} products";
                throw ValidationException::withMessages(['is_active' => ["{$warehouse->name} still holds {$what} in stock, worth {$this->current->get()->base_currency} "
                    . number_format((float) $held->value, 2) . ': move, sell or adjust it to zero first, then archive it.']]);
            }
        }
        $before = $warehouse->only(['name', 'is_active', 'is_default']);
        \Illuminate\Support\Facades\DB::transaction(function () use ($warehouse, $data) {
            // The mark moves: off the one that had it first (one main warehouse per company, 151). One restored when the
            // company has no main warehouse takes the mark.
            $restoring = ($data['is_active'] ?? false) && ! $warehouse->is_active;
            if (! empty($data['is_default'])) {
                Warehouse::query()->where('is_default', true)->whereKeyNot($warehouse->getKey())->update(['is_default' => false]);
            } elseif ($restoring && ! Warehouse::query()->where('is_default', true)->exists()) {
                $data['is_default'] = true;
            }
            $warehouse->fill($data)->save();
        });
        $this->audit->record($this->current->id(), 'updated', 'warehouse', $warehouse->getKey(), $before, $warehouse->only(['name', 'is_active', 'is_default']), userId: $request->user()->getKey());

        return response()->json($warehouse->refresh());
    }
}
