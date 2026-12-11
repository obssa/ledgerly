import { pickWarehouse, type WarehouseChoice } from "@/lib/warehouses";

/**
 * The warehouse goods leave from or arrive in, on a delivery note or a goods received note (151). It starts on the
 * order's warehouse; when that one is archived or the order has none, on the company's main warehouse, and says so.
 */
export function GoodsWarehouse({ id, label, warehouses, orders, onChoose }: {
  id: string; label: string; warehouses: WarehouseChoice[]; orders?: { id: string; name: string; is_active: boolean } | null;
  onChoose?: (id: string) => void;
}) {
  if (warehouses.length === 0) return null;   // none to offer (the demo, or a role that does not see stock): the API takes the order's
  const chosen = pickWarehouse(warehouses, orders?.id);
  return (
    <div className="mt-2">
      <label className="field-label" htmlFor={id}>{label}</label>
      <select className="field" id={id} name="warehouse_id" defaultValue={chosen} required onChange={(e) => onChoose?.(e.target.value)}>
        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      {orders && !orders.is_active && (
        <p className="mt-1 text-[12px] text-muted">The order names {orders.name}, which is archived: choose where the goods go now.</p>
      )}
    </div>
  );
}
