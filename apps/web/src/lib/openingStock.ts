/* Module 4: what a new stock product has on hand, typed on the form that adds it. The API checks and posts it. */

/**
 * What the form needs to ask for it; absent when the person may not record stock. locked (168): the opening balances
 * are locked, so stock no longer comes in against Opening balance equity: a bill or a stock count brings it in.
 */
export interface OpeningStockChoices { warehouses: { id: string; name: string; main?: boolean }[]; today: string; locked?: boolean }

const bare = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");

/**
 * The API's `opening` for a new product, from the fields of OpeningStock ("opening.quantity", ...). Undefined when it
 * has none: another type of product, or no quantity (or zero) and nothing that says one was meant. A cost typed without a
 * quantity is sent, so that the API says the quantity is missing rather than the cost being lost.
 */
export function openingStock(type: string | undefined, tracking: string | undefined, get: (name: string) => string | undefined): Record<string, string> | undefined {
  if (type !== "inventory") return undefined;
  const quantity = bare(get("opening.quantity"));
  const cost = bare(get("opening.unit_cost"));
  const batch = tracking === "batch" || tracking === "serial" ? get("opening.batch") : undefined;
  if (/^0*\.?0*$/.test(quantity) && (quantity !== "" || (cost === "" && !batch))) return undefined;
  const opening: Record<string, string> = { quantity };
  if (cost !== "") opening.unit_cost = cost;
  if (batch) opening.batch = batch;
  for (const name of ["warehouse_id", "date"]) {
    const value = get(`opening.${name}`);
    if (value) opening[name] = value;
  }
  const expires = get("opening.expires_on");
  if (tracking === "batch" && batch && expires) opening.expires_on = expires;
  return opening;
}
