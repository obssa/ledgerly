"use server";

import { ledgerly } from "@/lib/api";
import { EXPORTABLE } from "@/lib/report-exports";
import { COMPARE_FIELDS } from "@/lib/compare";
import { isDate } from "@/lib/reports";
import { getSession } from "@/lib/session";
import { isFilterReport, printFilters } from "@/lib/reportFilters";

/* Module 10: records a report printed or saved as PDF in the audit log (who, when, which report and period, how many rows). */

const POINT_IN_TIME = ["balance-sheet", "trial-balance", "ar-ageing", "ap-ageing", "stock-ageing", "unrealized-gains", "reconciliation", "inventory-valuation",
  "payables-receivables-check"];

export async function recordPrint(report: string, params: Record<string, string | undefined>, rows: number): Promise<void> {
  if (!(EXPORTABLE as readonly string[]).includes(report)) return;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return;
  const word = (v?: string) => (v && /^[a-z_]{1,20}$/.test(v) ? v : undefined);
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);
  const options = Object.fromEntries(Object.entries({ kind: word(params.kind), group: word(params.group), account_id: uuid(params.account_id),
    action: word(params.action), user_id: uuid(params.user_id), warehouse_id: uuid(params.warehouse_id),
    // A reconciliation report, and the list of them as filtered.
    reconciliation_id: uuid(params.reconciliation_id), status: word(params.status),
    // What the page showed: its basis, method, columns and comparisons (each checked against its own list by the API).
    by: word(params.by), pct: params.pct === "1" ? "1" : undefined, basis: word(params.basis), method: word(params.method),
    rows: word(params.rows), codes: params.codes === "hide" ? "hide" : undefined, subs: params.subs === "1" ? "1" : undefined,
    collapse: params.collapse && /^[A-Za-z0-9._,-]{1,400}$/.test(params.collapse) ? params.collapse : undefined,
    ...Object.fromEntries(COMPARE_FIELDS.map((k) => [k, params[k] && /^[A-Za-z0-9_./-]{1,40}$/.test(params[k]!) ? params[k] : undefined])),
    // The Filter bar's choices, as the page read them (lib/reportFilters.ts).
    ...(isFilterReport(report) ? printFilters(report, params) : {}) }).filter(([, v]) => v !== undefined));
  // The trial balance for a period (mode=period) is recorded with its period, not a date.
  const dates = POINT_IN_TIME.includes(report) && !(report === "trial-balance" && params.mode === "period")
    ? { as_of: isDate(params.as_of) ? params.as_of : undefined }
    : { from: isDate(params.from) ? params.from : undefined, to: isDate(params.to) ? params.to : undefined };
  await ledgerly.recordExport({ report, format: "pdf", ...dates, options, rows: Math.max(0, Math.min(1_000_000, Math.floor(rows))) }, { token, companyId });
}
