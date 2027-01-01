/**
 * Searching a dropdown list: type any part of a name, in any order and any case,
 * and the list narrows to what matches ("off sup" finds "6800 Office supplies"). Accents and Ethiopic or Latin
 * spacing do not matter. Pure, so it is tested on its own (selectSearch.test.ts).
 */

export interface ChoiceOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
  /** Why a choice cannot be chosen (a main account no sub-account goes under): said under it, and on hover. */
  title?: string;
  /** An account money cannot go out of here: its row offers a transfer from it. */
  transfer?: boolean;
  /** "+ Add new" and the empty "Choose…" choice: kept at the top of the list whatever is typed. */
  pinned?: boolean;
  /** In an account list: the value of the choice it sits under (its main account), and how many steps in it is. */
  parent?: string;
  depth?: number;
  /** Step 9: said on the right of the row, small: an account's balance. */
  note?: string;
  /** Shown only to keep a match's main account above it: not itself a match, so not where the highlight starts. */
  context?: boolean;
}

/** Lists shorter than this keep the browser's own dropdown: a search box over three choices only gets in the way. */
export const SEARCH_FROM = 8;

/** Lower case, accents dropped, runs of spaces and punctuation read as one space. */
export function fold(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s\-_.,·/()]+/g, " ").trim();
}

/** Every word typed must appear somewhere in the choice's name (or its group's name). */
export function matches(option: Pick<ChoiceOption, "label" | "group">, query: string): boolean {
  const words = fold(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold(`${option.label} ${option.group ?? ""}`);
  return words.every((w) => hay.includes(w));
}

/**
 * The choices to show for what was typed: pinned ones first ("+ Add new" always; the empty choice only while nothing
 * is typed), then the matches in the list's own order, those whose name starts with what was typed ahead of the rest.
 * An account list (its choices know their depth) keeps its tree: the matches stay in the list's order, each under
 * every account above it, which shows (as context) even when it does not match itself.
 */
export function filterOptions(options: ChoiceOption[], query: string): ChoiceOption[] {
  const typed = fold(query);
  const pinned = options.filter((o) => o.pinned && (o.value !== "" || typed === ""));
  if (typed === "") return [...pinned, ...options.filter((o) => !o.pinned)];
  const hits = options.filter((o) => !o.pinned && matches(o, typed));
  if (options.some((o) => o.depth !== undefined)) {
    const byValue = new Map(options.filter((o) => !o.pinned).map((o) => [o.value, o]));
    const hit = new Set(hits.map((o) => o.value));
    const keep = new Set(hit);
    for (const o of hits) {
      for (let up = o.parent; up && !keep.has(up); up = byValue.get(up)?.parent) {
        if (!byValue.has(up)) break;
        keep.add(up);
      }
    }
    return [...pinned, ...options.filter((o) => !o.pinned && keep.has(o.value)).map((o) => (hit.has(o.value) ? o : { ...o, context: true }))];
  }
  const starts = hits.filter((o) => fold(o.label).startsWith(typed) || fold(o.label).split(" ").some((w) => w.startsWith(typed)));
  const rest = hits.filter((o) => !starts.includes(o));
  // Keep groups together: a group's matches stay under its heading, in the list's order.
  if (hits.some((o) => o.group)) return [...pinned, ...hits];
  return [...pinned, ...starts, ...rest];
}

/**
 * A choice's indent (the non-breaking spaces an account list steps sub-accounts in by) apart from its words, so a name
 * that wraps onto a second line wraps under its own words, not under the indent.
 */
export function splitIndent(label: string): { indent: string; text: string } {
  const m = /^[  ]*/.exec(label);
  const indent = m ? m[0] : "";
  return { indent: indent.replace(/ /g, " "), text: label.slice(indent.length) };
}

/** Where the typed words fall in a name, to show them in bold: [before, match, after, …] pieces. */
export function highlight(label: string, query: string): { text: string; hit: boolean }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [{ text: label, hit: false }];
  const lower = label.toLowerCase();
  const marks = new Array<boolean>(label.length).fill(false);
  for (const w of words) {
    let at = lower.indexOf(w);
    while (at >= 0) {
      for (let i = at; i < at + w.length; i++) marks[i] = true;
      at = lower.indexOf(w, at + w.length);
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < label.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === marks[i]) last.text += label[i];
    else out.push({ text: label[i], hit: marks[i] });
  }
  return out;
}
