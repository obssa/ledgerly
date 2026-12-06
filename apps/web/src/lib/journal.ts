import { ancestorsOf, type AccountLine, type NamedAccount } from "./accountTree";
import { parse, toString } from "./decimal";

/* Module 6, manual journals: the lines the form keeps, their totals, and what is sent. The API checks everything again. */

export interface JournalLineInput {
  account_id: string;
  debit: string;
  credit: string;
  description: string;
  /** The customer or supplier the line is about (the Name column); a note only, never a receivable or payable. */
  contact_id?: string;
  location_id?: string;
  class_id?: string;
  project_id?: string;
}

export const emptyLine = (): JournalLineInput => ({ account_id: "", debit: "", credit: "", description: "" });

const clean = (v: string) => v.replace(/[,\s]/g, "");
const amount = (v: string): bigint => (/^\d+(\.\d+)?$/.test(clean(v)) ? parse(clean(v)) : 0n);

/** Debits, credits and what is left to balance (debits minus credits). */
export function journalTotals(lines: JournalLineInput[]): { debit: string; credit: string; difference: string; balanced: boolean } {
  let d = 0n;
  let c = 0n;
  for (const l of lines) {
    d += amount(l.debit);
    c += amount(l.credit);
  }
  return { debit: toString(d), credit: toString(c), difference: toString(d - c), balanced: d === c && d > 0n };
}

/**
 * The request body from the form: the date, journal number and memo, the currency and rate when another, the lines that
 * have an account and an amount (blank rows are left out), when it reverses, and an edit's reason.
 */
export function journalBody(form: FormData): { date: string; memo: string; lines: Record<string, string>[]; reverse_on?: string; reference?: string | null;
  currency?: string; fx_rate?: string; reason?: string } {
  const value = (n: string) => (typeof form.get(n) === "string" ? String(form.get(n)).trim() : "");
  let raw: unknown = [];
  try {
    raw = JSON.parse(value("lines") || "[]");
  } catch {
    raw = [];
  }
  const lines = (Array.isArray(raw) ? raw : []).flatMap((l: Partial<JournalLineInput>) => {
    const debit = clean(String(l.debit ?? ""));
    const credit = clean(String(l.credit ?? ""));
    if (!l.account_id || (debit === "" && credit === "")) return [];
    const out: Record<string, string> = { account_id: String(l.account_id) };
    if (debit !== "") out.debit = debit;
    if (credit !== "") out.credit = credit;
    for (const k of ["description", "contact_id", "location_id", "class_id", "project_id"] as const) if (l[k]) out[k] = String(l[k]).trim();
    return [out];
  });
  const reverseOn = value("reverse_on");
  const currency = value("currency");
  const rate = value("fx_rate").replace(/[,\s]/g, "");
  const reason = value("reason");
  return {
    date: value("date"), memo: value("memo"), lines, ...(reverseOn ? { reverse_on: reverseOn } : {}),
    // Sent only when the form has the field: an edit that leaves it out keeps the journal's own number.
    ...(form.has("reference") ? { reference: value("reference") || null } : {}),
    ...(currency ? { currency } : {}), ...(currency && rate ? { fx_rate: rate } : {}), ...(reason ? { reason } : {}),
  };
}

/** The body of a bulk reclassification: the ticked lines (each once), the account they move to, the date and memo. */
export function reclassifyBody(form: FormData): { line_ids: string[]; to_account_id: string; date: string; memo?: string } {
  const value = (n: string) => (typeof form.get(n) === "string" ? String(form.get(n)).trim() : "");
  const ids = [...new Set(form.getAll("line_ids").filter((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v)))];
  const memo = value("memo");
  return { line_ids: ids, to_account_id: value("to_account_id"), date: value("date"), ...(memo ? { memo } : {}) };
}

export const FREQUENCIES = [["monthly", "Every month"], ["quarterly", "Every quarter"], ["yearly", "Every year"]] as const;

/** A recurring journal's body: its name and schedule, with the memo and lines a journal has. */
export function recurringBody(form: FormData): { name: string; memo: string; frequency: string; next_on: string; ends_on: string | null; lines: Record<string, string>[] } {
  const value = (n: string) => (typeof form.get(n) === "string" ? String(form.get(n)).trim() : "");
  const { memo, lines } = journalBody(form);
  return { name: value("name"), memo, frequency: value("frequency"), next_on: value("next_on"), ends_on: value("ends_on") || null, lines };
}

/** Accounts a manual journal can use: active, in the company's currency, not kept by documents (the API's KEPT lists). */
const KEPT_KINDS = ["receivable", "payable", "inventory"];
const KEPT_KEYS = ["accounts_receivable", "accounts_payable", "inventory", "grni", "undeposited_funds", "retained_earnings"];

export function journalAccounts<T extends { is_active: boolean; subtype?: string | null; system_key: string | null; currency: string | null; code: string }>(accounts: T[], base: string, currency: string = base): T[] {
  return accounts
    .filter((a) => a.is_active && !KEPT_KINDS.includes(a.subtype ?? "") && !KEPT_KEYS.includes(a.system_key ?? "")
      && (a.currency === null || a.currency === base || a.currency === currency))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** A journal's account list, and the main accounts above it that a journal may not use: shown as headings over their sub-accounts. */
export function journalChoices<T extends Parameters<typeof journalAccounts>[0][number] & NamedAccount>(accounts: T[], base: string): { accounts: T[]; above: AccountLine[] } {
  const listed = journalAccounts(accounts, base);
  return { accounts: listed, above: ancestorsOf(listed, accounts) };
}

/**
 * What is left to balance, for the next line: the side and amount that would make debits equal credits, or null when
 * balanced. Offered on a new line when its account is chosen, as the line's amount.
 */
export function balancingAmount(lines: JournalLineInput[]): { side: "debit" | "credit"; amount: string } | null {
  const t = journalTotals(lines);
  if (t.difference === "0.00") return null;
  return t.difference.startsWith("-") ? { side: "debit", amount: t.difference.slice(1) } : { side: "credit", amount: t.difference };
}

/** Whether a line has nothing in it yet (a blank row of the form). */
export const blankLine = (l: JournalLineInput) => !l.account_id && !l.debit && !l.credit && !l.description && !l.contact_id;

/*
 * An entry's own number (journal_entries.number) is internal and never shown. People see its journal number: a manual
 * journal's own (JV-1809-001), the document's number for an entry a document made (BILL-09-2018-0001), DEP- and the
 * number for a bank deposit, a payment's reference; anything else JE- and the entry's number.
 */

/** What an entry is called on screen and in downloads: its journal number, else JE- and its own number. */
export function entryLabel(e: { number: number | string; display_number?: string | null }): string {
  return e.display_number ? e.display_number : `JE-${e.number}`;
}

/** The record that made an entry (the API's `source`): a document, a payment, a refund or a bank deposit. */
export type EntrySource = { type: string; id: string; number?: string | null };

const SOURCE_PATHS: Record<string, string> = {
  invoice: "/invoices", credit_note: "/invoices", bill: "/bills", vendor_credit: "/bills", expense: "/expenses", sales_receipt: "/sales-receipts",
  payment_received: "/payments", payment_made: "/payments-made", refund: "/refunds", deposit: "/banking/deposits",
};

const SOURCE_WORDS: Record<string, string> = {
  invoice: "Invoice", credit_note: "Credit note", bill: "Bill", vendor_credit: "Supplier credit", expense: "Expense", sales_receipt: "Cash sale",
  payment_received: "Payment received", payment_made: "Payment made", refund: "Refund", deposit: "Deposit",
  manual: "Manual journal", reversal: "Reversal", opening: "Opening balances", closing: "Year-end close", adjustment: "Audit adjustment",
  transfer: "Transfer", payment: "Payment", payment_allocation: "Payment applied later", stock_adjustment: "Stock adjustment",
  bank_transaction: "Bank statement line", cash_count: "Cash count", bounced_cheque: "Bounced cheque",
};

/** Where the record that made an entry opens; null when it has no page of its own (a manual journal, a transfer). */
export function sourceHref(s: EntrySource | null | undefined): string | null {
  const base = s ? SOURCE_PATHS[s.type] : undefined;
  return s && base ? `${base}/${encodeURIComponent(s.id)}` : null;
}

/** What made an entry, in words: its record's kind when it has one ("Bill"), else the kind of entry ("Manual journal"). */
export function sourceWord(e: { source_type: string; source?: EntrySource | null }): string {
  const t = e.source?.type ?? e.source_type;
  return SOURCE_WORDS[t] ?? t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, " ");
}

/** The entry page's title: "Journal JV-1809-001"; for an entry a record made, "Bill BILL-09-2018-0001 · journal". */
export function entryTitle(e: { number: number | string; display_number?: string | null; source_type: string; source?: EntrySource | null }): string {
  return e.source && e.display_number ? `${sourceWord(e)} ${e.display_number} · journal` : `Journal ${entryLabel(e)}`;
}
