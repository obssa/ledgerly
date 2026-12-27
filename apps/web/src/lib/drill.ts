/* The drill-down: from an amount on a report to the lines it is made of, and the way back. */

import { OPEN_FROM, OPEN_TO } from "./periodParams";
import type { Dims } from "./dims";
import { pickSource } from "./journalSources";

/** What a statement leaves out of its movements, and the ledger then leaves out too (the API's ReportFilter::LEAVE_OUT). */
export const LEAVE_OUT = ["closing", "revaluation", "opening"] as const;
export type LeaveOut = (typeof LEAVE_OUT)[number];

/** A kind of account: a type, or a section of the profit and loss (the API's ReportFilter::ACCOUNT_TYPES). */
export const LEDGER_ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense", "cost_of_sales", "other_expenses", "income_and_expenses"] as const;
export type LedgerAccountType = (typeof LEDGER_ACCOUNT_TYPES)[number];

/** "The lines with none" of a customer or supplier, location, class or project. */
export const NONE = "none";

export interface LedgerDrill {
  /** One account, by its code (or, where a report has no code, by its id). */
  code?: string;
  id?: string;
  /** Several accounts, by their codes (a line of the cash flow statement). */
  codes?: string[];
  /** Every account of a kind (a row of the profit by location). */
  accountType?: LedgerAccountType;
  from?: string | null;
  to?: string | null;
  /** The report's class, location and project: an id, or NONE for the lines with none. */
  dims?: Dims & { project_id?: string };
  /** A customer or supplier (an id, or NONE), a tag, a kind of entry. */
  contact?: string;
  tag?: string;
  source?: string;
  leaveOut?: readonly LeaveOut[];
  /** Only the entries that moved a cash, bank or mobile-money account. */
  movedCash?: boolean;
  back?: string;
  subs?: boolean;
}

/**
 * The general ledger behind an amount: its account (by code), accounts or kind of account, for a period, with the
 * report's own filters, and the report to come back to. An open end (All dates, a balance at a date) is left open.
 */
export function ledgerHref(o: LedgerDrill): string {
  const q = new URLSearchParams();
  if (o.id) q.set("account_id", o.id);
  else if (o.code) q.set("account_code", o.code);
  else if (o.codes?.length) q.set("account_codes", o.codes.join(","));
  if (o.accountType) q.set("account_type", o.accountType);
  q.set("range", "custom");
  // A parent's total: the parent with its sub-accounts.
  if (o.subs) q.set("subs", "1");
  if (o.from && o.from > OPEN_FROM) q.set("from", o.from);
  if (o.to && o.to < OPEN_TO) q.set("to", o.to);
  if (o.dims?.class_id) q.set("class_id", o.dims.class_id);
  if (o.dims?.location_id) q.set("location_id", o.dims.location_id);
  if (o.dims?.project_id) q.set("project_id", o.dims.project_id);
  if (o.contact) q.set("contact_id", o.contact);
  if (o.tag) q.set("tag_id", o.tag);
  if (o.source) q.set("source", o.source);
  if (o.leaveOut?.length) q.set("leave_out", o.leaveOut.join(","));
  if (o.movedCash) q.set("moved_cash", "1");
  if (o.back) q.set("back", o.back);
  return `/reports/general-ledger?${q}`;
}

type Query = Record<string, string | string[] | undefined>;
const one = (q: Query, k: string) => (typeof q[k] === "string" && q[k] !== "" ? (q[k] as string) : undefined);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9._-]{1,20}$/;
const idOrNone = (v: string | undefined) => (v !== undefined && (v === NONE || UUID.test(v)) ? v : undefined);

/** The general ledger's own filters, as its address carries them and its API takes them: anything else is left out. */
export interface LedgerFilters {
  account_id?: string; account_code?: string; account_codes?: string; account_type?: LedgerAccountType; subs?: "1";
  location_id?: string; class_id?: string; project_id?: string; contact_id?: string; tag_id?: string; source?: string;
  leave_out?: string; moved_cash?: "1";
}

/** Read from the page's address. One way to name the accounts at most: an id, else a code, else a list of codes. */
export function ledgerFilters(q: Query): LedgerFilters {
  const id = one(q, "account_id"), code = one(q, "account_code"), codes = one(q, "account_codes"), type = one(q, "account_type");
  const account_id = id && UUID.test(id) ? id : undefined;
  const account_code = !account_id && code && CODE.test(code) ? code : undefined;
  const list = !account_id && !account_code && codes ? [...new Set(codes.split(","))].filter((c) => CODE.test(c)) : [];
  const out = (one(q, "leave_out") ?? "").split(",").filter((v): v is LeaveOut => (LEAVE_OUT as readonly string[]).includes(v));
  const tag = one(q, "tag_id"), source = one(q, "source");
  const f: LedgerFilters = {
    account_id, account_code, account_codes: list.length ? list.join(",") : undefined,
    account_type: (LEDGER_ACCOUNT_TYPES as readonly string[]).includes(type ?? "") ? (type as LedgerAccountType) : undefined,
    subs: (account_id || account_code) && one(q, "subs") === "1" ? "1" : undefined,
    location_id: idOrNone(one(q, "location_id")), class_id: idOrNone(one(q, "class_id")), project_id: idOrNone(one(q, "project_id")),
    contact_id: idOrNone(one(q, "contact_id")), tag_id: tag && UUID.test(tag) ? tag : undefined,
    source: pickSource(source),
    leave_out: out.length ? [...new Set(out)].join(",") : undefined, moved_cash: one(q, "moved_cash") === "1" ? "1" : undefined,
  };
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as LedgerFilters;
}

export const ACCOUNT_TYPE_WORDS: Record<LedgerAccountType, string> = {
  asset: "Asset accounts", liability: "Liability accounts", equity: "Equity accounts", income: "Income accounts", expense: "Expense accounts",
  cost_of_sales: "Cost of sales accounts", other_expenses: "Expense accounts other than cost of sales", income_and_expenses: "Income and expense accounts",
};
export const LEAVE_OUT_WORDS: Record<LeaveOut, string> = {
  closing: "Without year-end closing entries", revaluation: "Without revaluations of fixed assets", opening: "Without the opening position",
};

export interface LedgerChip { key: string; label: string; clears: (keyof LedgerFilters)[] }

/**
 * The filters a drill-down set, in words, each with the fields that taking it away clears: the page shows them as
 * chips, so it is plain why the list is short. The account, the sub-accounts and the dimensions with a value have
 * their own fields on the page and are not repeated here.
 */
export function ledgerChips(f: LedgerFilters, names: { contact?: string | null; tag?: string | null; source?: (type: string) => string } = {}): LedgerChip[] {
  const chips: LedgerChip[] = [];
  if (f.account_codes) chips.push({ key: "account_codes", label: `Accounts ${f.account_codes.split(",").join(", ")}`, clears: ["account_codes"] });
  if (f.account_type) chips.push({ key: "account_type", label: ACCOUNT_TYPE_WORDS[f.account_type], clears: ["account_type"] });
  if (f.contact_id) chips.push({ key: "contact_id", label: f.contact_id === NONE ? "No customer or supplier" : `Name: ${names.contact ?? "one customer or supplier"}`, clears: ["contact_id"] });
  if (f.tag_id) chips.push({ key: "tag_id", label: `Tag: ${names.tag ?? "one tag"}`, clears: ["tag_id"] });
  if (f.source) chips.push({ key: "source", label: `Only: ${names.source?.(f.source) ?? f.source}`, clears: ["source"] });
  for (const [k, word] of [["location_id", "location"], ["class_id", "class"], ["project_id", "project"]] as const) {
    if (f[k] === NONE) chips.push({ key: k, label: `No ${word}`, clears: [k] });
  }
  for (const v of (f.leave_out ?? "").split(",").filter(Boolean) as LeaveOut[]) chips.push({ key: `leave_out:${v}`, label: LEAVE_OUT_WORDS[v], clears: [] });
  if (f.moved_cash) chips.push({ key: "moved_cash", label: "Only entries that moved cash", clears: ["moved_cash"] });
  return chips;
}

/** The filters without one chip's (a chip of leave_out takes only its own word away). */
export function withoutChip(f: LedgerFilters, chip: LedgerChip): LedgerFilters {
  const next: LedgerFilters = { ...f };
  for (const k of chip.clears) delete next[k];
  if (chip.key.startsWith("leave_out:")) {
    const rest = (f.leave_out ?? "").split(",").filter((v) => v && v !== chip.key.slice("leave_out:".length));
    if (rest.length) next.leave_out = rest.join(","); else delete next.leave_out;
  }
  return next;
}

/**
 * Where "Back to the report" may go: a page of this app that an amount can be clicked on (a report, a statement, a
 * project, the bank, tax or stock pages), by its path. Nothing else: never another site, never a path outside the list.
 */
export const safeBack = (v: unknown): string | null =>
  typeof v === "string" && /^\/(reports|projects|banking|tax|inventory|customers|suppliers|budgets)(\/[A-Za-z0-9-]+)*(\?[^\s<>"'\\]*)?$/.test(v) ? v : null;

const BACK_WORDS: [RegExp, string][] = [
  [/^\/reports$/, "the profit and loss"], [/^\/reports\/balance-sheet$/, "the balance sheet"], [/^\/reports\/trial-balance$/, "the trial balance"],
  [/^\/reports\/cash-flow$/, "the cash flow statement"], [/^\/reports\/changes-in-equity$/, "the changes in equity"],
  [/^\/reports\/budget-vs-actuals$/, "budget vs actuals"], [/^\/reports\/by-tag$/, "profit by tag"],
  [/^\/reports\/profit-by-dimension$/, "profit by location, class or project"], [/^\/reports\/custom$/, "the custom report"],
  [/^\/reports\/ar-ageing$/, "the receivables ageing"], [/^\/reports\/ap-ageing$/, "the payables ageing"],
  [/^\/reports\/sales$/, "the sales report"], [/^\/reports\/purchases$/, "the purchases report"],
  [/^\/reports\/inventory-valuation$/, "the stock valuation"], [/^\/reports\/stock-movement$/, "the stock movement"], [/^\/reports\/stock-ageing$/, "the stock ageing"],
  [/^\/reports\/cash-forecast$/, "the cash forecast"], [/^\/reports\/payables-receivables-check$/, "the payables and receivables check"],
  [/^\/reports\/exchange-gains(\/[a-z]+)?$/, "the exchange gains"], [/^\/reports\/general-ledger$/, "the general ledger"],
  [/^\/projects\/[A-Za-z0-9-]+/, "the project"], [/^\/tax/, "the tax worksheet"], [/^\/banking/, "the bank account"], [/^\/inventory/, "stock"],
  [/^\/(customers|suppliers)\//, "the statement"], [/^\/budgets/, "the budget"],
];

/** "Back to the balance sheet": the page a safe way back leads to, in words. */
export function backLabel(back: string): string {
  const path = back.split("?")[0];
  return `Back to ${BACK_WORDS.find(([re]) => re.test(path))?.[1] ?? "the report"}`;
}

/** An address with the way back on it (for a list, a statement or a bin card an amount opens). */
export function withBack(href: string, back?: string | null): string {
  if (!back) return href;
  return `${href}${href.includes("?") ? "&" : "?"}back=${encodeURIComponent(back)}`;
}
