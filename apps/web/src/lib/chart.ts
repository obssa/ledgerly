/* Module 6, the chart of accounts: how the screen groups accounts and shows their balances. */

export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

export const TYPE_LABELS: Record<AccountType, string> = {
  asset: "Assets", liability: "Liabilities", equity: "Equity", income: "Income", expense: "Expenses",
};

export const KIND_LABELS: Record<string, string> = {
  fixed_asset: "Fixed asset", contra_asset: "Contra asset", prepayment: "Prepayment", deposit: "Deposit", tax_receivable: "Tax receivable",
  accrual: "Accrual", loan: "Loan", deferred_income: "Deferred income", tax_payable: "Tax payable", payroll: "Payroll",
  capital: "Capital", drawings: "Drawings", reserve: "Reserve", sales: "Sales", other_income: "Other income", contra_income: "Contra income",
  operating: "Operating", cogs: "Cost of sales", depreciation: "Depreciation", finance_cost: "Finance cost", income_tax: "Income tax",
  bank: "Bank", cash: "Cash", mobile_money: "Mobile money", receivable: "Receivable", payable: "Payable", inventory: "Inventory",
  retained_earnings: "Retained earnings", opening_balance: "Opening balance", fx: "Exchange differences",
};

/** What an account with no kind is, in a line (the API's kind_notes say what every other kind does). */
export const GENERAL_NOTE = "No special treatment: reports list it by its type, and you choose where it is offered.";

/** A kind as the chart shows it: "Fixed asset", "General" for none. */
export function kindLabel(kind: string | null | undefined): string {
  return kind ? (KIND_LABELS[kind] ?? kind) : "General";
}

/** Kinds kept by their documents (invoices, bills, stock): never given to an account by moving it. */
const KEPT_KINDS = ["receivable", "payable", "inventory"];

type Placed = { kind: string | null; is_system?: boolean; is_money?: boolean; has_entries?: boolean };

/**
 * Why an account cannot be moved under a main account with another kind, in words (the API says the same, 135), or
 * undefined when it can: under a main account with a kind a sub-account takes that kind, so one whose kind must stay
 * does not go there.
 */
export function moveRefusal(account: Placed, parent: Placed): string | undefined {
  if (!parent.kind || parent.kind === account.kind) return undefined;
  const theirs = kindLabel(parent.kind);
  if (account.is_system) return `A system account keeps its kind (${kindLabel(account.kind)}), so it does not go under an account of kind ${theirs}.`;
  if (account.is_money) return "A bank, wallet or cash account sits at the top of the chart or under one of its own kind.";
  if (account.kind && KEPT_KINDS.includes(account.kind)) return `Kept by its documents as ${kindLabel(account.kind)}, so it does not go under an account of kind ${theirs}.`;
  if (account.has_entries && account.kind) return `It has entries made as ${kindLabel(account.kind)}, so it cannot take the kind ${theirs} by moving.`;
  return undefined;
}

/** The words, whole and in any case, that say an account is money in a bank, a wallet or a cash box (the API's BankLikeName holds the same). */
export const BANK_WORDS = ["bank", "banks", "savings", "current account", "wallet", "petty cash", "cash box", "cash on hand", "cash in hand"];

const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a name looks like a bank, wallet or cash account: a bank or wallet of the country (the chart's bank_names),
 * one of BANK_WORDS, or an account number (eight digits or more, perhaps in groups). The chart says so while a
 * top-level General asset is being added, and offers Banking instead; nothing is refused because of it.
 */
export function looksLikeBankAccount(name: string, names: readonly string[] = []): boolean {
  const n = name.trim();
  if (!n) return false;
  if (/(?<!\d)\d(?:[ -]?\d){7,}(?!\d)/.test(n)) return true;
  return [...BANK_WORDS, ...names].some((w) => {
    const word = w.trim();
    return word !== "" && new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "iu").test(n);
  });
}

/** Banking's form for a new account, with what is known already, coming back to the chart after it is saved. */
export function bankingFormLink(name?: string, kind?: string): string {
  const q = new URLSearchParams({ tab: "new", from: "chart" });
  if (name?.trim()) q.set("name", name.trim());
  if (kind) q.set("kind", kind);
  return `/banking?${q.toString()}`;
}

/** How many levels of sub-accounts sit below an account in the chart: 0 for none. */
export function levelsBelow(id: string, accounts: { id: string; parent_id: string | null }[]): number {
  let level = [id];
  let height = 0;
  while (height < 10) {
    const ids = new Set(level);
    level = accounts.filter((a) => a.parent_id !== null && ids.has(a.parent_id)).map((a) => a.id);
    if (level.length === 0) break;
    height++;
  }
  return height;
}

/**
 * A balance as people read it: debit-normal accounts (assets, expenses) as they are, credit-normal ones (liabilities,
 * equity, income) with the sign turned, so a loan of 5,000 reads 5,000 and not -5,000. The ledger keeps debit minus credit.
 */
export function naturalBalance(type: AccountType, debitMinusCredit: string): string {
  const v = debitMinusCredit.trim();
  if (type === "asset" || type === "expense" || /^-?0+(\.0+)?$/.test(v)) return /^-?0+(\.0+)?$/.test(v) ? "0.00" : v;
  return v.startsWith("-") ? v.slice(1) : `-${v}`;
}

/** Accounts grouped by type, in the order of the balance sheet then the income statement, keeping the API's order inside. */
export function byType<T extends { type: AccountType }>(accounts: T[]): { type: AccountType; label: string; accounts: T[] }[] {
  return (Object.keys(TYPE_LABELS) as AccountType[])
    .map((type) => ({ type, label: TYPE_LABELS[type], accounts: accounts.filter((a) => a.type === type) }))
    .filter((g) => g.accounts.length > 0);
}

/**
 * The "+ Add new" in an account list: the kinds of account a form may add, each with the code range it takes
 * its next free code from (the IFRS for SMEs chart's: income 4xxx, cost of sales 5xxx, expenses 6xxx, assets 1xxx).
 */
export const NEW_ACCOUNT_CHOICES = {
  sales: { type: "income", kind: "sales", label: "Income", from: 4000, to: 4899 },
  other_income: { type: "income", kind: "other_income", label: "Other income", from: 4900, to: 4999 },
  operating: { type: "expense", kind: "operating", label: "Expense", from: 6000, to: 6999 },
  cogs: { type: "expense", kind: "cogs", label: "Cost of sales", from: 5000, to: 5999 },
  fixed_asset: { type: "asset", kind: "fixed_asset", label: "Fixed asset", from: 1500, to: 1599 },
  prepayment: { type: "asset", kind: "prepayment", label: "Prepayment", from: 1400, to: 1499 },
  accrual: { type: "liability", kind: "accrual", label: "Accrued expense", from: 2100, to: 2199 },
  loan: { type: "liability", kind: "loan", label: "Loan", from: 2500, to: 2599 },
  drawings: { type: "equity", kind: "drawings", label: "Drawings", from: 3300, to: 3399 },
} as const satisfies Record<string, { type: AccountType; kind: string; label: string; from: number; to: number }>;

export type NewAccountChoice = keyof typeof NEW_ACCOUNT_CHOICES;

/** What a sales form's account list may add, and what a purchase form's may. */
export const SALE_ACCOUNT_CHOICES: NewAccountChoice[] = ["sales", "other_income"];
export const COST_ACCOUNT_CHOICES: NewAccountChoice[] = ["operating", "cogs", "fixed_asset", "prepayment"];
/** A bill's or expense's line may also add an accrual (to clear it), a loan (a repayment) or drawings (lib/purchaseAccounts). */
export const BILL_ACCOUNT_CHOICES: NewAccountChoice[] = [...COST_ACCOUNT_CHOICES, "accrual", "loan", "drawings"];

/**
 * The next free code in a range: the next ten after the highest code used in it (6900 → 6910), or the first free
 * number when the tens are full; null when the range is full. Codes outside it (or not numbers) are left alone.
 */
export function nextAccountCode(codes: string[], from: number, to: number): string | null {
  const taken = new Set(codes.filter((c) => /^\d+$/.test(c)).map(Number).filter((n) => n >= from && n <= to));
  const top = Math.max(from - 10, ...taken);
  for (let n = Math.floor(top / 10) * 10 + 10; n <= to; n += 10) if (!taken.has(n)) return String(n);
  for (let n = from; n <= to; n++) if (!taken.has(n)) return String(n);
  return null;
}
