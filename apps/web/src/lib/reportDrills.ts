/*
 * Where an amount on each report leads: the lines it is made of, filtered as the report counted them, so the page
 * that opens shows the same total. One builder per report, each a pure function of the row and the report's filters.
 * (The profit and loss, balance sheet and trial balance use ledgerHref directly; the columns view lib/pnlColumns.)
 */

import { ledgerHref, NONE, type LedgerAccountType, type LeaveOut } from "./drill";
import type { Dims } from "./dims";
import { withBack } from "./drill";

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
export function cashFlowHref(line: { key: string; code?: string }, o: { direct: boolean; range: Range; dims: Dims & { project_id?: string }; source?: string; back: string; accounts?: string[] }): string | null {
  // The statement's Filter (step 12): the lines of a type, location, class or project it counted.
  const counted = { dims: o.dims, ...(o.source ? { source: o.source } : {}) };
  if (o.direct) {
    const codes = [...new Set(o.accounts ?? [])];
    if (codes.length === 0 || codes.length > MAX_DRILL_ACCOUNTS) return null;
    return ledgerHref({ codes, ...o.range, ...counted, movedCash: true, leaveOut: ["opening"], back: o.back });
  }
  if (!line.code) return null;
  return ledgerHref({ code: line.code, ...o.range, ...counted, leaveOut: CASH_FLOW_LEAVES_OUT, back: o.back });
}

/**
 * An equity account on the statement of changes in equity. Its movement: the account's lines of the period, without
 * year-end closing and the opening position (as the statement counts it). Its balance at the end: every line up to
 * that day, without year-end closing. (The balance at the start counts opening balances dated inside the period, which
 * no one list of lines shows: it stays a plain figure.)
 */
export function equityHref(column: "movement" | "closing", code: string, range: Range, back: string,
  counted: { dims?: Dims & { project_id?: string }; source?: string } = {}): string {
  return column === "movement"
    ? ledgerHref({ code, from: range.from, to: range.to, ...counted, leaveOut: ["closing", "opening"], back })
    : ledgerHref({ code, to: range.to, ...counted, leaveOut: ["closing"], back });
}

const DIMENSION_FIGURES: Record<"income" | "cost_of_sales" | "expenses" | "profit", LedgerAccountType> = {
  income: "income", cost_of_sales: "cost_of_sales", expenses: "other_expenses", profit: "income_and_expenses",
};

/** A figure of the profit by location, class or project: the accounts of that kind, the lines with that tag (or with none). */
export function dimensionHref(kind: string, id: string | null, figure: keyof typeof DIMENSION_FIGURES, range: Range, back: string,
  /** The report's Filter (step 12): the other dimensions and a tag ride along; narrowed to some accounts, a figure stays plain. */
  also: { dims?: Dims & { project_id?: string }; tag?: string; accounts?: boolean } = {}): string | null {
  if (kind !== "location" && kind !== "class" && kind !== "project") return null;
  if (also.accounts) return null;
  return ledgerHref({ accountType: DIMENSION_FIGURES[figure], ...range, dims: { ...also.dims, [`${kind}_id`]: id ?? NONE }, ...(also.tag ? { tag: also.tag } : {}), leaveOut: ["closing"], back });
}

/**
 * A row's total on the custom report: the ledger narrowed to the row (an account, a type of account, a customer or
 * supplier, a project, location or class; the lines with none for the "not tagged" row) and to the report's filters,
 * year-end closing left out. A month's or quarter's cell stays a plain figure: the API cuts the columns, not the page.
 */
export function customHref(o: { rows: string; account_type?: string; project_id?: string; location_id?: string; class_id?: string; tag_id?: string },
  row: { key: string | null; code?: string | null }, range: Range, back: string): string | null {
  const dims: Dims & { project_id?: string } = { class_id: o.class_id, location_id: o.location_id, project_id: o.project_id };
  const type = (v: string | null | undefined) => (v === "asset" || v === "liability" || v === "equity" || v === "income" || v === "expense" ? v : undefined);
  const base = { ...range, leaveOut: ["closing"] as LeaveOut[], back, ...(o.tag_id ? { tag: o.tag_id } : {}) };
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
  dimension: { kind: string; id: string } | null, back: string, tag?: string): string | null {
  const from = periods[first - 1]?.start, to = periods[last - 1]?.end;
  if (!from || !to) return null;
  const dims = dimension && (dimension.kind === "location" || dimension.kind === "class" || dimension.kind === "project") ? { [`${dimension.kind}_id`]: dimension.id } : undefined;
  // The report's Filter (step 12): a tag rides along.
  return ledgerHref({ code, from, to, dims, ...(tag ? { tag } : {}), leaveOut: ["closing"], back });
}

/** An account's amount on a project's page: the account's lines tagged with the project, for the page's own period. */
export function projectAccountHref(code: string, projectId: string, range: Range, back: string): string {
  return ledgerHref({ code, ...range, dims: { project_id: projectId }, leaveOut: ["closing"], back });
}

/**
 * An amount of the ageing summary: the detail for that customer or supplier, at the same date and with the same
 * periods and filter; a period, Not applied or Other ledger movement narrows it to that column, the row's total to
 * the party alone. The detail then ends in the amount that was clicked.
 */
export function ageingDetailHref(path: "/reports/ar-ageing" | "/reports/ap-ageing", o: { asOf: string; interval: number; periods: number; dims: Record<string, string | undefined> },
  contactId: string, column: string, back: string): string {
  const q = new URLSearchParams({ view: "detail", group: "name", range: "custom", as_of: o.asOf, contact_id: contactId });
  if (column !== "total") q.set("age", column);
  if (o.interval !== 30) q.set("interval", String(o.interval));
  if (o.periods !== 4) q.set("periods", String(o.periods));
  // The summary's Filter (lib/reportFilters.ts): its location, class, names, number, their reference, currency.
  for (const [k, v] of Object.entries(o.dims)) if (v && k !== "contact_id") q.set(k, v);
  return withBack(`${path}?${q}`, back);
}

/**
 * A stock value: the bin card of the item in one warehouse. A value at a date opens the card up to that date, which
 * ends on it ("At the end of the period"); a value at the start of a period opens the card for the period, which
 * starts from it ("Brought forward"). With no one warehouse to open (all warehouses of several), there is no link.
 */
export function binCardHref(itemId: string, warehouseId: string | null | undefined, range: Range, back: string): string | null {
  if (!warehouseId || !range.to) return null;
  const q = new URLSearchParams({ item: itemId, warehouse: warehouseId, range: "custom" });
  if (range.from) q.set("from", range.from);
  q.set("to", range.to);
  return withBack(`/inventory/bin-card?${q}`, back);
}

/** The one warehouse a stock report is of: the one chosen, or the company's only one. */
export const oneWarehouse = (chosen: string | undefined, all: { id: string }[]): string | undefined => chosen ?? (all.length === 1 ? all[0].id : undefined);

/**
 * A line of the unrealized gains: a bank or wallet opens its ledger up to the date (the balance there is the value in
 * the books); an invoice, bill or credit opens the document, a payment not yet applied the payment.
 */
export function unrealizedHref(l: { kind: string; document_id: string | null; payment_id?: string | null; account_id: string }, asOf: string, back: string): string | null {
  if (l.kind === "account") return ledgerHref({ id: l.account_id, to: asOf, back });
  if (l.kind === "customer_credit" && l.payment_id) return `/payments/${encodeURIComponent(l.payment_id)}`;
  if (l.kind === "supplier_advance" && l.payment_id) return `/payments-made/${encodeURIComponent(l.payment_id)}`;
  if ((l.kind === "invoice" || l.kind === "credit_note") && l.document_id) return `/invoices/${encodeURIComponent(l.document_id)}`;
  if ((l.kind === "bill" || l.kind === "vendor_credit") && l.document_id) return `/bills/${encodeURIComponent(l.document_id)}`;
  return null;
}

/** A row's key on the sales or purchases analysis, as its address carries it: an id, a month (YYYY-MM), or "none". */
export const analysisRow = (v: unknown): string | undefined =>
  typeof v === "string" && /^(none|\d{4}-(0[1-9]|1[0-2])|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(v) ? v : undefined;

/**
 * An amount of the sales or purchases analysis: the same report, with the documents behind that row listed under it
 * (the row's customer or supplier, item, salesperson or month; the same period and filter). The list ends in the
 * amount that was clicked. A row of customers has no "none": every document there has a name.
 */
export function analysisRowHref(side: "sales" | "purchases", group: string, query: Record<string, string | undefined>, key: string | null): string | null {
  if (key === null && (group === "contact" || group === "month")) return null;
  const q = new URLSearchParams(Object.entries({ ...query, group, row: key ?? NONE }).filter(([, v]) => v) as [string, string][]);
  return `/reports/${side}?${q}#documents`;
}
