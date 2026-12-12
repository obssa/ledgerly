"use client";

import { useEffect, useState } from "react";
import { stockOnHand } from "@/app/(app)/stock-actions";
import { formatAmount } from "@/lib/format";
import { isShort, type OnHand } from "@/lib/onHand";

/**
 * What the products on a form have on hand in a warehouse, by item id: asked again when the warehouse or the products
 * change. Nothing while it is asked, for a person who may not see stock, or when the API does not answer.
 */
export function useStockOnHand(warehouseId: string, itemIds: string[]): Record<string, OnHand> {
  const ids = [...new Set(itemIds)].sort().join(",");
  const key = warehouseId && ids ? `${warehouseId}|${ids}` : "";
  const [found, setFound] = useState<{ key: string; data: Record<string, OnHand> }>({ key: "", data: {} });
  useEffect(() => {
    if (!key) return;
    let gone = false;
    stockOnHand(warehouseId, ids.split(",")).then((data) => { if (!gone) setFound({ key, data }); }).catch(() => undefined);
    return () => { gone = true; };
  }, [key, warehouseId, ids]);
  return found.key === key ? found.data : {};
}

/**
 * Under a product on a form: what is on hand in the warehouse chosen, in words; in amber when the form wants more.
 * `refuses`: this form cannot go through short (a delivery note); the others are saved all the same.
 */
export function OnHandHint({ on, need, unit, warehouse, refuses }: { on: OnHand; need?: string; unit?: string | null; warehouse: string; refuses?: boolean }) {
  const short = isShort(on, need);
  const others = Number(on.elsewhere) > 0;
  return (
    <span role={short ? "status" : undefined} className={`mt-1 block text-[12px] ${short ? "font-semibold text-warn" : "text-muted"}`}>
      {short && `Not enough: ${formatAmount(need ?? "0")} needed. `}
      {formatAmount(on.on_hand)}{unit ? ` ${unit}` : ""} on hand in {warehouse}
      {others && `, ${formatAmount(on.elsewhere)} in other warehouses`}
      {Number(on.reserved) > 0 && `, ${formatAmount(on.reserved)} reserved on sales orders`}.
      {short && refuses && " Lower the quantity, or record the stock first."}
    </span>
  );
}
