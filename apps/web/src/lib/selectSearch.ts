/**
 * Searching a dropdown list the way QuickBooks' lists search: type any part of a name, in any order and any case,
 * and the list narrows to what matches ("off sup" finds "6800 Office supplies"). Accents and Ethiopic or Latin
 * spacing do not matter. Pure, so it is tested on its own (selectSearch.test.ts).
 */

export interface ChoiceOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
  /** "+ Add new" and the empty "Choose…" choice: kept at the top of the list whatever is typed. */
  pinned?: boolean;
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
 * is typed), then the matches in the list's own order, those whose name starts with what was typed ahead of the rest,
 * as QuickBooks does.
 */
export function filterOptions(options: ChoiceOption[], query: string): ChoiceOption[] {
  const typed = fold(query);
  const pinned = options.filter((o) => o.pinned && (o.value !== "" || typed === ""));
  if (typed === "") return [...pinned, ...options.filter((o) => !o.pinned)];
  const hits = options.filter((o) => !o.pinned && matches(o, typed));
  const starts = hits.filter((o) => fold(o.label).startsWith(typed) || fold(o.label).split(" ").some((w) => w.startsWith(typed)));
  const rest = hits.filter((o) => !starts.includes(o));
  // Keep groups together: a group's matches stay under its heading, in the list's order.
  if (hits.some((o) => o.group)) return [...pinned, ...hits];
  return [...pinned, ...starts, ...rest];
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
