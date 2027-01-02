import { convertPrice, parse, parseRate, toBase, toString } from "./decimal";
import { formatAmount, formatMoney } from "./format";
import { acknowledgeOf } from "./editWarnings";

/**
 * The payment forms (received and made): header fields, one allocation field per open invoice or bill named
 * "alloc:<id>", and one per amount owed by journal named "item:<id>" (141). Blank or zero allocations are left out;
 * amounts keep their decimal string, thousands separators removed.
 */

const clean = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v.replace(/[,\s]/g, "") : "");
const blank = (v: string) => v === "" || /^0*(\.0*)?$/.test(v);

export function paymentBody(form: FormData, settles: "invoice" | "bill" = "invoice"): Record<string, unknown> {
  const value = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const body: Record<string, unknown> = {
    contact_id: value("contact_id"),
    account_id: value("account_id"),
    payment_date: value("payment_date"),
    method: value("method"),
    currency: value("currency"),
    amount: clean(form.get("amount")),
  };
  // 173: the company's payment method it was paid by, with its kind above; none sent, the kind's built-in one.
  for (const name of ["payment_method_id", "reference", "withholding_certificate"]) if (value(name) !== "") body[name] = value(name);
  if (body.method === "cheque" && value("cheque_number") !== "") body.cheque_number = value("cheque_number");
  for (const name of ["fee", "withholding", "fx_rate", "account_amount"]) if (!blank(clean(form.get(name)))) body[name] = clean(form.get(name));

  const allocations: Record<string, string>[] = [];
  for (const [key, v] of form.entries()) {
    if (!key.startsWith("alloc:")) continue;
    const amount = clean(v);
    if (!blank(amount)) allocations.push({ [`${settles}_id`]: key.slice(6), amount });
  }
  if (allocations.length > 0) body.allocations = allocations;
  // 141: amounts owed by journal, paid like an invoice or a bill.
  const items: { item_id: string; amount: string }[] = [];
  for (const [key, v] of form.entries()) {
    if (!key.startsWith("item:")) continue;
    const amount = clean(v);
    if (!blank(amount)) items.push({ item_id: key.slice(5), amount });
  }
  if (items.length > 0) body.items = items;
  return body;
}

/**
 * What a payment settles, spread over several lists at once (invoices or bills, and amounts owed by journal): the
 * earliest due first across all of them. Each list comes back in its own order, as decimal strings ("" for nothing).
 */
export function spreadOverOwed(settles: string, lists: readonly (readonly { due: string | null; open: string }[])[]): string[][] {
  const all = lists.flatMap((list, l) => list.map((row, i) => ({ l, i, due: row.due ?? "", open: row.open })));
  // No due date sorts first, as the oldest; equal dates keep the order given.
  const order = all.map((row, n) => ({ ...row, n })).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.n - b.n));
  const spread = allocateOldestFirst(settles, order.map((o) => o.open));
  const out = lists.map((list) => list.map(() => ""));
  order.forEach((o, n) => { out[o.l][o.i] = spread[n]; });
  return out;
}

/**
 * The money accounts a payment in `currency` may go through: one in that currency, or one in the
 * company's (a dollar invoice paid into a birr account); those in the payment's own currency first.
 */
export function paymentAccounts<T extends { currency?: string | null }>(accounts: T[], currency: string, base: string): T[] {
  const held = (a: T) => a.currency ?? base;
  return accounts.filter((a) => held(a) === currency || held(a) === base).sort((a, b) => Number(held(b) === currency) - Number(held(a) === currency));
}

/**
 * Why a money account kept in `kept` cannot take a payment in `currency` (owner's decision, 27 Dec 2026): a payment's
 * account is in the payment's currency or the company's. Said under the account in the list; how to pay from it all the
 * same is the transfer beside it (components/TransferFirst).
 */
export function paymentAccountRefusal(kept: string, currency: string, base: string): string {
  return currency === base
    ? `Kept in ${kept}: a payment in ${base} goes through an account in ${base}.`
    : `Kept in ${kept}: a payment in ${currency} goes through an account in ${currency} or ${base}.`;
}

/**
 * A payment's account list (27 Dec 2026): the accounts that may take it (`usable`, as paymentAccounts gives them) and,
 * after them, those kept in another currency, shown greyed (`listed`, with why in `refused`) rather than hidden.
 */
export function paymentAccountChoices<T extends { id: string; currency?: string | null }>(accounts: T[], currency: string, base: string): { usable: T[]; listed: T[]; refused: Record<string, string> } {
  const usable = paymentAccounts(accounts, currency, base);
  const others = accounts.filter((a) => !usable.includes(a));
  return { usable, listed: [...usable, ...others], refused: Object.fromEntries(others.map((a) => [a.id, paymentAccountRefusal(a.currency ?? base, currency, base)])) };
}

/** The currencies a contact may be paid in: their own, any of their open documents', and the company's. */
export function paymentCurrencies(own: string | null | undefined, documents: readonly { currency: string }[], base: string, enabled: readonly string[]): string[] {
  const list = [own && (own === base || enabled.includes(own)) ? own : null, ...documents.map((d) => d.currency), base].filter((c): c is string => Boolean(c));
  return [...new Set(list)];
}

/** One open invoice, bill or amount owed by journal, as the forms count what is open in each currency. */
export interface OpenAmount {
  currency: string;
  /** What is still owed, a decimal string. */
  open: string;
  /** Its due date, or its date when it has none. */
  due: string | null;
  journal?: boolean;
}

/** A contact's open invoices or bills (what they still owe) and amounts owed by journal, as open amounts. */
export function openAmounts(
  documents: readonly { currency: string; amount_due: string; due_date: string | null; issue_date?: string | null }[],
  journals: readonly { currency: string; open: string; due_date: string | null; date: string }[] = [],
): OpenAmount[] {
  return [
    ...documents.map((d) => ({ currency: d.currency, open: d.amount_due, due: d.due_date ?? d.issue_date ?? null })),
    ...journals.map((j) => ({ currency: j.currency, open: j.open, due: j.due_date ?? j.date, journal: true })),
  ];
}

/** What is open in one other currency: how many invoices or bills, how many amounts owed by journal, and the total. */
export interface OtherCurrency {
  currency: string;
  count: number;
  documents: number;
  journals: number;
  total: string;
}

/**
 * What is open in the currencies other than `current`: per currency, how many and their total (exact decimals), in
 * the order of the form's currency choices; one not among them comes after, by code. Nothing owed is left out.
 */
export function otherCurrencies(items: readonly OpenAmount[], current: string, order: readonly string[] = []): OtherCurrency[] {
  const by = new Map<string, { documents: number; journals: number; total: bigint }>();
  for (const item of items) {
    const open = safe(item.open);
    if (item.currency === current || open <= 0n) continue;
    const sum = by.get(item.currency) ?? { documents: 0, journals: 0, total: 0n };
    if (item.journal) sum.journals += 1;
    else sum.documents += 1;
    sum.total += open;
    by.set(item.currency, sum);
  }
  const rank = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length);
  return [...by.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([currency, s]) => ({ currency, count: s.documents + s.journals, documents: s.documents, journals: s.journals, total: toString(s.total) }));
}

/**
 * The currency a payment form opens on: the one in the address (?currency=) when it is a choice; else the contact's
 * own when something is open in it; else that of the open item due first (no due date counts as the oldest); else the
 * first choice. A draft's currency comes before all of these (the form's own).
 */
export function openingCurrency(choices: readonly string[], items: readonly OpenAmount[], own?: string | null, asked?: string | null): string | undefined {
  const wanted = asked?.trim().toUpperCase();
  if (wanted && choices.includes(wanted)) return wanted;
  const open = items.filter((i) => choices.includes(i.currency) && safe(i.open) > 0n);
  if (own && open.some((i) => i.currency === own)) return own;
  const oldest = open.reduce<OpenAmount | undefined>((first, i) => (first === undefined || (i.due ?? "") < (first.due ?? "") ? i : first), undefined);
  return oldest?.currency ?? choices[0];
}

/** "2 invoices, USD 1,200.00"; "1 bill and 1 amount owed by journal, USD 300.00"; "2 amounts owed by journal, USD 50.00". */
export function otherCurrencyText(o: OtherCurrency, noun: "invoice" | "bill"): string {
  const documents = o.documents > 0 ? `${o.documents} ${noun}${o.documents === 1 ? "" : "s"}` : "";
  const journals = o.journals > 0 ? `${o.journals} ${o.journals === 1 ? "amount" : "amounts"} owed by journal` : "";
  return `${[documents, journals].filter(Boolean).join(" and ")}, ${formatMoney(o.total, o.currency)}`;
}

/**
 * How what is open in another currency is paid, said beside it on a payment form that shows one currency at a time:
 * "This payment does not pay them: switch, and pay them from an account in USD or ETB." A payment is in one currency,
 * and goes through an account in that currency or in the company's.
 */
export function howPaid(currency: string, base: string, noun: "invoice" | "bill"): string {
  const held = currency === base ? base : `${currency} or ${base}`;
  return noun === "bill"
    ? `This payment does not pay them: switch, and pay them from an account in ${held}.`
    : `This payment does not settle them: switch, and receive for them into an account in ${held}.`;
}

/** "2 are open in ETB"; "1 is open in ETB and 3 in EUR": what is open in other currencies, where a credit cannot go. */
export function openElsewhere(others: readonly OtherCurrency[]): string {
  const parts = others.map((o, i) => (i === 0 ? `${o.count} ${o.count === 1 ? "is" : "are"} open in ${o.currency}` : `${o.count} in ${o.currency}`));
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The rate the bank gave: what the account moved, in the company's currency, for each unit of the payment's (6 decimals). */
export function bankRate(moved: string, amount: string): string | null {
  const m = safe(moved), a = safe(amount);
  if (m <= 0n || a <= 0n) return null;
  const micro = (m * 1_000_000n * 2n + a) / (2n * a);   // half-up, both in hundredths
  return `${micro / 1_000_000n}.${String(micro % 1_000_000n).padStart(6, "0")}`;
}

/**
 * Settles the oldest invoices first with what the payment brings in (amount received + tax withheld).
 * @param due amount still due per invoice, oldest first
 * @return the allocation per invoice, as decimal strings
 */
export function allocateOldestFirst(settles: string, due: string[]): string[] {
  let left = safe(settles);
  return due.map((d) => {
    const owed = safe(d);
    const take = left < owed ? left : owed;
    left -= take;
    return take > 0n ? toString(take) : "";
  });
}

/** Totals while typing: what the payment settles, what is allocated, and the customer credit left over. */
export function paymentTotals(amount: string, withholding: string, allocations: string[]): { settles: string; allocated: string; credit: string } {
  const settles = safe(amount) + safe(withholding);
  const allocated = allocations.reduce((s, a) => s + safe(a), 0n);
  return { settles: toString(settles), allocated: toString(allocated), credit: toString(settles - allocated) };
}

/** A row a payment can settle, as its form shows it: the number, what it still owes, and what is typed against it. */
export interface SettleRow {
  label: string;
  owed: string;
  typed: string;
}

/** Allocated against received, while typing. */
export interface AllocationCheck {
  /** The amount, as received or paid. */
  received: string;
  withheld: string;
  /** The amount plus the tax withheld: what the payment settles. */
  settles: string;
  allocated: string;
  /** settles less allocated: above zero is not allocated, below zero is allocated more than there is. */
  left: string;
  state: "even" | "over" | "under";
  /** Rows typed above what they owe, each with its sentence: "INV-0012 owes only USD 3,000.00." */
  rowsOver: { index: number; text: string }[];
}

/** `currency`: the payment's, named in what a row owes (a form that shows one; without it the amount alone). */
export function allocationCheck(amount: string, withholding: string, rows: readonly SettleRow[], currency?: string): AllocationCheck {
  const settles = safe(amount) + safe(withholding);
  const allocated = rows.reduce((s, r) => s + safe(r.typed), 0n);
  const left = settles - allocated;
  const owes = (v: bigint) => (currency ? formatMoney(v, currency) : formatAmount(v));
  const rowsOver = rows.flatMap((r, index) => (safe(r.typed) > safe(r.owed) ? [{ index, text: `${r.label} owes only ${owes(safe(r.owed))}.` }] : []));
  return { received: toString(safe(amount)), withheld: toString(safe(withholding)), settles: toString(settles), allocated: toString(allocated),
    left: toString(left), state: left > 0n ? "under" : left < 0n ? "over" : "even", rowsOver };
}

/**
 * What a payment opened again left unallocated on purpose, for the tick to start set at: an edited payment's credit
 * (kept once already: the API asks only when an edit leaves more), or a draft's when it was saved ticked.
 */
export function keptLeftOver(saved: Record<string, unknown> | null | undefined, editing: boolean): string | null {
  if (!saved) return null;
  const acknowledged = Array.isArray(saved.acknowledge) && saved.acknowledge.includes("unallocated");
  if (!editing && !acknowledged) return null;
  const typed = (["allocations", "items"] as const).flatMap((k) => (Array.isArray(saved[k]) ? (saved[k] as unknown[]) : []))
    .map((a) => (typeof a === "object" && a !== null ? String((a as { amount?: unknown }).amount ?? "") : ""));
  const c = allocationCheck(String(saved.amount ?? ""), String(saved.withholding ?? ""), typed.map((t) => ({ label: "", owed: t, typed: t })));
  return c.state === "under" ? c.left : null;
}

/**
 * While the amount has not been typed, it follows what is allocated: the allocations less the tax withheld (which
 * settles its share without passing through the bank). Empty while that is nothing.
 */
export function amountFollowing(allocated: string, withholding: string): string {
  const v = safe(allocated) - safe(withholding);
  return v > 0n ? formatAmount(v) : "";
}

/**
 * The note under the totals. Red: more is allocated than the payment settles. Amber: some is not allocated, and
 * saved like that it becomes the customer's credit (an advance to the supplier) that their balance shows.
 */
export function allocationNote(c: AllocationCheck, currency: string, kind: "invoice" | "bill", contactName: string, withheld = false): { tone: "bad" | "warn"; text: string } | null {
  if (c.state === "over") {
    const verb = kind === "invoice" ? "received" : "paid";
    return { tone: "bad", text: `${currency} ${formatAmount(-safe(c.left))} more is allocated than was ${verb}${withheld ? " and withheld" : ""}. Lower an allocation or raise the amount.` };
  }
  if (c.state === "under") {
    const left = formatAmount(safe(c.left));
    return { tone: "warn", text: kind === "invoice"
      ? `${currency} ${left} is not allocated. Saved like this it becomes a credit for ${contactName}, and their balance shows ${currency} ${left} credit until it is used.`
      : `${currency} ${left} is not allocated. Saved like this it becomes an advance to ${contactName}, and their balance shows ${currency} ${left} advance until it is used.` };
  }
  return null;
}

/**
 * An amount applied from what is left (a credit note's or supplier credit's credit, what a payment did not allocate,
 * what a refund gives back) to one document: no more than is left, and no more than the document owes (`owed`, null
 * when there is no document, as for a refund). The sentence to show, or null.
 */
export function applyProblem(amount: string, left: string, owed: string | null, label: string): string | null {
  const a = safe(amount);
  if (a > safe(left)) return `Only ${formatAmount(safe(left))} is left to apply.`;
  if (owed !== null && a > safe(owed)) return `${label} owes only ${formatAmount(safe(owed))}.`;
  return null;
}

/** What to apply to a document until something is typed: what is left, or what it owes when that is less. */
export function applyDefault(left: string, owed: string): string {
  return formatAmount(safe(owed) < safe(left) ? safe(owed) : safe(left));
}

/** The tick that keeps what is left over on purpose: "Keep ETB 2,000.00 as a credit". */
export function keepLabel(c: AllocationCheck, currency: string, kind: "invoice" | "bill"): string {
  return `Keep ${currency} ${formatAmount(safe(c.left) > 0n ? safe(c.left) : 0n)} as ${kind === "invoice" ? "a credit" : "an advance"}`;
}

/**
 * Whether what is left over is kept on purpose: ticked for at least this much (`keptUpTo`, what was left when the tick
 * was set, or what an edited payment already left). Leaving more unticks it, as the API asks again then.
 */
export function keepsLeft(c: AllocationCheck, keptUpTo: string | null): boolean {
  return c.state === "under" && keptUpTo !== null && safe(c.left) <= safe(keptUpTo);
}

/** Why the payment cannot be recorded as it stands, or null: shown by the Save button, which is off meanwhile. */
export function allocationBlock(c: AllocationCheck, keptUpTo: string | null, kind: "invoice" | "bill"): string | null {
  if (c.rowsOver.length > 0) return c.rowsOver[0].text;
  if (c.state === "over") return "More is allocated than the payment settles.";
  if (c.state === "under" && !keepsLeft(c, keptUpTo)) {
    return kind === "invoice" ? "Allocate the rest, or tick Keep as a credit." : "Allocate the rest, or tick Keep as an advance.";
  }
  return null;
}

/**
 * What a payment's save confirms (the API's `acknowledge`): what an edit confirmed (reconciled, matched, closed
 * books), and `unallocated` when the money left over is kept on purpose (the tick, named keep_as_credit).
 */
export function paymentAcknowledge(form: FormData): { acknowledge?: string[] } {
  const kinds: string[] = acknowledgeOf(form).acknowledge ?? [];
  if (form.get("keep_as_credit") === "on") kinds.push("unallocated");
  return kinds.length > 0 ? { acknowledge: kinds } : {};
}

/** What is being paid, before VAT, as goods and as services: each has its own withholding threshold. */
export interface WithholdingBasis {
  goods: string;
  services: string;
}

/** A bill as withholding sees it: its subtotal (before VAT), the goods part of it (from the API), and its total. */
export interface WithholdingBill {
  subtotal: string;
  total: string;
  /** The subtotal's goods: lines with a product that is not a service, or to cost of goods sold or a fixed asset. Missing: all services. */
  goods_subtotal?: string | null;
  /** The subtotal less the lines that buy nothing (a loan repaid, drawings: lib/purchaseAccounts). Missing: all of it. */
  purchase_subtotal?: string | null;
  /** 180: the tax withheld on the bill or invoice itself. What is due is already less it, so its payment suggests no more. */
  withholding?: string | null;
}

/**
 * Withholding is worked out on the price before VAT. The basis is the pre-VAT share of what is being paid on each bill,
 * allocation × subtotal ÷ total, split into goods (allocation × goods subtotal ÷ total) and the rest, services; exact
 * decimals, each share rounded down to the cent. A line that repays a loan or records drawings is no purchase and stays
 * out (purchase_subtotal). The API works out a payment's base the same way (WithholdingBase).
 *
 * 180: a bill or an invoice that carries its own tax withheld stays out altogether: it was withheld on the document's
 * date, and what is due is what is left. alreadyWithheld() says so under the field.
 */
export function withholdingBasis(allocations: string[], bills: WithholdingBill[]): WithholdingBasis {
  let all = 0n;
  let goods = 0n;
  bills.forEach((b, i) => {
    const total = safe(b.total);
    if (total <= 0n || safe(b.withholding ?? "") > 0n) return;
    const paid = safe(allocations[i] ?? "");
    all += (paid * safe(b.purchase_subtotal ?? b.subtotal)) / total;
    goods += (paid * safe(b.goods_subtotal ?? "")) / total;
  });
  return { goods: toString(goods), services: toString(all - goods) };
}

/**
 * 180: the note under "Tax withheld" for the bills or invoices being settled that carry their own: "BILL-7 already has
 * tax withheld on it, so nothing more is suggested for it." Empty when none of them is being paid.
 */
export function alreadyWithheld(allocations: string[], docs: { number?: string | null; reference?: string | null; withholding?: string | null }[]): string {
  const names = docs.filter((d, i) => safe(d.withholding ?? "") > 0n && safe(allocations[i] ?? "") > 0n).map((d) => d.reference || d.number || "One of them");
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} already has tax withheld on it, so nothing more is suggested for it.`;
  const shown = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${shown} already have tax withheld on them, so nothing more is suggested for them.`;
}

/** The country pack's withholding rule for one supplier (the API's withholding advice). */
export interface WithholdingRule {
  rate: string | null;
  goods_above: string | null;
  services_above: string | null;
}

/**
 * The amount to withhold the country pack suggests. Goods and services are each held against their own threshold
 * (Ethiopia: goods above ETB 20,000, services above ETB 10,000); the rate applies to each part above its threshold
 * (half-cents round up). Empty when neither is. The person paying confirms it; the API checks only exemptions.
 */
export function suggestedWithholding(rule: WithholdingRule, basis: WithholdingBasis, fxRate?: string | null): string {
  const on = withheldOn(rule, basis, fxRate);
  if (rule.rate === null || on === 0n) return "";
  let r: bigint;
  try {
    r = parseRate(rule.rate); // six decimals: 0.03 is 30000n
  } catch {
    return "";
  }
  return toString((on * r + 500_000n) / 1_000_000n);
}

/**
 * The parts of the basis above their threshold: what the rate applies to. A part with no threshold is never taxed.
 * The thresholds are in the company's currency: a part in another currency is held against them at the rate given (172).
 */
function withheldOn(rule: WithholdingRule, basis: WithholdingBasis, fxRate?: string | null): bigint {
  const r = fxRate ? cleanRate(fxRate) : null;
  const inBase = (part: string) => (r === null ? safe(part) : (toBase(safe(part), r) ?? safe(part)));
  const above = (part: string, threshold: string | null) => (threshold !== null && inBase(part) > safe(threshold) ? safe(part) : 0n);
  return above(basis.goods, rule.goods_above) + above(basis.services, rule.services_above);
}

/** 179: what the suggestion is worked out on (the parts above their thresholds), for a document's withholding line. */
export function withholdingOn(rule: WithholdingRule, basis: WithholdingBasis, fxRate?: string | null): string {
  return toString(withheldOn(rule, basis, fxRate));
}

/** The rate the tax withheld is of its base, in percent to two decimals at most, half up ("3", "2.61"); "0" on no base. */
export function withholdingRate(withheld: bigint, base: bigint): string {
  if (base <= 0n) return "0";
  const hundredths = (withheld * 10000n * 2n + base) / (2n * base);   // percent × 100
  const whole = hundredths / 100n;
  const frac = String(hundredths % 100n).padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * The hint under "Tax withheld": the code and rate, what is being paid as goods and services, and the suggestion (or
 * that both are within their thresholds). The same words on the payment, the scheduled payment and the pay run.
 */
export function withholdingHint(rule: WithholdingRule & { code: string | null }, basis: WithholdingBasis, fxRate?: string | null): string {
  const suggestion = suggestedWithholding(rule, basis, fxRate);
  const rate = rule.rate === null ? "" : `${+(Number(rule.rate) * 100).toFixed(2)}% `;
  const parts = `This payment: goods ${formatAmount(basis.goods)}, services ${formatAmount(basis.services)}`;
  return `${rule.code ?? "Withholding"}: ${rate}of the price before VAT. ${parts}${suggestion ? `; suggested ${formatAmount(suggestion)}.` : "; within the thresholds, nothing to withhold."}`;
}

/** A rate as typed, without spaces or separators, when it is a number above zero with at most 6 decimals; else null. */
function cleanRate(rate: string): string | null {
  const r = rate.replace(/[,\s]/g, "");
  return /^\d+(\.\d{1,6})?$/.test(r) && /[1-9]/.test(r) ? r : null;
}

/**
 * What a payment through an account in the company's currency moved there when only the rate is known: the amount at
 * the rate, to the cent, rounded half up as the ledger rounds (the API's PaymentAccount::through). Null while either
 * is missing.
 */
export function movedAt(amount: string, rate: string): string | null {
  const a = safe(amount);
  const r = cleanRate(rate);
  if (a <= 0n || r === null) return null;
  const v = toBase(a, r);
  return v === null ? null : toString(v);
}

/**
 * The other way round: an amount in the company's currency as the payment's, at the rate. What a figure typed in birr
 * settles of a dollar bill: to the cent, half up. Null while either is missing.
 */
export function fromBase(baseAmount: string, rate: string): string | null {
  const b = safe(baseAmount);
  const r = cleanRate(rate);
  if (b <= 0n || r === null) return null;
  return convertPrice(toString(b), r);
}

/** "= ETB 4,500.00": an amount of a payment in another currency, in the company's at the payment's rate. Null while there is nothing to say. */
export function inBase(amount: string, rate: string, base: string): string | null {
  const m = movedAt(amount, rate);
  return m === null ? null : `= ${formatMoney(m, base)}`;
}

/**
 * A figure that is too much in the payment's currency, and fits when read in the company's: someone typed birr in a
 * dollar field. `limit` is the most the field can sensibly hold (what the row owes, what is settled, the payment).
 * The sentence to show, and the amount its button puts in the field; null when the figure is within the limit, when
 * there is no rate, or when it is too much in the company's currency as well.
 */
export interface OtherCurrencyGuess {
  text: string;
  /** The amount in the payment's currency, as a field takes it ("1,000.00"). */
  use: string;
  /** The button: "Use USD 1,000.00". */
  label: string;
}

export function otherCurrencyGuess(p: { typed: string; limit: string; rate: string; currency: string; base: string }): OtherCurrencyGuess | null {
  const typed = safe(p.typed);
  const limit = safe(p.limit);
  if (p.currency === p.base || limit <= 0n || typed <= limit) return null;
  const as = fromBase(toString(typed), p.rate);
  if (as === null) return null;
  const v = safe(as);
  if (v <= 0n || v > limit) return null;
  return { text: `If ${formatAmount(typed)} is ${p.base}, that is ${formatMoney(v, p.currency)}.`, use: formatAmount(v), label: `Use ${formatMoney(v, p.currency)}` };
}

/**
 * A row's amount typed in the company's currency (a dollar bill paid from a birr account): the figure typed, and the
 * amount in the payment's currency it gave at the rate of the moment. It stands while the row still holds that amount;
 * once the row's own amount is typed over, the row is back to its amount at the rate.
 */
export interface TypedInBase {
  base: string;
  gives: string;
}

/** Whether the figure typed in the company's currency still stands for the row: the row holds what it gave. */
export function baseStands(typed: TypedInBase | undefined, amount: string): typed is TypedInBase {
  return typed !== undefined && safe(typed.gives) === safe(amount);
}

/**
 * What the account moved when rows were typed in the company's currency: those figures as typed, every other row at
 * the rate, what is not allocated at the rate, less the tax withheld at the rate (it settles its share without passing
 * through the bank). The bank's amount is then exactly what was typed, and the rate follows it (PaymentAccount::through).
 * Null when no row with an amount was typed in the company's currency, or there is no rate.
 */
export function movedByRows(rows: readonly { amount: string; base: string | null }[], withholding: string, left: string, rate: string): string | null {
  if (!rows.some((r) => r.base !== null && safe(r.amount) > 0n)) return null;
  const r = cleanRate(rate);
  if (r === null) return null;
  const at = (v: bigint) => (v <= 0n ? 0n : toBase(v, r) ?? 0n);
  let total = at(safe(left)) - at(safe(withholding));
  for (const row of rows) total += row.base !== null ? safe(row.base) : at(safe(row.amount));
  return total > 0n ? toString(total) : null;
}

/** A payment in another currency, as the line above its save bar says it. */
export interface PaymentSaid {
  direction: "in" | "out";
  currency: string;
  base: string;
  noun: "invoice" | "bill";
  /** What is typed against each row, with the row's number. */
  settled: readonly { label: string; amount: string }[];
  amount: string;
  withholding: string;
  fee: string;
  rate: string;
  /** Through an account in the company's currency: what it moved there, before the bank's fee; null in the payment's own currency. */
  moved: string | null;
  accountName?: string | null;
}

/**
 * The payment in full, in both currencies: "Pays USD 500.00 of BILL-0031 · ETB 75,000.00 leaves CBE Birr at 150.00",
 * or into an account in the payment's own currency "Receives USD 500.00 for INV-0012 · USD 500.00 reaches Dollar
 * account, booked at 150.00 (ETB 75,000.00)". What is not allocated is named as the advance or credit it becomes, the
 * tax withheld and the bank's fee each in both currencies. Null for a payment in the company's currency, and while
 * the amount or the rate is missing.
 */
export function paymentInFull(p: PaymentSaid): string | null {
  const rate = cleanRate(p.rate);
  const amount = safe(p.amount);
  if (p.currency === p.base || rate === null || amount <= 0n) return null;
  const out = p.direction === "out";
  const own = (v: bigint) => formatMoney(v, p.currency);
  const both = (v: bigint) => `${own(v)} (${formatMoney(toBase(v, rate) ?? 0n, p.base)})`;
  const used = p.settled.filter((s) => safe(s.amount) > 0n);
  const allocated = used.reduce((s, r) => s + safe(r.amount), 0n);
  const withheld = safe(p.withholding);
  const left = amount + withheld - allocated;
  if (left < 0n) return null;   // more allocated than there is: the note above says so
  const kept = out ? "an advance" : "a credit";
  const what = used.length === 0 ? null : `${own(allocated)} ${out ? "of" : "for"} ${used.length === 1 ? used[0].label : `${used.length} ${p.noun}s`}`;
  const first = what === null ? `${out ? "Pays" : "Receives"} ${own(left)} as ${kept}`
    : `${out ? "Pays" : "Receives"} ${what}${left > 0n ? `, and ${own(left)} kept as ${kept}` : ""}`;
  const parts = [first];
  if (withheld > 0n) parts.push(`${both(withheld)} withheld`);
  const account = p.accountName?.trim() || "the account";
  const verb = out ? "leaves" : "reaches";
  if (p.moved !== null) {
    const moved = safe(p.moved);
    if (moved <= 0n) return null;
    parts.push(`${formatMoney(moved, p.base)} ${verb} ${account} at ${shortRate(rate)}`);
  } else {
    parts.push(`${own(amount)} ${verb} ${account}, booked at ${shortRate(rate)} (${formatMoney(toBase(amount, rate) ?? 0n, p.base)})`);
  }
  const fee = safe(p.fee);
  if (fee > 0n) parts.push(`${out ? "plus" : "less"} the bank's fee of ${both(fee)}`);
  return parts.join(" · ");
}

/** "131.250000" → "131.25", "134.523333" stays: a rate as people read it, two decimals at least. */
export function shortRate(rate: string): string {
  const r = rate.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(r)) return rate;
  const [whole, frac = ""] = r.split(".");
  return `${whole}.${frac.replace(/0+$/, "").padEnd(2, "0")}`;
}

/**
 * The payment as a sum, under its rate: "USD 1,000.00 × 132.50 = ETB 132,500.00" when the rate gives the amount in the
 * company's currency, or "ETB 132,123.46 for USD 1,000.00: 132.12346 for 1 USD" when it was typed from the bank slip
 * and the rate is worked out from it. Null while either is missing.
 */
export function rateSum(p: { amount: string; currency: string; rate: string; base: string; moved?: string | null; fromMoved?: boolean }): string | null {
  const a = safe(p.amount);
  const r = cleanRate(p.rate);
  if (a <= 0n || r === null) return null;
  if (p.fromMoved && p.moved) {
    const m = safe(p.moved);
    return m > 0n ? `${formatMoney(toString(m), p.base)} for ${formatMoney(toString(a), p.currency)}: ${shortRate(r)} for 1 ${p.currency}` : null;
  }
  const inBase = p.moved ? safe(p.moved) : toBase(a, r);
  return inBase === null ? null : `${formatMoney(toString(a), p.currency)} × ${shortRate(r)} = ${formatMoney(toString(inBase), p.base)}`;
}

/** A payment as its entry will be posted, to work out the exchange difference before it is saved. */
export interface PaymentExchange {
  /** "in": received from a customer; "out": paid to a supplier. */
  direction: "in" | "out";
  amount: string;
  fee: string;
  withholding: string;
  /** The payment's rate: the company's currency for 1 of the payment's. */
  rate: string;
  /** Through an account in the company's currency: what it moved there (before the bank's fee); null otherwise. */
  moved: string | null;
  /** What each invoice or bill settles, with the rate it was entered at. */
  settled: readonly { amount: string; rate: string }[];
}

/**
 * The exchange gain (above zero) or loss (below) the payment's own entry will book, in hundredths of the company's
 * currency: each invoice or bill is cleared at the rate it was entered at, the money at the payment's. Worked out line
 * by line and rounded as the API posts it (PaymentPostingBuilder::received, BillPaymentPostingBuilder::paid). Null while
 * something it needs is missing, or more is allocated than the payment settles.
 */
export function exchangeOnPayment(p: PaymentExchange): bigint | null {
  const rate = cleanRate(p.rate);
  const amount = safe(p.amount);
  if (rate === null || amount <= 0n) return null;
  if (p.moved !== null && safe(p.moved) <= 0n) return null;
  const at = (v: bigint, r: string) => (v === 0n ? 0n : toBase(v, r) ?? 0n);
  let allocated = 0n;
  let cleared = 0n;
  for (const s of p.settled) {
    const a = safe(s.amount);
    if (a === 0n) continue;
    const r = cleanRate(s.rate);
    if (r === null) return null;
    allocated += a;
    cleared += at(a, r);
  }
  const fee = safe(p.fee);
  const withholding = safe(p.withholding);
  const unallocated = amount + withholding - allocated;
  if (unallocated < 0n) return null;
  const moved = p.moved === null ? null : safe(p.moved);
  const feeBase = at(fee, rate);
  if (p.direction === "in") {
    const received = amount - fee;
    const bank = received === 0n ? 0n : moved !== null ? moved - feeBase : at(received, rate);
    return bank + feeBase + at(withholding, rate) - (cleared + at(unallocated, rate));
  }
  const bank = moved !== null ? moved + feeBase : at(amount + fee, rate);
  return cleared + at(unallocated, rate) + feeBase - (bank + at(withholding, rate));
}

/**
 * The line under the rate when the payment books an exchange difference: "Exchange gain ETB 1,250.00: INV-0012 was
 * entered at 131.25." Null when there is none, or nothing is settled yet.
 */
export function exchangeNote(difference: bigint | null, base: string, settled: readonly { number: string | null; amount: string; rate: string }[], noun: "invoice" | "bill"): string | null {
  if (difference === null || difference === 0n) return null;
  const used = settled.filter((s) => safe(s.amount) !== 0n);
  if (used.length === 0) return null;
  const rates = [...new Set(used.map((s) => shortRate(s.rate)))];
  const why = used.length === 1 ? `${used[0].number ?? `the ${noun}`} was entered at ${rates[0]}`
    : rates.length === 1 ? `the ${noun}s were entered at ${rates[0]}`
      : `each ${noun} is settled at the rate it was entered at (${rates.join(", ")})`;
  const size = difference < 0n ? -difference : difference;
  return `Exchange ${difference > 0n ? "gain" : "loss"} ${formatMoney(toString(size), base)}: ${why}.`;
}

function safe(value: string): bigint {
  try {
    const v = value.replace(/[,\s]/g, "");
    return v === "" ? 0n : parse(v);
  } catch {
    return 0n;
  }
}

/**
 * A payment recorded while invoices (or bills) are open must say what it settles: an empty Settle column would
 * leave them all unpaid and the money as credit. Keeping it all as credit is a choice made on purpose (a tick).
 * Returns what to tell the person, or null when the payment can be saved.
 */
export function settleProblem(settled: string[], openCount: number, keepAsCredit: boolean, kind: "invoice" | "bill"): string | null {
  if (openCount === 0 || keepAsCredit) return null;
  const any = settled.some((v) => /[1-9]/.test(v.replace(/[,\s]/g, "")));
  if (any) return null;
  return kind === "invoice"
    ? "Fill in the Settle column first: type how much of this payment goes to each invoice, or click \"Settle oldest first\". Left empty, no invoice would be marked as paid."
    : "Fill in the Pay column first: type how much of this payment goes to each bill, or click \"Spread the amount\". Left empty, no bill would be marked as paid.";
}

/** The Settle values of a submitted payment form (fields named alloc:<id>, and item:<id> for amounts owed by journal). */
export function settledIn(form: FormData): string[] {
  return [...form.entries()].filter(([k]) => k.startsWith("alloc:") || k.startsWith("item:")).map(([, v]) => String(v));
}
