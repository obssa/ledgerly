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

/** Non-breaking spaces: a list option keeps them, where ordinary spaces at the start are dropped. */
const STEP = "    ";

/** An account's label in a list, indented by its depth: "    1105 Savings" under "1100 Bank account". */
export function treeLabel(a: { code: string; name: string; depth?: number }): string {
  return `${STEP.repeat(a.depth ?? 0)}${a.code} ${a.name}`;
}
