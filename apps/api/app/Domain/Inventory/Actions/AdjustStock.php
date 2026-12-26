<?php

declare(strict_types=1);

namespace App\Domain\Inventory\Actions;

use App\Domain\Audit\AuditLogger;
use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Inventory\StockLedger;
use App\Domain\Ledger\JournalDraft;
use App\Domain\Ledger\JournalLineDraft;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\PostingService;
use App\Domain\Tenancy\Models\Company;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Moves stock with a reason and posts its value, in one transaction: an adjustment, or the opening stock of a product
 * (what is held when the company starts, or when the product is added). The caller has checked inventory.adjust.
 *   more:  Dr Inventory, Cr Inventory adjustments (Cr Opening balance equity for opening stock)
 *   less:  Dr Inventory adjustments, Cr Inventory, at the cost the database decides
 */
final class AdjustStock
{
    public function __construct(private readonly StockLedger $stock, private readonly PostingService $posting, private readonly AuditLogger $audit)
    {
    }

    /**
     * @param array{item_id: string, warehouse_id: string, date: string, quantity: string|int|float, unit_cost?: string|int|float|null,
     *     reason: string, batch?: ?string, expires_on?: ?string} $data as validated
     * @return array{move_id: string, amount: Money, unit_cost: string, journal_entry_id: ?string}
     */
    public function handle(Company $company, array $data, bool $opening, string $userId): array
    {
        $in = ! str_starts_with(trim((string) $data['quantity']), '-');
        // 168: opening stock is set against Opening balance equity, which is closed once the opening balances are locked.
        if ($opening) {
            \App\Domain\Ledger\OpeningLock::assertOpen($company->getKey(), 'Stock comes in with a bill or a stock count now.');
        }

        return DB::transaction(function () use ($company, $data, $opening, $in, $userId) {
            // Loaded through the company-scoped models (CLAUDE.md rule 4).
            $item = Item::query()->where('is_active', true)->find($data['item_id']);
            if ($item === null || ! $item->isStock()) {
                throw ValidationException::withMessages(['item_id' => ['Choose an active stock item of this company.']]);
            }
            $warehouse = Warehouse::query()->where('is_active', true)->find($data['warehouse_id'])
                ?? throw ValidationException::withMessages(['warehouse_id' => ['Choose an active warehouse of this company.']]);
            $date = new DateTimeImmutable($data['date']);

            $move = $this->stock->move($company->getKey(), $company->base_currency, $item->getKey(), $warehouse->getKey(), $date,
                $opening ? 'opening' : 'adjustment', (string) $data['quantity'], (string) ($data['unit_cost'] ?? '0'), $data['reason'], null, $userId,
                batch: ['number' => $data['batch'] ?? null, 'expires_on' => $data['expires_on'] ?? null]);

            $value = $in ? $move['amount'] : $move['amount']->negated();
            $entry = null;
            if (! $value->isZero()) {
                $draft = new JournalDraft($company->getKey(), $date, $company->base_currency, $company->base_currency, '1',
                    ($opening ? 'Opening stock: ' : 'Stock adjustment: ') . "{$item->name}, {$warehouse->name} ({$data['reason']})", 'stock_adjustment', $move['id']);
                $inventory = Account::system('inventory')->getKey();
                $other = Account::system($opening ? 'opening_balance_equity' : 'inventory_adjustment')->getKey();
                $draft->add($in ? JournalLineDraft::debit($inventory, $value) : JournalLineDraft::credit($inventory, $value));
                $draft->add($in ? JournalLineDraft::credit($other, $value) : JournalLineDraft::debit($other, $value));
                $entry = $this->posting->post($draft, $userId);
            }

            $this->audit->record($company->getKey(), $opening ? 'opening_stock' : 'stock_adjusted', 'item', $item->getKey(), null, [
                'warehouse' => $warehouse->name, 'quantity' => (string) $data['quantity'], 'value' => $move['amount']->toDecimalString(),
                'reason' => $data['reason'], 'journal_entry' => $entry?->number,
            ], $data['reason'], $userId);

            return ['move_id' => $move['id'], 'amount' => $move['amount'], 'unit_cost' => $move['unit_cost'], 'journal_entry_id' => $entry?->getKey()];
        });
    }
}
