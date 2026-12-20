import { formatAmount } from "./format";
import { parse, toString } from "./decimal";

/** An account as the pickers have it (step 9): its balance, in its own currency with the natural sign, when the role may see it. */
export type Balanced = { balance?: string; balance_currency?: string; money?: boolean };

/** "ETB 1,250,000.00": the words beside an account in a list; none when the role may not see balances. */
export function balanceNote(a: Balanced): string | undefined {
  return a.balance === undefined ? undefined : `${a.balance_currency ?? ""} ${formatAmount(a.balance)}`.trim();
}

/**
 * What the line under "Paid from" or "Received into" says: the balance now and, once an amount in the account's own
 * currency is typed, after this money goes out or comes in. `short` is set when a bank, wallet or cash account would
 * go below zero, so the line is shown as a warning. Null when there is no balance to show.
 */
export function balanceHint(a: Balanced, amount: string, direction: "out" | "in", amountCurrency?: string): { text: string; short: boolean } | null {
  if (a.balance === undefined) return null;
  const cur = a.balance_currency ?? "";
  const now = `Balance ${cur} ${formatAmount(a.balance)}`.replace("  ", " ");
  let moved: bigint | null = null;
  try {
    moved = amount.trim() === "" ? null : parse(amount.replace(/,/g, ""));
  } catch {
    moved = null;
  }
  const same = !amountCurrency || !a.balance_currency || amountCurrency === a.balance_currency;
  if (moved === null || moved === 0n || !same) return { text: now, short: false };
  const after = parse(a.balance) + (direction === "out" ? -moved : moved);
  const word = direction === "out" ? "after this payment" : "after this";
  return { text: `${now} · ${word} ${cur} ${formatAmount(toString(after))}`.replace("  ", " "), short: Boolean(a.money) && after < 0n };
}
