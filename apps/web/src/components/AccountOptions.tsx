import { accountChoices, treeLabel, type NamedAccount } from "@/lib/accountTree";

/**
 * The choices of an account list, in tree order: each sub-account straight under its main account, a step in per
 * level. A main account the list does not offer (another kind, archived, the account being moved from) still shows
 * above its sub-accounts, greyed and not choosable. Its value is its id, never "", which the search box would keep
 * on top as the empty choice. data-parent and data-depth let the search box keep a match's main accounts above it.
 */
export function AccountOptions<T extends NamedAccount>({ accounts, all, label }: {
  accounts: T[];
  /** Where to find the main accounts the list leaves out: the full chart, or just those (a loader's accountParents). */
  all?: NamedAccount[];
  /** A listed account's words, when they say more than its code and name (its currency); indent with treeLabel. */
  label?: (a: T & { depth: number }) => string;
}) {
  return (
    <>
      {accountChoices(accounts, all).map((a) => (
        <option key={a.id} value={a.id} disabled={a.heading || undefined} data-depth={a.depth} data-parent={a.parent_id || undefined}>
          {a.heading || !label ? treeLabel(a) : label(a)}
        </option>
      ))}
    </>
  );
}
