import { parse, toString } from "./decimal";
import { formatMoney } from "./format";

/**
 * Accounts kept in another currency (a dollar bank account, a loan in euros): their balance is shown in that currency
 * first, the value in the company's currency beside it, both labelled, so one is never read as the other (137).
 */

/** An account kept in the company's own currency (none stored is the company's). */
export function keptInBase(account: { currency?: string | null }, base: string): boolean {
  return !account.currency || account.currency === base;
}

/** The two figures of a balance, each with its currency: the account's own first, then the company's when it differs. */
export function moneyPairParts(amount: string, currency: string | null | undefined, baseAmount: string | null | undefined, base: string): string[] {
  const own = currency || base;
  if (own === base) return [formatMoney(baseAmount ?? amount, base)];
  return [formatMoney(amount, own), ...(baseAmount != null ? [formatMoney(baseAmount, base)] : [])];
}

/** "USD 10,000.00 · ETB 1,234,000.00", or "ETB 1,234,000.00" for an account in the company's currency. */
export function moneyPairText(amount: string, currency: string | null | undefined, baseAmount: string | null | undefined, base: string): string {
  return moneyPairParts(amount, currency, baseAmount, base).join(" · ");
}

/**
 * A balance (debits less credits) in the account's natural sign: positive for an asset or expense with a debit balance,
 * positive for a liability, equity or income account with a credit balance.
 */
export function naturalSign(type: string, debitMinusCredit: string): string {
  const v = parse(debitMinusCredit);
  if (v === 0n) return "0.00";
  return toString(type === "asset" || type === "expense" ? v : -v);
}

/**
 * The foreign balance of a main account folded into one line: its own and every sub-account's below it, which are all
 * in its currency (129). Rows carry their parent; null when the account is not kept in another currency.
 */
export function foldedForeignTotal<R extends { account_id: string; parent_id?: string | null; currency?: string | null; foreign_balance?: string | null }>(
  rows: R[], accountId: string,
): string | null {
  const self = rows.find((r) => r.account_id === accountId);
  if (!self?.currency) return null;
  const children = new Map<string, R[]>();
  for (const r of rows) {
    if (!r.parent_id) continue;
    children.set(r.parent_id, [...(children.get(r.parent_id) ?? []), r]);
  }
  let total = 0n;
  const seen = new Set<string>();
  const walk = (r: R) => {
    if (seen.has(r.account_id)) return;
    seen.add(r.account_id);
    if (r.currency === self.currency) total += parse(r.foreign_balance ?? "0.00");
    for (const c of children.get(r.account_id) ?? []) walk(c);
  };
  walk(self);
  return toString(total);
}
