/**
 * How the assistant reads words, the same way for the guide and for what a person types: lower case, a word's other
 * forms brought to one (invoices, invoiced, invoicing → invoic), other words for the same thing brought to one
 * (client, debtor → customer; "purchase invoice" → bill), and small words kept apart from the words that matter. Plain code:
 * no model, nothing fetched.
 */

/**
 * Small words. They are not what a question is about, so they are left out where a question is compared with the
 * guide's text; but they often say what kind of answer is wanted ("who can", "why", "before", "cannot"), so they are
 * kept, as a second list, where a question is compared with the ways people ask.
 */
const SMALL = new Set(("and or but if then so of to in on at by for from with without into onto about as is are was were be been being am do does did done "
  + "can could should would will shall may might must i me my mine we us our you your it its this that these those there here he she they them their "
  + "how what when where which who whom why want need like get got have has had just also any some all each every one not "
  + "during nothing something anything everything thing things way ways still yet now already really very too "
  + "im ive whats hows wheres thats theres lets tell know wondering trying try tried able possible").split(" "));

/** Words that say nothing at all: left out everywhere. */
const FILLER = new Set("a an the please pls plz kindly hi hello hey thanks thank ok okay u ur actually basically simply exactly evenbooks app".split(" "));

/** Every way of saying no reads as "not". */
const NOT = new Set("not cant cannot dont doesnt didnt isnt arent wasnt werent wont wouldnt shouldnt couldnt havent hasnt unable never".split(" "));

/**
 * How a how-to question opens. Answering how a thing is done is what the guide is for, so these words say nothing
 * about the kind of answer wanted: "How do I create an invoice?" reads as the heading "Create an invoice" does.
 */
const OPENER = new RegExp("^(?:(?:so|and|ok|okay|hi|hello|hey|please) )*(?:"
  + "how (?:do|can|could|should|would|does|will) (?:i|we|you|one)|how to|how best to"
  + "|i (?:want|need|wish|would like|am trying|have) to|i d like to|id like to|im trying to|we (?:want|need) to"
  + "|(?:can|could) (?:you|someone) (?:show|tell) me how to|(?:show|tell) me how to|help me(?: to)?"
  + "|what is the (?:best |right |easiest |quickest )?way to|whats the (?:best |right |easiest |quickest )?way to|steps to"
  + ")(?: |$)");

/** Kept although common: they change what is asked. */
const KEEP = new Set(["no", "off", "new", "old", "own"]);

export interface Vocabulary {
  /** Ways of writing one thing, swapped in the text as typed, before anything else: "p&l" → "pnl", "log in" → "signin". */
  spellings: Record<string, string>;
  /** A word's other forms: "paid" → "pay". Applied to the word as typed, before its ending is taken off. */
  forms: Record<string, string>;
  /** Words whose ending is never taken off ("settings" is not "set"). */
  keep: string[];
  /** Groups of words for the same thing; the first of each group stands for all of them. A phrase may be several words. */
  synonyms: string[][];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lower case, letters, digits and % only. */
export function plain(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&amp;|&/g, " and ").replace(/['’`]s\b/g, "").replace(/['’`]/g, "")
    .replace(/[^a-z0-9%]+/g, " ").trim();
}

/** One form for a word's endings: plural, -ing, -ed and a last e. Never shorter than three letters. */
export function stem(word: string): string {
  let w = word;
  if (w.length <= 3 || /^\d/.test(w)) return w;
  if (w.length >= 7) w = w.replace(/iz(e|es|ed|ing|ation|ations)$/, "is$1");   // "categorize" reads as "categorise"
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (/(x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  const cut = (suffix: string) => {
    if (!w.endsWith(suffix) || w.endsWith("eed")) return false;
    const base = w.slice(0, -suffix.length);
    if (base.length < 3 || !/[aeiouy]/.test(base)) return false;
    // "shipped" → "ship", "running" → "run"; "billing" keeps its ll and "adding" its dd.
    w = base.length > 3 && /([b-df-hjkmnp-rtv-z])\1$/.test(base) ? base.slice(0, -1) : base;
    return true;
  };
  if (!cut("ing")) cut("ed");
  if (w.endsWith("e") && w.length > 3) w = w.slice(0, -1);
  if (w.endsWith("i") && w.length > 3) w = `${w.slice(0, -1)}y`;   // "copied" → "copi" → "copy", as "copies" → "copy"
  return w;
}

/** The words of a text as the assistant compares them. */
export interface Reader {
  /** Every meaningful word, in order, each in its one form. */
  read(text: string): string[];
  /** The small words it also holds ("who", "can", "why", "not"), each once. */
  small(text: string): string[];
  /** Single words that read as other words ("vendor" → "supplier"), so a mistyped one can still be found. */
  same: ReadonlyMap<string, string>;
}

export function reader(vocabulary: Vocabulary): Reader {
  const forms = new Map(Object.entries(vocabulary.forms));
  const keep = new Set(vocabulary.keep);
  const one = (word: string) => { const w = forms.get(word) ?? word; return keep.has(w) ? w : stem(w); };

  // Longest first, so "profit and loss account" is read before "profit and loss".
  const spelt = Object.keys(vocabulary.spellings).sort((a, b) => b.length - a.length);
  const speltRe = spelt.length ? new RegExp(`(^|[^a-z0-9])(${spelt.map(escapeRe).join("|")})(?![a-z0-9])`, "g") : null;
  const respell = (text: string) => {
    const lower = text.toLowerCase();
    return speltRe ? lower.replace(speltRe, (_m, before: string, found: string) => `${before}${vocabulary.spellings[found]}`) : lower;
  };

  const isSmall = (w: string) => !KEEP.has(w) && (SMALL.has(w) || NOT.has(w) || FILLER.has(w) || (w.length === 1 && !/\d/.test(w)));
  const meaningful = (words: string[]) => {
    const kept = words.filter((w) => !isSmall(w));
    return kept.length ? kept : words.filter((w) => !FILLER.has(w));   // a question of small words only keeps them, so it still finds something
  };
  const typed = (text: string) => plain(respell(text)).replace(OPENER, "").split(" ").filter(Boolean);
  const cutUp = (text: string) => meaningful(typed(text)).map(one);

  // Every term of a group reads as the group's first term, word for word ("income statement" → "profit loss"), so a
  // question with one word of it still finds it. A phrase is swapped in the line of words before single words are.
  const same = new Map<string, string>();
  const phraseTo = new Map<string, string>();
  for (const group of vocabulary.synonyms) {
    const head = cutUp(group[0]).join(" ");
    for (const term of group.slice(1)) {
      const parts = cutUp(term);
      if (parts.length === 1) same.set(parts[0], head);
      else if (parts.length > 1) phraseTo.set(parts.join(" "), head);
    }
  }
  const phrases = [...phraseTo.keys()].sort((a, b) => b.length - a.length);
  const phraseRe = phrases.length ? new RegExp(`(^| )(${phrases.map(escapeRe).join("|")})(?= |$)`, "g") : null;
  const swap = (words: string[]) => {
    let line = words.join(" ");
    // Twice: the pattern takes the space before a phrase, so two phrases side by side need a second pass.
    if (phraseRe) for (let i = 0; i < 2; i++) line = line.replace(phraseRe, (_m, before: string, p: string) => `${before}${phraseTo.get(p) ?? p}`);
    return line.split(" ").filter(Boolean).flatMap((w) => (same.get(w) ?? w).split(" "));
  };

  return {
    same,
    read: (text) => swap(cutUp(text)),
    small: (text) => [...new Set(typed(text).filter((w) => !KEEP.has(w) && (SMALL.has(w) || NOT.has(w))).map((w) => (NOT.has(w) ? "not" : w)))],
  };
}

/** Whether two words differ by one typing slip: a letter wrong, missing, extra, or two swapped. */
export function oneSlip(a: string, b: string): boolean {
  if (a === b) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  if (s.length === l.length) {
    if (s.slice(i + 1) === l.slice(i + 1)) return true;                                           // one letter wrong
    return s[i] === l[i + 1] && s[i + 1] === l[i] && s.slice(i + 2) === l.slice(i + 2);           // two swapped
  }
  return s.slice(i) === l.slice(i + 1);                                                            // one missing or extra
}
