import type { OpenInCurrency } from "./api";
import { formatMoney } from "./format";

/*
 * A customer's or supplier's page: what is open in each currency (open_by_currency, from the API), in words, and
 * where each currency leads: the payment form on that currency, and the lists of that name's documents in it.
 */

export type Side = "receivable" | "payable";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const id = (s: string) => encodeURIComponent(s);

/** The currencies with something owed or not applied, in the API's order (the company's own first). */
export function balanceRows(rows: readonly OpenInCurrency[] | undefined): OpenInCurrency[] {
  return (rows ?? []).filter((r) => r.owed.count > 0 || r.credits.count > 0);
}

/** Each currency gets its own row when something is open in one other than the company's. */
export function showsCurrencies(rows: readonly OpenInCurrency[], base: string): boolean {
  return rows.some((r) => r.currency !== base);
}

/** Nothing owed or waiting in the company's currency, but something in another: the card says so first. */
export function nothingInBase(rows: readonly OpenInCurrency[], base: string): boolean {
  return base !== "" && rows.length > 0 && !rows.some((r) => r.currency === base);
}

/** Open invoices (bills), not counting amounts owed by journal: what See them lists. */
export const documentsOwed = (r: OpenInCurrency) => r.owed.count - r.owed.by_journal;

/**
 * What is open in one currency, in words: "2 invoices, USD 1,200.00"; "1 bill and 1 amount owed by journal,
 * ETB 300.00"; with what is waiting: "2 invoices, USD 1,200.00, less USD 100.00 not applied"; or only that:
 * "USD 100.00 not applied".
 */
export function openText(r: OpenInCurrency, side: Side): string {
  const documents = documentsOwed(r);
  const what = [documents > 0 ? plural(documents, side === "receivable" ? "invoice" : "bill") : "",
    r.owed.by_journal > 0 ? `${plural(r.owed.by_journal, "amount")} owed by journal` : ""].filter(Boolean).join(" and ");
  const owed = r.owed.count > 0 ? `${what}, ${formatMoney(r.owed.amount, r.currency)}` : "";
  const credits = r.credits.count > 0 ? `${formatMoney(r.credits.amount, r.currency)} not applied` : "";
  return owed && credits ? `${owed}, less ${credits}` : owed || credits;
}

/** "Nothing open in ETB. Open in USD: 2 invoices, USD 1,200.00; in EUR: 1 invoice, EUR 300.00." */
export function nothingInBaseText(rows: readonly OpenInCurrency[], base: string, side: Side): string {
  return `Nothing open in ${base}. ${rows.map((r, i) => `${i === 0 ? "Open in" : "in"} ${r.currency}: ${openText(r, side)}`).join("; ")}.`;
}

/** The payment form on this currency: Receive a payment for a customer, Pay bills for a supplier. */
export function payHref(side: Side, contact: string, currency: string): string {
  return side === "receivable"
    ? `/payments/new?customer=${id(contact)}&currency=${id(currency)}`
    : `/payments-made/new?supplier=${id(contact)}&currency=${id(currency)}`;
}

/** See them: the name's open invoices (bills) in this currency. */
export function documentsHref(side: Side, contact: string, currency: string): string {
  return side === "receivable"
    ? `/invoices?customer=${id(contact)}&currency=${id(currency)}&open=1`
    : `/bills?supplier=${id(contact)}&currency=${id(currency)}&open=1`;
}

/** One currency's live quotes and open orders, each with its list (the name's, in that currency). */
export interface OpenOrders {
  currency: string;
  items: { label: string; href: string }[];
}

/**
 * The quotes and orders card: per currency with any, "2 quotes, USD 550.00" and "1 sales order, USD 600.00" (a
 * customer), or "1 purchase order, USD 400.00" (a supplier). None at all: an empty list, and no card.
 */
export function openOrders(rows: readonly OpenInCurrency[] | undefined, side: Side, contact: string): OpenOrders[] {
  const out: OpenOrders[] = [];
  for (const r of rows ?? []) {
    const q = `${side === "receivable" ? "customer" : "supplier"}=${id(contact)}&currency=${id(r.currency)}`;
    const items: OpenOrders["items"] = [];
    if (side === "receivable" && r.quotes && r.quotes.count > 0) items.push({ label: `${plural(r.quotes.count, "quote")}, ${formatMoney(r.quotes.amount, r.currency)}`, href: `/quotes?${q}` });
    if (r.orders.count > 0) {
      items.push(side === "receivable"
        ? { label: `${plural(r.orders.count, "sales order")}, ${formatMoney(r.orders.amount, r.currency)}`, href: `/sales-orders?${q}` }
        : { label: `${plural(r.orders.count, "purchase order")}, ${formatMoney(r.orders.amount, r.currency)}`, href: `/purchase-orders?${q}` });
    }
    if (items.length > 0) out.push({ currency: r.currency, items });
  }
  return out;
}
