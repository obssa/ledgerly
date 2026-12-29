/*
 * The reports' Filter bar (step 11; every report since step 12): one registry of which filters each report takes, as
 * the API's Reports/ReportFilter::TAKES has them, and how each one is read from the address, sent to the API, shown as a
 * chip with a cross, and carried by the export, print, Customize, saved reports and the printed header. Every place
 * reads this list, so a filter is never shown on the page and lost on the way out (lib/reportFilters.test.ts walks it).
 */

import { ACCOUNT_TYPE_WORDS, LEAVE_OUT, LEAVE_OUT_WORDS, LEDGER_ACCOUNT_TYPES, NONE, type LeaveOut, type LedgerAccountType } from "./drill";
import { SOURCE_FILTERS, sourceFilterLabel } from "./journalSources";
import { methodLabel } from "./docStatus";
import { parse } from "./decimal";
import { formatAmount } from "./format";
import type { ReportFilterChoices } from "./data";

type Query = Record<string, string | string[] | undefined | null>;

/** The Filter bar's fields, in the order the page shows them and an address lists them. */
export const FILTER_KEYS = ["number", "ref", "account_ids", "subs", "account_type", "names", "source", "words", "amount_min", "amount_max",
  "currency", "payment_method", "payment_method_id", "location_id", "class_id", "project_id", "tag_id", "created_by",
  // Step 12: a range of account codes; one item, warehouse or salesperson; a tax worksheet's side, rate and name.
  "account_from", "account_to", "item_id", "warehouse_id", "salesperson_id", "side", "rate", "party"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

/** What an amount's drill-down narrows the general ledger by, besides the Filter bar's own (lib/drill.ts ledgerHref). */
export const DRILL_KEYS = ["account_id", "account_code", "account_codes", "contact_id", "leave_out", "moved_cash"] as const;
export type DrillKey = (typeof DRILL_KEYS)[number];
export type AnyFilterKey = FilterKey | DrillKey;

/** Each filter's value as the address and the API carry it: a list is comma-separated. */
export type Filters = Partial<Record<AnyFilterKey, string>>;

const LEDGER: readonly FilterKey[] = ["number", "ref", "account_ids", "subs", "account_type", "names", "source", "words", "amount_min", "amount_max",
  "currency", "payment_method", "payment_method_id", "location_id", "class_id", "project_id", "tag_id", "created_by"];
const DOCUMENTS: readonly FilterKey[] = ["number", "ref", "account_ids", "subs", "names", "words", "amount_min", "amount_max", "currency",
  "location_id", "class_id", "project_id", "tag_id", "created_by"];
/** A payment carries no memo, location, class, project or tag. */
const PAYMENTS: readonly FilterKey[] = ["number", "ref", "account_ids", "subs", "names", "amount_min", "amount_max", "currency", "payment_method",
  "payment_method_id", "created_by"];

// Step 12: the rest of the reports.
/** The financial statements: which accounts are shown, which lines are counted. Never one document: Find a number. */
const STATEMENTS: readonly FilterKey[] = ["account_type", "account_from", "account_to", "source", "location_id", "class_id", "project_id"];
const AGEING: readonly FilterKey[] = ["number", "ref", "names", "currency", "location_id", "class_id"];
/** A customer's or supplier's statement, a bank register, the realized exchange gains: their lines. */
const REGISTER: readonly FilterKey[] = ["number", "source", "words", "amount_min", "amount_max"];
const SALES: readonly FilterKey[] = ["number", "names", "item_id", "salesperson_id", "location_id", "class_id"];
const PURCHASES: readonly FilterKey[] = ["number", "names", "item_id", "location_id", "class_id"];
const STOCK: readonly FilterKey[] = ["item_id", "warehouse_id"];
const ANALYSIS: readonly FilterKey[] = ["account_ids", "subs", "location_id", "class_id", "project_id", "tag_id"];
const BUDGET: readonly FilterKey[] = ["account_ids", "subs", "tag_id"];
const WORDS: readonly FilterKey[] = ["words"];
/** The tax worksheet's documents: a side and a rate (a rate's amount opens them), a name or TIN, a number. In the web. */
const TAX: readonly FilterKey[] = ["side", "rate", "party", "number"];

/** A report of the registry: see FILTER_REPORTS. */
export interface FilterReportEntry {
  /** The API's name of it (ReportFilter::TAKES); null when the web filters what the API sends (the tax worksheet). */
  api: string | null;
  takes: readonly FilterKey[];
  drill: readonly DrillKey[];
  /** Whether it can be saved (the database's list of saved reports, 045). */
  saved: boolean;
  /** False when a location, class, project or name is taken by its id only, never "none" (ReportFilter::NO_NONE). */
  none?: boolean;
  /** False when it has no export (a bank account's register is printed from its page). */
  export?: boolean;
  /** Fields of a filter's name the report uses for itself (a statement's customer; the ageing detail's one customer). */
  own?: readonly AnyFilterKey[];
}

/**
 * Every report with the Filter bar, by its page's name: the API's name for each (ReportFilter::TAKES), the filters it
 * takes, the drill-down's fields it takes too, and whether it can be saved (the journal cannot: the database's list of
 * saved reports does not have it, 045).
 */
export const FILTER_REPORTS = {
  "general-ledger": { api: "general-ledger", takes: LEDGER, drill: DRILL_KEYS, saved: true },
  journal: { api: "journal", takes: LEDGER, drill: [], saved: false },
  "transaction-list": { api: "transactions", takes: LEDGER, drill: [], saved: true },
  "invoice-list": { api: "invoices", takes: DOCUMENTS, drill: [], saved: true },
  "open-invoices": { api: "open_invoices", takes: DOCUMENTS, drill: [], saved: true },
  "bill-list": { api: "bills", takes: DOCUMENTS, drill: [], saved: true },
  "unpaid-bills": { api: "unpaid_bills", takes: DOCUMENTS, drill: [], saved: true },
  "payments-received": { api: "payments_received", takes: PAYMENTS, drill: [], saved: true },
  "payments-made": { api: "payments_made", takes: PAYMENTS, drill: [], saved: true },
  "trial-balance": { api: "trial-balance", takes: STATEMENTS, drill: [], saved: true, none: false },
  "balance-sheet": { api: "balance-sheet", takes: STATEMENTS, drill: [], saved: true, none: false },
  "profit-and-loss": { api: "profit-and-loss", takes: STATEMENTS, drill: [], saved: true, none: false },
  "cash-flow": { api: "cash-flow", takes: STATEMENTS, drill: [], saved: true, none: false },
  "changes-in-equity": { api: "changes-in-equity", takes: STATEMENTS, drill: [], saved: true, none: false },
  "ar-ageing": { api: "ar-ageing", takes: AGEING, drill: [], saved: true, none: false, own: ["contact_id"] },
  "ap-ageing": { api: "ap-ageing", takes: AGEING, drill: [], saved: true, none: false, own: ["contact_id"] },
  "customer-statement": { api: "customer-statement", takes: REGISTER, drill: [], saved: false, own: ["contact_id"] },
  "supplier-statement": { api: "supplier-statement", takes: REGISTER, drill: [], saved: false, own: ["contact_id"] },
  "bank-register": { api: "bank-register", takes: REGISTER, drill: [], saved: false, export: false },
  "realized-gains": { api: "realized-gains", takes: REGISTER, drill: [], saved: false },
  sales: { api: "sales", takes: SALES, drill: [], saved: true, none: false },
  purchases: { api: "purchases", takes: PURCHASES, drill: [], saved: true, none: false },
  "stock-movement": { api: "stock-movement", takes: STOCK, drill: [], saved: true },
  "stock-ageing": { api: "stock-ageing", takes: STOCK, drill: [], saved: true },
  "inventory-valuation": { api: "inventory-valuation", takes: STOCK, drill: [], saved: true },
  "by-tag": { api: "by-tag", takes: ANALYSIS, drill: [], saved: false },
  "profit-by-dimension": { api: "profit-by-dimension", takes: ANALYSIS, drill: [], saved: true },
  custom: { api: "custom", takes: [...ANALYSIS, "account_type"], drill: [], saved: true },
  "budget-vs-actuals": { api: "budget-vs-actuals", takes: BUDGET, drill: [], saved: false },
  "audit-log": { api: "audit-log", takes: WORDS, drill: [], saved: false },
  changes: { api: "changes", takes: WORDS, drill: [], saved: false },
  "tax-worksheet": { api: null, takes: TAX, drill: [], saved: false },
} as const satisfies Record<string, FilterReportEntry>;
export type FilterReport = keyof typeof FILTER_REPORTS;
export const isFilterReport = (v: unknown): v is FilterReport => typeof v === "string" && v in FILTER_REPORTS;
/** A report's entry, every flag readable (the optional ones have their defaults: "none" offered, an export). */
export const filterReport = (report: FilterReport): Required<FilterReportEntry> =>
  ({ none: true, export: true, own: [], ...(FILTER_REPORTS[report] as FilterReportEntry) });

/** Every field a report is filtered by: the Filter bar's, then the drill-down's. */
export const fieldsOf = (report: FilterReport): AnyFilterKey[] => [...FILTER_REPORTS[report].takes, ...FILTER_REPORTS[report].drill];
export const takes = (report: FilterReport, key: AnyFilterKey): boolean => fieldsOf(report).includes(key);

/** The six kinds, as an older link names a method. The Filter names one of the company's methods, payment_method_id (173). */
export const PAYMENT_METHODS = ["cash", "bank_transfer", "cheque", "card", "mobile_money", "other"] as const;

export const MAX_IDS = 200;
export const MAX_TEXT = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9._-]{1,20}$/;
/** A tax rate's code, or NONE (the lines with no rate). */
const RATE = /^[A-Za-z0-9._-]{1,40}$/;
export const TAX_SIDES = ["sales", "purchases"] as const;
const AMOUNT = /^\d{1,15}(\.\d{1,2})?$/;

/** Every value of a field: repeated (a list's ticked options) or comma-separated (an address). */
function values(q: Query, k: string): string[] {
  const v = q[k];
  const raw = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  return [...new Set(raw.flatMap((s) => s.split(",")).map((s) => s.trim()).filter(Boolean))];
}
const first = (q: Query, k: string): string | undefined => {
  const v = q[k];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : undefined;
};
const list = (vs: string[], ok: (v: string) => boolean) => {
  const kept = vs.filter(ok).slice(0, MAX_IDS);
  return kept.length ? kept.join(",") : undefined;
};
const idOrNone = (v: string) => v === NONE || UUID.test(v);
/** An amount as typed ("10,000.00", "10 000"): its digits and decimal point. */
export function amountOf(v: string | undefined): string | undefined {
  const s = v?.replace(/[,\s]/g, "");
  return s && AMOUNT.test(s) ? s : undefined;
}

/**
 * The filters of an address for a report: only the ones it takes, each in the form the API takes (an id, a key of its
 * list, a decimal amount, typed words), anything else left out. A list's older link (`contact_id` on an invoice list,
 * as the assistant's links name one customer) is read as the Filter's Name.
 */
export function pickFilters(report: FilterReport, q: Query): Filters {
  const f: Filters = {};
  const text = (k: string) => first(q, k)?.slice(0, MAX_TEXT);
  const one = (k: string, ok: (v: string) => boolean) => { const v = first(q, k); return v && ok(v) ? v : undefined; };
  // A report of NO_NONE takes a location, class, project or name by its id only.
  const entry = filterReport(report);
  const dim = entry.none ? idOrNone : (v: string) => UUID.test(v);
  // An older link's one customer (contact_id) is the Filter's Name, unless the report keeps contact_id for itself.
  const older = report !== "general-ledger" && !entry.own.includes("contact_id") ? values(q, "contact_id") : [];
  const read: Record<AnyFilterKey, () => string | undefined> = {
    number: () => text("number"),
    ref: () => text("ref"),
    account_ids: () => list(values(q, "account_ids"), (v) => UUID.test(v)),
    subs: () => (first(q, "subs") === "1" ? "1" : undefined),
    account_type: () => one("account_type", (v) => (LEDGER_ACCOUNT_TYPES as readonly string[]).includes(v)),
    names: () => list(values(q, "names").length ? values(q, "names") : older, dim),
    source: () => list(values(q, "source"), (v) => SOURCE_FILTERS.some(([key]) => key === v)),
    words: () => text("words"),
    amount_min: () => amountOf(first(q, "amount_min")),
    amount_max: () => amountOf(first(q, "amount_max")),
    currency: () => one("currency", (v) => /^[A-Za-z]{3}$/.test(v))?.toUpperCase(),
    payment_method: () => one("payment_method", (v) => (PAYMENT_METHODS as readonly string[]).includes(v)),
    payment_method_id: () => one("payment_method_id", (v) => UUID.test(v))?.toLowerCase(),
    location_id: () => one("location_id", dim),
    class_id: () => one("class_id", dim),
    project_id: () => one("project_id", dim),
    tag_id: () => one("tag_id", (v) => UUID.test(v)),
    created_by: () => one("created_by", (v) => UUID.test(v)),
    account_from: () => one("account_from", (v) => CODE.test(v)),
    account_to: () => one("account_to", (v) => CODE.test(v)),
    item_id: () => one("item_id", (v) => UUID.test(v))?.toLowerCase(),
    warehouse_id: () => one("warehouse_id", (v) => UUID.test(v))?.toLowerCase(),
    salesperson_id: () => one("salesperson_id", (v) => UUID.test(v))?.toLowerCase(),
    side: () => one("side", (v) => (TAX_SIDES as readonly string[]).includes(v)),
    rate: () => one("rate", (v) => RATE.test(v)),
    party: () => text("party"),
    account_id: () => one("account_id", (v) => UUID.test(v)),
    account_code: () => one("account_code", (v) => CODE.test(v)),
    account_codes: () => list(values(q, "account_codes"), (v) => CODE.test(v)),
    contact_id: () => one("contact_id", idOrNone),
    leave_out: () => list(values(q, "leave_out"), (v) => (LEAVE_OUT as readonly string[]).includes(v)),
    moved_cash: () => (first(q, "moved_cash") === "1" ? "1" : undefined),
  };
  for (const k of fieldsOf(report)) {
    const v = read[k]();
    if (v !== undefined) f[k] = v;
  }
  // One way to name the accounts: the Filter's list, else an id, else a code, else a list of codes.
  if (f.account_ids) { delete f.account_id; delete f.account_code; delete f.account_codes; }
  else if (f.account_id) { delete f.account_code; delete f.account_codes; }
  else if (f.account_code) delete f.account_codes;
  if (!f.account_ids && !f.account_id && !f.account_code) delete f.subs;
  // "From" above "to" is the two typed the wrong way round.
  if (f.amount_min && f.amount_max && parse(f.amount_min) > parse(f.amount_max)) [f.amount_min, f.amount_max] = [f.amount_max, f.amount_min];
  if (f.account_from && f.account_to && f.account_from > f.account_to) [f.account_from, f.account_to] = [f.account_to, f.account_from];
  // A rate with no side is that rate on both sides (the sales and the purchases at 15%).
  return f;
}

/** The filters as an address or the API takes them, in the registry's order. */
export function filterQuery(f: Filters): Record<string, string> {
  return Object.fromEntries([...FILTER_KEYS, ...DRILL_KEYS].flatMap((k) => (f[k] ? [[k, f[k]!]] : [])));
}

/** Whether any filter is set. */
export const anyFilter = (f: Filters): boolean => Object.values(f).some(Boolean);

/** The address's fields a page reads as filters: what a period form, Customize or a link must not repeat on its own. */
export const ALL_FILTER_FIELDS: readonly string[] = [...FILTER_KEYS, ...DRILL_KEYS];

// The five places a filter must travel (lib/reportFilters.test.ts checks each one carries every filter).

/** The page: the query its API call is sent with. */
export const apiQuery = (report: FilterReport, f: Filters): Record<string, string> =>
  Object.fromEntries(Object.entries(filterQuery(f)).filter(([k]) => takes(report, k as AnyFilterKey)));

/** The export (Download CSV or Excel): read again from the file's address, sent to the API and recorded with it. */
export function exportFilters(report: FilterReport, q: URLSearchParams): Record<string, string> {
  const query: Query = {};
  for (const k of new Set(q.keys())) query[k] = q.getAll(k);
  return apiQuery(report, pickFilters(report, query));
}

/** What a statement's amount carries into the general ledger behind it: the lines the statement counted (lib/drill.ts ledgerHref). */
export const statementDrill = (f: Filters): { dims: { class_id?: string; location_id?: string; project_id?: string }; source?: string } => ({
  dims: Object.fromEntries((["class_id", "location_id", "project_id"] as const).flatMap((k) => (f[k] ? [[k, f[k]!]] : []))),
  ...(f.source ? { source: f.source } : {}),
});

/** Every filter field but those the report uses itself: what an export sets afresh, what a period form leaves to FilterFields. */
export const filterFields = (report: FilterReport): string[] => ALL_FILTER_FIELDS.filter((k) => !filterReport(report).own.includes(k as AnyFilterKey));

/** Print: what the printed report is recorded with. */
export const printFilters = (report: FilterReport, params: Record<string, string | undefined>): Record<string, string> => apiQuery(report, pickFilters(report, params));

/** Customize: the filters ride along as hidden fields when the columns change. */
export const customizeKeep = (report: FilterReport, f: Filters): Record<string, string> => apiQuery(report, f);

/** Saved reports: the options a saved report keeps (the API checks each as the report does). */
export const savedFilters = (report: FilterReport, q: Query): Record<string, string> => (FILTER_REPORTS[report].saved ? apiQuery(report, pickFilters(report, q)) : {});

// Chips: each filter in use, in words, with a cross that takes it away.

/** The names behind the ids, for the chips (whatever is not known is said plainly). */
export interface FilterNames {
  accounts?: ReadonlyMap<string, string>;
  names?: ReadonlyMap<string, string>;
  tags?: ReadonlyMap<string, string>;
  people?: ReadonlyMap<string, string>;
  dimensions?: ReadonlyMap<string, string>;
  items?: ReadonlyMap<string, string>;
  warehouses?: ReadonlyMap<string, string>;
  /** 173: the company's payment methods. */
  methods?: ReadonlyMap<string, string>;
  /** A tax worksheet's rates by their code. */
  rates?: ReadonlyMap<string, string>;
  /** The general ledger's own answer: the line's name a drill-down named, the tag. */
  contact?: string | null;
}

/** The names behind the ids of the Filter's choices, for its chips. */
export function filterNames(choices: ReportFilterChoices, more: Pick<FilterNames, "contact"> & { tag?: { id: string; name: string } | null } = {}): FilterNames {
  const tags = new Map(choices.tags.map((t) => [t.id, t.name]));
  if (more.tag) tags.set(more.tag.id, more.tag.name);
  return {
    accounts: new Map(choices.accounts.map((a) => [a.id, `${a.code} ${a.name}`])),
    names: new Map(choices.names.map((n) => [n.id, n.name])),
    tags, people: new Map(choices.people.map((p) => [p.id, p.name])),
    dimensions: new Map(choices.dimensions.map((d) => [d.id, d.name])),
    items: new Map(choices.items.map((i) => [i.id, i.sku ? `${i.name} (${i.sku})` : i.name])),
    warehouses: new Map(choices.warehouses.map((w) => [w.id, w.name])),
    methods: new Map(choices.paymentMethods.map((m) => [m.id, m.name])),
    contact: more.contact,
  };
}

export interface FilterChip {
  key: string;
  label: string;
  /** The filters without this one. */
  without: Filters;
}

const LABEL: Partial<Record<AnyFilterKey, string>> = { location_id: "Location", class_id: "Class", project_id: "Project" };

/** The chips of the filters in use: one per value of a list (an account, a name, a type), one for an amount's range. */
export function filterChips(f: Filters, n: FilterNames = {}): FilterChip[] {
  const chips: FilterChip[] = [];
  const drop = (...keys: AnyFilterKey[]): Filters => { const next = { ...f }; for (const k of keys) delete next[k]; return next; };
  const dropOne = (k: AnyFilterKey, v: string): Filters => {
    const rest = (f[k] ?? "").split(",").filter((x) => x && x !== v);
    const next = { ...f, [k]: rest.length ? rest.join(",") : undefined };
    if (k === "account_ids" && !rest.length) delete next.subs;
    return Object.fromEntries(Object.entries(next).filter(([, x]) => x)) as Filters;
  };
  const each = (k: AnyFilterKey, word: (v: string) => string) => {
    for (const v of (f[k] ?? "").split(",").filter(Boolean)) chips.push({ key: `${k}:${v}`, label: word(v), without: dropOne(k, v) });
  };
  if (f.number) chips.push({ key: "number", label: `No. ${f.number}`, without: drop("number") });
  if (f.ref) chips.push({ key: "ref", label: `Their reference: ${f.ref}`, without: drop("ref") });
  if (f.account_id) chips.push({ key: "account_id", label: `Account: ${n.accounts?.get(f.account_id) ?? "one account"}`, without: drop("account_id", "subs") });
  if (f.account_code) chips.push({ key: "account_code", label: `Account ${f.account_code}`, without: drop("account_code", "subs") });
  if (f.account_codes) chips.push({ key: "account_codes", label: `Accounts ${f.account_codes.split(",").join(", ")}`, without: drop("account_codes") });
  each("account_ids", (v) => `Account: ${n.accounts?.get(v) ?? "one account"}`);
  if (f.subs) chips.push({ key: "subs", label: "With sub-accounts", without: drop("subs") });
  if (f.account_type) chips.push({ key: "account_type", label: ACCOUNT_TYPE_WORDS[f.account_type as LedgerAccountType], without: drop("account_type") });
  if (f.account_from || f.account_to) {
    const label = f.account_from && f.account_to ? (f.account_from === f.account_to ? `Account ${f.account_from}` : `Accounts ${f.account_from} to ${f.account_to}`)
      : f.account_from ? `Accounts from ${f.account_from}` : `Accounts up to ${f.account_to}`;
    chips.push({ key: "account_range", label, without: drop("account_from", "account_to") });
  }
  each("names", (v) => (v === NONE ? "No name" : `Name: ${n.names?.get(v) ?? "one customer or supplier"}`));
  if (f.contact_id) chips.push({ key: "contact_id", label: f.contact_id === NONE ? "No customer or supplier on the line" : `Name on the line: ${n.contact ?? n.names?.get(f.contact_id) ?? "one customer or supplier"}`, without: drop("contact_id") });
  each("source", (v) => `Type: ${sourceFilterLabel(v)}`);
  if (f.words) chips.push({ key: "words", label: `Words: “${f.words}”`, without: drop("words") });
  if (f.amount_min || f.amount_max) {
    const label = f.amount_min && f.amount_max ? (f.amount_min === f.amount_max ? `Amount ${formatAmount(f.amount_min)}` : `Amount ${formatAmount(f.amount_min)} to ${formatAmount(f.amount_max)}`)
      : f.amount_min ? `Amount ${formatAmount(f.amount_min)} or more` : `Amount up to ${formatAmount(f.amount_max!)}`;
    chips.push({ key: "amount", label, without: drop("amount_min", "amount_max") });
  }
  if (f.currency) chips.push({ key: "currency", label: `Currency: ${f.currency}`, without: drop("currency") });
  if (f.payment_method) chips.push({ key: "payment_method", label: `Method: ${methodLabel(f.payment_method)}`, without: drop("payment_method") });
  if (f.payment_method_id) chips.push({ key: "payment_method_id", label: `Method: ${n.methods?.get(f.payment_method_id) ?? "one method"}`, without: drop("payment_method_id") });
  for (const k of ["location_id", "class_id", "project_id"] as const) {
    const v = f[k];
    if (v) chips.push({ key: k, label: v === NONE ? `No ${LABEL[k]!.toLowerCase()}` : `${LABEL[k]}: ${n.dimensions?.get(v) ?? `one ${LABEL[k]!.toLowerCase()}`}`, without: drop(k) });
  }
  if (f.tag_id) chips.push({ key: "tag_id", label: `Tag: ${n.tags?.get(f.tag_id) ?? "one tag"}`, without: drop("tag_id") });
  if (f.created_by) chips.push({ key: "created_by", label: `Entered by: ${n.people?.get(f.created_by) ?? "one person"}`, without: drop("created_by") });
  if (f.item_id) chips.push({ key: "item_id", label: `Item: ${n.items?.get(f.item_id) ?? "one item"}`, without: drop("item_id") });
  if (f.warehouse_id) chips.push({ key: "warehouse_id", label: `Warehouse: ${n.warehouses?.get(f.warehouse_id) ?? "one warehouse"}`, without: drop("warehouse_id") });
  if (f.salesperson_id) chips.push({ key: "salesperson_id", label: `Salesperson: ${n.people?.get(f.salesperson_id) ?? "one person"}`, without: drop("salesperson_id") });
  if (f.side) {
    const side = f.side === "sales" ? "Sales" : "Purchases";
    chips.push({ key: "side", label: f.rate ? `${side} at ${n.rates?.get(f.rate) ?? f.rate}` : `${f.side === "sales" ? "Sales" : "Purchase"} documents only`, without: drop("side", "rate") });
  } else if (f.rate) chips.push({ key: "rate", label: `At ${n.rates?.get(f.rate) ?? f.rate}`, without: drop("rate") });
  if (f.party) chips.push({ key: "party", label: `Name or TIN: “${f.party}”`, without: drop("party") });
  each("leave_out", (v) => LEAVE_OUT_WORDS[v as LeaveOut] ?? v);
  if (f.moved_cash) chips.push({ key: "moved_cash", label: "Only entries that moved cash", without: drop("moved_cash") });
  return chips;
}

/** A page's address with these filters, keeping its other choices (period, columns, the way back). */
export function withFilters(path: string, keep: Record<string, string | undefined>, f: Filters): string {
  const own = Object.entries(keep).filter(([k, v]) => v && !ALL_FILTER_FIELDS.includes(k)) as [string, string][];
  const q = new URLSearchParams([...own, ...Object.entries(filterQuery(f))]).toString();
  return q ? `${path}?${q}` : path;
}
