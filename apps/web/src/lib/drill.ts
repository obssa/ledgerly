/* The drill-down: from an amount on a report to the transactions behind it. */

import { OPEN_FROM, OPEN_TO } from "./periodParams";
import type { Dims } from "./dims";

/**
 * The general ledger of one account (by its code) for a period, with the report's class and location, and the report
 * to come back to. An open end (All dates, a balance at a date) is left open.
 */
export function ledgerHref(o: { code: string; from?: string | null; to?: string | null; dims?: Dims; back?: string; subs?: boolean }): string {
  const q = new URLSearchParams({ account_code: o.code, range: "custom" });
  // A parent's total: the parent with its sub-accounts.
  if (o.subs) q.set("subs", "1");
  if (o.from && o.from > OPEN_FROM) q.set("from", o.from);
  if (o.to && o.to < OPEN_TO) q.set("to", o.to);
  if (o.dims?.class_id) q.set("class_id", o.dims.class_id);
  if (o.dims?.location_id) q.set("location_id", o.dims.location_id);
  if (o.back) q.set("back", o.back);
  return `/reports/general-ledger?${q}`;
}

/** Where "Back to the report" may go: a report of this app, nothing else. */
export const safeBack = (v: unknown): string | null =>
  typeof v === "string" && /^\/reports(\/[a-z-]+)*(\?[^\s<>"']*)?$/.test(v) && !v.startsWith("//") ? v : null;
