import { ancestorsOf, type AccountLine, type NamedAccount } from "./accountTree";
import { lineAmounts, parse, parseRate, toString } from "./decimal";
import type { Application } from "./applications";

/* Module 6, manual journals: the lines the form keeps, their totals, and what is sent. The API checks everything again. */

export interface JournalLineInput {
  account_id: string;
  debit: string;
  credit: string;
  description: string;
  /**
   * The customer or supplier the line is about (the Name column). A note only, except on Accounts receivable or Accounts
   * payable: there the line goes on that customer's or supplier's account as an open item, so a name is needed.
   */
  contact_id?: string;
  /** Only on a line on Accounts receivable or payable: the day its open item falls due ("" when none is set). */
  due_date?: string;
  location_id?: string;
  class_id?: string;
  project_id?: string;
  /**
   * Step 12: the tax rate of the line's amount, which is then the amount before tax. The tax is a line of its own,
   * added by the API on the rate's tax account (VAT payable for a sale, VAT receivable for a purchase); the form shows it.
   */
  tax_rate_id?: string;
}

/** A tax rate a journal line may name: never withholding, which is recorded on payments. */
export interface JournalTaxRate {
  id: string;
  code: string;
  name: string;
  kind: string;
  /** 0.15 = 15% */
  rate: string;
  effective_from: string;
  effective_to: string | null;
}

/** The rates in effect on a date (Y-m-d), withholding left out. */
export function ratesOn(rates: JournalTaxRate[], date: string): JournalTaxRate[] {
  return rates.filter((r) => r.kind !== "withholding" && r.effective_from <= date && (r.effective_to === null || r.effective_to > date));
}

/**
 * A line's tax in hundredths: its amount at its rate, rounded half-up to the cent as the API rounds it. 0 without a rate.
 * `inclusive` (a bank deposit's amounts that include tax, 171): the amount holds its tax, split as a document's line is
 * (lineAmounts), so the tax is what is left once the amount over (1 + rate) is taken off.
 */
export function lineTax(l: JournalLineInput, rates: JournalTaxRate[], inclusive = false): bigint {
  const rate = l.tax_rate_id ? rates.find((r) => r.id === l.tax_rate_id) : undefined;
  if (!rate) return 0n;
  const base = amount(l.debit) || amount(l.credit);
  if (inclusive) return base - lineAmounts({ quantity: "1", unitPrice: toString(base), taxRate: rate.rate }, undefined, true).subtotal;
  const micro = base * parseRate(rate.rate);   // hundredths × millionths
  return (micro + 500_000n) / 1_000_000n;
}

export const emptyLine = (): JournalLineInput => ({ account_id: "", debit: "", credit: "", description: "" });

const clean = (v: string) => v.replace(/[,\s]/g, "");
const amount = (v: string): bigint => (/^\d+(\.\d+)?$/.test(clean(v)) ? parse(clean(v)) : 0n);

/** Debits, credits and what is left to balance (debits minus credits), each line's tax included on its side (step 12). */
export function journalTotals(lines: JournalLineInput[], rates: JournalTaxRate[] = []): { debit: string; credit: string; difference: string; balanced: boolean; tax: string } {
  let d = 0n;
  let c = 0n;
  let t = 0n;
  for (const l of lines) {
    const tax = lineTax(l, rates);
    t += tax;
    d += amount(l.debit);
    c += amount(l.credit);
    if (amount(l.debit) > 0n) d += tax;
    else c += tax;
  }
  return { debit: toString(d), credit: toString(c), difference: toString(d - c), balanced: d === c && d > 0n, tax: toString(t) };
}

/**
 * The request body from the form: the date, journal number and memo, the currency and rate when another, the lines that
 * have an account and an amount (blank rows are left out), when it reverses, and an edit's reason.
 */
export function journalBody(form: FormData): { date: string; memo: string; lines: Record<string, string | null>[]; reverse_on?: string; reference?: string | null;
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
    const out: Record<string, string | null> = { account_id: String(l.account_id) };
    if (debit !== "") out.debit = debit;
    if (credit !== "") out.credit = credit;
    for (const k of ["description", "contact_id", "location_id", "class_id", "project_id", "tax_rate_id"] as const) if (l[k]) out[k] = String(l[k]).trim();
    // A line on Accounts receivable or payable carries its due date, or says it has none (so an edit can clear one).
    if (typeof l.due_date === "string") out.due_date = /^\d{4}-\d{2}-\d{2}$/.test(l.due_date.trim()) ? l.due_date.trim() : null;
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
export function recurringBody(form: FormData): { name: string; memo: string; frequency: string; next_on: string; ends_on: string | null; lines: Record<string, string | null>[] } {
  const value = (n: string) => (typeof form.get(n) === "string" ? String(form.get(n)).trim() : "");
  const { memo, lines } = journalBody(form);
  return { name: value("name"), memo, frequency: value("frequency"), next_on: value("next_on"), ends_on: value("ends_on") || null, lines };
}

/** Accounts a manual journal can use: active, in the company's currency, not kept by documents (the API's KEPT lists). */
const KEPT_KINDS = ["receivable", "payable", "inventory"];
const KEPT_KEYS = ["accounts_receivable", "accounts_payable", "inventory", "grni", "undeposited_funds", "retained_earnings"];

/** Which side of the books a line on a control account is: what customers owe, or what the company owes suppliers. */
export type ControlSide = "receivable" | "payable";
const CONTROL_KEYS: Record<string, ControlSide> = { accounts_receivable: "receivable", accounts_payable: "payable" };

/**
 * Accounts receivable or Accounts payable themselves (told by their system key, never by a code): the two kept accounts
 * a journal line may be on when it names a customer or a supplier. A sub-account under them is not one.
 */
export function controlSide(account: { system_key?: string | null } | null | undefined): ControlSide | null {
  return CONTROL_KEYS[account?.system_key ?? ""] ?? null;
}

/**
 * With `control`, Accounts receivable and Accounts payable are offered too (the journal form, where a line can name its
 * customer or supplier); without it they are left out (a recurring journal, a reclassification, an audit adjustment).
 */
export function journalAccounts<T extends { is_active: boolean; subtype?: string | null; system_key: string | null; currency: string | null; code: string }>(accounts: T[], base: string, currency: string = base, control = false): T[] {
  return accounts
    .filter((a) => a.is_active && ((control && controlSide(a) !== null) || (!KEPT_KINDS.includes(a.subtype ?? "") && !KEPT_KEYS.includes(a.system_key ?? "")))
      && (a.currency === null || a.currency === base || a.currency === currency))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** A name in the journal's Name list, with what it is: a customer, a supplier or both. */
export type JournalName = { id: string; name: string; customer?: boolean; supplier?: boolean };

/** The names a line may carry: on Accounts receivable only customers, on Accounts payable only suppliers, else all. */
export function namesFor<T extends JournalName>(names: T[], side: ControlSide | null): T[] {
  return side === null ? names : names.filter((n) => (side === "receivable" ? n.customer : n.supplier));
}

/** Whether a line on a control account raises what is owed ("owed") or lowers it ("credit"), from its side of the entry. */
export function itemDirection(side: ControlSide, debit: boolean): "owed" | "credit" {
  return (side === "receivable") === debit ? "owed" : "credit";
}

/**
 * What a line on Accounts receivable or payable does, in words, for the note under it: which way the balance moves, that
 * nothing is applied yet, and where the usual way is. Null until the line has an amount. `name` and `amount` as shown.
 */
export function openItemNote(side: ControlSide, line: Pick<JournalLineInput, "debit" | "credit">, name: string | null, shownAmount: string):
  { text: string; unapplied: string; usual: string; href: string; link: string } | null {
  const debit = amount(line.debit) > 0n;
  if (!debit && amount(line.credit) === 0n) return null;
  const who = name ?? (side === "receivable" ? "the customer" : "the supplier");
  const lowers = itemDirection(side, debit) === "credit";
  if (side === "payable") {
    return {
      text: lowers ? `This lowers what you owe ${who} by ${shownAmount}.` : `This raises what you owe ${who} by ${shownAmount}.`,
      unapplied: lowers ? "It is not applied to a bill yet." : "It is aged with their bills, from its due date.",
      usual: lowers ? "To pay bills in the usual way, use" : "To record a bill in the usual way, use", href: lowers ? "/payments-made/new" : "/bills/new", link: lowers ? "Pay bills" : "New bill",
    };
  }
  return {
    text: lowers ? `This lowers what ${who} owes you by ${shownAmount}.` : `This raises what ${who} owes you by ${shownAmount}.`,
    unapplied: lowers ? "It is not applied to an invoice yet." : "It is aged with their invoices, from its due date.",
    usual: lowers ? "To record money from a customer in the usual way, use" : "To bill a customer in the usual way, use", href: lowers ? "/payments/new" : "/invoices/new", link: lowers ? "Receive payment" : "New invoice",
  };
}

/** The open item a posted line on a control account made (the API's `open_item`). */
export type OpenItem = { id: string; side: ControlSide; direction: "owed" | "credit"; currency: string; amount: string; amount_open: string;
  due_date: string | null; status: "open" | "closed"; closed_on: string | null;
  /** 141: what it is applied to, or what is applied to it. */
  applications?: Application[] };

/** What the journal page says of a line's open item: how much of it is not applied, or that it is closed. `shown` formats an amount. */
export function openItemLabel(item: OpenItem, shown: (v: string) => string, currency?: string): string {
  if (item.status === "closed") return "Open item: closed";
  const unit = currency ? `${currency} ` : "";
  if (amount(item.amount_open) === 0n) return "Open item: fully applied";
  return amount(item.amount_open) === amount(item.amount)
    ? `Open item: ${unit}${shown(item.amount_open)} not applied`
    : `Open item: ${unit}${shown(item.amount_open)} of ${shown(item.amount)} not applied`;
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
export function balancingAmount(lines: JournalLineInput[], rates: JournalTaxRate[] = []): { side: "debit" | "credit"; amount: string } | null {
  const t = journalTotals(lines, rates);
  if (t.difference === "0.00") return null;
  return t.difference.startsWith("-") ? { side: "debit", amount: t.difference.slice(1) } : { side: "credit", amount: t.difference };
}

/** Whether a line has nothing in it yet (a blank row of the form). */
export const blankLine = (l: JournalLineInput) => !l.account_id && !l.debit && !l.credit && !l.description && !l.contact_id;

/*
 * An entry's own number (journal_entries.number) is internal and never shown. People see its journal number: a manual
 * journal's own (JV-1809-001), the document's number for an entry a document made (BILL-09-2018-0001), DEP- and the
 * number for a bank deposit, TRF- and the number for a transfer, a payment's reference; anything else JE- and the entry's number.
 */

/** What an entry is called on screen and in downloads: its journal number, else JE- and its own number. */
export function entryLabel(e: { number: number | string; display_number?: string | null }): string {
  return e.display_number ? e.display_number : `JE-${e.number}`;
}

/**
 * What a ledger line came from (the API's `source`, the same block on every report and list): the kind of record, the
 * record a page can show (null when the kind has none of its own: a manual journal, a reversal), and its number.
 */
export type EntrySource = { type: string; id: string | null; number?: string | null };

/**
 * The page of each kind of record. Credit notes open with the invoices, supplier credits with the bills; a revaluation,
 * an impairment or a disposal opens its asset; a lease payment its lease; a tax settlement its return; a year-end close
 * its year. Every link from a number to its transaction goes through this one list (sourceHref).
 */
const SOURCE_PATHS: Record<string, string> = {
  invoice: "/invoices", credit_note: "/invoices", bill: "/bills", vendor_credit: "/bills", expense: "/expenses", sales_receipt: "/sales-receipts",
  payment_received: "/payments", payment_made: "/payments-made", refund: "/refunds", deposit: "/banking/deposits",
  expense_claim: "/expense-claims", goods_receipt: "/goods-received", delivery_note: "/delivery-notes",
  asset_disposal: "/fixed-assets", asset_revaluation: "/fixed-assets", asset_impairment: "/fixed-assets",
  lease: "/leases", lease_payment: "/leases", tax_settlement: "/tax/returns", closing: "/close/years",
  // TRANSFERS: a transfer has a page of its own (148); its entries name it, so its number opens it everywhere.
  transfer: "/banking/transfers",
};

const SOURCE_WORDS: Record<string, string> = {
  invoice: "Invoice", credit_note: "Credit note", bill: "Bill", vendor_credit: "Supplier credit", expense: "Expense", sales_receipt: "Cash sale",
  payment_received: "Payment received", payment_made: "Payment made", refund: "Refund", deposit: "Deposit",
  manual: "Manual journal", reversal: "Reversal", opening: "Opening balances", closing: "Year-end close", adjustment: "Audit adjustment",
  opening_equity: "Opening balance equity moved",
  transfer: "Transfer", payment: "Payment", payment_allocation: "Payment applied later", stock_adjustment: "Stock adjustment",
  bank_transaction: "Bank statement line", cash_count: "Cash count", bounced_cheque: "Bounced cheque",
  expense_claim: "Expense claim", goods_receipt: "Goods received", delivery_note: "Delivery note", depreciation: "Depreciation",
  asset_disposal: "Asset disposal", asset_revaluation: "Asset revaluation", asset_impairment: "Asset impairment",
  lease: "Lease", lease_payment: "Lease payment", tax_settlement: "Tax settlement", revaluation: "Currency revaluation",
  // Every kind the ledger writes has a word here (lib/journalSources.test.ts checks it against the API's list).
  open_item_application: "Credit applied", stock_count: "Stock count", stock_issue: "Stock issue", landed_cost: "Landed cost",
  fx_remainder: "Exchange difference cleared", bad_debt: "Bad debt written off", retention: "Retention",
  withholding_cleared: "Withholding tax cleared",
};

/** Whether a kind of entry has a word of its own here (every kind the ledger writes must: lib/journalSources.test.ts). */
export const hasSourceWord = (type: string): boolean => Object.hasOwn(SOURCE_WORDS, type);

/**
 * Where a number opens: the page of the record it came from when that kind has a page and the record is known; else
 * the journal entry (`entryId`), when one is given; else nowhere (null). The one resolver for every list and report.
 */
export function sourceHref(s: EntrySource | null | undefined, entryId?: string | null): string | null {
  const base = s && s.id ? SOURCE_PATHS[s.type] : undefined;
  if (s && s.id && base) return `${base}/${encodeURIComponent(s.id)}`;
  return entryId ? `/journal/${encodeURIComponent(entryId)}` : null;
}

/** What made an entry, in words: its record's kind when it has one ("Bill"), else the kind of entry ("Manual journal"). */
export function sourceWord(e: { source_type?: string | null; source?: EntrySource | null }): string {
  const t = e.source?.type ?? e.source_type ?? "";
  return SOURCE_WORDS[t] ?? t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, " ");
}

/** A source as a link's text: its kind and its number ("Bill BILL-0001"); the kind alone when it has no number. */
export function sourceLabel(s: EntrySource): string {
  return s.number ? `${sourceWord({ source: s })} ${s.number}` : sourceWord({ source: s });
}

/** The entry page's title: "Journal JV-1809-001"; for an entry a record made, "Bill BILL-09-2018-0001 · journal". */
export function entryTitle(e: { number: number | string; display_number?: string | null; source_type: string; source?: EntrySource | null }): string {
  return e.source?.id && e.display_number ? `${sourceWord(e)} ${e.display_number} · journal` : `Journal ${entryLabel(e)}`;
}
