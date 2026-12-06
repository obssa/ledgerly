/* The trial balance as a tree: sub-accounts under their parent with a "Total" line, which accounts it lists, and which
 * parents are folded. Shared by the page and its CSV and Excel files, so both show the same lines. */

import type { TrialBalanceRow } from "./api";
import { parse, toString } from "./decimal";

/** Which accounts the trial balance lists (the API's `rows`). */
export const TB_ROWS = [
  ["all", "All accounts"],
  ["active", "Accounts with activity"],
  ["non_zero", "Accounts with a balance"],
] as const;
export type TbRows = (typeof TB_ROWS)[number][0];

/** The rows asked for; every account unless another choice is named. */
export const pickTbRows = (v: unknown): TbRows => (v === "active" || v === "non_zero" ? v : "all");

/** Account codes are shown unless `codes=hide`. */
export const pickShowCodes = (v: unknown): boolean => v !== "hide";

/** Folded parents: `collapse=all`, or their codes joined by commas. Anything that is not a code is dropped. */
export type Collapse = { all: boolean; codes: Set<string> };
// An account code, or a balance sheet group as `g.current_assets`.
const CODE = /^[A-Za-z0-9._-]{1,40}$/;
export function pickCollapse(v: unknown): Collapse {
  if (typeof v !== "string" || v === "") return { all: false, codes: new Set() };
  if (v === "all") return { all: true, codes: new Set() };
  return { all: false, codes: new Set(v.split(",").filter((c) => CODE.test(c)).slice(0, 200)) };
}
/** The `collapse` value as a query parameter (undefined when nothing is folded). */
export const collapseParam = (c: Collapse): string | undefined => (c.all ? "all" : c.codes.size ? [...c.codes].sort().join(",") : undefined);
/** Fold or unfold one parent. Unfolding one while everything is folded folds every other parent instead. */
export function toggleCollapse(c: Collapse, code: string, parents: string[]): Collapse {
  const folded = new Set(c.all ? parents : c.codes);
  if (folded.has(code)) folded.delete(code); else folded.add(code);
  return { all: false, codes: folded };
}

/** One line of the tree: an account (its own amounts, or a folded parent's with its sub-accounts) or a parent's total. */
export type TbLine = {
  kind: "account" | "total";
  account_id: string;
  code: string;
  name: string;
  depth: number;
  /** Debit, credit, for each date. */
  values: (string | null)[];
  /** An account with sub-accounts listed under it. */
  parent: boolean;
  /** A parent shown folded: its amounts are its own and its sub-accounts' together. */
  folded: boolean;
};

type Node = { row: TrialBalanceRow; own: (TrialBalanceRow | undefined)[]; children: Node[] };

/** Debit and credit of a net balance (debit less credit), as the trial balance shows one. */
function sides(net: bigint): [string, string] {
  return net >= 0n ? [toString(net), "0.00"] : ["0.00", toString(-net)];
}

/**
 * The trial balance at each date as lines: accounts by code, each sub-account under its parent (indented), and after a
 * parent's sub-accounts a "Total {parent}" line with the parent and everything under it, as a net debit or credit. A
 * folded parent is one line with that total. The report's grand total is not here: it is the sum of the rows as they
 * came (lib/ledger.ts trialTotals), so it never counts a sub-account twice.
 */
export function trialBalanceTree(results: TrialBalanceRow[][], collapse: Collapse = { all: false, codes: new Set() }): TbLine[] {
  const nodes = new Map<string, Node>();
  results.forEach((rows, i) => rows.forEach((r) => {
    let n = nodes.get(r.account_id);
    if (!n) { n = { row: r, own: results.map(() => undefined), children: [] }; nodes.set(r.account_id, n); }
    n.own[i] = r;
  }));
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const parent = n.row.parent_id ? nodes.get(n.row.parent_id) : undefined;
    if (parent && parent !== n) parent.children.push(n); else roots.push(n);
  }
  const byCode = (a: Node, b: Node) => a.row.code.localeCompare(b.row.code, undefined, { numeric: true });

  // Each node's net (debit less credit) at each date, its sub-accounts included.
  const net = new Map<Node, bigint[]>();
  const rolled = (n: Node, seen = new Set<Node>()): bigint[] => {
    const known = net.get(n);
    if (known) return known;
    seen.add(n);
    const sum = n.own.map((r) => (r ? parse(r.debit || "0") - parse(r.credit || "0") : 0n));
    for (const c of n.children) if (!seen.has(c)) rolled(c, seen).forEach((v, i) => { sum[i] += v; });
    net.set(n, sum);
    return sum;
  };

  const out: TbLine[] = [];
  const emit = (n: Node, depth: number, seen: Set<Node>) => {
    if (seen.has(n)) return;
    seen.add(n);
    const base = { account_id: n.row.account_id, code: n.row.code, name: n.row.name, depth };
    if (n.children.length === 0) {
      out.push({ ...base, kind: "account", parent: false, folded: false, values: n.own.flatMap((r) => (r ? [r.debit, r.credit] : [null, null])) });
      return;
    }
    const totals = rolled(n).flatMap(sides);
    if (collapse.all || collapse.codes.has(n.row.code)) {
      out.push({ ...base, kind: "account", parent: true, folded: true, values: totals });
      return;
    }
    out.push({ ...base, kind: "account", parent: true, folded: false, values: n.own.flatMap((r) => (r ? [r.debit, r.credit] : [null, null])) });
    for (const c of [...n.children].sort(byCode)) emit(c, depth + 1, seen);
    out.push({ ...base, kind: "total", name: `Total ${n.row.name}`, parent: true, folded: false, values: totals });
  };
  const seen = new Set<Node>();
  for (const r of roots.sort(byCode)) emit(r, 0, seen);
  return out;
}

/** The codes of every account that has sub-accounts listed (for "Collapse all" and the fold toggles). */
export const parentCodes = (lines: TbLine[]): string[] => [...new Set(lines.filter((l) => l.parent).map((l) => l.code))];
