import type { TransferDetail } from "./api";

/**
 * Transfers between the company's own bank, wallet and cash accounts (148): what the form sends, and what an edit
 * starts from. Amounts and rates stay the decimal strings the person typed (less thousands separators) or the API
 * gave; nothing here does arithmetic on money.
 */

/** An amount or a rate as typed, without thousands separators or spaces. */
export const typed = (v: string | undefined | null): string => (v ?? "").replace(/[,\s]/g, "");

/**
 * The body of a transfer from its form's fields: a new one, a draft's payload, or an edit. Empty optional fields are
 * left out, so the API takes the day's rate and no fee.
 */
export function transferBody(get: (name: string) => string | undefined): Record<string, string> {
  const optional = (name: string) => (typed(get(name)) ? { [name]: typed(get(name)) } : {});
  return {
    from_account_id: get("from_account_id") ?? "", to_account_id: get("to_account_id") ?? "",
    date: get("date") ?? "", amount: typed(get("amount")),
    ...optional("fee"), ...optional("amount_received"), ...optional("fx_rate"), ...optional("fx_rate_to"),
    ...(get("memo") ? { memo: get("memo") as string } : {}),
  };
}

/** A posted transfer as its form's fields, for an edit: a fee of nothing and the same amount received are left empty. */
export function transferFields(t: TransferDetail): Record<string, string> {
  const across = t.currency !== t.received_currency;
  return {
    from_account_id: t.from_account.id, to_account_id: t.to_account.id, date: t.date, amount: t.amount,
    ...(across ? { amount_received: t.amount_received } : {}),
    ...(t.fx_rate ? { fx_rate: t.fx_rate } : {}), ...(t.fx_rate_to ? { fx_rate_to: t.fx_rate_to } : {}),
    ...(t.fee !== "0.00" ? { fee: t.fee } : {}), ...(t.memo ? { memo: t.memo } : {}),
  };
}

/** How a transfer reads in one line: "300.00 ETB" or, across currencies, "500.00 USD → 450.00 EUR". Amounts as given. */
export function transferAmounts(t: { amount: string; currency: string; amount_received: string; received_currency: string }, format: (v: string) => string): string {
  return t.currency === t.received_currency ? `${format(t.amount)} ${t.currency}`
    : `${format(t.amount)} ${t.currency} → ${format(t.amount_received)} ${t.received_currency}`;
}

/** The transfers list's filters from the URL: an account (either side), a status, a search; nothing else passes. */
export function transferFilters(q: Record<string, string | string[] | undefined>): { account_id?: string; status?: "posted" | "voided"; search?: string; page?: string } {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return {
    ...(uuid.test(one(q.account)) ? { account_id: one(q.account) } : {}),
    ...(q.status === "posted" || q.status === "voided" ? { status: q.status } : {}),
    ...(one(q.search) ? { search: one(q.search).slice(0, 100) } : {}),
    ...(/^[1-9]\d{0,3}$/.test(one(q.page)) && one(q.page) !== "1" ? { page: one(q.page) } : {}),
  };
}
