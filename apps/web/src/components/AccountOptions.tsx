import { balanceNote } from "@/lib/accountBalance";
import { accountChoices, treeLabel, type NamedAccount } from "@/lib/accountTree";

/**
 * The choices of an account list, in tree order: each sub-account straight under its main account, a step in per
 * level. A main account the list does not offer (another kind, archived, the account being moved from) still shows
 * above its sub-accounts, greyed and not choosable; so does one the list refuses, with the reason on hover. Its value
 * is its id, never "", which the search box would keep on top as the empty choice. data-parent and data-depth let the
 * search box keep a match's main accounts above it. data-note carries the account's balance (step 9), shown on the right
 * of the row in the search box, for a role that may see balances.
 */
export function AccountOptions<T extends NamedAccount>({ accounts, all, label, refused }: {
  accounts: T[];
  /** Where to find the main accounts the list leaves out: the full chart, or just those (a loader's accountParents). */
  all?: NamedAccount[];
  /** A listed account's words, when they say more than its code and name (its currency); indent with treeLabel. */
  label?: (a: T & { depth: number }) => string;
  /** Listed accounts shown but not choosable, by id, with why (said on hover): a main account no sub-account goes under. */
  refused?: Record<string, string | undefined>;
}) {
  return (
    <>
      {accountChoices(accounts, all).map((a) => {
        const why = a.heading ? undefined : refused?.[a.id];
        return (
          <option key={a.id} value={a.id} disabled={a.heading || Boolean(why) || undefined} title={why} data-depth={a.depth} data-parent={a.parent_id || undefined}
            data-note={a.heading ? undefined : balanceNote(a)}>
            {a.heading || !label ? treeLabel(a) : label(a)}
          </option>
        );
      })}
    </>
  );
}
