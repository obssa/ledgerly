"use server";

import { ApiError, isDemoMode, ledgerly } from "@/lib/api";
import { getSession } from "@/lib/session";
import type { OnHand } from "@/lib/onHand";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What products have on hand in a warehouse, for a form's "5.00 on hand in Main warehouse", by item id. Empty when the
 * person may not see stock or the API refuses: the form then says nothing, and saving checks everything again. Read only.
 */
export async function stockOnHand(warehouseId: string, itemIds: string[]): Promise<Record<string, OnHand>> {
  if (isDemoMode() || !UUID.test(warehouseId) || !Array.isArray(itemIds)) return {};
  const ids = [...new Set(itemIds)].filter((id) => typeof id === "string" && UUID.test(id)).slice(0, 200);
  if (ids.length === 0) return {};
  const { token, companyId } = await getSession();
  if (!token || !companyId) return {};
  try {
    const { data } = await ledgerly.stockOnHand(warehouseId, ids, { token, companyId });
    return Array.isArray(data) ? {} : data;
  } catch (error) {
    if (error instanceof ApiError) return {};
    throw error;
  }
}
