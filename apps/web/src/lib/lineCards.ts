/*
 * The cards of lines on an entry form (Line items, Category details, Item details) can be minimised (1 Jan 2027), to
 * get a long card out of the way of the one being worked on. Which ones a person keeps minimised is remembered in this
 * browser, for them, in this company, for each kind of form: a way of looking at the form, not part of what is typed,
 * so it is kept apart from the unfinished forms (lib/formDraft.ts) and is not "not saved yet".
 */

export const CARDS_PREFIX = "eb-cards:";

/** Where it is kept: for the person and company (`scope`, as unfinished forms are) and the kind of form. */
export function cardsKey(scope: string, form: string): string {
  return `${CARDS_PREFIX}${scope}:${form}`;
}

/** The cards kept minimised, from what is stored; none when nothing is, or it is not ours. */
export function minimisedCards(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? [...new Set(list.filter((x): x is string => typeof x === "string" && x !== ""))] : [];
  } catch {
    return [];
  }
}

/** What to store once `card` is minimised or opened again; null when none is left minimised (nothing is kept). */
export function withCard(raw: string | null, card: string, minimised: boolean): string | null {
  const others = minimisedCards(raw).filter((c) => c !== card);
  const list = minimised ? [...others, card] : others;
  return list.length > 0 ? JSON.stringify(list.sort()) : null;
}

/** What a minimised card says in place of its lines: how many are filled in, and what they come to. */
export function cardSummary(lines: number, amount: string): string {
  if (lines <= 0) return "No lines yet";
  return `${lines} ${lines === 1 ? "line" : "lines"} · ${amount}`;
}
