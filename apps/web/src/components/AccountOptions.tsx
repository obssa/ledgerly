import { balanceNote } from "@/lib/accountBalance";
import { accountChoices, treeLabel, type NamedAccount } from "@/lib/accountTree";
import { kindLabel } from "@/lib/chart";
import { lineGroups } from "@/lib/purchaseAccounts";

/**
 * The choices of an account list, in tree order: each sub-account straight under its main account, a step in per
 * level. A main account the list does not offer (another kind, archived, the account being moved from) still shows
 * above its sub-accounts, greyed and not choosable; so does one the list refuses, with the reason under it in the search
 * box (and on hover). Its value
 * is its id, never "", which the search box would keep on top as the empty choice. data-parent and data-depth let the
 * search box keep a match's main accounts above it. data-note carries the account's balance (step 9), shown on the right
 * of the row in the search box, for a role that may see balances.
 */
export function AccountOptions<T extends NamedAccount>({ accounts, all, label, refused, transfers, note = balanceNote }: {
  accounts: T[];
  /** Where to find the main accounts the list leaves out: the full chart, or just those (a loader's accountParents). */
  all?: NamedAccount[];
  /** A listed account's words, when they say more than its code and name (its currency); indent with treeLabel. */
  label?: (a: T & { depth: number }) => string;
  /** Listed accounts shown but not choosable, by id, with why: a main account no sub-account goes under. */
  refused?: Record<string, string | undefined>;
  /** Money goes out of this list: a refused account offers a transfer from it, in the search box (TransferFirst). */
  transfers?: boolean;
  /** The words on the right of a row: its balance, unless said otherwise. */
  note?: (a: T) => string | undefined;
}) {
  return (
    <>
      {accountChoices(accounts, all).map((a) => {
        const why = a.heading ? undefined : refused?.[a.id];
        return (
          <option key={a.id} value={a.id} disabled={a.heading || Boolean(why) || undefined} title={why} data-depth={a.depth} data-parent={a.parent_id || undefined}
            data-note={a.heading ? undefined : note(a)} data-transfer={why && transfers ? "" : undefined}>
            {a.heading || !label ? treeLabel(a) : label(a)}
          </option>
        );
      })}
    </>
  );
}

type LineAccount = NamedAccount & { type?: string; subtype?: string | null; balance?: string; balance_currency?: string };

/** "Accrual · ETB 25,000.00 owed": a bill line's account beside its name; an expense shows its balance only. */
export function lineNote(a: LineAccount): string | undefined {
  const balance = balanceNote(a);
  if (!a.type || a.type === "expense") return balance;
  const owed = balance && a.type === "liability" && !a.balance?.startsWith("-") && Number(a.balance) !== 0 ? `${balance} owed` : balance;
  return [a.subtype ? kindLabel(a.subtype) : undefined, owed].filter(Boolean).join(" · ") || undefined;
}

/**
 * A bill's, expense's or supplier credit's Category list (25 Dec 2026): the accounts a line may use, under Expenses,
 * Assets, Liabilities, Equity and Income, costs first, each in tree order with its kind and balance. A list of one
 * type (an order's costs) has no groups.
 */
export function PurchaseLineOptions<T extends LineAccount>({ accounts, all }: { accounts: T[]; all?: NamedAccount[] }) {
  const groups = lineGroups(accounts);
  if (groups.length <= 1) return <AccountOptions accounts={accounts} all={all} note={lineNote} />;
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          <AccountOptions accounts={g.accounts} all={all} note={lineNote} />
        </optgroup>
      ))}
    </>
  );
}
