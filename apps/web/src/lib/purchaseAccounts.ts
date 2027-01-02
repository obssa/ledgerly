/**
 * Which accounts a purchase line may use (25 Dec 2026): the web's copy of the API's App\Domain\Purchases\LineAccounts,
 * so the lists offer exactly what saving takes. One test table (purchaseAccounts.test.ts) pins both.
 *
 * A bill, expense or supplier credit line may use any active account kept in the company's currency, except those the
 * documents, money and the tax returns keep. Orders, requisitions, staff claims and products stay costs only. Each
 * line is a cost, a settlement (a loan repaid, drawings) or income; only a cost line takes a tax code.
 */

export type PurchaseUse = "bill" | "credit" | "supplier" | "cost";

export type LineKind = "cost" | "settlement" | "income";

type Kinded = { type: string; subtype?: string | null; system_key?: string | null; currency?: string | null; is_active?: boolean };

/** The accounts the code and the documents keep by their single key. */
export const REFUSED_KEYS = [
  "accounts_receivable", "accounts_payable", "grni", "undeposited_funds", "retained_earnings", "opening_balance_equity", "customer_deposits",
  "retention_receivable", "currency_transit", "vat_payable", "vat_receivable", "tot_payable", "withholding_payable", "withholding_receivable",
] as const;

/**
 * 172: the withholding accounts a bill's or an expense's line may use: a line on withholding payable pays the tax
 * withheld to the authority, one on withholding receivable is tax paid in advance (at customs, say). Both are
 * settlements, outside the withholding base. A supplier credit and a supplier's usual account keep refusing them.
 * Below zero, a line on withholding payable is the tax withheld from this supplier (typedWithheld).
 */
export const WITHHOLDING_KEYS = ["withholding_payable", "withholding_receivable"] as const;

/** Kinds that are never a line's account (inventory: a stock product's line goes there by itself). */
const REFUSED_KINDS = ["receivable", "payable", "inventory", "contra_asset", "retained_earnings", "opening_balance", "bank", "cash", "mobile_money"];

/** Asset kinds that are money moved, not something bought. */
const SETTLEMENT_ASSETS = ["deposit", "tax_receivable"];

/** The cost kinds an order, requisition, staff claim or product may use beside the expense accounts. */
const COST_ASSETS = ["fixed_asset", "prepayment"];

/** Whether a line (or a supplier's usual account) may use the account, as the API decides. */
export function mayUse(a: Kinded, use: PurchaseUse, base: string): boolean {
  if (a.is_active === false) return false;
  if (a.currency && a.currency !== base) return false;   // 137: never a foreign account
  const inventory = a.system_key === "inventory" || a.subtype === "inventory";
  if (inventory && (use === "credit" || use === "supplier")) return true;
  if (use === "cost") return a.type === "expense" || (a.type === "asset" && COST_ASSETS.includes(a.subtype ?? ""));
  if (use === "bill" && (WITHHOLDING_KEYS as readonly string[]).includes(a.system_key ?? "")) return true;   // 172
  if ((REFUSED_KEYS as readonly string[]).includes(a.system_key ?? "")) return false;
  if (REFUSED_KINDS.includes(a.subtype ?? "")) return false;
  if (use === "supplier" && a.type === "income") return false;
  return true;
}

/** What a line on the account is to the books. */
export function lineKind(a: Kinded): LineKind {
  if (a.type === "income") return "income";
  if (a.type === "expense") return "cost";
  if (a.type === "asset") return SETTLEMENT_ASSETS.includes(a.subtype ?? "") ? "settlement" : "cost";
  if (a.type === "liability") return a.subtype === "accrual" ? "cost" : "settlement";
  return "settlement";
}

/**
 * Whether a bill's or an expense's line is tax withheld from the supplier, typed as a line (2 Jan 2027): withholding
 * payable, below zero. It credits that account and the supplier is owed that much less; the API keeps it with the tax
 * withheld (DocumentWithholding::fromLines), and the form shows it as the line it was typed as.
 */
export const typedWithheld = (a: { type?: string; system_key?: string | null }, belowZero: boolean): boolean => belowZero && a.system_key === "withholding_payable";

/**
 * 172: why a line on a withholding account is refused as typed, in the API's words (LineAccounts): one on withholding
 * receivable is tax the company paid in advance, never below zero. Null for any other account, or a line above zero.
 */
export function withholdingLineProblem(a: Kinded & { code?: string; name?: string }, belowZero: boolean): string | null {
  if (!belowZero || a.system_key !== "withholding_receivable") return null;
  return `A line on ${`${a.code ?? ""} ${a.name ?? "this account"}`.trim()} is never below zero: it is tax you paid in advance. Tax you withhold from a supplier goes on the withholding tax payable account.`;
}

/** Whether a line on the account may carry a tax code: only a cost line. */
export const takesTax = (a: Kinded): boolean => lineKind(a) === "cost";

/** The groups of a bill's Category list, costs first. */
export const LINE_GROUPS = [
  { type: "expense", label: "Expenses" },
  { type: "asset", label: "Assets" },
  { type: "liability", label: "Liabilities" },
  { type: "equity", label: "Equity" },
  { type: "income", label: "Income" },
] as const;

/** The accounts in the groups of a bill's Category list, keeping their order inside each; groups with none left out. */
export function lineGroups<T extends { type?: string }>(accounts: T[]): { label: string; accounts: T[] }[] {
  const known = new Set<string>(LINE_GROUPS.map((g) => g.type));
  return [
    ...LINE_GROUPS.map((g) => ({ label: g.label, accounts: accounts.filter((a) => (a.type ?? "expense") === g.type) })),
    { label: "Other", accounts: accounts.filter((a) => a.type !== undefined && !known.has(a.type)) },
  ].filter((g) => g.accounts.length > 0);
}
