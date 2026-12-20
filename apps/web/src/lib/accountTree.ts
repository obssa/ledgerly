/**
 * Accounts as a list shows them: each sub-account straight under its parent, a step in per level (a savings account
 * under the current account it belongs to), codes in order within a level. An account whose parent is not in the list
 * starts a branch of its own, so a filtered list never loses one.
 */

export type TreeAccount = { id: string; code: string; parent_id?: string | null };

export function inTreeOrder<T extends TreeAccount>(rows: T[]): (T & { depth: number })[] {
  const ids = new Set(rows.map((r) => r.id));
  const byCode = (a: T, b: T) => a.code.localeCompare(b.code, undefined, { numeric: true });
  const children = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.parent_id && ids.has(r.parent_id) && r.parent_id !== r.id ? r.parent_id : "";
    children.set(key, [...(children.get(key) ?? []), r]);
  }
  const out: (T & { depth: number })[] = [];
  const seen = new Set<string>();
  const walk = (key: string, depth: number) => {
    for (const r of [...(children.get(key) ?? [])].sort(byCode)) {
      if (seen.has(r.id)) continue;   // a loop in bad data is listed once
      seen.add(r.id);
      out.push({ ...r, depth });
      walk(r.id, depth + 1);
    }
  };
  walk("", 0);
  // Anything left only by a loop of parents, at the top.
  for (const r of rows) if (!seen.has(r.id)) { seen.add(r.id); out.push({ ...r, depth: 0 }); }
  return out;
}

export type NamedAccount = TreeAccount & { name: string; balance?: string; balance_currency?: string };

/** An account as an account list needs it to show its place: what it is called and what it sits under. */
export type AccountLine = { id: string; code: string; name: string; parent_id: string | null;
  /** Step 9: its balance in its own currency (natural sign), only for a role that may see balances; money: a bank, wallet or cash account. */
  balance?: string; balance_currency?: string; money?: boolean };

/**
 * The accounts above the listed ones that the list itself leaves out (an expense list's sub-account whose parent is
 * archived, or of another kind), found in `all`: what the list shows as headings so no sub-account is ever without
 * its main account. Each once, however many listed accounts sit under it.
 */
export function ancestorsOf(listed: TreeAccount[], all: NamedAccount[]): AccountLine[] {
  const byId = new Map(all.map((a) => [a.id, a]));
  const have = new Set(listed.map((a) => a.id));
  const out: AccountLine[] = [];
  for (const row of listed) {
    let up = row.parent_id;
    while (up && !have.has(up)) {
      const a = byId.get(up);
      if (!a) break;
      have.add(a.id);   // also stops a loop in bad data
      out.push({ id: a.id, code: a.code, name: a.name, parent_id: a.parent_id ?? null });
      up = a.parent_id;
    }
  }
  return out;
}

/**
 * ancestorsOf for several lists a form shows apart (an asset list and an accumulated depreciation list), each list
 * on its own, so a main account that one list offers is still a heading in another; each account once.
 */
export function ancestorsOfLists(lists: TreeAccount[][], all: NamedAccount[]): AccountLine[] {
  const out = new Map<string, AccountLine>();
  for (const listed of lists) for (const a of ancestorsOf(listed, all)) out.set(a.id, a);
  return [...out.values()];
}

/** A row of an account list: a listed account, or (heading) a main account above some that may not itself be chosen. */
export type AccountChoice<T extends NamedAccount> =
  | (T & { depth: number; heading: false })
  | (AccountLine & { depth: number; heading: true });

/**
 * An account list in tree order with every main account above its sub-accounts: the listed accounts, and each of
 * their ancestors found in `all` (the full chart, or just the ancestors a loader sent) that is not listed, as a
 * heading that cannot be chosen.
 */
export function accountChoices<T extends NamedAccount>(listed: T[], all: NamedAccount[] = []): AccountChoice<T>[] {
  const rows = [
    ...listed.map((a) => ({ ...a, heading: false as const })),
    ...ancestorsOf(listed, all).map((a) => ({ ...a, heading: true as const })),
  ];
  return inTreeOrder(rows) as AccountChoice<T>[];
}

/** Non-breaking spaces: a list option keeps them, where ordinary spaces at the start are dropped. */
const STEP = "    ";

/** An account's label in a list, indented by its depth: "    1105 Savings" under "1100 Bank account". */
export function treeLabel(a: { code: string; name: string; depth?: number }): string {
  return `${STEP.repeat(a.depth ?? 0)}${a.code} ${a.name}`;
}
