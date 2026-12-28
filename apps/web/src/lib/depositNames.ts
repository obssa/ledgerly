import { groupAmount } from "./amountFormat";
import { itemLabel, type PartyOpenItems } from "./applications";
import { parse, toBase, toString, type Scaled } from "./decimal";
import { blankDepositLine, cleanAmount, newDepositLine, type DepositLineInput } from "./deposit";
import type { WaitingPayment } from "./api";
import { formatMoney } from "./format";
import { allocateOldestFirst, otherCurrencies, type OtherCurrency } from "./payments";

/**
 * Step 8 of 27 Dec 2026: what is open for the name chosen on a deposit's other-money line. A customer with open invoices
 * is offered a payment received against them, a supplier the way to Pay bills and, for a credit or an advance of ours
 * they hold, a refund. Either is a real payment into undeposited funds, which then takes the line's place on the
 * deposit, ticked. Nothing is ever blocked: the line may stay other money.
 */

/** An invoice (a customer's) or a bill (a supplier's) still open, as the deposit's note and its quick payment use it. */
export interface OpenDoc {
  id: string;
  /** What it is known by: an invoice's number, a bill's supplier reference (else its number). */
  number: string | null;
  date: string;
  due: string | null;
  currency: string;
  /** What it still owes, in its own currency. */
  open: string;
}

/** A supplier credit, or an advance paid to the supplier, with money left: what their refund can give back. */
export interface OpenCredit {
  kind: "vendor_credit" | "payment_made";
  id: string;
  /** "Supplier credit RC-1", "Advance TT-9". */
  label: string;
  date: string;
  currency: string;
  open: string;
}

/** What is open for one name, in every currency, as the deposit form asks for it once the name is chosen. */
export interface NameOpen {
  side: "customer" | "supplier";
  /** Oldest first: by due date (its date when it has none), then by date. */
  owed: OpenDoc[];
  /** A supplier's supplier credits and advances (none for a customer), oldest first. */
  credits: OpenCredit[];
  /**
   * Read as open items (141), so the person may record what settles them: payments received, for a customer. False when
   * only the list of open invoices or bills could be read: the note is shown, the quick payment is not offered.
   */
  full: boolean;
}

const scaled = (v: string): Scaled => {
  try {
    return parse(v.replace(/[,\s]/g, "") || "0");
  } catch {
    return 0n;
  }
};

const oldestFirst = <T extends { due: string | null; date: string }>(list: T[]): T[] =>
  list.map((x, n) => ({ x, n })).sort((a, b) => {
    const [da, db] = [a.x.due ?? a.x.date, b.x.due ?? b.x.date];
    return da < db ? -1 : da > db ? 1 : a.x.date < b.x.date ? -1 : a.x.date > b.x.date ? 1 : a.n - b.n;
  }).map(({ x }) => x);

/** What a customer's or supplier's open items (141) give the deposit: their open invoices or bills, and a supplier's credits and advances. */
export function nameOpenFromItems(side: "customer" | "supplier", items: Pick<PartyOpenItems, "owed" | "credits">): NameOpen {
  const kind = side === "customer" ? "invoice" : "bill";
  const owed = items.owed.filter((o) => o.kind === kind && scaled(o.open) > 0n)
    .map((o) => ({ id: o.id, number: kind === "bill" ? o.reference ?? o.number : o.number, date: o.date, due: o.due_date, currency: o.currency, open: o.open }));
  const credits = side === "supplier"
    ? items.credits.filter((c): c is typeof c & { kind: OpenCredit["kind"] } => (c.kind === "vendor_credit" || c.kind === "payment_made") && scaled(c.open) > 0n)
      .map((c) => ({ kind: c.kind, id: c.id, label: c.kind === "payment_made" ? (c.reference ? `Advance ${c.reference}` : "Advance") : itemLabel(c), date: c.date, currency: c.currency, open: c.open }))
    : [];
  // Credits in the order they were made (a stable sort keeps the open items' order within a day).
  return { side, owed: oldestFirst(owed), credits: [...credits].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), full: true };
}

/** The open invoices or bills alone, as their lists give them, for a role that may see them but not settle them here. */
export function nameOpenFromDocuments(side: "customer" | "supplier", documents: readonly { id: string; number: string | null; reference?: string | null;
  issue_date: string; due_date: string | null; currency: string; amount_due: string }[]): NameOpen {
  const owed = documents.filter((d) => scaled(d.amount_due) > 0n).map((d) => ({
    id: d.id, number: side === "supplier" ? d.reference ?? d.number : d.number, date: d.issue_date, due: d.due_date, currency: d.currency, open: d.amount_due,
  }));
  return { side, owed: oldestFirst(owed), credits: [], full: false };
}

/** The note under the line, for the deposit's currency. */
export interface NameNote {
  side: "customer" | "supplier";
  /** "Abebe Trading has 2 open invoices, ETB 12,400.00."; "You owe Selam Supplies 3 open bills, ETB 40,000.00."; null when only a credit is open. */
  text: string | null;
  /** What is open in the deposit's currency, oldest first: what a payment received on the deposit settles. */
  owed: OpenDoc[];
  /** What is open in other currencies, named with components/OtherCurrencies. */
  others: OtherCurrency[];
  /** A supplier's credits and advances in the deposit's currency, oldest first: what a refund on the deposit gives back. */
  credits: OpenCredit[];
  /** "Selam Supplies holds 1 supplier credit and 1 advance of ours, ETB 5,090.00." */
  creditText: string | null;
  /** Receive against them: a customer with invoices open in the deposit's currency, for a role that may receive. */
  receive: boolean;
  /** Record a refund against it: a supplier holding a credit or an advance of ours in the deposit's currency. */
  refund: boolean;
  /** The way to Pay bills: a supplier with bills open in the deposit's currency, for a role that may pay them. */
  pay: boolean;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the deposit says under a line whose name is a customer or supplier with something open, in the deposit's
 * currency (what is open in another is named apart). Null when nothing is open for them at all.
 */
export function nameNote(open: NameOpen, name: string, currency: string): NameNote | null {
  const owed = open.owed.filter((o) => o.currency === currency);
  const others = otherCurrencies(open.owed.map((o) => ({ currency: o.currency, open: o.open, due: o.due ?? o.date })), currency);
  const credits = open.credits.filter((c) => c.currency === currency);
  if (owed.length === 0 && others.length === 0 && credits.length === 0) return null;
  const sum = (list: { open: string }[]) => formatMoney(toString(list.reduce((t, x) => t + scaled(x.open), 0n)), currency);
  const customer = open.side === "customer";
  const noun = customer ? "open invoice" : "open bill";
  const text = owed.length > 0
    ? customer ? `${name} has ${count(owed.length, noun)}, ${sum(owed)}.` : `You owe ${name} ${count(owed.length, noun)}, ${sum(owed)}.`
    : others.length > 0 ? `${name} has no ${noun}s in ${currency}.` : null;
  let creditText: string | null = null;
  if (credits.length > 0) {
    const notes = credits.filter((c) => c.kind === "vendor_credit").length;
    const advances = credits.length - notes;
    const parts = [notes > 0 ? count(notes, "supplier credit") : "", advances > 0 ? count(advances, "advance") : ""].filter(Boolean).join(" and ");
    creditText = `${name} holds ${parts} of ours, ${sum(credits)}.`;
  }
  return { side: open.side, text, owed, others, credits, creditText, receive: customer && open.full && owed.length > 0, refund: !customer && credits.length > 0,
    pay: !customer && open.full && owed.length > 0 };
}

/** What a payment received on the deposit puts against each open invoice: the oldest first, up to what it settles (amount + tax withheld). */
export function fillOldestFirst(settles: string, owed: readonly OpenDoc[]): string[] {
  return allocateOldestFirst(cleanAmount(settles || "0") ?? "0", owed.map((o) => o.open));
}

/** The line's amount as the quick payment starts with it: above zero, else nothing. */
export function lineStartAmount(l: Pick<DepositLineInput, "amount">): string {
  const a = cleanAmount(l.amount);
  return a !== null && scaled(a) > 0n ? toString(scaled(a)) : "";
}

/** Keep as other money: the note is put away for this line and this name; another name chosen on it shows its own. */
export const dismissNote = (dismissed: Record<string, string>, key: string, contactId: string): Record<string, string> => ({ ...dismissed, [key]: contactId });
export const noteDismissed = (dismissed: Record<string, string>, key: string, contactId: string): boolean => dismissed[key] === contactId;

/** A payment or refund just recorded into undeposited funds, as the API answers it. */
export interface RecordedPayment {
  id: string;
  contact_id: string | null;
  contact?: { name: string } | null;
  payment_date: string;
  method: string;
  /** 173: the company's method it was paid by (none: its kind's built-in). */
  payment_method_id?: string | null;
  reference: string | null;
  currency: string;
  amount: string;
  fee?: string | null;
  fx_rate?: string | null;
  account_amount?: string | null;
}

/**
 * The payment just recorded, as it now waits to be deposited: what it put in undeposited funds (its amount less a fee),
 * and what that was booked at in the company's currency, as the API's list of waiting payments works it out (the
 * account's line of the payment's entry): in another currency, what undeposited funds took (its account amount, else
 * the amount at the rate) less the fee at the rate.
 */
export function waitingFrom(p: RecordedPayment, base: string): WaitingPayment {
  const fee = scaled(p.fee ?? "0");
  const amount = scaled(p.amount) - fee;
  let booked = amount;
  if (p.currency !== base) {
    const rate = p.fx_rate ?? "";
    const moved = p.account_amount ? scaled(p.account_amount) : toBase(scaled(p.amount), rate) ?? 0n;
    booked = moved - (fee === 0n ? 0n : toBase(fee, rate) ?? 0n);
  }
  return { id: p.id, date: p.payment_date, contact_id: p.contact_id, received_from: p.contact?.name ?? null, method: p.method,
    ...(p.payment_method_id ? { payment_method_id: p.payment_method_id } : {}), reference: p.reference,
    currency: p.currency, amount: toString(amount), booked: toString(booked) };
}

/**
 * The deposit once a payment (or a supplier's refund) has been recorded from one of its lines: the payment is among
 * those waiting, ticked, and the line is gone. When the payment is less than the line, the line keeps the rest, so the
 * deposit's total does not change behind the person's back. Every other line, payment and tick stays as it was.
 */
export function afterQuickPayment(d: { lines: DepositLineInput[]; selected: string[]; waiting: WaitingPayment[] }, key: string, payment: WaitingPayment):
  { lines: DepositLineInput[]; selected: string[]; waiting: WaitingPayment[]; rest: string | null } {
  const line = d.lines.find((l) => l.key === key);
  const typed = line ? scaled(cleanAmount(line.amount) ?? "0") : 0n;
  const left = typed - scaled(payment.amount);
  const rest = line && left > 0n ? toString(left) : null;
  let lines = rest !== null ? d.lines.map((l) => (l.key === key ? { ...l, amount: groupAmount(rest) } : l)) : d.lines.filter((l) => l.key !== key);
  // A blank line stays at the end, as typing on the last one opens another.
  if (lines.length === 0 || !blankDepositLine(lines[lines.length - 1])) lines = [...lines, newDepositLine()];
  return {
    lines,
    selected: d.selected.includes(payment.id) ? d.selected : [...d.selected, payment.id],
    waiting: d.waiting.some((w) => w.id === payment.id) ? d.waiting : [...d.waiting, payment],
    rest,
  };
}

/** The payments waiting: the API's, then those recorded from this form since it opened (each once). */
export function waitingWith<T extends { id: string }>(given: T[], added: T[]): T[] {
  return [...given, ...added.filter((a) => !given.some((g) => g.id === a.id))];
}

/** What the deposit says once a payment or refund took a line's place: "Payment from Abebe Trading, ETB 12,400.00, is recorded …". */
export function recordedNotice(kind: "payment" | "refund", name: string, p: WaitingPayment, rest: string | null): string {
  const what = kind === "payment" ? `Payment from ${name}` : `Refund from ${name}`;
  const kept = rest === null ? "" : ` The line keeps the other ${formatMoney(rest, p.currency)}.`;
  return `${what}, ${formatMoney(p.amount, p.currency)}, is recorded into undeposited funds and ticked on this deposit.${kept}`;
}
