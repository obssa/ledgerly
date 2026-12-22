import { leadOf, wordsOf, type Section } from "./sections";
import { oneSlip, reader, type Reader, type Vocabulary } from "./text";

/**
 * Finds the piece of the guide that answers what a person typed. No model: plain counting, so the same question
 * always gets the same answer.
 *
 * Two things are weighed for every piece. First, how alike the question is to one of the "ways people ask" written
 * for that piece (src/content/assist/questions) or to its heading: here every word counts, the small ones too,
 * because "who can", "why" and "cannot" say what kind of answer is wanted. Second, whether the words that matter are
 * in the piece at all, and where: in its heading, in a way of asking, in the page's title or in its text. A rare
 * word counts more than a common one, and a word typed with one slip is read as the word it was meant to be.
 */

/** Ways people ask, by guide page and by section anchor ("" is the page as a whole). */
export type Questions = Record<string, Record<string, string[]>>;

/** A line of words (a way of asking, a heading) and its length as the comparison measures it. */
interface Line { words: Set<string>; norm: number }

interface Entry {
  section: Section;
  /** Each way of asking, with its small words (marked "~"). */
  asks: Line[];
  /** Its heading, with its small words. */
  heading: Line;
  /** The words that matter, by where they are. */
  inHeading: Set<string>;
  inUnder: Set<string>;
  inTitle: Set<string>;
  /** In how many of its ways of asking each word is. */
  inAsks: Map<string, number>;
  /** How often each word is in its text. */
  body: Map<string, number>;
}

export interface Index {
  reader: Reader;
  entries: Entry[];
  /** In how many pieces each word that matters is found. */
  found: Map<string, number>;
  /** In how many lines (ways of asking and headings) each word is found, small words too. */
  said: Map<string, number>;
  lines: number;
  /** The words by their first letter, to find what a mistyped word was meant to be. */
  byLetter: Map<string, string[]>;
}

export interface Hit {
  section: Section;
  score: number;
  /** Whether it is close enough to the question to be given as the answer, and not only as the nearest. */
  sure: boolean;
  /** How much of what the question is about this piece holds, from 0 to 1. */
  share: number;
  /** How alike the question is to the nearest way of asking it or to its heading, from 0 to 1. */
  like: number;
  /** A sentence or two of the piece, for a result's second line. */
  lead: string;
}

/**
 * How much each thing weighs. Set by measuring on the ways of asking in src/content/assist (each left out in turn)
 * and on the practice questions (practice.json); search.test.ts holds both measures and a third set, heldout.json,
 * that was never used for setting anything.
 */
export const WEIGHTS = {
  /** The way of asking most like the question. */
  ask: 3,
  /** The second most like it: two that agree are surer than one. */
  askTwo: 1.5,
  heading: 1.2, headingAsAsk: 0.9,
  /** Where the words that matter are found. */
  fields: 1.5,
  inHeading: 3, inAsks: 2.2, inTitle: 3, inUnder: 1.6, inBody: 0.4, inBodyOften: 0.6,
  /** A piece that holds only some of the question's words is held back: the least it keeps, and how sharply. */
  shareFloor: 0.35, sharePower: 2,
  /** The other pieces of the same guide page speak for it. */
  page: 0.15,
  /**
   * A guide page as a whole (its opening words) says little by itself: when it is an answer, its best section is
   * given in its place, if that section weighs at least this share of it.
   */
  wholeBrings: 0.5,
  /** The guide page of the app page the person is on wins a close call. */
  here: 1.08,
  /** A word read as another by one typing slip, and a half-typed last word. */
  slip: 0.85, typing: 0.7,
};

const small = (w: string) => `~${w}`;

export function buildIndex(sections: Section[], questions: Questions, vocabulary: Vocabulary): Index {
  const r = reader(vocabulary);
  const found = new Map<string, number>();
  const said = new Map<string, number>();
  let lines = 0;
  const line = (text: string): Set<string> => {
    const words = new Set([...r.read(text), ...r.small(text).map(small)]);
    if (words.size > 0) { lines++; for (const w of words) said.set(w, (said.get(w) ?? 0) + 1); }
    return words;
  };
  const drafts = sections.map((section) => {
    const asked = questions[section.page]?.[section.anchor] ?? [];
    const asks = asked.map(line);
    const body = new Map<string, number>();
    for (const w of r.read(wordsOf(section.markdown))) body.set(w, (body.get(w) ?? 0) + 1);
    const inAsks = new Map<string, number>();
    for (const a of asks) for (const w of a) if (!w.startsWith("~")) inAsks.set(w, (inAsks.get(w) ?? 0) + 1);
    const entry = {
      section, asks, body, inAsks, heading: line(section.heading),
      inHeading: new Set(r.read(section.heading)),
      inUnder: new Set(r.read(section.under)),
      inTitle: new Set(r.read(section.title)),
    };
    for (const w of new Set([...entry.inHeading, ...entry.inUnder, ...entry.inTitle, ...inAsks.keys(), ...body.keys()])) found.set(w, (found.get(w) ?? 0) + 1);
    return entry;
  });
  const index: Index = { reader: r, entries: [], found, said, lines, byLetter: new Map() };
  const measured = (words: Set<string>): Line => ({ words, norm: Math.sqrt([...words].reduce((sum, w) => sum + lineWeight(index, w) ** 2, 0)) });
  index.entries = drafts.map((d) => ({ ...d, asks: d.asks.map(measured), heading: measured(d.heading) }));
  for (const w of new Set([...found.keys(), ...said.keys(), ...r.same.keys()])) {
    if (w.startsWith("~")) continue;
    const list = index.byLetter.get(w[0]);
    if (list) list.push(w); else index.byLetter.set(w[0], [w]);
  }
  return index;
}

/**
 * A piece is given as the answer when it holds at least this share of what the question is about; below it, it is
 * shown as "the nearest". Measured on the practice questions (search.test.ts): at 0.6, 98% of right first answers
 * are given as the answer, and of forty questions the guide has nothing for (the weather, a flight), four in five
 * are not. It tells a question the guide covers from one it does not; it does not tell a right answer from a wrong one.
 */
const SURE = 0.6;

const rarity = (n: number, df: number) => Math.log(1 + (n - df + 0.5) / (df + 0.5));

/** How much a word tells among the guide's pieces: a word in few pieces tells more than one in many. */
const weight = (index: Index, word: string) => rarity(index.entries.length, index.found.get(word) ?? 0);

/** How much a word tells among the ways of asking and the headings. */
const lineWeight = (index: Index, word: string) => rarity(index.lines, index.said.get(word) ?? 0);

interface Asked {
  /** The words it may stand for, each with how sure that is (1: the word itself). */
  reads: [string, number][];
  /** What it weighs among the guide's pieces, and among the ways of asking. */
  weight: number;
  lineWeight: number;
  small: boolean;
}

/** The words of the question, each with the words of the guide it may stand for. */
function asked(index: Index, question: string, typing: boolean): Asked[] {
  const words = [...new Set(index.reader.read(question))];
  const known = (w: string) => index.found.has(w) || index.said.has(w);
  const out = words.map((word, i): Asked => {
    const reads: [string, number][] = [];
    if (known(word)) reads.push([word, 1]);
    else {
      if (word.length >= 4 && !/\d/.test(word)) {
        // One slip: a letter wrong, missing, extra or swapped. The first letter may be the slip, so the second is looked under too.
        const near: string[] = [];
        for (const [letter, list] of index.byLetter) {
          if (letter !== word[0] && letter !== word[1]) continue;
          for (const v of list) if (Math.abs(v.length - word.length) <= 1 && oneSlip(word, v)) near.push(v);
        }
        // A word that reads as another ("vendor" is "supplier" here) stands for that one.
        const meant = [...new Set(near.flatMap((v) => (index.reader.same.get(v) ?? v).split(" ")))].filter(known);
        meant.sort((a, b) => (index.found.get(b) ?? 0) - (index.found.get(a) ?? 0) || a.localeCompare(b));
        for (const v of meant.slice(0, 4)) reads.push([v, WEIGHTS.slip]);
      }
      // Still typing the last word: "reconc" reads as the words that start so.
      if (typing && i === words.length - 1 && word.length >= 3 && reads.length === 0) {
        const starts = (index.byLetter.get(word[0]) ?? []).filter((v) => v.startsWith(word));
        starts.sort((a, b) => (index.found.get(b) ?? 0) - (index.found.get(a) ?? 0) || a.localeCompare(b));
        for (const v of starts.slice(0, 12)) reads.push([v, WEIGHTS.typing]);
      }
    }
    // A word the guide does not have (a name, a number) weighs like a fairly rare one.
    const of = (measure: (w: string) => number, none: number) => (reads.length ? Math.max(...reads.map(([v]) => measure(v))) : none);
    return {
      reads, small: false,
      weight: of((v) => weight(index, v), weight(index, "") * 0.6),
      lineWeight: of((v) => lineWeight(index, v), lineWeight(index, "") * 0.6),
    };
  });
  for (const w of index.reader.small(question).map(small)) {
    if (index.said.has(w)) out.push({ reads: [[w, 1]], small: true, weight: 0, lineWeight: lineWeight(index, w) });
  }
  return out;
}

/** How alike the question and a line are, from 0 (no word shared) to 1 (the same words). */
function alike(index: Index, q: Asked[], length: number, line: Line): number {
  if (line.norm === 0 || length === 0) return 0;
  let dot = 0;
  for (const a of q) {
    let best = 0;
    for (const [v, sure] of a.reads) if (line.words.has(v)) best = Math.max(best, sure * lineWeight(index, v));
    dot += a.lineWeight * best;
  }
  return dot / (length * line.norm);
}

export interface AskOptions {
  /** How many answers. */
  limit?: number;
  /** The guide page of the app page the person is on ("sales/invoices"): its pieces win a close call. */
  here?: string | null;
  /** The last word may be half typed (as-you-type results). */
  typing?: boolean;
  /** For measuring only: one way of asking left out of a piece, as [the piece's id, its place in the list]. */
  without?: [string, number];
}

/** The pieces of the guide that answer the question, best first. Empty when nothing in the guide speaks of it. */
export function ask(index: Index, question: string, { limit = 3, here = null, typing = false, without }: AskOptions = {}): Hit[] {
  const q = asked(index, question, typing);
  const matter = q.filter((a) => !a.small);
  const total = matter.reduce((sum, a) => sum + a.weight, 0);
  const length = Math.sqrt(q.reduce((sum, a) => sum + a.lineWeight ** 2, 0));
  if (matter.length === 0 || total === 0) return [];
  const W = WEIGHTS;
  const scored: { entry: Entry; score: number; share: number; like: number }[] = [];
  const pages = new Map<string, number>();
  for (const entry of index.entries) {
    const left = without && without[0] === entry.section.id ? entry.asks[without[1]] : undefined;
    const inAsks = (v: string) => (entry.inAsks.get(v) ?? 0) - (left?.words.has(v) ? 1 : 0) > 0;
    let fields = 0;
    let covered = 0;
    for (const a of matter) {
      let best = 0;
      for (const [v, sure] of a.reads) {
        const times = entry.body.get(v) ?? 0;
        const m = Math.max(
          entry.inHeading.has(v) ? W.inHeading : 0,
          inAsks(v) ? W.inAsks : 0,
          entry.inTitle.has(v) ? W.inTitle : 0,
          entry.inUnder.has(v) ? W.inUnder : 0,
          times > 0 ? W.inBody + (W.inBodyOften * times) / (times + 1.5) : 0,
        ) * sure;
        if (m > best) best = m;
      }
      if (best > 0) covered += a.weight;
      fields += a.weight * best;
    }
    if (covered === 0) continue;
    let first = 0;
    let second = 0;
    for (let i = 0; i < entry.asks.length; i++) {
      if (entry.asks[i] === left) continue;
      const like = alike(index, q, length, entry.asks[i]);
      if (like > first) { second = first; first = like; } else if (like > second) second = like;
    }
    const share = covered / total;
    const likeHeading = alike(index, q, length, entry.heading);
    // The heading is a way of asking too: a piece nobody wrote questions for is still found by what it is called.
    const asHeading = likeHeading * W.headingAsAsk;
    if (asHeading > first) { second = first; first = asHeading; } else if (asHeading > second) second = asHeading;
    let score = (W.ask * first + W.askTwo * second + W.heading * likeHeading + (W.fields * fields) / (total * W.inHeading))
      * (W.shareFloor + (1 - W.shareFloor) * share ** W.sharePower);
    if (here && entry.section.page === here) score *= W.here;
    scored.push({ entry, score, share, like: Math.max(first, likeHeading) });
    if (score > (pages.get(entry.section.page) ?? 0)) pages.set(entry.section.page, score);
  }
  for (const s of scored) s.score += W.page * (pages.get(s.entry.section.page) ?? 0);
  scored.sort((a, b) => b.score - a.score || a.entry.section.id.localeCompare(b.entry.section.id));

  // A section and its own sub-section say the same thing twice: the better of the two is shown. A page as a whole
  // says little by itself: its best section is given in its place.
  const out: Hit[] = [];
  const shown = new Set<string>();
  const top = scored[0]?.score ?? 0;
  const add = ({ entry, score, share, like }: (typeof scored)[number]) => {
    const s = entry.section;
    const family = s.depth === 1 ? s.id : `${s.page}#${s.depth === 3 ? s.parent : s.anchor}`;
    if (out.length >= limit || shown.has(family)) return;
    shown.add(family);
    out.push({ section: s, score, share, like, sure: share >= SURE, lead: leadOf(s) });
  };
  for (const one of scored) {
    const { entry, score } = one;
    if (out.length >= limit || score < top * 0.3) break;
    if (entry.section.depth === 1 && W.wholeBrings > 0) {
      const best = scored.find((x) => x.entry.section.page === entry.section.page && x.entry.section.depth > 1
        && !shown.has(`${x.entry.section.page}#${x.entry.section.depth === 3 ? x.entry.section.parent : x.entry.section.anchor}`));
      if (best && best.score >= score * W.wholeBrings) { add(best); continue; }
    }
    add(one);
  }
  return out;
}
