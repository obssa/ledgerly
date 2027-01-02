import { groupAmount } from "./amountFormat";
import { parse, toBase, toString, type Scaled } from "./decimal";
import { formatAmount } from "./format";
import { lineTax, type JournalTaxRate } from "./journal";

/** One "other funds" line of a deposit as the form holds it (amounts as typed). */
export interface DepositLineInput {
  key: string;
  contact_id: string;
  account_id: string;
  description: string;
  method: string;
  /** 173: which of the company's payment methods ("" or missing: the kind alone, as a line kept before it). */
  payment_method_id?: string;
  reference: string;
  amount: string;
  location_id: string;
  class_id: string;
  project_id: string;
  /** 171: a VAT or turnover tax rate ("" for none). The amount is then before tax, or includes it, as the deposit says. */
  tax_rate_id: string;
}

/**
 * Whether a deposit's other money is typed before tax (the tax added to it) or including its tax (171), or is out of
 * scope of tax (182): no tax code on any line, and the deposit left off the VAT return, as a document's amounts are.
 */
export type AmountsAre = "exclusive" | "inclusive" | "out_of_scope";

/** What was kept or sent as a deposit's Amounts are, when it is one of the three; else the fallback. */
export const amountsAreOf = (value: unknown, fallback: AmountsAre = "exclusive"): AmountsAre =>
  (value === "exclusive" || value === "inclusive" || value === "out_of_scope" ? value : fallback);

let next = 0;
/** A blank line, with a key of its own for React. */
export function newDepositLine(): DepositLineInput {
  next += 1;
  return { key: `l${Date.now().toString(36)}${next}`, contact_id: "", account_id: "", description: "", method: "", payment_method_id: "", reference: "", amount: "", location_id: "", class_id: "", project_id: "", tax_rate_id: "" };
}

/** Whether a line has nothing in it yet (a blank row of the form): it is left out when the deposit is sent. */
export const blankDepositLine = (l: DepositLineInput) =>
  !l.account_id && !l.amount.trim() && !l.description.trim() && !l.contact_id && !l.reference.trim() && !l.method && !l.payment_method_id;

/** An amount as typed ("1,200.50", " 300 ") as a decimal string, or null when it is not one. */
export function cleanAmount(typed: string): string | null {
  const s = typed.replace(/[,\s]/g, "");
  return /^-?\d+(\.\d{1,2})?$/.test(s) ? s : null;
}

const scaled = (typed: string): Scaled => {
  const s = cleanAmount(typed);
  return s === null ? 0n : parse(s);
};

/**
 * 171: a line's amount as typed, split into what it is before tax and its tax, in hundredths and of the amount's sign, as
 * the API splits it (LineTax::split): before tax, the tax is the amount at the rate; including tax, the amount over
 * (1 + rate) is what it is before tax and the rest is the tax. Without a rate (or one not offered), all of it, no tax.
 */
export function depositLineTax(l: Pick<DepositLineInput, "amount" | "tax_rate_id">, rates: JournalTaxRate[], inclusive: boolean): { net: Scaled; tax: Scaled } {
  const typed = scaled(l.amount);
  const negative = typed < 0n;
  const size = negative ? -typed : typed;
  const tax = l.tax_rate_id ? lineTax({ account_id: "", debit: "", credit: toString(size), description: "", tax_rate_id: l.tax_rate_id }, rates, inclusive) : 0n;
  const net = inclusive ? size - tax : size;
  return negative ? { net: -net, tax: -tax } : { net, tax };
}

/** The tax of a deposit at one rate (171): what its lines at it are before tax, and their tax. */
export interface DepositTaxShare { id: string; code: string; name: string; taxable: string; tax: string }

/**
 * The deposit's sums, as the totals block shows them: the payments chosen, the other funds before tax, the subtotal
 * (both), the tax by rate and in all (171), the cash back, and what goes into the account (subtotal + tax − cash back).
 * Without tax codes the other funds are the amounts typed, and the total is payments + other funds − cash back.
 */
export function depositTotals(payments: string[], lines: DepositLineInput[], cashBack: string, rates: JournalTaxRate[] = [], inclusive = false): {
  payments: string; other: string; subtotal: string; taxes: DepositTaxShare[]; tax: string; cashBack: string; total: string;
} {
  const p = payments.reduce((t, a) => t + scaled(a), 0n);
  let o = 0n;
  let t = 0n;
  const by = new Map<string, { taxable: Scaled; tax: Scaled }>();
  for (const l of lines) {
    const { net, tax } = depositLineTax(l, rates, inclusive);
    o += net;
    t += tax;
    const rate = l.tax_rate_id ? rates.find((r) => r.id === l.tax_rate_id) : undefined;
    if (rate) {
      const g = by.get(rate.id) ?? { taxable: 0n, tax: 0n };
      by.set(rate.id, { taxable: g.taxable + net, tax: g.tax + tax });
    }
  }
  const c = scaled(cashBack);
  const taxes = rates.filter((r) => by.has(r.id)).map((r) => {
    const g = by.get(r.id) as { taxable: Scaled; tax: Scaled };
    return { id: r.id, code: r.code, name: r.name, taxable: toString(g.taxable), tax: toString(g.tax) };
  });
  return { payments: toString(p), other: toString(o), subtotal: toString(p + o), taxes, tax: toString(t), cashBack: toString(c), total: toString(p + o + t - c) };
}

/** The two choices at the top of Received from that add a name instead of choosing one (2 Jan 2027). */
export const ADD_CUSTOMER = "__add_customer__";
export const ADD_SUPPLIER = "__add_supplier__";

/** What a choice in Received from adds, a customer or a supplier; null when it is a name, or none. */
export const addsName = (value: string): "customer" | "supplier" | null => (value === ADD_CUSTOMER ? "customer" : value === ADD_SUPPLIER ? "supplier" : null);

export interface DepositName { id: string; name: string; kind: "customer" | "supplier" | "other" }

/** The names with one just added, in its place by name; one already listed is replaced, not listed twice. */
export function withName(names: DepositName[], added: DepositName): DepositName[] {
  return [...names.filter((n) => n.id !== added.id), added].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * The lines the API is sent (blank rows left out), in the API's shape. Out of scope of tax (182, `untaxed`): no line
 * sends its tax code, as the API would keep none. A class, location or project column turned off for the deposit form
 * (`off`, Settings › Forms) sends nothing either.
 */
export function depositLinesBody(lines: DepositLineInput[], untaxed = false, off: readonly ("class" | "location" | "project")[] = []): Record<string, string>[] {
  const hidden = new Set<string>(off.map((kind) => `${kind}_id`));
  return lines.filter((l) => !blankDepositLine(l)).map((l) => {
    const out: Record<string, string> = { account_id: l.account_id, amount: cleanAmount(l.amount) ?? l.amount.trim() };
    for (const k of ["contact_id", "description", "method", "reference", "location_id", "class_id", "project_id", "tax_rate_id"] as const) {
      const v = l[k].trim();
      if (v && !(untaxed && k === "tax_rate_id") && !hidden.has(k)) out[k] = v;
    }
    if (l.payment_method_id) out.payment_method_id = l.payment_method_id;
    return out;
  });
}

/**
 * Which form rows the API's messages are about: it numbers only the lines sent (lines.0 is the first row that is not
 * blank), so its index is mapped back to the row's key.
 */
export function rowOfSentLine(lines: DepositLineInput[], index: number): string | null {
  return lines.filter((l) => !blankDepositLine(l))[index]?.key ?? null;
}

/**
 * The lines a deposit had, back in the form for its edit, amounts grouped as typed ones are ("1,200.50"). A line is kept
 * before tax (171): on a deposit whose amounts include tax it opens as it was typed, with its tax.
 */
export function depositLinesFrom(lines: { kind: string; contact_id: string | null; account: { id: string } | null; description: string | null; method: string | null; payment_method_id?: string | null;
  reference: string | null; amount: string; location_id: string | null; class_id: string | null; project_id: string | null; tax_rate_id?: string | null; tax_amount?: string }[],
  inclusive = false): DepositLineInput[] {
  return lines.filter((l) => l.kind === "other").map((l) => ({
    ...newDepositLine(), contact_id: l.contact_id ?? "", account_id: l.account?.id ?? "", description: l.description ?? "", method: l.method ?? "", payment_method_id: l.payment_method_id ?? "",
    reference: l.reference ?? "", amount: groupAmount(inclusive ? toString(scaled(l.amount) + scaled(l.tax_amount ?? "0")) : l.amount),
    location_id: l.location_id ?? "", class_id: l.class_id ?? "", project_id: l.project_id ?? "", tax_rate_id: l.tax_rate_id ?? "",
  }));
}

/** A payment waiting in undeposited funds, as the deposit form weighs it: its currency, its amount in it, and what that was booked at. */
type Waiting = { id: string; currency: string; amount: string; booked: string };

/**
 * Which waiting payments a deposit in `currency` takes (170). Those in its own currency (`here`), for what they put in
 * undeposited funds. Into an account in the company's currency, also those in any other (`cross`), for what the bank
 * gave for them. The rest wait for a deposit in their own currency (`elsewhere`), and the form names them.
 */
export function depositablePayments<T extends Waiting>(waiting: T[], currency: string, base: string): { here: T[]; cross: T[]; elsewhere: T[] } {
  const here = waiting.filter((p) => p.currency === currency);
  const others = waiting.filter((p) => p.currency !== currency);
  return currency === base ? { here, cross: others, elsewhere: [] } : { here, cross: [], elsewhere: others };
}

/**
 * The note under the payments of a deposit in another currency than the company's: what waits in other currencies,
 * each with its sum and count, and where it goes ("Also waiting in other currencies: ETB 1,500.00 (3 payments), EUR
 * 200.00 (1 payment). …"). Null when nothing does.
 */
export function waitingElsewhereNote(elsewhere: Waiting[], base: string): string | null {
  if (elsewhere.length === 0) return null;
  const by = new Map<string, { sum: Scaled; count: number }>();
  for (const p of elsewhere) {
    const g = by.get(p.currency) ?? { sum: 0n, count: 0 };
    by.set(p.currency, { sum: g.sum + scaled(p.amount), count: g.count + 1 });
  }
  const order = [...by.keys()].sort((a, b) => (a === base ? -1 : b === base ? 1 : a.localeCompare(b)));
  const parts = order.map((c) => {
    const g = by.get(c) as { sum: Scaled; count: number };
    return `${c} ${formatAmount(g.sum)} (${g.count} ${g.count === 1 ? "payment" : "payments"})`;
  });
  const where = elsewhere.some((p) => p.currency !== base)
    ? `Deposit them into an account in their own currency, or into one in ${base} for what the bank gave.`
    : `Deposit them into an account in ${base}.`;
  return `Also waiting in other currencies: ${parts.join(", ")}. ${where}`;
}

/**
 * What a payment counts for on the deposit, in the deposit's currency: its amount; or, for one in another currency on a
 * deposit in the company's, what the bank gave as typed, else what it was booked at (no difference).
 */
export function paymentAmount(p: Waiting, currency: string, banked: Record<string, string>): string {
  if (p.currency === currency) return p.amount;
  const typed = banked[p.id]?.trim() ?? "";
  return typed === "" ? p.booked : typed;
}

/** Whether what the bank gave, as typed for a payment in another currency, is not an amount above zero. */
export function bankedBad(p: Waiting, currency: string, banked: Record<string, string>): boolean {
  if (p.currency === currency) return false;
  const s = cleanAmount(paymentAmount(p, currency, banked));
  return s === null || parse(s) <= 0n;
}

/** What the API is sent as `banked`, by payment id: what the bank gave for each payment chosen in another currency. */
export function bankedBody(chosen: Waiting[], currency: string, banked: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of chosen) {
    if (p.currency === currency) continue;
    const typed = paymentAmount(p, currency, banked);
    out[p.id] = cleanAmount(typed) ?? typed;
  }
  return out;
}

/**
 * The exchange difference a deposit in the company's currency books (170): what the bank gave for its payments in
 * other currencies less what they were booked at. Above zero a gain, below a loss.
 */
export function exchangeDifference(chosen: Waiting[], currency: string, banked: Record<string, string>): string {
  return toString(chosen.filter((p) => p.currency !== currency).reduce((t, p) => t + scaled(paymentAmount(p, currency, banked)) - scaled(p.booked), 0n));
}

/**
 * A deposit into an account in another currency, in the company's, as the API books it: each payment at what it was
 * booked at, each other line and the cash back at the deposit's rate, each rounded once to the cent; a line with tax
 * (171) as two, before tax and its tax, each at the rate, as its entry has them. Null without a rate.
 */
export function depositInBase(booked: string[], lines: DepositLineInput[], cashBack: string, rate: string, rates: JournalTaxRate[] = [], inclusive = false): string | null {
  const back = toBase(scaled(cashBack), rate);
  if (back === null) return null;
  const other = lines.reduce((t, l) => {
    const { net, tax } = depositLineTax(l, rates, inclusive);
    return t + (toBase(net, rate) ?? 0n) + (toBase(tax, rate) ?? 0n);
  }, 0n);
  return toString(booked.reduce((t, b) => t + scaled(b), 0n) + other - back);
}

/**
 * The accounts a deposit in `currency` cannot use, by id, with why (170): those kept in a third currency. A deposit
 * takes accounts in its own currency or the company's, as a journal in that currency does; money between currencies
 * moves with a transfer.
 */
export function refusedForDeposit(accounts: { id: string; currency?: string | null }[], currency: string, base: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of accounts) {
    const kept = a.currency ?? base;
    if (kept === base || kept === currency) continue;
    out[a.id] = currency === base
      ? `Kept in ${kept}: a deposit in ${base} takes accounts in ${base}. Move money between currencies with a transfer.`
      : `Kept in ${kept}: a deposit in ${currency} takes accounts in ${currency} or ${base}. Move money between currencies with a transfer.`;
  }
  return out;
}

/** The kinds of money account, as the deposit form names them. */
export const MONEY_KIND = { bank: "Bank", mobile_money: "Wallet", cash: "Cash" } as const;
export type MoneyKind = keyof typeof MONEY_KIND;

/** An account's money kind (bank, wallet or cash), or null: an ordinary account, or undeposited funds (payments waiting). */
export function moneyKind(a: { subtype?: string | null; system_key?: string | null } | undefined): MoneyKind | null {
  const s = a?.subtype;
  return s && (Object.keys(MONEY_KIND) as string[]).includes(s) && a?.system_key !== "undeposited_funds" ? (s as MoneyKind) : null;
}

/** Whether a line's description reads like money the owner put in ("capital", "owner's money", "investment"). */
export const soundsLikeCapital = (description: string) => /capital|owner|invest/i.test(description);

/**
 * What the form says under a deposit line whose money comes from another of the company's money accounts. From a bank
 * or wallet account it is a move between the company's own accounts (the form offers Transfer, which is the place for
 * it); from a cash account it is simply the cash being banked. A description that reads like capital also gets a
 * pointer to the owner's capital account. Null for an ordinary account.
 */
export function moneyLineNote(from: { code: string; name: string; subtype?: string | null; system_key?: string | null } | undefined,
  into: { name: string } | undefined, description: string): { text: string; transfer: boolean; capital: string | null } | null {
  const kind = moneyKind(from);
  if (!from || !kind) return null;
  const capital = soundsLikeCapital(description) ? "For money the owner put in, choose the owner's capital account." : null;
  if (kind === "cash") return { text: `Cash from ${from.code} ${from.name} banked.`, transfer: false, capital };
  const what = kind === "bank" ? "a bank account" : "a wallet account";
  return {
    text: `${from.code} is ${what}: this moves money from ${from.name} to ${into ? into.name : "the deposit account"}. For money between your ${kind === "bank" ? "banks" : "accounts"}, use`,
    transfer: true,
    capital,
  };
}
