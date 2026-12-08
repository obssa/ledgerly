/*
 * Folding a report's groups and parent accounts in the browser (components/Fold.tsx), without loading the page again.
 *
 * The page sends every line the report can show: the open tree, and for each foldable group or parent its folded line.
 * Each line says which folds hide it; a folded line says whose it is. Folding then only hides and shows rows, at once
 * and where the person is, and the address keeps `collapse` up to date so the files, Print, Save and the way back
 * from a ledger give the same lines.
 */
import { pickCollapse, type Collapse } from "./trialTree";

/** The balance sheet's three sections fold only one by one: "Collapse all" leaves them open (lib/compareLines.ts). */
const SECTIONS = new Set(["g.assets", "g.liabilities", "g.equity"]);

export const NOTHING_FOLDED: Collapse = { all: false, codes: new Set() };

/** Whether this group or parent is folded now. */
export const isFolded = (key: string, c: Collapse) => c.codes.has(key) || (c.all && !SECTIONS.has(key));

/** A line of the report with what folds it away. */
export type FoldedLine<T> = {
  line: T;
  /** Its id, unique on the page (a parent's open line and its folded line are two). */
  id: string;
  /** The groups and parents that hide it when folded (those it sits in, and its own for an open parent and its total). */
  hiders: string[];
  /** The folded line of this group or parent: shown only while it is folded. */
  variantOf?: string;
};

/** Whether a line is hidden while `c` is folded. */
export function isHidden(l: { hiders: string[]; variantOf?: string }, c: Collapse): boolean {
  if (l.hiders.some((k) => isFolded(k, c))) return true;
  return l.variantOf !== undefined && !isFolded(l.variantOf, c);
}

/**
 * Every line of a report that folds, from its builder: the open tree, each group's or parent's folded line placed just
 * before its open one, and for each line the folds that hide it. Found by building the report with one fold at a time,
 * so it stays exact whatever the builder does.
 */
export function foldUnion<T>(build: (c: Collapse) => T[], id: (l: T) => string, foldOf: (l: T) => { key: string; folded: boolean } | undefined): FoldedLine<T>[] {
  const open = build(NOTHING_FOLDED);
  const openIds = open.map(id);
  const inOpen = new Set(openIds);
  const hiders = new Map<string, string[]>(openIds.map((i) => [i, []]));
  const keys = [...new Set(open.flatMap((l) => foldOf(l)?.key ?? []))];
  const folded = new Map<string, T>();
  for (const key of keys) {
    const lines = build({ all: false, codes: new Set([key]) });
    const shown = new Set(lines.map(id));
    for (const i of openIds) if (!shown.has(i)) hiders.get(i)!.push(key);
    const own = lines.find((l) => !inOpen.has(id(l)) && foldOf(l)?.key === key && foldOf(l)?.folded);
    if (own) folded.set(key, own);
  }
  const out: FoldedLine<T>[] = [];
  open.forEach((line, n) => {
    const f = foldOf(line);
    const variant = f && !f.folded ? folded.get(f.key) : undefined;
    if (f && variant) out.push({ line: variant, id: id(variant), hiders: hiders.get(openIds[n])!.filter((k) => k !== f.key), variantOf: f.key });
    out.push({ line, id: openIds[n], hiders: hiders.get(openIds[n])! });
  });
  return out;
}

/** The `collapse` in an address, or in the address its `back` leads to (a ledger opened from the report). */
export function withCollapse(href: string, value: string | undefined, where: "self" | "back"): string {
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  if (where === "back") {
    const back = q.get("back");
    if (!back) return href;
    q.set("back", withCollapse(back, value, "self"));
  } else if (value) q.set("collapse", value);
  else q.delete("collapse");
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** The fold in an address's query (for the browser's current address). */
export const collapseOf = (search: string): Collapse => pickCollapse(new URLSearchParams(search).get("collapse") ?? "");
