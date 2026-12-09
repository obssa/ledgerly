import { parse, toString } from "./decimal";

/**
 * Credits used against what is owed (141): what a customer or supplier owes next to the credits they hold, and the
 * settlements standing on a record, each un-applied on its own.
 */

/** One thing owed or one credit of a customer or supplier, as it stands today (the API's open items). */
export interface OpenItemLine {
  kind: "invoice" | "bill" | "credit_note" | "vendor_credit" | "payment_received" | "payment_made" | "journal";
  /** The document's, the payment's, or for a journal its open item's. */
  id: string;
  journal_entry_id: string | null;
  number: string | null;
  reference: string | null;
  memo: string | null;
  date: string;
  due_date: string | null;
  currency: string;
  fx_rate: string;
  original: string;
  open: string;
}

export interface PartyOpenItems {
  side: "receivable" | "payable";
  as_of: string;
  base_currency: string;
  contact: { id: string; name: string };
  owed: OpenItemLine[];
  credits: OpenItemLine[];
  /** apply: this side's payments are this member's work; apply_journals: a journal's credit against a journal's amount too. */
  can: { apply: boolean; apply_journals: boolean };
}

/** One settlement standing on a record (the API's `applications`). */
export interface Application {
  kind: "payment_allocation" | "credit_application" | "item_application";
  id: string;
  /** What the record shown is in it: the credit used, or what is settled. */
  role: "credit" | "owed";
  date: string;
  amount: string;
  currency: string;
  other: { type: string; id: string | null; number: string };
  /** False for a refund's allocation: a refund is reversed on its own page. */
  can_unapply: boolean;
}

const WORDS: Record<string, string> = {
  invoice: "Invoice", bill: "Bill", credit_note: "Credit note", vendor_credit: "Supplier credit",
  payment_received: "Payment", payment_made: "Payment", refund: "Refund", journal: "Journal",
};

const PAGES: Record<string, string> = {
  invoice: "/invoices", credit_note: "/invoices", bill: "/bills", vendor_credit: "/bills",
  payment_received: "/payments", payment_made: "/payments-made", refund: "/refunds", journal: "/journal",
};

/** What the other side of a settlement is called: "Invoice INV-0004", "Journal JV-12", "Payment TT-778". */
export function otherLabel(other: { type: string; number: string | null }): string {
  const word = WORDS[other.type] ?? "Record";
  const number = (other.number ?? "").trim();
  // A payment with no reference of its own is already called "Payment of <date>".
  if (number.startsWith("Payment of ")) return number;
  return number === "" ? word : `${word} ${number}`;
}

/** The page of the other side, or null when there is none to open. */
export function otherHref(other: { type: string; id: string | null }): string | null {
  const page = PAGES[other.type];
  return page && other.id ? `${page}/${encodeURIComponent(other.id)}` : null;
}

/** An open item as a line of a list: what it is and its number. */
export function itemLabel(line: Pick<OpenItemLine, "kind" | "number" | "reference">): string {
  // A bill is known by the supplier's own number when it has one.
  const number = line.kind === "bill" || line.kind === "vendor_credit" ? line.reference ?? line.number : line.number;
  return otherLabel({ type: line.kind, number });
}

/** The page of an open item: a journal's item opens its journal. */
export function itemHref(line: Pick<OpenItemLine, "kind" | "id" | "journal_entry_id">): string | null {
  return otherHref({ type: line.kind, id: line.kind === "journal" ? line.journal_entry_id : line.id });
}

/** What a target is to the API: an invoice, a bill, or a journal's amount owed. */
export function targetType(line: Pick<OpenItemLine, "kind">): "invoice" | "bill" | "journal" | null {
  return line.kind === "invoice" || line.kind === "bill" || line.kind === "journal" ? line.kind : null;
}

/**
 * What a credit may settle: what the same customer or supplier owes in the credit's currency. A journal's credit
 * settles a journal's amount only for whoever may write journals.
 */
export function targetsFor(credit: Pick<OpenItemLine, "kind" | "currency">, owed: OpenItemLine[], journals: boolean): OpenItemLine[] {
  return owed.filter((o) => o.currency === credit.currency && targetType(o) !== null && (journals || credit.kind !== "journal" || o.kind !== "journal"));
}

const clean = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v.replace(/[,\s]/g, "") : "");
const plain = (v: FormDataEntryValue | null): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const blank = (v: string) => v === "" || /^0*(\.0*)?$/.test(v);

/**
 * The body of "apply a credit": the credit (credit_type, credit_id), the day (date, optional), and one field per
 * target named "apply:<type>:<id>" holding the amount. Blank and zero amounts are left out.
 */
export function applyBody(form: FormData, read: (name: string) => string | undefined = (name) => plain(form.get(name))): { credit: { type: string; id: string }; targets: { type: string; id: string; amount: string }[]; date?: string } {
  // The action reads with lib/forms text(), which gives a date as stored however it was typed. That module is for the
  // server only, so it is passed in: this file is also read by the forms in the browser.
  const value = (name: string) => read(name) ?? "";
  const targets: { type: string; id: string; amount: string }[] = [];
  for (const [key, v] of form.entries()) {
    if (!key.startsWith("apply:")) continue;
    const [, type, id] = key.split(":");
    const amount = clean(v);
    if (type && id && !blank(amount)) targets.push({ type, id, amount });
  }
  return { credit: { type: value("credit_type"), id: value("credit_id") }, targets, ...(value("date") !== "" ? { date: value("date") } : {}) };
}

/** The credit spread over what is owed, in the order given (the oldest first), as decimal strings ("" for nothing). */
export function spreadCredit(open: string, owed: readonly string[]): string[] {
  let left = safe(open);
  return owed.map((d) => {
    const due = safe(d);
    const take = left < due ? left : due;
    left -= take;
    return take > 0n ? toString(take) : "";
  });
}

/** What is typed in all, and what of the credit is left after it (negative when too much). */
export function applyTotals(open: string, amounts: readonly string[]): { applied: string; left: string } {
  const applied = amounts.reduce((s, a) => s + safe(a), 0n);
  return { applied: toString(applied), left: toString(safe(open) - applied) };
}

function safe(value: string): bigint {
  try {
    const v = value.replace(/[,\s]/g, "");
    return v === "" ? 0n : parse(v);
  } catch {
    return 0n;
  }
}
