/**
 * The rules of the form that opens a bank, wallet or cash account (Banking and cash, and "+ Add new"): the currency is
 * chosen first, any currency at all; a sub-account keeps its main account's currency (the API and the database hold
 * this too, 129), so only main accounts in the chosen currency are offered to put it under.
 */

/** An account it may go under: its kind and currency (null or the company's own: the company's currency). */
export interface MainAccount {
  id: string;
  code: string;
  name: string;
  kind: string;
  currency?: string | null;
}

/** The currency an account is kept in, with null meaning the company's. */
export function keptIn(account: Pick<MainAccount, "currency">, base: string): string {
  return account.currency || base;
}

/** The main accounts a new account of this kind and currency can go under. */
export function mainAccountsFor<T extends MainAccount>(accounts: T[], kind: string, currency: string, base: string): T[] {
  return accounts.filter((a) => a.kind === kind && keptIn(a, base) === currency);
}

/**
 * The currencies to choose from, in three groups: the company's own, those it already works in, and every other one (to
 * turn on as the account opens). Each code once, the last two in alphabetical order.
 */
export function currencyChoices(base: string, on: string[], all: string[]): { base: string; on: string[]; others: string[] } {
  const inUse = [...new Set(on.filter((c) => c !== base))].sort();
  const taken = new Set([base, ...inUse]);
  return { base, on: inUse, others: [...new Set(all)].filter((c) => !taken.has(c)).sort() };
}

/**
 * After the currency changes: the main account chosen stays only if it is kept in the new currency. When it is not,
 * the account goes to the top of the chart, and `moved` says from under which account, so the form can say why.
 */
export function afterCurrencyChange<T extends MainAccount>(chosen: T | undefined, currency: string, base: string): { parentId: string; moved: T | null } {
  if (!chosen) return { parentId: "", moved: null };
  return keptIn(chosen, base) === currency ? { parentId: chosen.id, moved: null } : { parentId: "", moved: chosen };
}

/**
 * What the form says under Currency, or null for the company's own: how a foreign account is kept, and for a currency
 * not on yet, that it is turned on with the account (or who can turn it on).
 */
export function currencyNote(currency: string, base: string, on: string[], canTurnOn: boolean): { text: string; refused: boolean } | null {
  if (!currency || currency === base) return null;
  const kept = `Amounts are kept in ${currency} and in ${base} at each day's rate; revalue it at month end under Accounting.`;
  if (on.includes(currency)) return { text: kept, refused: false };
  return canTurnOn
    ? { text: `${currency} is turned on for the company when this account opens. ${kept}`, refused: false }
    : { text: `${currency} is not turned on for the company yet: ask an owner or admin to turn it on in Settings, under Accounting.`, refused: true };
}

/** Why the account no longer sits under the main account first chosen. */
export function movedNote(moved: Pick<MainAccount, "code" | "name" | "currency">, currency: string, base: string): string {
  return `A sub-account keeps its main account's currency, and ${moved.code} ${moved.name} is kept in ${keptIn(moved, base)}: this ${currency} account sits beside it in the chart, as a main account.`;
}

/**
 * A currency the name already says, other than the company's ("CBE 1000123456788-USD", "Dashen EUR account"): a
 * separate three-letter code in capitals that is a currency. The form starts in it; null when the name names none.
 */
export function currencyInName(name: string | undefined, base: string, codes: string[]): string | null {
  const known = new Set(codes);
  for (const word of (name ?? "").split(/[^A-Za-z]+/)) {
    if (/^[A-Z]{3}$/.test(word) && word !== base && known.has(word)) return word;
  }
  return null;
}
