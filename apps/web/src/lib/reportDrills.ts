/*
 * Where an amount on each report leads: the lines it is made of, filtered as the report counted them, so the page
 * that opens shows the same total. One builder per report, each a pure function of the row and the report's filters.
 * (The profit and loss, balance sheet and trial balance use ledgerHref directly; the columns view lib/pnlColumns.)
 */

import { ledgerHref, NONE, type LedgerAccountType, type LeaveOut } from "./drill";
import type { Dims } from "./dims";

type Range = { from?: string | null; to?: string | null };

/** The most accounts one ledger link may name (the API's LedgerFilter::MAX_ACCOUNTS). */
export const MAX_DRILL_ACCOUNTS = 200;

/** What the cash flow statement leaves out of every movement: year-end closing, revaluations (no cash in them), the opening position. */
const CASH_FLOW_LEAVES_OUT: LeaveOut[] = ["closing", "revaluation", "opening"];

/**
 * A line of the cash flow statement.
 *   Indirect method: a line is one account's movement in the period, its sign turned (a rise in what customers owe
 *   uses cash), so it opens that account's ledger for the period: the "Change in the period" there is the same figure,
 *   as a debit or a credit. Net profit, the revaluation add-back and the cash at the start are worked out, not listed.
 *   Direct method: a line is the other side of every entry that moved cash, over several accounts: it opens those
 *   accounts, only the entries that moved cash.
 */
export function cashFlowHref(line: { key: string; code?: string }, o: { direct: boolean; range: Range; dims: Dims; back: string; accounts?: string[] }): string | null {
  if (o.direct) {
    const codes = [...new Set(o.accounts ?? [])];
    if (codes.length === 0 || codes.length > MAX_DRILL_ACCOUNTS) return null;
    return ledgerHref({ codes, ...o.range, movedCash: true, leaveOut: ["opening"], back: o.back });
  }
  if (!line.code) return null;
  return ledgerHref({ code: line.code, ...o.range, dims: o.dims, leaveOut: CASH_FLOW_LEAVES_OUT, back: o.back });
}

/**
 * An equity account on the statement of changes in equity. Its movement: the account's lines of the period, without
 * year-end closing and the opening position (as the statement counts it). Its balance at the end: every line up to
 * that day, without year-end closing. (The balance at the start counts opening balances dated inside the period, which
 * no one list of lines shows: it stays a plain figure.)
 */
export function equityHref(column: "movement" | "closing", code: string, range: Range, back: string): string {
  return column === "movement"
    ? ledgerHref({ code, from: range.from, to: range.to, leaveOut: ["closing", "opening"], back })
    : ledgerHref({ code, to: range.to, leaveOut: ["closing"], back });
}

const DIMENSION_FIGURES: Record<"income" | "cost_of_sales" | "expenses" | "profit", LedgerAccountType> = {
  income: "income", cost_of_sales: "cost_of_sales", expenses: "other_expenses", profit: "income_and_expenses",
};

/** A figure of the profit by location, class or project: the accounts of that kind, the lines with that tag (or with none). */
export function dimensionHref(kind: string, id: string | null, figure: keyof typeof DIMENSION_FIGURES, range: Range, back: string): string | null {
  if (kind !== "location" && kind !== "class" && kind !== "project") return null;
  return ledgerHref({ accountType: DIMENSION_FIGURES[figure], ...range, dims: { [`${kind}_id`]: id ?? NONE }, leaveOut: ["closing"], back });
}

/**
 * A row's total on the custom report: the ledger narrowed to the row (an account, a type of account, a customer or
 * supplier, a project, location or class; the lines with none for the "not tagged" row) and to the report's filters,
 * year-end closing left out. A month's or quarter's cell stays a plain figure: the API cuts the columns, not the page.
 */
export function customHref(o: { rows: string; account_type?: string; project_id?: string; location_id?: string; class_id?: string },
  row: { key: string | null; code?: string | null }, range: Range, back: string): string | null {
  const dims: Dims & { project_id?: string } = { class_id: o.class_id, location_id: o.location_id, project_id: o.project_id };
  const type = (v: string | null | undefined) => (v === "asset" || v === "liability" || v === "equity" || v === "income" || v === "expense" ? v : undefined);
  const base = { ...range, leaveOut: ["closing"] as LeaveOut[], back };
  switch (o.rows) {
    case "account": return row.code ? ledgerHref({ ...base, code: row.code, dims }) : null;
    case "account_type": return type(row.key) ? ledgerHref({ ...base, accountType: type(row.key), dims }) : null;
    case "contact": return ledgerHref({ ...base, accountType: type(o.account_type), contact: row.key ?? NONE, dims });
    case "project": case "location": case "class":
      return ledgerHref({ ...base, accountType: type(o.account_type), dims: { ...dims, [`${o.rows}_id`]: row.key ?? NONE } });
    default: return null;
  }
}

/**
 * An actual on budget vs actuals: the account's lines from the first day of the first period to the last day of the
 * last, for the location, class or project the report is of, year-end closing left out as the report leaves it.
 */
export function budgetActualHref(code: string, periods: { start: string; end: string }[], first: number, last: number,
  dimension: { kind: string; id: string } | null, back: string): string | null {
  const from = periods[first - 1]?.start, to = periods[last - 1]?.end;
  if (!from || !to) return null;
  const dims = dimension && (dimension.kind === "location" || dimension.kind === "class" || dimension.kind === "project") ? { [`${dimension.kind}_id`]: dimension.id } : undefined;
  return ledgerHref({ code, from, to, dims, leaveOut: ["closing"], back });
}

/** An account's amount on a project's page: the account's lines tagged with the project, for the page's own period. */
export function projectAccountHref(code: string, projectId: string, range: Range, back: string): string {
  return ledgerHref({ code, ...range, dims: { project_id: projectId }, leaveOut: ["closing"], back });
}
