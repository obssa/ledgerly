/**
 * Paying from an account in another currency (1 Jan 2027): the payment's account is in the payment's currency or the
 * company's, so the money is moved there first, with a transfer. These are the words and the link that say so.
 */

/** A new transfer with its From and To already chosen. */
export function transferHref(from?: string | null, to?: string | null): string {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to && to !== from) q.set("to", to);
  const s = q.toString();
  return s ? `/banking/transfers/new?${s}` : "/banking/transfers/new";
}

/** The currencies of the accounts a list greys, as the question under it names them: "USD", "USD or EUR", "USD, EUR or GBP". */
export function greyedCurrencies(accounts: readonly { id: string; currency?: string | null }[], refused: Record<string, string | undefined>, base: string): string {
  const held = [...new Set(accounts.filter((a) => refused[a.id]).map((a) => a.currency ?? base))];
  return held.length < 2 ? held.join("") : `${held.slice(0, -1).join(", ")} or ${held.at(-1)}`;
}

/** The accounts a transfer opens with: those asked for in the address when they are in the list, and never the same one twice. */
export function transferStart(accounts: readonly { id: string; currency?: string | null }[], asked: { from?: string | null; to?: string | null }, base: string): { from: string; to: string } {
  const has = (id?: string | null) => accounts.find((a) => a.id === id)?.id;
  const from = has(asked.from) ?? accounts.find((a) => a.id !== asked.to)?.id ?? "";
  const wanted = has(asked.to);
  const others = accounts.filter((a) => a.id !== from);
  // From a dollar account with no To: one in the company's currency, which is where the money is wanted.
  const to = wanted && wanted !== from ? wanted : (has(asked.from) ? others.find((a) => (a.currency ?? base) === base) : undefined)?.id ?? others[0]?.id ?? "";
  return { from, to };
}
