import { parse as toScaled, perUnit, toString as fromScaled } from "@/lib/decimal";
import { SEARCH_INDEX, searchEntries } from "@/lib/navigation";
import { FORMS, LISTS, REPORTS, type FormSpec, type ListSpec, type ReportSpec, type Said, type SaidEntry, type SaidLine, type Understood } from "./intents";
import { oneSlip, stem } from "./text";
import { addDays } from "@/lib/periods";
import { dateAt, figure, periodAt, periodQuery, unreadPeriodAt, weekdayNamed, type Day, type Period } from "./when";

/**
 * What a person typed to the assistant, understood as something to do: start a form filled in, open a report for a
 * period, search a list, open a document by its number, open a page, or start a tour. Plain code, the same answer
 * every time: no model, nothing fetched, nothing stored.
 *
 * It never guesses. A question (how, why, what is) is left to the guide. A request is only turned into an action
 * when its words were understood: a report, list or page is offered only when every word was, and a new record
 * says back the words it could not use, so nothing a person said is dropped unseen. Names (a customer, a product,
 * an account) are not decided here: they are looked up afterwards through the API, which asks when two match.
 */

const GUIDE: Understood = { kind: "guide" };

// ---- Words -------------------------------------------------------------------------------------------------------

interface Token { /** As typed, for names. */ raw: string; /** Lower case, for reading. */ word: string }

const SIGNS: Record<string, string> = { $: "usd", "€": "eur", "£": "gbp" };
const KEEP_S = new Set(["let's", "what's", "it's", "that's", "here's", "there's", "who's", "how's", "where's"]);

const NUMBER_WORDS_SAID: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", hundred: "100",
};

function tokens(text: string): Token[] {
  const cleaned = text.normalize("NFKC").slice(0, 600)
    .replace(/[\u2018\u2019\u02BC`]/g, "'").replace(/[\u201C\u201D"]/g, " ")
    .replace(/\b(year|month|quarter|week)-to-date\b/gi, "$1 to date")
    .replace(/\bp\s*(?:&|\/|\band\b)\s*l\b/gi, "pnl")
    .replace(/\ba\s*\/\s*r\b/gi, "ar").replace(/\ba\s*\/\s*p\b/gi, "ap")
    .replace(/[×✕]/g, " x ")
    .replace(/(\d)\s*@\s*(?=\d)/g, "$1 at ").replace(/(^|\s)@\s*(?=\d)/g, "$1at ")
    .replace(/#\s*(?=\w)/g, "# ")
    .replace(/([$€£])\s*(?=\d)/g, (_m, sign: string) => ` ${SIGNS[sign]} `).replace(/(\d)([$€£])/g, (_m, d: string, sign: string) => `${d} ${SIGNS[sign]} `)
    .replace(/(\d)\s*(?:x|\*)\s*(?=\d)/gi, "$1 x ")
    .replace(/(?<!\b(?:code|sku)\s+)(^|\s)x(\d{1,3})(?=[\s,;]|$)/gi, "$1x $2")
    .replace(/(\d)\/([a-z]{1,8})\b/gi, "$1 per $2")
    .replace(/\b(?:a\s+)?dozen\b/gi, "12").replace(/\bhalf\s+(?:a|an)\b/gi, "0.5")
    .replace(/([,;:!?])(?=\s|$)/g, " $1 ");
  const out: Token[] = [];
  for (const piece of cleaned.split(/\s+/)) {
    const raw = piece.replace(/^[('[]+/, "").replace(/[)'\].]+$/, "");
    if (!raw || raw === "!" || raw === "?") continue;
    let word = raw.toLowerCase();
    if (word.endsWith("'s") && !KEEP_S.has(word)) word = word.slice(0, -2);
    word = word.replace(/'/g, "");
    // "two bags", "five chairs": said in words, read as the figure. "One" is left alone: "one invoice" is not a count.
    if (NUMBER_WORDS_SAID[word]) out.push({ raw: NUMBER_WORDS_SAID[word], word: NUMBER_WORDS_SAID[word] });
    else out.push({ raw, word });
  }
  return out;
}

/** Whether a word as said is this word of a name: the same, another form of it (invoices), or one typing slip in a longer word. */
function same(said: string | undefined, name: string): boolean {
  if (said === undefined) return false;
  if (said === name) return true;
  if (name.length < 4 || /\d/.test(said)) return false;
  const a = stem(said), b = stem(name);
  return a === b || (name.length >= 5 && said.length >= 5 && oneSlip(a, b));
}

const phraseAt = (words: readonly string[], i: number, phrase: readonly string[]): boolean => phrase.every((p, k) => same(words[i + k], p));

/** How many words one of these phrases takes at a place, the longest of them; 0 for none. Exact words only. */
function startsWith(words: readonly string[], i: number, phrases: readonly string[][]): number {
  let best = 0;
  for (const p of phrases) if (p.length > best && p.every((w, k) => words[i + k] === w)) best = p.length;
  return best;
}

const split = (phrases: string[]): string[][] => phrases.map((p) => p.split(" "));

interface Named<T> { spec: T; phrase: string[] }
const index = <T extends { names: string[] }>(specs: T[]): Named<T>[] =>
  specs.flatMap((spec) => spec.names.map((n) => ({ spec, phrase: n.split(" ") }))).sort((a, b) => b.phrase.length - a.phrase.length || b.phrase.join(" ").length - a.phrase.join(" ").length);

const FORM_NAMES = index(FORMS);
const REPORT_NAMES = index(REPORTS);
const LIST_NAMES = index(LISTS);

/** The thing named at a place, by its longest name there. */
function namedAt<T>(names: Named<T>[], words: readonly string[], i: number): { spec: T; length: number; /** Said as more than one of them: "invoices". */ plural: boolean } | null {
  const found = names.find((n) => phraseAt(words, i, n.phrase));
  if (!found) return null;
  const plural = found.phrase.some((name, k) => words[i + k] !== name && words[i + k].endsWith("s") && !name.endsWith("s"));
  return { spec: found.spec, length: found.phrase.length, plural };
}

// ---- How a request begins ----------------------------------------------------------------------------------------

/** Polite or filler openings: they say nothing about what is wanted. */
const LEADS = split([
  "please", "pls", "plz", "kindly", "hi", "hello", "hey", "ok", "okay", "so", "now", "just", "quickly", "also",
  "can you", "could you", "would you", "will you", "can u", "can you please", "could you please", "would you please",
  "i want to", "i need to", "i would like to", "id like to", "i wanna", "i want you to", "i need you to", "we want to", "we need to", "i have to", "i must",
  "lets", "let us", "let me", "help me", "help me to", "go ahead and", "time to", "need to", "want to",
  "i want", "i need", "i would like", "id like", "we need", "we want",
]);

/** A guided tour is asked for. */
const TOURS = split([
  "guide me through", "guide me to", "guide me on", "guide me", "walk me through", "take me through", "show me how to", "show me how", "teach me how to", "teach me to", "teach me",
  "give me a tour of", "tour of", "start the tour for", "start the tour of", "start a tour of", "tour",
]);

/** Asking to start something new. */
const CREATE = split([
  "new", "create", "add", "make", "raise", "issue", "record", "enter", "write", "prepare", "draft", "start", "log", "register", "generate", "book", "set up", "setup",
  "put in", "fill in", "fill out", "open a new", "open new", "start a new", "capture",
]);

/** Asking to see something that exists. */
const SHOW = split([
  "show", "show me", "open", "open up", "view", "see", "display", "print", "run", "get", "get me", "pull", "pull up", "bring up", "go to", "goto", "take me to", "navigate to",
  "give me", "list", "list all", "find", "find me", "search", "search for", "look up", "lookup", "look for", "check", "where is", "where are", "wheres", "where can i find",
  "where do i find", "where can i see", "where do i see", "can i see", "can i have", "can i get", "can i view", "can i open", "can i print", "could i see", "could i have",
  "could i get", "may i see", "may i have", "i want to see", "i need to see", "let me see",
]);

/** How a question for the guide begins. */
const ASKING = new Set([
  "how", "why", "what", "whats", "when", "which", "who", "whos", "whose", "where", "explain", "define", "meaning", "difference", "is", "are", "am", "does", "do", "did",
  "should", "shall", "may", "might", "must", "will", "would", "can", "could", "tell", "describe", "if",
]);

/** Small words around the thing asked for. */
const ARTICLES = new Set(["a", "an", "the", "my", "our", "new", "another", "one", "some", "me", "us"]);
/** Words that may stand around a report, list or page that was asked for without changing what it is. */
const AROUND = new Set([
  "the", "a", "an", "my", "our", "me", "us", "please", "report", "reports", "statement", "page", "screen", "list", "summary", "all", "current", "latest", "now", "company",
  "business", "for", "of", "and", "to", "up", "view", "full", "whole", "money",
]);
/** Words a question about the books is made of, besides the report it is about: "how much profit did we make last month". */
const QUESTION = new Set([
  "what", "whats", "is", "are", "was", "were", "how", "much", "did", "do", "does", "we", "i", "my", "our", "me", "us", "make", "made", "have", "had", "now", "right",
  "currently", "money", "total", "the", "in", "so", "far", "show", "who", "like", "look", "looking", "doing", "stand", "suppliers", "customers", "to", "all",
]);
const MINE = new Set(["my", "our", "we", "i", "me", "us"]);

function skip(words: readonly string[], i: number, set: ReadonlySet<string>): number {
  let j = i;
  while (j < words.length && set.has(words[j])) j++;
  return j;
}

// ---- Reports, lists, pages ---------------------------------------------------------------------------------------

/** A period among the words from a place, and which words it took. */
function periodIn(words: readonly string[], from: number, day: Day, taken: boolean[], led: boolean): { period: Period | null; /** The period's own words. */ said: string | null; unread: string | null } {
  let period: Period | null = null;
  let said: string | null = null;
  let unread: string | null = null;
  for (let i = from; i < words.length; i++) {
    if (taken[i]) continue;
    const not = unreadPeriodAt(words, i);
    if (not) {
      unread = words.slice(i, i + not).join(" ");
      taken.fill(true, i, i + not);
      i += not - 1;
      continue;
    }
    if (period) continue;
    const read = periodAt(words, i, day, { led });
    // Never across a word already understood as something else.
    if (read && !taken.slice(i, i + read.length).some(Boolean)) {
      period = read.value;
      said = words.slice(i, i + read.length).join(" ");
      taken.fill(true, i, i + read.length);
      i += read.length - 1;
    }
  }
  return { period, said, unread };
}

/** A report asked for among the words from a place: its name, a period, and nothing else but small words. */
function reportIn(words: readonly string[], from: number, day: Day, around: ReadonlySet<string>): Understood | null {
  for (let i = from; i < words.length; i++) {
    const found = namedAt<ReportSpec>(REPORT_NAMES, words, i);
    if (!found) continue;
    const taken = words.map((_, k) => k < from || (k >= i && k < i + found.length));
    const { period, said, unread } = periodIn(words, from, day, taken, false);
    if (!words.every((w, k) => taken[k] || around.has(w))) return null;
    // A period the report cannot show (it has none of its own, or needs both ends) is said back, not dropped.
    const shown = period !== null && found.spec.period !== undefined && periodQuery(found.spec.period, period, day) !== null;
    return { kind: "report", href: found.spec.href, period: shown ? period : null, unread: unread ?? (period !== null && !shown ? said : null) };
  }
  return null;
}

const DOCUMENT_NUMBER = /^(?=.*\d)[a-z]{1,10}(?:[-/]?\d[a-z0-9]*)(?:[-/][a-z0-9]+)*$/i;
/** A document's number as a company writes it ("INV-2026-0012", "CN-12-2026-0002", "BILL0003"), not a figure or a period. */
function documentNumber(token: Token | undefined): string | null {
  if (!token || !DOCUMENT_NUMBER.test(token.raw) || /^(q[1-4]|fy\d+)$/.test(token.word)) return null;
  const digits = token.raw.replace(/\D/g, "").length;
  return /[-/]/.test(token.raw) || digits >= 3 ? token.raw : null;
}

const NUMBER_WORDS = new Set(["#", "no", "number", "num", "nr"]);
const FIND_LINKS = new Set(["for", "of", "from", "by", "to", "named", "called", "with", "matching", "like", "containing"]);
const NOT_A_NAME = new Set([
  "overdue", "unpaid", "paid", "draft", "drafts", "outstanding", "open", "due", "pending", "approved", "void", "voided", "are", "is", "was", "were", "not", "that", "which",
  "who", "have", "has", "i", "we", "my", "our", "how", "why", "what", "when", "where", "report", "and", "or",
]);

/** A list, a search of it, or one document by its number, asked for among the words from a place. */
function listIn(toks: Token[], words: readonly string[], from: number, day: Day): Understood | null {
  let i = skip(words, from, new Set(["the", "a", "an", "my", "our", "all", "me", "us", "list", "of", "every"]));
  // "Abebe's invoices": whose they are comes first.
  let before = "";
  if (!namedAt(LIST_NAMES, words, i)) {
    const owner = toks.findIndex((t, k) => k >= i && /'s$/i.test(t.raw));
    if (owner < 0 || !namedAt(LIST_NAMES, words, owner + 1)) {
      // "coffee in products", "Abebe among the customers": the list is named last.
      const link = words.findIndex((w, k) => k > i && (w === "in" || w === "among"));
      const at = link < 0 ? -1 : skip(words, link + 1, new Set(["the", "my", "our"]));
      const named = at < 0 ? null : namedAt<ListSpec>(LIST_NAMES, words, at);
      const said = named && at + named.length === words.length ? toks.slice(i, link) : [];
      if (!named || !said.length || said.some((t) => NOT_A_NAME.has(t.word))) return null;
      return { kind: "find", list: named.spec.id, text: said.map((t) => t.raw).join(" ").slice(0, 60), period: null };
    }
    before = toks.slice(i, owner + 1).map((t) => t.raw).join(" ").replace(/'s$/i, "");
    i = owner + 1;
  }
  const found = namedAt<ListSpec>(LIST_NAMES, words, i)!;
  const list = found.spec;
  let j = i + found.length;

  // "invoice INV-2026-0012", "bill no 45", "invoice #12"
  const numbered = NUMBER_WORDS.has(words[j]) ? j + 1 : j;
  if (list.period && numbered === words.length - 1 && !before) {
    const number = documentNumber(toks[numbered]) ?? (/^\d{1,12}$/.test(words[numbered]) ? words[numbered] : null);
    if (number) return { kind: "document", number, list: list.id };
  }

  const taken = words.map((_, k) => k < j);
  const { period } = list.period ? periodIn(words, j, day, taken, true) : { period: null };
  if (FIND_LINKS.has(words[j]) && !taken[j]) taken[j++] = true;
  const rest = toks.filter((_, k) => !taken[k] && k >= j && ![",", ";", ":", "list", "page", "screen", "please", "all", "now"].includes(words[k]));
  // "invoices that are overdue", "bills not paid": a state, not a name to search for. The guide answers.
  if (rest.some((t) => NOT_A_NAME.has(t.word))) return null;
  const text = [before, ...rest.map((t) => t.raw)].filter(Boolean).join(" ").slice(0, 60);
  if (!text && !period) return { kind: "page", href: list.href };
  return { kind: "find", list: list.id, text, period };
}

const bare = (words: readonly string[]): string[] => words.filter((w) => !AROUND.has(w));
/** Other names people use for a page of the menu. */
const ALSO: Record<string, string> = {
  settings: "/settings", "company settings": "/settings", home: "/", dashboard: "/", chart: "/accounts", coa: "/accounts", accounts: "/accounts", banking: "/banking",
  "bank accounts": "/banking", bank: "/banking", reconciliation: "/banking/reconciliations", "bank reconciliation": "/banking/reconciliations", users: "/settings/team",
  "month end": "/close", "year end": "/close", "month end close": "/close", inventory: "/inventory", stock: "/inventory", "audit trail": "/audit", journals: "/journal",
  products: "/products", services: "/products", items: "/products", "exchange rates": "/settings/accounting", "payment terms": "/settings/sales",
  "bank balance": "/banking", "bank balances": "/banking", "cash balance": "/banking", "cash at bank": "/banking", "cash in bank": "/banking",
};
const PAGES = [
  ...SEARCH_INDEX.filter((e) => e.kind === "page").map((e) => ({ href: e.href, phrase: bare(e.label.toLowerCase().replace(/,/g, "").split(" ")) })),
  ...Object.entries(ALSO).map(([name, href]) => ({ href, phrase: name.split(" ") })),
];

/** A page of the menu asked for by its own name; with `loosely`, by the words the search box knows it by. */
function pageIn(words: readonly string[], from: number, loosely: boolean): Understood | null {
  const said = bare(words.slice(from));
  if (!said.length) return null;
  const exact = PAGES.find((p) => p.phrase.length === said.length && phraseAt(said, 0, p.phrase));
  if (exact) return { kind: "page", href: exact.href };
  if (!loosely) return null;
  const found = searchEntries(said.join(" "), 12).find((e) => e.kind === "page");
  return found ? { kind: "page", href: found.href } : null;
}

// ---- A new record ------------------------------------------------------------------------------------------------

const CURRENCIES: Record<string, string> = { usd: "USD", dollar: "USD", dollars: "USD", eur: "EUR", euro: "EUR", euros: "EUR", gbp: "GBP", pound: "GBP", pounds: "GBP", etb: "ETB", birr: "ETB", br: "ETB" };
const UNITS = new Set([
  "bag", "box", "pc", "pcs", "piece", "unit", "kg", "kilo", "kilogram", "g", "gram", "litre", "liter", "l", "lt", "ltr", "ml", "hour", "hr", "hrs", "day", "week", "month",
  "carton", "pack", "packet", "dozen", "bottle", "crate", "ton", "tonne", "quintal", "metre", "meter", "m", "cm", "sack", "roll", "pair", "set", "bundle", "can", "tin",
  "jar", "drum", "barrel", "sheet", "ream", "pallet", "case", "tray", "bunch", "trip", "session", "visit", "night", "km", "sqm", "lot", "licence", "license", "seat", "copy",
].map(stem));
const isUnit = (word: string | undefined): boolean => word !== undefined && UNITS.has(stem(word));
const EACH = new Set(["each", "apiece", "ea"]);
const DATED = new Set(["dated", "date", "on", "issued"]);
/** What leads to the day a document is due: an invoice's or a bill's due date, a quote's expiry, an order's delivery. */
const DUE_MARKS: readonly string[][] = [["due"], ["payable", "by"], ["valid", "until"], ["valid", "till"], ["valid", "to"], ["valid", "through"], ["expires", "on"], ["expires"],
  ["expiring"], ["expiry"], ["deliver", "by"], ["delivery", "by"], ["delivery", "on"], ["delivered", "by"], ["needed", "by"]];
/** Where money came from or went to, said with an expense or a sale: the form's own choice, not who it is for. */
const MONEY_WORDS = new Set(["cash", "bank", "petty", "card", "cheque", "check", "telebirr", "cbe", "wallet", "account", "mpesa", "m-pesa"]);
/** "with 15% VAT", "including VAT", "excl. tax": tax said with an amount. The form's tax comes from the item or the
 * account, so this is said back and never read into a name or a line. How many words it took, or 0. */
function taxSaid(words: readonly string[], i: number): number {
  let k = i;
  if (["with", "including", "incl", "inclusive", "plus", "excluding", "excl", "exclusive", "before", "after", "less", "without", "no"].includes(words[k] ?? "")) k++;
  if (words[k] === "of") k++;
  if (/^\d{1,2}(\.\d+)?%$/.test(words[k] ?? "")) k++;
  if (!["vat", "tax", "taxes", "tot", "withholding"].includes(words[k] ?? "")) return 0;
  k++;
  while (["inclusive", "included", "exclusive", "excluded", "incl", "excl"].includes(words[k] ?? "")) k++;
  return k - i;
}
/** "from petty cash", "paid by bank", "in cash": how many words say how it was paid, or 0. */
function payingFrom(words: readonly string[], i: number): number {
  let k = i;
  if (words[k] === "paid") k++;
  if (!["from", "by", "in", "with", "via", "using", "through"].includes(words[k] ?? "")) return k > i && MONEY_WORDS.has(words[k] ?? "") ? k - i + 1 : 0;
  k++;
  if (["the", "our", "my", "a"].includes(words[k] ?? "")) k++;
  if (!MONEY_WORDS.has(words[k] ?? "")) return 0;
  k++;
  while (k < words.length && (MONEY_WORDS.has(words[k]) || words[k] === "money" || words[k] === "transfer")) k++;
  return k - i;
}
const SMALL = new Set(["the", "a", "an", "of", "for", "to", "and", "with", "please", "in", "on", "at", "is", "it", "me", "my", "our", "some", "that", "this", "also", "then"]);

const money = (fig: string): string => fromScaled(toScaled(fig));

/** The reading of what follows a form's name, word by word. */
class Reading {
  readonly words: string[];
  readonly used: boolean[];
  constructor(readonly toks: Token[], readonly day: Day) {
    this.words = toks.map((t) => t.word);
    this.used = toks.map(() => false);
  }
  use(i: number, length = 1): void {
    this.used.fill(true, i, i + length);
  }
  raw(from: number, to: number): string {
    return this.toks.slice(from, to).map((t) => t.raw).join(" ");
  }
  /** A date at a place that can only be a date: "today", "yesterday", one typed in figures. */
  plainDate(i: number): number {
    const w = this.words[i];
    const d = dateAt(this.words, i, this.day);
    if (!d) return 0;
    // One word that is a date by itself, or a date said in more than one ("3 December", "last Monday", "2 days ago").
    return w === "today" || w === "yesterday" || w === "tomorrow" || /^\d{1,4}[/.-]\d{1,2}([/.-]\d{1,4})?$/.test(w ?? "") || d.length >= 2 ? d.length : 0;
  }
  /** Days after the document's date it is due, said as "due in 30 days" or "due on receipt": set once the date is known. */
  readonly dueDays = new Map<Said, number>();
  /** "due 15 January", "due in 30 days", "valid until 20 January", "deliver by 5 January": how many words it took. */
  dueInto(said: Said, i: number): number {
    // "net 30", "terms 30 days", "on 30 days terms": days after the document's date.
    const terms = this.words[i] === "terms" && this.words[i + 1] === "of" ? i + 2 : i + 1;
    if ((this.words[i] === "net" || this.words[i] === "terms") && /^\d{1,3}$/.test(figure(this.words[terms]) ?? "")) {
      this.dueDays.set(said, Number(figure(this.words[terms])));
      const days = /^days?$/.test(this.words[terms + 1] ?? "") ? 1 : 0;
      return terms - i + 1 + days;
    }
    const mark = DUE_MARKS.find((m) => m.every((x, k) => this.words[i + k] === x));
    if (!mark) return 0;
    let at = i + mark.length;
    if (mark.length === 1 && ["on", "by", "before"].includes(this.words[at])) at++;
    if (["receipt", "immediately", "now"].includes(this.words[at]) || (this.words[at] === "upon" && this.words[at + 1] === "receipt")) {
      this.dueDays.set(said, 0);
      return at - i + (this.words[at] === "upon" ? 2 : 1);
    }
    const n = this.words[at] === "in" || this.words[at] === "within" ? figure(this.words[at + 1]) : null;
    if (n !== null && /^\d{1,3}$/.test(n) && /^(days?|weeks?)$/.test(this.words[at + 2] ?? "")) {
      this.dueDays.set(said, Number(n) * (this.words[at + 2].startsWith("week") ? 7 : 1));
      return at - i + 3;
    }
    // "due Friday", "valid until Monday": the coming one.
    const coming = weekdayNamed(this.words[at]) >= 0 ? dateAt(["next", this.words[at]], 0, this.day) : null;
    const d = dateAt(this.words, at, this.day) ?? (coming && { length: 1, value: coming.value });
    if (!d) return 0;
    said.due = d.value;
    return at - i + d.length;
  }
  /** "dated 3 December", "on 21/12/2026", "due 15 January", or a plain date: sets it and says how many words it took. */
  dateInto(said: Said, i: number): number {
    const w = this.words[i];
    if (DATED.has(w)) {
      const d = dateAt(this.words, i + 1, this.day);
      if (d) {
        said.date = d.value;
        return 1 + d.length;
      }
    }
    const due = this.dueInto(said, i);
    if (due) return due;
    // "from 1 January", "until 3 March": a time span, which these forms have no field for.
    if (SPAN_WORDS.has(this.words[i - 1] ?? "")) return 0;
    const plain = this.plainDate(i);
    if (plain) said.date = dateAt(this.words, i, this.day)!.value;
    return plain;
  }
  /** The words it could not use, as they were typed, in runs; small words alone are not worth saying back. */
  unused(from: number): string[] {
    const out: string[] = [];
    let run: number[] = [];
    const end = () => {
      if (run.some((k) => !SMALL.has(this.words[k]))) out.push(run.map((k) => this.toks[k].raw).join(" "));
      run = [];
    };
    for (let k = from; k < this.toks.length; k++) {
      if (this.used[k] || [",", ";", ":"].includes(this.words[k])) end();
      else run.push(k);
    }
    end();
    return out;
  }
}

/** Where a name ends: at a figure, a mark, a date, or one of the small words that start something else. */
function nameEnd(r: Reading, from: number, stops: ReadonlySet<string>): number {
  let j = from;
  while (j < r.words.length && j - from < 8) {
    const w = r.words[j];
    if ([",", ";", ":"].includes(w) || stops.has(w) || figure(w) !== null || CURRENCIES[w] && figure(r.words[j + 1]) !== null) break;
    if (DATED.has(w) && dateAt(r.words, j + 1, r.day)) break;
    if (r.dueInto({}, j)) break;
    if (payingFrom(r.words, j) || taxSaid(r.words, j)) break;
    if (r.plainDate(j)) break;
    // "Abebe and Sons" is one name; "Abebe and 5 bags" is not, nor "coffee x 5".
    if ((w === "and" || w === "x" || w === "of" || w === "worth" || w === "=") && (figure(r.words[j + 1]) !== null || j + 1 >= r.words.length)) break;
    if (DASHES.has(w) || oneOf(r.words, j)) break;
    j++;
  }
  return j;
}

const PARTY_STOPS = new Set(["for", "at", "from", "to", "paid", "worth", "due", "dated", "memo", "note", "in"]);

/** Who a document is for, by the word that leads to them. A sale is "for" or "to" someone; a purchase is "from" them. */
function partyMark(form: FormSpec, word: string): boolean {
  if (["customer", "client", "supplier", "vendor", "payee"].includes(word)) return true;
  if (form.id === "expense") return ["to", "at", "from"].includes(word);
  if (form.party === "supplier") return ["from", "to", "with"].includes(word);
  return ["for", "to", "from", "with"].includes(word);
}

/** A document's party, date and lines as said after its name. */
function saidDocument(r: Reading, from: number, form: FormSpec): Said {
  const { words } = r;
  const said: Said = {};
  const lines: SaidLine[] = [];
  // Opened and closed by the two helpers below, so its type is said here and not worked out from this first value.
  let line = null as SaidLine | null;
  let itemFrom = -1;
  /** Lines whose price was said to be of one ("120 each"). */
  const ofOne = new WeakSet<SaidLine>();
  const open = (): SaidLine => (line ??= {});
  const close = () => {
    // "2.5 hours at 1,000": how much of something, with the thing itself not said.
    if (line?.item && line.quantity && !line.unit && !line.item.includes(" ") && isUnit(line.item.toLowerCase())) {
      line.unit = line.item;
      delete line.item;
    }
    const last = lines[lines.length - 1];
    // "painting the office, 18,000": what it is for, then its amount, said apart.
    if (line && !line.item && !line.quantity && line.price !== undefined && (last?.item || last?.unit) && (!last.quantity || last.quantity === "1" || ofOne.has(line)) && last.price === undefined) last.price = line.price;
    else if (line && (line.item || line.quantity || line.price)) lines.push(line);
    line = null;
    itemFrom = -1;
  };
  /** A name taken straight after the form's own, until someone is named outright: then it was what the line is for. */
  let bare: string | null = null;
  const purchase = form.party === "supplier";
  /** Whether a price follows before this line ends ("… at 1,200"): then a figure before it is how many. */
  const pricedAhead = (k: number): boolean => {
    for (let j = k; j < words.length; j++) {
      if ([",", ";"].includes(words[j])) return false;
      if ((words[j] === "at" || words[j] === "for") && figure(words[j + 1]) !== null) return true;
    }
    return false;
  };

  /** "an invoice for web design to Selam Trading": what follows "for" is what it is for, and "to" names who. */
  const toAhead = (k: number): boolean => {
    for (let j = k; j < words.length && figure(words[j]) === null && ![",", ";", ":"].includes(words[j]); j++) {
      if (words[j] === "to" && j > k && words[j + 1] !== undefined && figure(words[j + 1]) === null) return true;
    }
    return false;
  };
  /** Whether nothing of a line follows a figure: it is then an amount said alone ("for 12,500", "450 for fuel", "5,000 to Abebe"). */
  const endsAfter = (k: number): boolean => {
    const after = words[k];
    return after === undefined || [",", ";", "and", "plus"].includes(after) || DATED.has(after) || after === "due" || !!r.plainDate(k) || !!CURRENCIES[after]
      || EACH.has(after) || after === "per" || (["for", "to", "from", "at", "in"].includes(after) && figure(words[k + 1]) === null) || taxSaid(words, k) > 0;
  };

  let i = from;
  let started = false;
  while (i < words.length) {
    // Nothing said yet but marks: "new invoice: Abebe, 5 bags …".
    const first = !started;
    if (![",", ";", ":"].includes(words[i])) started = true;
    const w = words[i];
    const next = words[i + 1];
    if (w === "," || w === ";" || w === ":") {
      // "item coffee, qty 5, price 1,200": still the same line.
      const nextField = QUANTITY_LABELS.has(next ?? "") || PRICE_LABELS.has(next ?? "") || (next === "unit" && words[i + 2] === "price");
      if (!(line && nextField && figure(words[next === "unit" ? i + 3 : i + 2]) !== null)) close();
      r.use(i++);
      continue;
    }
    if ((w === "and" || w === "plus" || w === "+" || w === "&" || w === "also" || w === "then") && (figure(next) !== null || line?.price !== undefined || !line)) {
      close();
      r.use(i++);
      continue;
    }
    const dated = r.dateInto(said, i);
    if (dated) {
      r.use(i, dated);
      i += dated;
      continue;
    }
    if (CURRENCIES[w] && (figure(next) !== null || figure(words[i - 1]) !== null || words[i - 1] === "in")) {
      said.currency = CURRENCIES[w];
      r.use(i++);
      continue;
    }
    // "consulting - 5,000": a mark between what and how much. "… = 6,000": the total, which the form works out; said back.
    if (DASHES.has(w)) {
      if (w === "=" && figure(next) !== null) i++;
      else r.use(i);
      i++;
      continue;
    }
    if (oneOf(words, i)) {
      close();
      open().quantity = "1";
      line!.unit = r.toks[i + 1].raw;
      r.use(i, 3);
      i += 3;
      continue;
    }
    const tax = taxSaid(words, i);
    if (tax) {
      i += tax;
      continue;
    }
    // "item coffee, qty 5, price 1,200": the fields of one line, each named.
    if (QUANTITY_LABELS.has(w) && figure(next) !== null) {
      open().quantity = figure(next)!;
      r.use(i, 2);
      i += 2;
      continue;
    }
    if ((PRICE_LABELS.has(w) || (w === "unit" && words[i + 1] === "price")) && figure(words[w === "unit" ? i + 2 : i + 1]) !== null) {
      const at = w === "unit" ? i + 2 : i + 1;
      open().price = money(figure(words[at])!);
      r.use(i, at - i + 1);
      i = at + 1;
      continue;
    }
    if (!line && ITEM_LABELS.has(w) && next !== undefined && figure(next) === null && !partyMark(form, next) && !first) {
      r.use(i++);
      continue;
    }
    // "from petty cash", "paid by bank": how it was paid is chosen on the form; said back, and never a name or a line.
    const paying = payingFrom(words, i);
    if (paying) {
      close();
      i += paying;
      continue;
    }
    // "… 850 paid to Sunrise Cafe": "paid" leads to who.
    if (w === "paid" && partyMark(form, next ?? "") && words[i + 2] !== undefined && figure(words[i + 2]) === null) {
      r.use(i++);
      continue;
    }

    // Who it is for.
    // "invoice consulting 5,000 to Abebe": the words after the form's name were what it is for, not who. Not after
    // "for": "invoice Abebe 5,000 for consulting" is the usual way round.
    if (bare !== null && said.party === bare && w !== "for" && partyMark(form, w) && next !== undefined && figure(next) === null) {
      const open1 = line as SaidLine | null;
      const target = open1 && !open1.item ? open1 : lines.find((l) => !l.item);
      if (target) target.item = bare;
      else lines.unshift({ item: bare });
      delete said.party;
    }
    if (!said.party && form.party && partyMark(form, w) && next !== undefined && figure(next) === null && !(w === "for" && (purchase || toAhead(i + 1)))) {
      const end = nameEnd(r, i + 1, PARTY_STOPS);
      if (end > i + 1) {
        said.party = r.raw(i + 1, end);
        bare = null;
        r.use(i, end - i);
        i = end;
        continue;
      }
    }

    const fig = figure(w);
    if (fig !== null && ["from", "until", "till", "through", "starting", "ending", "before", "after", "by", "since", "to"].includes(words[i - 1]) && !r.used[i - 1]) {
      const span = dateAt(words, i, r.day);
      if (span && span.length > 1) {
        i += span.length;                                 // "from 1 January": a time the form has no field for; said back
        continue;
      }
    }
    if (fig !== null) {
      const before = words[i - 1];
      r.use(i);
      const priceOfOne = EACH.has(next ?? "") || next === "per";
      if (before === "at") {
        open().price = money(fig);
      } else if (before === "x" && line) {
        line.quantity = fig;
      } else if (before === "of" || before === "worth") {
        open().price = money(fig);                        // "an expense of 450"
      } else if (before === "for" && line?.quantity && line.quantity !== "1" && line.price === undefined && !priceOfOne) {
        // "5 bags for 1,200" is the price of the five: the price of one only when it divides evenly.
        const one = line.quantity.includes(".") ? null : perUnit(money(fig), line.quantity);
        if (one !== null && toScaled(one) * toScaled(line.quantity) === toScaled(fig) * 100n) line.price = one;
        else r.used[i] = r.used[i - 1] = false;
      } else if (before === "for" && line && (line.item || line.quantity) && line.price === undefined) {
        line.price = money(fig);                          // "consulting for 5,000", "1 laptop for 45,000"
      } else if (line?.item && !line.quantity && (isUnit(next) || next === "x" || ((next === "at" || next === "for") && figure(words[i + 2]) !== null))) {
        line.quantity = fig;                              // "coffee 5 bags at 1,200", "oil 4 at 950"
      } else if (line?.item && line.price === undefined && endsAfter(i + 1)) {
        line.price = money(fig);                          // "consulting 5,000"
      } else {
        close();
        const after = next;
        if (after === "x") {
          open().quantity = fig;
          r.use(i + 1);
          i++;
        } else if (endsAfter(i + 1) || figure(after) !== null || (AMOUNT_WRITTEN.test(r.toks[i].raw) && !isUnit(after) && words[i + 2] !== "of" && !pricedAhead(i + 1))) {
          open().price = money(fig);                      // "18,000 painting": written as money, not a count
        } else if (isUnit(after) || words[i + 2] === "of" || !purchase || pricedAhead(i + 1)) {
          open().quantity = fig;                          // "5 bags of coffee", "20 chairs"
        } else {
          open().price = money(fig);                      // on a purchase: "450 fuel"
        }
      }
      i++;
      // "each", "per bag", "a piece" after a price say it is the price of one, which it already is.
      if (line?.price !== undefined) {
        if (EACH.has(words[i])) {
          ofOne.add(line);                                // "12 mugs, 120 each": the price of one of the line before
          r.use(i++);
        }
        else if ((words[i] === "per" || words[i] === "a") && words[i + 1] !== undefined && figure(words[i + 1]) === null && (isUnit(words[i + 1]) || words[i + 1] === "piece" || words[i] === "per")) {
          r.use(i, 2);
          i += 2;
        }
      }
      continue;
    }

    // A unit straight after how many: "5 bags of coffee", "10 hours consulting", "5 crates of soda".
    if (line?.quantity && !line.item && !line.unit && line.price === undefined && figure(words[i - 1]) !== null && (isUnit(w) && next !== undefined && !["at", "for", ",", ";"].includes(next) || next === "of")) {
      line.unit = r.toks[i].raw;
      r.use(i++);
      if (words[i] === "of") r.use(i++);
      continue;
    }
    if ((w === "at" || w === "for" || w === "of" || w === "worth" || w === "x") && figure(next) !== null) {
      r.use(i++);
      continue;
    }
    if (w === "in" && CURRENCIES[next ?? ""]) {
      r.use(i++);
      continue;
    }
    // Small words that only join, before what a line is for: "invoice Abebe for consulting", "spent 450 on fuel". And
    // on a purchase whose supplier is said, "to": "bill from Ethio Telecom 25,000 to accrued expenses" (the line account).
    if ((["for", "on", "of", "the", "a", "an", "some", "x"].includes(w) || (w === "to" && purchase && said.party !== undefined)) && !line?.item) {
      r.use(i++);
      continue;
    }

    // A name straight after the form's own: "invoice Abebe Trading for …", "bill Total 5,000".
    if (first && !said.party && form.party && form.id !== "expense") {
      const end = nameEnd(r, i, PARTY_STOPS);
      if (end > i) {
        said.party = bare = r.raw(i, end);
        r.use(i, end - i);
        i = end;
        continue;
      }
    }

    // Anything else is what a line is for, while the words follow one another. Words after a line is complete
    // ("… at 1,200 with 10% discount") are not made part of it: they are left, and said back as not used.
    const item = open();
    if (itemFrom < 0) itemFrom = i;
    if (r.used[i - 1] !== false && (i === itemFrom || item.item === r.raw(itemFrom, i))) {
      item.item = r.raw(itemFrom, i + 1);
      r.use(i);
    }
    i++;
  }
  close();
  if (lines.length) said.lines = lines;
  const dueDays = r.dueDays.get(said);
  if (dueDays !== undefined && !said.due) said.due = addDays(said.date ?? r.day.today, dueDays);
  return said;
}

const SIDES: Record<string, "debit" | "credit"> = { debit: "debit", debits: "debit", dr: "debit", credit: "credit", credits: "credit", cr: "credit" };
const ENTRY_SMALL = new Set(["to", "from", "the", "of", "with", "by", "in", "into", "and", "a", "an", ",", ";", ":"]);
const QUANTITY_LABELS = new Set(["qty", "quantity", "quantities", "units", "count", "pcs"]);
const PRICE_LABELS = new Set(["price", "rate", "amount", "cost", "unitprice"]);
const ITEM_LABELS = new Set(["item", "product", "service", "description", "desc"]);
const SPAN_WORDS = new Set(["from", "until", "till", "through", "starting", "ending", "before", "after", "since", "to", "between"]);
const DASHES = new Set(["-", "\u2013", "\u2014", "="]);
/** "a bag of coffee", "an hour of training": one of it. */
const oneOf = (words: readonly string[], j: number): boolean => (words[j] === "a" || words[j] === "an") && isUnit(words[j + 1]) && words[j + 2] === "of";
/** A figure written as money: "18,000", "2,500.50", "12k". A count is written plain ("20 chairs"). */
const AMOUNT_WRITTEN = /^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+\.\d{2}$|^\d+(\.\d+)?[km]$/i;
const LABELLED = new Set(["customer", "client", "supplier", "vendor", "item", "product", "service", "description", "qty", "quantity", "price", "rate", "amount", "date", "due", "memo"]);
const POLITE = new Set(["please", "pls", "plz", "kindly", "thanks", "thx"]);
const MEMO = new Set(["memo", "narration", "description", "note", "reason", "being", "for"]);

/** A journal entry's lines as said: "debit rent 5,000 credit cash 5,000 for November rent". */
function saidJournal(r: Reading, from: number): Said {
  const { words } = r;
  const said: Said = {};
  // What it is for, said after the lines.
  const lastSide = words.reduce((last, w, k) => (SIDES[w] && k >= from ? k : last), -1);
  let end = words.length;
  for (let k = Math.max(from, lastSide + 1); k < words.length; k++) {
    const dated = r.dateInto(said, k);
    if (dated) {
      r.use(k, dated);
      end = Math.min(end, k);
      k += dated - 1;
      continue;
    }
    if (MEMO.has(words[k]) && k > lastSide + 1 && figure(words[k + 1]) === null && words[k + 1] !== undefined && end === words.length) {
      let stop = k + 1;
      while (stop < words.length && !r.dateInto({}, stop) && !SIDES[words[stop]]) stop++;
      said.memo = r.raw(k + 1, stop);
      r.use(k, stop - k);
      end = k;
      k = stop - 1;
    }
  }

  const entries: (Omit<SaidEntry, "amount"> & { amount: string | null; at: [number, number]; /** One figure and no name: the account's code, or an amount with no account. */ lone?: boolean })[] = [];
  for (let k = from; k < end; k++) {
    if (!SIDES[words[k]]) continue;
    let stop = k + 1;
    while (stop < end && !SIDES[words[stop]]) stop++;
    const figs: number[] = [];
    const named: number[] = [];
    for (let j = k + 1; j < stop; j++) {
      if (r.used[j]) continue;
      if (figure(words[j]) !== null) figs.push(j);
      else if (!ENTRY_SMALL.has(words[j]) && !CURRENCIES[words[j]]) named.push(j);
    }
    // "debit 6100 5,000": the first figure is the account's code. "debit 6100 credit 1100 5,000": so is a figure alone.
    const lone = !named.length && figs.length === 1 && /^\d{3,6}$/.test(words[figs[0]]);
    const code = !named.length && (figs.length >= 2 || lone) ? figs.shift()! : -1;
    const account = code >= 0 ? words[code] : named.length ? r.raw(named[0], named[named.length - 1] + 1) : "";
    const amount = figs.length ? money(figure(words[figs[figs.length - 1]])!) : null;
    if (account) entries.push({ side: SIDES[words[k]], account, amount, at: [k, stop], lone });
    k = stop - 1;
  }
  // "debit rent credit cash 5,000": one amount said for both sides.
  const amounts = [...new Set(entries.map((e) => e.amount).filter((a): a is string => a !== null))];
  const whole = entries.flatMap((e) => {
    const amount = e.amount ?? (amounts.length === 1 ? amounts[0] : null);
    // A figure alone that is the amount the other side gave is that amount again, with no account named.
    if (amount === null || (e.lone && money(e.account) === amount)) return [];
    r.use(e.at[0], e.at[1] - e.at[0]);
    return [{ side: e.side, account: e.account, amount }];
  });
  if (whole.length) said.entries = whole;
  else if (!entries.length) {
    // "2,000 from bank to petty cash": money moved from one account into another, with no side named.
    const fromAt = words.indexOf("from", from);
    const toAt = fromAt < 0 ? -1 : words.indexOf("to", fromAt + 2);
    const figs = words.flatMap((w, k) => (k >= from && k < end && !r.used[k] && figure(w) !== null ? [k] : []));
    if (toAt > fromAt + 1 && toAt + 1 < end && figs.length === 1 && (figs[0] < fromAt || figs[0] > toAt)) {
      const name = (a: number, b: number) => {
        while (a < b && ["the", "our", "my", "a", "an"].includes(words[a])) a++;
        return a < b && !words.slice(a, b).some((w) => figure(w) !== null) ? [a, b] as const : null;
      };
      const source = name(fromAt + 1, toAt);
      const target = name(toAt + 1, figs[0] > toAt ? figs[0] : end);
      if (source && target) {
        const amount = money(figure(words[figs[0]])!);
        said.entries = [
          { side: "debit", account: r.raw(target[0], target[1]), amount },
          { side: "credit", account: r.raw(source[0], source[1]), amount },
        ];
        r.use(fromAt, (figs[0] > toAt ? figs[0] + 1 : end) - fromAt);
        r.use(figs[0]);
      }
    }
  }
  return said;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d][\d()-]{5,}$/;
const CONTACT_MARKS = new Set(["phone", "tel", "telephone", "mobile", "cell", "whatsapp", "email", "mail", "tin", "tax", "vat", "address", "city", "contact"]);

/** A new customer's or supplier's name and plain details. */
function saidContact(r: Reading, from: number): Said {
  const { words, toks } = r;
  const said: Said = {};
  let i = from;
  if (["called", "named", "name", ":"].includes(words[i])) r.use(i++);
  let end = i;
  while (end < words.length && end - i < 10 && ![",", ";", ":"].includes(words[end]) && !CONTACT_MARKS.has(words[end]) && !EMAIL.test(toks[end].raw) && !PHONE.test(toks[end].raw)) end++;
  // "Nile Logistics with email …": the small word before the details is not part of the name.
  while (end > i + 1 && ["with", "and", "whose", "who", "has", "at"].includes(words[end - 1])) end--;
  if (end > i) {
    said.name = r.raw(i, end);
    r.use(i, end - i);
  }
  for (let k = end; k < words.length; k++) {
    const w = words[k];
    if (EMAIL.test(toks[k].raw)) {
      said.email = toks[k].raw;
      r.use(k);
      if (["email", "mail"].includes(words[k - 1])) r.use(k - 1);
    } else if (["phone", "tel", "telephone", "mobile", "cell", "whatsapp"].includes(w) || PHONE.test(toks[k].raw)) {
      let at = PHONE.test(toks[k].raw) ? k : ["number", "no", ":"].includes(words[k + 1]) ? k + 2 : k + 1;
      const start = at;
      while (at < words.length && /^[+\d][\d()-]*$/.test(toks[at].raw)) at++;
      const phone = toks.slice(start, at).map((t) => t.raw).join(" ");
      if (phone.replace(/\D/g, "").length >= 7) {
        said.phone = phone;
        r.use(k, at - k);
        k = at - 1;
      }
    } else if (w === "tin" || ((w === "tax" || w === "vat") && ["number", "no", "id"].includes(words[k + 1]))) {
      let at = w === "tin" ? k + 1 : k + 2;
      if (["number", "no", ":", "is"].includes(words[at])) at++;
      if (toks[at] && /\d/.test(toks[at].raw)) {
        said.taxNumber = toks[at].raw;
        r.use(k, at + 1 - k);
        k = at;
      }
    } else if ([",", ";", ":", "and", "with"].includes(w)) {
      r.use(k);
    }
  }
  return said;
}

const PRODUCT_MARKS = new Set(["price", "priced", "rate", "hourly", "at", "for", "selling", "sells", "sale", "cost", "costs", "costing", "sku", "code", "unit", "per", "sold", "bought", "buying", "purchase"]);

/** A new product's or service's name and plain details. */
function saidProduct(r: Reading, from: number, service: boolean): Said {
  const { words, toks } = r;
  const said: Said = service ? { service: true } : {};
  let i = from;
  if (["called", "named", "name", ":"].includes(words[i])) r.use(i++);
  let end = i;
  while (end < words.length && end - i < 10 && ![",", ";", ":"].includes(words[end]) && !PRODUCT_MARKS.has(words[end]) && figure(words[end]) === null) end++;
  if (end > i) {
    said.name = r.raw(i, end);
    r.use(i, end - i);
  }
  let field: "price" | "cost" = "price";
  for (let k = end; k < words.length; k++) {
    const w = words[k];
    const fig = figure(w);
    if (["cost", "costs", "costing", "bought", "buying", "purchase"].includes(w)) {
      field = "cost";
      r.use(k);
    } else if (["price", "priced", "rate", "hourly", "selling", "sells", "sale", "sold", "at", "for", "is", "of", ",", ";", ":", "and", "with"].includes(w)) {
      if (["selling", "sells", "sale", "sold", "rate", "hourly"].includes(w)) field = "price";
      r.use(k);
    } else if (fig !== null && said[field] === undefined) {
      said[field] = money(fig);
      r.use(k);
      field = "price";
      if (EACH.has(words[k + 1])) r.use(++k);
    } else if ((w === "per" || w === "unit") && words[k + 1] !== undefined && figure(words[k + 1]) === null && said.unit === undefined) {
      said.unit = toks[k + 1].raw;
      r.use(k, 2);
      k++;
    } else if ((w === "sku" || w === "code") && toks[k + 1]) {
      said.sku = toks[k + 1].raw;
      r.use(k, 2);
      k++;
    }
  }
  return said;
}

/** Who a payment is from or to, and the amount and date said with it. */
function saidPayment(r: Reading, from: number, marks: ReadonlySet<string>, bare = false): Said {
  const { words } = r;
  const said: Said = {};
  for (let i = from; i < words.length; i++) {
    const w = words[i];
    const dated = r.dateInto(said, i);
    if (dated) {
      r.use(i, dated);
      i += dated - 1;
    } else if (figure(w) !== null && said.amount === undefined) {
      said.amount = money(figure(w)!);
      r.use(i);
    } else if (CURRENCIES[w] && (figure(words[i + 1]) !== null || figure(words[i - 1]) !== null)) {
      said.currency = CURRENCIES[w];
      r.use(i);
    } else if (["of", "for", "the", "a", "an", ",", "amount", "worth"].includes(w) && (figure(words[i + 1]) !== null || [",", "the", "a", "an"].includes(w))) {
      r.use(i);
    } else if (!said.party && (bare || marks.has(w) || ["customer", "client", "supplier", "vendor"].includes(w))) {
      const start = marks.has(w) || ["customer", "client", "supplier", "vendor"].includes(w) ? i + 1 : i;
      const end = nameEnd(r, start, new Set(["for", "of", "on", "dated", "paid", "amount", "worth", "from", "to"]));
      if (end > start) {
        said.party = r.raw(start, end);
        r.use(i, end - i);
        i = end - 1;
      }
    }
  }
  return said;
}

function created(r: Reading, form: FormSpec, said: Said, from: number, or?: FormSpec): Understood {
  return { kind: "create", form: form.id, ...(or ? { or: or.id } : {}), said, unused: r.unused(from) };
}

const form = (id: string): FormSpec => FORMS.find((f) => f.id === id)!;
/** Costs paid as such: "pay rent" is an expense, not a supplier called Rent. */
const COSTS = new Set(["rent", "salary", "salaries", "wages", "wage", "electricity", "water", "fuel", "internet", "utilities", "utility", "insurance", "transport", "taxi", "lunch", "airtime", "phone", "repairs", "maintenance", "cleaning", "security", "fees"]);
const PAYMENT_WORDS = new Set(["payment", "payments", "money", "funds"]);

/** A payment or an expense said with a verb: "received 5,000 from Abebe", "pay Total 3,000", "spent 450 on fuel". */
function paid(r: Reading, at: number): Understood | null {
  const { words } = r;
  const w = words[at];
  const rest = skip(words, at + 1, ARTICLES);
  if (["receive", "received", "receiving", "collect", "collected", "got"].includes(w)) {
    // "got a bill from Ethio Telecom": a document that came in, not money. A bill is entered; anything else is for the guide.
    const came = PAYMENT_WORDS.has(words[rest]) ? null : namedAt<FormSpec>(FORM_NAMES, words, rest);
    if (came) return came.spec.id === "bill" ? createdForm(r, came, rest) : null;
    const payment = PAYMENT_WORDS.has(words[rest]) ? rest + 1 : rest;
    if (!words.slice(payment).includes("from") && payment === rest) return null;
    r.use(at, payment - at);
    return created(r, form("payment_in"), saidPayment(r, payment, new Set(["from"])), payment);
  }
  if (["pay", "paid", "paying", "settle", "settled"].includes(w)) {
    // "pay bill BILL-0012": the bill is opened, and its own button records the payment.
    const listed = namedAt<ListSpec>(LIST_NAMES, words, rest);
    if (listed) {
      const number = documentNumber(r.toks[r.toks.length - 1]);
      return number && r.toks.length <= rest + listed.length + 2 ? { kind: "document", number, list: listed.spec.id } : null;
    }
    // "paid 450 for fuel" is money spent on something, not a supplier paid off.
    const amount = figure(words[rest]) !== null ? rest : -1;
    if (amount >= 0 && ["for", "on"].includes(words[amount + 1])) {
      r.use(at, amount - at);
      return created(r, form("expense"), saidDocument(r, amount, form("expense")), amount);
    }
    if (rest >= words.length) return null;
    // "pay rent 20,000", "paid salaries": a cost paid, not a supplier called Rent.
    if (COSTS.has(words[rest])) {
      r.use(at, rest - at);
      return created(r, form("expense"), saidDocument(r, rest, form("expense")), rest);
    }
    r.use(at, rest - at);
    return created(r, form("payment_out"), saidPayment(r, rest, new Set(["to", "with"]), true), rest);
  }
  if (["spent", "spend", "bought", "buy", "purchased"].includes(w) && words.slice(rest).some((x) => figure(x) !== null)) {
    r.use(at, rest - at);
    return created(r, form("expense"), saidDocument(r, rest, form("expense")), rest);
  }
  return null;
}

/** "payment from Abebe", "payment to Total", or "a payment" (either way). */
function payment(r: Reading, at: number): Understood | null {
  const { words } = r;
  if (!PAYMENT_WORDS.has(words[at]) || words[at] === "funds") return null;
  const rest = at + 1;
  const from = words.indexOf("from", rest), to = words.indexOf("to", rest);
  r.use(at);
  if (from >= 0 && (to < 0 || from < to)) return created(r, form("payment_in"), saidPayment(r, rest, new Set(["from"])), rest);
  if (to >= 0) return created(r, form("payment_out"), saidPayment(r, rest, new Set(["to"])), rest);
  if (["received", "in"].includes(words[rest])) return created(r, form("payment_in"), saidPayment(r, rest + 1, new Set(["from"])), rest + 1);
  if (["made", "out"].includes(words[rest])) return created(r, form("payment_out"), saidPayment(r, rest + 1, new Set(["to"])), rest + 1);
  return created(r, form("payment_in"), saidPayment(r, rest, new Set(["from"])), rest, form("payment_out"));
}

/** What follows a form's name, read the way that form is filled. */
function createdForm(r: Reading, found: { spec: FormSpec; length: number }, at: number): Understood {
  const spec = found.spec;
  const rest = at + found.length;
  r.use(at, found.length);
  if (spec.fill === "document") return created(r, spec, saidDocument(r, rest, spec), rest);
  if (spec.fill === "journal") return created(r, spec, saidJournal(r, rest), rest);
  if (spec.fill === "contact") return created(r, spec, saidContact(r, rest), rest);
  if (spec.fill === "product") return created(r, spec, saidProduct(r, rest, phraseAt(r.words, at, ["service"])), rest);
  if (spec.fill === "party") return created(r, spec, saidPayment(r, rest, new Set(["from", "to", "for"])), rest);
  return created(r, spec, {}, rest);
}

// ---- The whole of it ---------------------------------------------------------------------------------------------

export function understand(text: string, day: Day): Understood {
  // Too long to be a request: nothing is read from part of what was typed.
  if (text.length > 600) return GUIDE;
  // "please", "kindly", "thanks": courtesy, not part of what is asked.
  const toks = tokens(text).filter((t, k, all) => !POLITE.has(t.word) && !(t.word === "thank" && all[k + 1]?.word === "you") && !(t.word === "you" && all[k - 1]?.word === "thank")
    // "customer: Dawit", "qty: 5": the mark between a field's name and its value.
    && !(t.word === ":" && k > 1 && LABELLED.has(all[k - 1]?.word)));
  if (!toks.length || toks.length > 80) return GUIDE;
  const words = toks.map((t) => t.word);
  const r = new Reading(toks, day);

  let at = 0;
  for (let lead = startsWith(words, at, LEADS); lead; lead = startsWith(words, at, LEADS)) at += lead;
  if (at >= words.length) return GUIDE;

  const tour = startsWith(words, at, TOURS);
  if (tour && words.length > at + tour) return { kind: "tour", about: r.raw(at + tour, words.length) };

  // A journal entry said as its lines, with or without its name.
  const sided = words.filter((w, k) => k >= at && SIDES[w]).length >= 2 && words.some((w) => figure(w) !== null);
  if (sided && !ASKING.has(words[at])) {
    const first = words.findIndex((w, k) => k >= at && SIDES[w]);
    return created(r, form("journal"), saidJournal(r, first), first);
  }

  const show = startsWith(words, at, SHOW);
  if (!show && ASKING.has(words[at])) {
    // "What is my profit this month?", "who owes me": the report is the answer. Anything else asked is for the guide.
    // A report's own name can begin like a question ("who changed what").
    return words.some((w) => MINE.has(w)) || namedAt(REPORT_NAMES, words, at) ? reportIn(words, at, day, QUESTION) ?? GUIDE : GUIDE;
  }

  if (show) {
    const from = at + show;
    if (from >= words.length) return GUIDE;
    const number = toks.length === from + 1 ? documentNumber(toks[from]) : null;
    if (number) return { kind: "document", number, list: null };
    return reportIn(words, from, day, AROUND) ?? listIn(toks, words, from, day) ?? pageIn(words, from, true) ?? GUIDE;
  }

  const make = startsWith(words, at, CREATE);
  if (make) {
    const from = skip(words, at + make, ARTICLES);
    const found = namedAt<FormSpec>(FORM_NAMES, words, from);
    // Never from a document's number ("create invoice INV-2026-0012"): that one exists already.
    const numbered = found && (found.spec.fill === "document" || found.spec.fill === "party") && documentNumber(toks[NUMBER_WORDS.has(words[from + found.length]) ? from + found.length + 1 : from + found.length]) !== null;
    if (found) return numbered ? GUIDE : createdForm(r, found, from);
    return payment(r, from) ?? paid(r, from) ?? GUIDE;
  }

  // "We received 12,000 from Selam", "I just paid Total 3,000": who is speaking says nothing about what is wanted.
  const spoken = skip(words, at, new Set(["we", "i", "have", "has", "just", "weve", "ive", "we've", "i've", "already"]));
  const verb = paid(r, at) ?? (spoken > at ? paid(r, spoken) : null);
  if (verb) return verb;
  // "Abebe paid 5,000": money in from the one named.
  const paidAt = words.indexOf("paid", at + 1);
  if (paidAt > at && paidAt - at <= 6 && words.slice(paidAt + 1).some((w) => figure(w) !== null) && !words.slice(at, paidAt).some((w) => figure(w) !== null || MINE.has(w))
    && (["customer", "client"].includes(words[at]) || !namedAt<FormSpec>(FORM_NAMES, words, at))) {
    const after = skip(words, paidAt + 1, new Set(["us", "me"]));
    r.use(at, after - at);
    // "customer Sunrise Cafe paid 15,000": the one named, without the word for what they are.
    const who = ["customer", "client"].includes(words[at]) && paidAt > at + 1 ? at + 1 : at;
    return created(r, form("payment_in"), { ...saidPayment(r, after, new Set<string>()), party: r.raw(who, paidAt) }, after);
  }

  if (toks.length === at + 1) {
    const number = documentNumber(toks[at]);
    if (number) return { kind: "document", number, list: null };
  }

  const from = skip(words, at, new Set(["a", "an", "the"]));
  const found = namedAt<FormSpec>(FORM_NAMES, words, from);
  // A document's own name starts it ("invoice Abebe 5 bags at 1,200", "bill from Total 12,500"). More than one of them
  // is the list; a number alone after it is that document; and a customer, supplier or product named without "new"
  // is being looked for.
  if (found && !found.plural && found.spec.fill !== "contact" && found.spec.fill !== "product") {
    const rest = from + found.length;
    const numbered = NUMBER_WORDS.has(words[rest]) ? rest + 1 : rest;
    const lone = numbered === words.length - 1 && (documentNumber(toks[numbered]) !== null || /^\d{1,12}$/.test(words[numbered]));
    // A report whose name starts the same way ("journal report", "invoice list") is that report.
    if (!lone && !reportIn(words, at, day, AROUND)) return createdForm(r, found, from);
  }
  if (!found && words.length > from + 1) {
    const money = payment(r, from);
    if (money) return money;
  }
  return reportIn(words, at, day, AROUND) ?? listIn(toks, words, at, day) ?? pageIn(words, at, false) ?? GUIDE;
}
