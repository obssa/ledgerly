/**
 * The accounts suppliers' bills are paid from: the bank, wallet and cash accounts, and the other balance sheet accounts
 * an owner or admin marked as ones that can pay bills (an owner paying from their own pocket, a lender paying the
 * supplier directly). And the accounts a supplier's bills are usually for. The API and the database check both again.
 */

type Kinded = { type: string; subtype?: string | null };

const MONEY = ["bank", "cash", "mobile_money"];

export const isMoneyAccount = (a: { subtype?: string | null }): boolean => MONEY.includes(a.subtype ?? "");

/** Those in use that can pay a bill, the money accounts first, each group in the order given. */
export function payingAccounts<T extends { is_active: boolean; subtype?: string | null; pays_bills?: boolean }>(accounts: T[]): T[] {
  const active = accounts.filter((a) => a.is_active);
  return [...active.filter(isMoneyAccount), ...active.filter((a) => !isMoneyAccount(a) && a.pays_bills)];
}

/** Whether the mark can be put on an account of this type and kind: `kinds` as the API lists them, and a General one. */
export function canBeMarked(type: string, kind: string | null | undefined, kinds: string[] = []): boolean {
  return ["asset", "liability", "equity"].includes(type) && (!kind || kinds.includes(kind));
}

/** What a supplier's bills may be for by default: expenses, cost of goods sold, inventory, fixed assets and prepayments. */
export const isBillAccount = (a: Kinded): boolean =>
  a.type === "expense" || (a.type === "asset" && ["inventory", "fixed_asset", "prepayment"].includes(a.subtype ?? ""));
