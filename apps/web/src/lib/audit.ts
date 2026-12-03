/* Module 10/11: reading an audit entry: what changed between its before and after, in words a person reads. */

import { formatAmount } from "./format";

type Json = Record<string, unknown> | null;

/** A value as the page shows it: a day or a moment (in the company's format, by the page), an amount, or words. */
export type AuditValue = { kind: "text" | "date" | "moment" | "amount"; text: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const AMOUNT = /^-?\d+\.\d{2}$/;
const CODE = /^[a-z]+(?:_[a-z]+)+$/;   // a stored code such as bank_transfer or awaiting_approval

/** Short codes a reader knows by their letters, or by another name. */
const NAMED: Record<string, string> = { vat: "VAT", tot: "TOT", withholding: "Withholding" };

/** A status whose word depends on the record: an order the company placed is issued, one it took is confirmed. */
const STATUS: Record<string, Record<string, string>> = {
  purchase_order: { accepted: "Issued" },
  sales_order: { accepted: "Confirmed" },
};

const words = (s: string) => {
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** A field's name in words: "is_active" as "Active", "payment_terms_days" as "Payment terms days". */
export const label = (key: string) => words(key.replace(/^is_/, ""));

/** An internal id (the record's own, or another's): the log names the record already; ids mean nothing to a reader. */
const isId = (key: string, v: unknown) => key === "id" || key.endsWith("_id") || key.endsWith("_ids") || (typeof v === "string" && UUID.test(v));

/** One value in words: Yes and No, codes as words, amounts grouped, lists and records written out; an id is left out. */
function text(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") {
    if (UUID.test(v)) return "—";
    if (AMOUNT.test(v)) return formatAmount(v);
    if (CODE.test(v)) return words(v);
    return NAMED[v] ?? v;
  }
  if (Array.isArray(v)) return v.length === 0 ? "—" : v.map(text).join("; ");
  // A map keyed by ids (an order's lines and the quantity delivered on each) shows its values, not the ids.
  return Object.entries(v as Record<string, unknown>)
    .filter(([k, x]) => !isId(k, x))
    .map(([k, x]) => (UUID.test(k) ? text(x) : `${label(k)}: ${text(x)}`)).join(", ") || "—";
}

export function auditValue(v: unknown): AuditValue {
  if (typeof v === "string" && DAY.test(v)) return { kind: "date", text: v };
  if (typeof v === "string" && MOMENT.test(v)) return { kind: "moment", text: v };
  if (typeof v === "string" && AMOUNT.test(v)) return { kind: "amount", text: formatAmount(v) };
  return { kind: "text", text: text(v) };
}

/**
 * Each field that differs, with its value before and after (a new record shows only its after; a removal its before).
 * The record's type, when given, words its status as its own page does.
 */
export function changesOf(before: Json, after: Json, limit = 8, subject?: string): { key: string; label: string; from: AuditValue | null; to: AuditValue | null }[] {
  const own = (k: string, v: unknown): AuditValue => {
    if (k !== "status" || typeof v !== "string" || v === "") return auditValue(v);
    return { kind: "text", text: (subject && STATUS[subject]?.[v]) || words(v) };
  };
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys
    .filter((k) => JSON.stringify((before ?? {})[k]) !== JSON.stringify((after ?? {})[k]))
    .filter((k) => !isId(k, (after ?? {})[k] ?? (before ?? {})[k]))
    .slice(0, limit)
    .map((k) => ({ key: k, label: label(k), from: before ? own(k, before[k]) : null, to: after ? own(k, after[k]) : null }));
}

/** An action name as words: "journal_reversed" as "Journal reversed". */
export const actionLabel = (a: string) => words(a);
