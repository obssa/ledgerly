import { parse, toString } from "./decimal";
import { formatAmount } from "./format";
import type { ColumnDef } from "./columns";
import type { ArAgeing } from "./api";

/**
 * The AR and AP ageing: the ageing periods (days per period, number of periods), and the
 * detail's columns (Customize) and grouping (by ageing period, the default, or by customer or supplier).
 */
export const DEFAULT_INTERVAL = 30;
export const DEFAULT_PERIODS = 4;
export const DEFAULT_BUCKETS = ["current", "days_1_30", "days_31_60", "days_61_90", "over_90"];

type Query = Record<string, string | string[] | undefined>;

/** Days per ageing period (1 to 365) and number of periods (2 to 12), from the URL; the API checks the same limits. */
export function pickPeriods(q: Query): { interval: number; periods: number } {
  const int = (v: unknown, min: number, max: number, fallback: number) => {
    const n = typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : NaN;
    return n >= min && n <= max ? n : fallback;
  };
  return { interval: int(q.interval, 1, 365, DEFAULT_INTERVAL), periods: int(q.periods, 2, 12, DEFAULT_PERIODS) };
}

/** What a period is called: Current, 1–30 days, Over 90 days. */
export function bucketLabel(key: string): string {
  if (key === "current") return "Current";
  const days = /^days_(\d+)_(\d+)$/.exec(key);
  if (days) return `${days[1]}–${days[2]} days`;
  const over = /^over_(\d+)$/.exec(key);
  return over ? `Over ${over[1]} days` : key;
}

export type AgeRow = {
  id: string; contact_id: string; date: string; type: string; number: string | null; reference: string | null; memo: string | null; name: string;
  due_date: string | null; days_past_due: number | null; age: string; amount: string; open_balance: string; foreign_amount: string | null;
  foreign_open_balance: string | null; currency: string | null; exchange_rate: string | null; location: string | null; created_by: string | null; posted_by: string | null;
  /** A journal's open item (type `journal`): the journal it opens. */
  entry_id?: string | null;
};
export type AgeColumn = Exclude<keyof AgeRow, "id" | "contact_id" | "entry_id">;

export const AGE_COLUMNS: ColumnDef<AgeColumn>[] = [
  { key: "date", label: "Date", group: "Transaction", kind: "date" },
  { key: "type", label: "Transaction type", group: "Transaction", kind: "text" },
  { key: "number", label: "No.", group: "Transaction", kind: "text" },
  { key: "reference", label: "Reference", group: "Transaction", kind: "text" },
  { key: "memo", label: "Memo", group: "Transaction", kind: "text" },
  { key: "name", label: "Name", group: "Customer or supplier", kind: "text" },
  { key: "due_date", label: "Due date", group: "Dates", kind: "date" },
  { key: "days_past_due", label: "Past due (days)", group: "Dates", kind: "count" },
  { key: "age", label: "Ageing period", group: "Dates", kind: "text" },
  { key: "amount", label: "Amount", group: "Amounts", kind: "money" },
  { key: "open_balance", label: "Open balance", group: "Amounts", kind: "money" },
  { key: "foreign_amount", label: "Foreign amount", group: "Foreign currency", kind: "money" },
  { key: "foreign_open_balance", label: "Foreign open balance", group: "Foreign currency", kind: "money" },
  { key: "currency", label: "Currency", group: "Foreign currency", kind: "text" },
  { key: "exchange_rate", label: "Exchange rate", group: "Foreign currency", kind: "rate" },
  { key: "location", label: "Location", group: "Tracking", kind: "text" },
  { key: "created_by", label: "Created by", group: "People", kind: "text" },
  { key: "posted_by", label: "Posted by", group: "People", kind: "text" },
];
/**
 * The ageing detail: date, type, number, their number when an item carries one (AGE_THEIRS), name, due date, past due,
 * amount, open balance (and the foreign ones).
 */
export const AGE_DEFAULTS: AgeColumn[] = ["date", "type", "number", "reference", "name", "due_date", "days_past_due", "amount", "open_balance", "foreign_open_balance", "currency"];
export const AGE_THEIRS: AgeColumn[] = ["reference"];
export const AGE_FOREIGN: AgeColumn[] = ["foreign_amount", "foreign_open_balance", "currency", "exchange_rate"];
export const AGE_GROUPS = [["age", "Ageing period"], ["name", "Customer or supplier"]] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number][0];
export const pickAgeGroup = (q: Query): AgeGroup => (q.group === "name" ? "name" : "age");

/**
 * The groups after the ageing periods: credits not applied, a revaluation of foreign balances on the date (169: in the
 * ledger, in no open item), and anything else the ledger holds for a party.
 */
export const NOT_APPLIED = "Not applied";
export const UNREALISED = "Unrealised exchange difference";
export const OTHER_MOVEMENT = "Other ledger movement";
/** The two figures a party's ledger balance holds beyond its open items, in the order they are shown. */
export const BEYOND: [key: "unrealised" | "other", label: string][] = [["unrealised", UNREALISED], ["other", OTHER_MOVEMENT]];

const neg = (v: string) => toString(-parse(v));

/**
 * The rows of the detail: each open invoice (or bill), then each credit not applied (a credit note, a supplier credit,
 * a payment's part not applied: negative); foreign fields only for an item in another currency.
 */
export function ageRows(ageing: ArAgeing): AgeRow[] {
  const base = ageing.currency ?? "";
  const names = new Map(ageing.rows.map((r) => [r.contact_id, r.name]));
  const owed = (ageing.documents ?? []).map((d): AgeRow => {
    const foreign = d.currency !== base;
    return {
      id: d.id, contact_id: d.contact_id, date: d.issue_date, type: d.type ?? "invoice", number: d.number, reference: d.reference, memo: d.memo ?? null,
      name: names.get(d.contact_id) ?? "", due_date: d.due_date, days_past_due: d.days_late > 0 ? d.days_late : null, age: d.bucket,
      amount: d.base_total ?? d.amount, open_balance: d.amount,
      foreign_amount: foreign ? d.total : null, foreign_open_balance: foreign ? d.amount_due : null,
      currency: foreign ? d.currency : null, exchange_rate: foreign ? d.exchange_rate ?? null : null,
      location: d.location ?? null, created_by: d.created_by ?? null, posted_by: d.posted_by ?? null, entry_id: d.journal_entry_id ?? null,
    };
  });
  const credits = (ageing.not_applied ?? []).map((c): AgeRow => {
    const foreign = c.currency !== base;
    return {
      id: c.id, contact_id: c.contact_id, date: c.date, type: c.type, number: c.number, reference: c.reference && c.reference !== c.number ? c.reference : null, memo: c.memo ?? null,
      name: names.get(c.contact_id) ?? "", due_date: null, days_past_due: null, age: "not_applied",
      amount: neg(c.base_total), open_balance: c.amount,
      foreign_amount: foreign ? neg(c.total) : null, foreign_open_balance: foreign ? neg(c.open) : null,
      currency: foreign ? c.currency : null, exchange_rate: foreign ? c.exchange_rate : null,
      location: c.location ?? null, created_by: c.created_by ?? null, posted_by: c.posted_by ?? null, entry_id: c.journal_entry_id ?? null,
    };
  });
  return [...owed, ...credits];
}

/** The sum of an amount column (foreign ones only when the rows share one currency). */
export function sumOf(rows: AgeRow[], key: "amount" | "open_balance" | "foreign_amount" | "foreign_open_balance"): string | null {
  if (key.startsWith("foreign") && new Set(rows.map((r) => r.currency)).size !== 1) return null;
  return toString(rows.reduce((s, r) => (r[key] ? s + parse(r[key]!) : s), 0n));
}

export type AgeGroupBlock = { key: string; label: string; contactId: string | null; rows: AgeRow[]; unrealised: string | null; other: string | null; total: string | null };

const nonZero = (v: string | undefined) => (v && parse(v) !== 0n ? v : null);

/**
 * The detail in groups. By ageing period: each period, then Not applied (each credit), then the unrealised exchange
 * difference and Other ledger movement (a line per party whose ledger balance holds more than its open items) when there
 * is any. By party: each customer or supplier with their invoices (or bills) and credits, those two figures, and what
 * they owe (their ledger balance).
 */
export function groupAgeRows(ageing: ArAgeing, rows: AgeRow[], group: AgeGroup): AgeGroupBlock[] {
  if (group === "name") {
    return ageing.rows.map((r) => ({ key: r.contact_id, label: r.name, contactId: r.contact_id, rows: rows.filter((d) => d.contact_id === r.contact_id),
      unrealised: nonZero(r.unrealised), other: nonZero(r.other), total: r.total }))
      .filter((g) => g.rows.length > 0 || g.other !== null || g.unrealised !== null);
  }
  const buckets = ageing.buckets ?? DEFAULT_BUCKETS;
  const out: AgeGroupBlock[] = [...buckets, "not_applied"].map((b) => {
    const list = rows.filter((d) => d.age === b);
    return { key: b, label: b === "not_applied" ? NOT_APPLIED : bucketLabel(b), contactId: null, rows: list, unrealised: null, other: null, total: sumOf(list, "open_balance") };
  }).filter((g) => g.rows.length > 0);
  for (const [key, label] of BEYOND) {
    const parties = ageing.rows.filter((r) => nonZero(r[key]) !== null);
    if (parties.length === 0) continue;
    out.push({ key, label, contactId: null, unrealised: null, other: null,
      rows: parties.map((r) => ({ id: `${key}-${r.contact_id}`, contact_id: r.contact_id, date: "", type: key, number: null, reference: null, memo: null, name: r.name,
        due_date: null, days_past_due: null, age: key, amount: "", open_balance: r[key]!, foreign_amount: null, foreign_open_balance: null,
        currency: null, exchange_rate: null, location: null, created_by: null, posted_by: null })),
      total: toString(parties.reduce((s, r) => s + parse(r[key]!), 0n)) });
  }
  return out;
}

/** What an amount of the summary narrows the detail to: one customer or supplier, and one column of theirs. */
export type AgeOnly = { contactId?: string; age?: string };

/** From the URL: a party by its id, and a column of this ageing (a period, Not applied, the unrealised exchange difference, Other ledger movement). */
export function pickAgeOnly(q: Query, buckets: string[] = DEFAULT_BUCKETS): AgeOnly {
  const id = typeof q.contact_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q.contact_id) ? q.contact_id : undefined;
  const age = typeof q.age === "string" && [...buckets, "not_applied", "unrealised", "other"].includes(q.age) ? q.age : undefined;
  return { ...(id ? { contactId: id } : {}), ...(age ? { age } : {}) };
}

/**
 * The ageing narrowed to one party, one column, or both: its open items, its credits not applied, and its rows and
 * totals worked out again from what is left, so the detail that opens from an amount of the summary ends in that amount.
 */
export function filterAgeing(a: ArAgeing, only: AgeOnly): ArAgeing {
  if (!only.contactId && !only.age) return a;
  const keys = [...(a.buckets ?? DEFAULT_BUCKETS), "not_applied", "unrealised", "other"];
  const mine = (id: string) => !only.contactId || id === only.contactId;
  const rows = a.rows.filter((r) => mine(r.contact_id)).map((r) => {
    if (!only.age) return r;
    const kept = r[only.age] ?? "0.00";
    return { ...r, ...Object.fromEntries(keys.map((k) => [k, k === only.age ? kept : "0.00"])),
      credits: only.age === "not_applied" || only.age === "unrealised" || only.age === "other" ? kept : "0.00", total: kept };
  }).filter((r) => !only.age || parse(r.total) !== 0n);
  const totals = Object.fromEntries([...keys, "credits", "total"].map((k) => [k, toString(rows.reduce((s, r) => s + parse(r[k] ?? "0.00"), 0n))]));
  return { ...a, rows, totals,
    documents: a.documents?.filter((d) => mine(d.contact_id) && (!only.age || d.bucket === only.age)),
    not_applied: a.not_applied?.filter((c) => mine(c.contact_id) && (!only.age || only.age === "not_applied")) };
}

/**
 * 169: does a report or a list agree with the control account in the trial balance? `ledger` is the account's balance,
 * `shown` what the report or list adds up to, `other` what it holds beyond the open items that nothing names (the
 * check explains it). Amounts as decimal strings in the company's currency; the words are the screen's.
 */
export function ledgerAgreement(side: "receivable" | "payable", ledger: string, shown: string, what: "report" | "list", other?: string | null): {
  sentence: string; differs: boolean; difference: string; unexplained: string | null;
} {
  const trade = side === "payable" ? "Trade payables" : "Trade receivables";
  const gap = parse(ledger) - parse(shown);
  const left = other && parse(other) !== 0n ? other : null;
  const amount = (v: bigint | string) => formatAmount(typeof v === "string" ? v : toString(v));
  const these = what === "report" ? "This report" : "These balances";
  return {
    sentence: `${trade} in the ledger ${amount(ledger)}. ${these} ${amount(shown)}. ${gap === 0n ? "No difference." : `Difference ${amount(gap)}.`}`,
    differs: gap !== 0n, difference: toString(gap), unexplained: left,
  };
}
