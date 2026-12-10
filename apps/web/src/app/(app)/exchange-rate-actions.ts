"use server";

import { ApiError, isDemoMode, ledgerly } from "@/lib/api";
import { NO_RATE, type FoundRate } from "@/lib/rateHint";
import { getSession } from "@/lib/session";

/**
 * The rate a document in a currency takes on a day, for a form's "1 USD = … ETB": the company's own rate of that
 * day, else the official rate its source published (the newest on that day or up to a week before), else the
 * company's newest of that week; with whose it is and, for an official one, its source. Null when there is none (the
 * person types one). Read only.
 */
export async function rateFor(currency: string, date: string): Promise<FoundRate> {
  const none = NO_RATE;
  if (isDemoMode() || !/^[A-Z]{3}$/.test(currency) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return none;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return none;
  try {
    const r = await ledgerly.rateFor(currency, date, { token, companyId });
    return { rate: r.rate, rate_date: r.rate_date, origin: r.origin ?? null, source_label: r.source_label ?? null, reference: r.reference ?? false };
  } catch (error) {
    if (error instanceof ApiError) return none;
    throw error;
  }
}
