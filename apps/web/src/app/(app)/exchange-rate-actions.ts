"use server";

import { ApiError, isDemoMode, ledgerly } from "@/lib/api";
import { getSession } from "@/lib/session";

/**
 * The company's rate for a currency on a day, for a form's "1 USD = … ETB" (QuickBooks fills it the same way): the
 * newest rate on that day or up to a week before, or null when there is none (the person types one). Read only.
 */
export async function rateFor(currency: string, date: string): Promise<{ rate: string | null; rate_date: string | null }> {
  const none = { rate: null, rate_date: null };
  if (isDemoMode() || !/^[A-Z]{3}$/.test(currency) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return none;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return none;
  try {
    const r = await ledgerly.rateFor(currency, date, { token, companyId });
    return { rate: r.rate, rate_date: r.rate_date };
  } catch (error) {
    if (error instanceof ApiError) return none;
    throw error;
  }
}
