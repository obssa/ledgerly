import { DateInput } from "@/components/DateInput";
import type { OpeningStockChoices } from "@/lib/openingStock";
import { pickWarehouse } from "@/lib/warehouses";
import { MoneyInput } from "@/components/MoneyInput";

/**
 * What a new stock product has on hand: how many, what one cost, where, and as of when. Left empty it starts at zero.
 * Its fields are always in the form (hidden for another type), so what was typed is still there when the type is
 * changed back; the server action sends them only for a stock product.
 */
export function OpeningStock({ id, stock, tracking = "none", hidden = false, warehouseId, fields, messages = false }: {
  id: string; stock: OpeningStockChoices; tracking?: string; hidden?: boolean; warehouseId?: string;
  fields?: Record<string, string[]>;
  /** Say each field's problem here (the small dialog); a page's form puts them under the fields itself. */
  messages?: boolean;
}) {
  const bad = (n: string) => Boolean(fields?.[`opening.${n}`]);
  const cls = (n: string) => `field ${bad(n) ? "!border-bad" : ""}`;
  const said = (n: string) => messages && bad(n) && <p className="mt-1 text-[12px] text-bad">{fields?.[`opening.${n}`]?.[0]}</p>;
  // 168: no fields to send, so the product is saved with none on hand.
  if (stock.locked) {
    return (
      <fieldset hidden={hidden} className="col-span-full min-w-0 rounded-lg border border-line p-4">
        <legend className="px-1 text-[13px] font-bold">On hand now</legend>
        <p className="text-[13px] text-muted">Stock comes in with a bill or a stock count once the opening balances are locked. Save the product, then enter what you have.</p>
      </fieldset>
    );
  }
  return (
    <fieldset hidden={hidden} className="col-span-full min-w-0 rounded-lg border border-line p-4">
      <legend className="px-1 text-[13px] font-bold">On hand now</legend>
      <p className="mb-3 text-[13px] text-muted">How many you already have. Leave the quantity empty if none: it goes up when a bill or a delivery comes in.</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <div>
          <label className="field-label" htmlFor={`${id}-quantity`}>Quantity on hand</label>
          <input className={cls("quantity")} id={`${id}-quantity`} name="opening.quantity" inputMode="decimal" aria-invalid={bad("quantity") || undefined} />
          {said("quantity")}
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-cost`}>Cost of one</label>
          <MoneyInput className={bad("unit_cost") ? "!border-bad" : ""} id={`${id}-cost`} name="opening.unit_cost" aria-invalid={bad("unit_cost") || undefined} aria-describedby={`${id}-cost-hint`} />
          <p id={`${id}-cost-hint`} className="mt-1 text-[12px] text-muted">What one cost you, not its sale price.</p>
          {said("unit_cost")}
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-warehouse`}>Warehouse</label>
          <select className={cls("warehouse_id")} id={`${id}-warehouse`} name="opening.warehouse_id" defaultValue={pickWarehouse(stock.warehouses, warehouseId)}>
            {stock.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          {said("warehouse_id")}
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-date`}>As of</label>
          <DateInput className={cls("date")} id={`${id}-date`} name="opening.date" defaultValue={stock.today} max={stock.today} aria-invalid={bad("date") || undefined} />
          {said("date")}
        </div>
        <div hidden={tracking !== "batch" && tracking !== "serial"}>
          <label className="field-label" htmlFor={`${id}-batch`}>{tracking === "serial" ? "Serial numbers" : "Batch"}</label>
          <input className={cls("batch")} id={`${id}-batch`} name="opening.batch" aria-invalid={bad("batch") || undefined} aria-describedby={`${id}-batch-hint`} />
          <p id={`${id}-batch-hint`} className="mt-1 text-[12px] text-muted">{tracking === "serial" ? "One per unit, separated by commas." : "The batch number of what is on hand."}</p>
          {said("batch")}
        </div>
        <div hidden={tracking !== "batch"}>
          <label className="field-label" htmlFor={`${id}-expires`}>Expires on</label>
          <DateInput className={cls("expires_on")} id={`${id}-expires`} name="opening.expires_on" aria-invalid={bad("expires_on") || undefined} />
          {said("expires_on")}
        </div>
      </div>
    </fieldset>
  );
}
