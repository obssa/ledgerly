import type { Said, SaidLine } from "./intents";
import { oneSlip, plain, stem } from "./text";

/**
 * Finding who or what a person named to the assistant among the company's own customers, suppliers, products and
 * accounts. Plain code over the lists the API returned to this person (so only what their role may see), and the same
 * answer every time. It finds what fits; it never chooses between two that fit: the person does.
 */

/** Something with a name: a customer, a supplier, a product, an account. */
export interface Named {
  id: string;
  name: string;
  /** What else it is known by, matched whole: a tax number, a product's code, an account's code. */
  also?: string | null;
}

/** One that fits, as the panel shows it. */
export interface Choice { id: string; name: string; /** Told beside the name to tell two apart: a tax number, a code. */ note?: string }

/** What was looked for and what fits it. */
export interface Looked {
  said: string;
  /** The best fits, at most five, the closest first. */
  choices: Choice[];
  /** There is one clear answer (the first): the name as typed, or the only one that fits. Otherwise the person picks. */
  sure: boolean;
  /** The list could not be read (the person's role may not see it): the form is opened without it. */
  refused?: boolean;
}

const wordsOf = (text: string): string[] => plain(text).split(" ").filter(Boolean);

/** How well one said word fits one word of a name: 3 the same, 2 another form of it or its beginning, 1 one typing slip, 0 not at all. */
function wordFit(said: string, word: string): number {
  if (said === word) return 3;
  if (said.length >= 4 && stem(said) === stem(word)) return 2;
  if (said.length >= 3 && word.startsWith(said)) return 2;
  if (said.length >= 5 && word.length >= 5 && oneSlip(said, word)) return 1;
  return 0;
}

/**
 * How well a name fits what was said, or 0 when it does not: every said word must fit a word of the name, each of
 * the name's words used once. 4: the name as typed. 3: every word whole, and nothing more in the name. 2: every word
 * whole or by its beginning. 1: with a typing slip.
 */
export function fit(said: string, entry: Named): number {
  const want = wordsOf(said);
  if (!want.length) return 0;
  if (entry.also && plain(entry.also) === plain(said)) return 4;
  const have = wordsOf(entry.name);
  if (want.join(" ") === have.join(" ")) return 4;
  const free = [...have];
  let worst = 3;
  for (const w of want) {
    let best = 0, at = -1;
    free.forEach((h, i) => {
      const f = wordFit(w, h);
      if (f > best) { best = f; at = i; }
    });
    if (!best) return 0;
    free.splice(at, 1);
    worst = Math.min(worst, best);
  }
  if (worst === 3) return free.length === 0 ? 3 : 2;
  return worst === 2 ? 2 : 1;
}

/** What fits among a list, the closest first; names that fit equally stay in the list's own order. */
export function look(said: string, among: readonly Named[], limit = 5): Looked {
  const fits = among.map((entry) => ({ entry, rank: fit(said, entry) })).filter((f) => f.rank > 0).sort((a, b) => b.rank - a.rank);
  const best = fits[0]?.rank ?? 0;
  // One clear answer: the only one that fits, or the only one that is the name as typed.
  const sure = fits.length === 1 || (best === 4 && fits.filter((f) => f.rank === 4).length === 1);
  return { said, sure, choices: fits.slice(0, limit).map(({ entry }) => ({ id: entry.id, name: entry.name, ...(entry.also ? { note: entry.also } : {}) })) };
}

/** What a new document, payment or journal entry names, looked up. */
export interface Prepared {
  /** What was said, as it reads once the names are known (see `prepare`). */
  said: Said;
  /** Who it is for. */
  party?: Looked;
  /** Each line's product or service; null for a line that named none. */
  items: (Looked | null)[];
  /** Each journal line's account. */
  accounts: Looked[];
  /**
   * On a bill or an expense: for a line whose words are no product, the account they name ("fuel", "rent"); null for
   * a line that is a product or names nothing, and for every line of a form that has no such accounts.
   */
  categories: (Looked | null)[];
}

export interface Lists {
  /** The company's customers or suppliers, whichever the form is made out to; null when the role may not see them. */
  parties?: readonly Named[] | null;
  items?: readonly Named[] | null;
  accounts?: readonly Named[] | null;
  /** The accounts a bill's or an expense's line can be put to (what the money went on); left out on every other form. */
  categories?: readonly Named[] | null;
}

const refused = (said: string): Looked => ({ said, choices: [], sure: false, refused: true });

/**
 * Looks up what was said about a new record. Two readings are settled here, by the names themselves:
 *   - "quote Selam coffee 5 bags": a name said straight after the form runs on into what the line is for. When the
 *     whole of it is nobody, the longest beginning that is somebody is who it is for, and the rest goes to the
 *     first line that names nothing.
 *   - "invoice consulting 5,000 for Abebe": when the one named first is nobody and a line's "for" is somebody, they
 *     were said the other way round.
 * Nothing is dropped: words that end up fitting nothing stay where they were, and the panel says they were not found.
 */
export function prepare(said: Said, lists: Lists): Prepared {
  let now: Said = said;
  let party: Looked | undefined;
  if (said.party !== undefined) {
    if (!lists.parties) party = refused(said.party);
    else {
      party = look(said.party, lists.parties);
      const words = said.party.trim().split(/\s+/);
      const lines = said.lines ?? [];
      if (!party.choices.length) {
        // The longest beginning that is somebody.
        for (let n = words.length - 1; n >= 1 && !party.choices.length; n--) {
          const found = look(words.slice(0, n).join(" "), lists.parties);
          if (!found.choices.length) continue;
          const rest = words.slice(n).join(" ");
          const open = lines.findIndex((l) => l.item === undefined);
          const moved: SaidLine[] = open >= 0 ? lines.map((l, i) => (i === open ? { ...l, item: rest } : l)) : [{ item: rest }, ...lines];
          party = found;
          now = { ...said, party: found.said, lines: moved };
        }
      }
      if (!party.choices.length) {
        // Said the other way round: the line's "for" is who, and the one named first is what.
        const swaps = lines.map((l, i) => ({ i, found: l.item ? look(l.item, lists.parties!) : null })).filter((s) => s.found && s.found.choices.length > 0);
        if (swaps.length === 1) {
          const { i, found } = swaps[0];
          party = found!;
          now = { ...said, party: found!.said, lines: lines.map((l, k) => (k === i ? { ...l, item: said.party } : l)) };
        }
      }
    }
  }
  const items = (now.lines ?? []).map((l) => (l.item === undefined ? null : lists.items ? look(l.item, lists.items) : refused(l.item)));
  const accounts = (now.entries ?? []).map((e) => (lists.accounts ? look(e.account, lists.accounts) : refused(e.account)));
  // What the money went on: only for words that are no product, and only where the form has such accounts.
  const categories = (now.lines ?? []).map((l, i) => (l.item !== undefined && lists.categories && !items[i]?.choices.length ? look(l.item, lists.categories) : null));
  return { said: now, ...(party ? { party } : {}), items, accounts, categories };
}

/** The unit of a product that a said unit means ("bags" for "Bag"), by its id; "" for the product's own unit; null when it has no such unit. */
export function unitFor(said: string, own: string, units: readonly { id: string; name: string }[]): string | null {
  const want = stem(plain(said));
  if (!want) return null;
  if (stem(plain(own)) === want) return "";
  return units.find((u) => stem(plain(u.name)) === want)?.id ?? null;
}
