import { formatAmount } from "./format";

/**
 * The one balance of a customer or a supplier, as the API gives it from their open items: what is owed and open
 * (owes), what is waiting to be used (not_applied: credits, payments not applied, credits by journal), and the net of
 * the two (open_balance). Older answers carry open_balance alone: it then stands for all three.
 */
export interface PartyBalance {
  open_balance: string;
  owes?: string;
  not_applied?: string;
  overdue?: string;
}

export interface BalanceParts {
  net: string;
  owes: string;
  notApplied: string;
  overdue: string;
  /** Something is waiting to be used: the two parts are shown under the net figure. */
  hasCredits: boolean;
  /** Credits and something owed at once: "Use credits" leads to where they are applied. */
  canUseCredits: boolean;
}

const isZero = (v: string | undefined) => v === undefined || Number(v) === 0;

export function balanceParts(p: PartyBalance): BalanceParts {
  const owes = p.owes ?? p.open_balance;
  const notApplied = p.not_applied ?? "0.00";
  const hasCredits = !isZero(notApplied);
  return { net: p.open_balance, owes, notApplied, overdue: p.overdue ?? "0.00", hasCredits, canUseCredits: hasCredits && Number(owes) > 0 };
}

/**
 * A net balance below zero, as words: what the customer holds is a credit, what the company paid a supplier ahead is
 * an advance. Null when it is zero or above (something is owed): that is shown as the amount alone.
 */
export function netBalanceText(value: string, side: "receivable" | "payable"): { amount: string; word: "credit" | "advance" } | null {
  const v = value.trim();
  if (!v.startsWith("-") || /^-0*(\.0*)?$/.test(v)) return null;
  return { amount: formatAmount(v.slice(1)), word: side === "receivable" ? "credit" : "advance" };
}

/** Where a name's credits are applied: Receive a payment for a customer, Pay bills for a supplier (Credits available). */
export function creditsHref(side: "receivable" | "payable", id: string): string {
  return side === "receivable" ? `/payments/new?customer=${encodeURIComponent(id)}` : `/payments-made/new?supplier=${encodeURIComponent(id)}`;
}
