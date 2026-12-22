import type { Understood } from "./intents";
import type { OnDeviceModel } from "./onDevice";
import { understand } from "./parse";
import { type Section, wordsOf } from "./sections";
import { plain, stem } from "./text";
import type { Day } from "./when";

/**
 * What the AI in the browser is asked to do (the assistant, step 13), and the checks on what it gives back. It is asked
 * three things, and none of them is trusted as it comes:
 *
 * - **Reword** what was typed loosely into a plain request. The request goes through the same reader as anything typed
 *   (lib/assist/parse.ts), so the action offered is one the app itself understood; and it is used only when every
 *   figure, date word and name in it is one the person typed. The model never makes an action of its own.
 * - **Answer** a how-to question, from the guide's best pieces only, which are given to it; when they do not answer it,
 *   it is to say so. An answer with a figure that is not in those pieces is not shown.
 * - **Say it more simply**: one piece of the guide, in plainer words, with the same check.
 *
 * Nothing here is a figure from the books: the model is never given any, and never asked for any.
 */

/** Said to the model once, when its session starts. */
export const SYSTEM = [
  "You help people use Evenbooks, an accounting app for small businesses. Follow the task in each message exactly.",
  "Never add a figure, an amount, a date, a number or a name that is not in the message. Write plain, short English.",
].join(" ");

// ---- Reword -----------------------------------------------------------------------------------------------------------

export const REWORD_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["do", "question", "other"] },
    request: { type: "string", maxLength: 160 },
  },
  required: ["kind", "request"],
  additionalProperties: false,
} as const;

/** Our own examples, written for this: none is taken from a test set. */
const EXAMPLES = [
  ["can u make an invoice to Selam Bakery for 3 cakes 450 each", "do", "new invoice for Selam Bakery 3 cakes at 450"],
  ["i need to see what we made last month", "do", "profit and loss last month"],
  ["paid the electricity 2300 cash", "do", "new expense electricity 2300"],
  ["where do i put the money a customer gave me", "question", "how do I record a payment from a customer"],
  ["cant find how to stop someone from editing old months", "question", "how do I lock a period"],
];

export function rewordPrompt(typed: string): string {
  return [
    "Task: rewrite what a person typed into the app's search box as one short request the app understands.",
    "kind is \"do\" when they want a record started, a report or a list opened, or a document found; \"question\" when they ask how to do something or what something means; \"other\" for anything else.",
    "For \"do\", write it as: new <invoice|bill|expense|quote|customer|supplier|product|journal entry|payment received|payment made> for <name> <quantity> <item> at <price>, or the name of a report and its period, or find <what>.",
    "For \"question\", write it as a short how-to question in the words an accounting guide would use.",
    "Copy every name, figure and date word exactly as typed. Leave out anything not typed. Do not answer the question.",
    ...EXAMPLES.map(([t, k, r]) => `Typed: ${t}\nAnswer: {"kind":"${k}","request":"${r}"}`),
    `Typed: ${typed.replace(/\s+/g, " ").slice(0, 200)}\nAnswer:`,
  ].join("\n\n");
}

/** The model's answer, if it has the shape asked for. */
export function readReworded(raw: string): { kind: "do" | "question" | "other"; request: string } | null {
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object") return null;
    const { kind, request } = v as Record<string, unknown>;
    if ((kind !== "do" && kind !== "question" && kind !== "other") || typeof request !== "string") return null;
    const r = request.replace(/\s+/g, " ").trim();
    return r.length >= 2 && r.length <= 160 ? { kind, request: r } : null;
  } catch {
    return null;
  }
}

/** The figures in a text, as numbers ("1,200.50" and "1200.5" are one figure). */
export function figuresOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,(?=\d{3}\b)/g, "").replace(/,/g, ""));
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

/** Its words, each in one form for its endings. */
const wordSet = (text: string) => new Set(plain(text).split(" ").filter(Boolean).map(stem));

/** Words that make a date or a period: one the person did not say would move the record to another day. */
const DATE_WORDS = new Set([
  "today", "yesterday", "tomorrow", "ago", "week", "month", "quarter", "year", "fiscal", "fy", "ytd", "mtd",
  "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may", "jun", "june", "jul", "july", "aug", "august",
  "sep", "sept", "september", "oct", "october", "nov", "november", "dec", "december",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "meskerem", "tikimt", "tikemt", "hidar", "hedar", "tahsas", "tir", "yekatit", "megabit", "miyazia", "genbot", "sene", "hamle", "nehase", "pagume",
].map(stem));

/** Every figure and every date word of the request was typed. */
export function keepsFigures(typed: string, request: string): boolean {
  const had = figuresOf(typed);
  for (const f of figuresOf(request)) if (!had.has(f)) return false;
  const words = wordSet(typed);
  for (const w of wordSet(request)) if (DATE_WORDS.has(w) && !words.has(w)) return false;
  return true;
}

/** Every word of a name or a text the request carries was typed (so a customer, an item or a memo is never invented). */
export function keepsNames(typed: string, u: Understood): boolean {
  const words = wordSet(typed);
  const typedIt = (text: string | undefined) => !text || [...wordSet(text)].every((w) => words.has(w));
  switch (u.kind) {
    case "create": {
      const s = u.said;
      return [s.party, s.memo, s.name, s.email, s.phone, s.taxNumber, s.sku, ...(s.lines ?? []).map((l) => l.item), ...(s.entries ?? []).map((e) => e.account)].every(typedIt);
    }
    case "find": return typedIt(u.text);
    case "document": return figuresOf(typed).has(String(Number(u.number))) || plain(typed).includes(plain(u.number));
    default: return true;
  }
}

export interface Reworded {
  /** The request as the model wrote it, its figures and names checked: for the guide's search as well. */
  request: string;
  /** What the app's own reader made of it, when that is an action whose every name was typed; else the guide. */
  understood: Understood;
}

/** Asks the model to reword what was typed, and keeps only what passes the checks. Null when nothing does. */
export async function reword(model: OnDeviceModel, typed: string, day: Day, signal?: AbortSignal): Promise<Reworded | null> {
  let raw: string;
  try {
    raw = await model.prompt(rewordPrompt(typed), { schema: REWORD_SCHEMA, signal });
  } catch {
    return null;
  }
  const r = readReworded(raw);
  if (!r || r.kind === "other" || plain(r.request) === plain(typed) || !keepsFigures(typed, r.request)) return null;
  const u = understand(r.request, day);
  const action = r.kind === "do" && u.kind !== "guide" && u.kind !== "tour" && keepsNames(typed, u);
  return { request: r.request, understood: action ? u : { kind: "guide" } };
}

// ---- Answer from the guide ------------------------------------------------------------------------------------------

export const ANSWER_SCHEMA = {
  type: "object",
  properties: { found: { type: "boolean" }, answer: { type: "string", maxLength: 700 } },
  required: ["found", "answer"],
  additionalProperties: false,
} as const;

/** One piece of the guide as the model is given it: its name and its words, without the Markdown. */
export interface Piece { id: string; title: string; text: string }

export const pieceOf = (s: Section): Piece => ({ id: s.id, title: s.depth === 1 ? s.title : s.heading, text: wordsOf(s.markdown) });

export function answerPrompt(question: string, pieces: Piece[]): string {
  return [
    "Task: answer the person's question in two to five short sentences, using only the guide text below. Say which buttons to press, by their names in the text.",
    "If the guide text does not answer the question, set found to false and answer to \"\". Do not use anything you know from elsewhere.",
    ...pieces.map((p, i) => `Guide text ${i + 1}: ${p.title}\n${p.text}`),
    `Question: ${question.replace(/\s+/g, " ").slice(0, 200)}`,
  ].join("\n\n");
}

/** Cuts the longest piece by a quarter, at a word. */
const shorter = (pieces: Piece[]): Piece[] => {
  const longest = pieces.reduce((a, b) => (b.text.length > a.text.length ? b : a));
  const cut = longest.text.slice(0, Math.floor(longest.text.length * 0.75)).replace(/\s+\S*$/, "");
  return pieces.map((p) => (p === longest ? { ...p, text: `${cut} …` } : p));
};

/** The pieces, cut down until the prompt fits in the model's room with space left for its answer. */
export async function fitted(model: OnDeviceModel, question: string, pieces: Piece[]): Promise<Piece[]> {
  let now = pieces;
  for (let i = 0; i < 8; i++) {
    const room = await model.room(answerPrompt(question, now));
    if (!room || room.needs <= room.window * 0.8) return now;
    now = shorter(now);
  }
  return now.slice(0, 1);
}

/** An answer only from the text given, holding no figure that text does not hold. */
const holdsOnly = (answer: string, source: string) => {
  const had = figuresOf(source);
  return [...figuresOf(answer)].every((f) => had.has(f));
};

export type Answered = { found: true; text: string; from: string[] } | { found: false };

/** The model's answer to a how-to question from the guide's best pieces; null when it gave none that passes. */
export async function answerFrom(model: OnDeviceModel, question: string, pieces: Piece[], signal?: AbortSignal): Promise<Answered | null> {
  if (pieces.length === 0) return { found: false };
  const given = await fitted(model, question, pieces);
  let raw: string;
  try {
    raw = await model.prompt(answerPrompt(question, given), { schema: ANSWER_SCHEMA, signal });
  } catch {
    return null;
  }
  try {
    const v = JSON.parse(raw) as { found?: unknown; answer?: unknown };
    if (v.found === false) return { found: false };
    if (v.found !== true || typeof v.answer !== "string") return null;
    const text = v.answer.replace(/\s+/g, " ").trim();
    if (text.length < 10 || !holdsOnly(text, `${question} ${given.map((p) => `${p.title} ${p.text}`).join(" ")}`)) return null;
    return { found: true, text, from: given.map((p) => p.id) };
  } catch {
    return null;
  }
}

// ---- Say it more simply -------------------------------------------------------------------------------------------

export function simplerPrompt(piece: Piece): string {
  return [
    "Task: say this part of the guide again in simpler words, for someone new to accounting, in at most six short sentences.",
    "Keep every button name as written. Leave nothing out that the person must do. Add nothing.",
    `Guide text: ${piece.title}\n${piece.text}`,
  ].join("\n\n");
}

/** One piece of the guide in plainer words; null when the model gave nothing that passes. */
export async function simpler(model: OnDeviceModel, piece: Piece, signal?: AbortSignal): Promise<string | null> {
  const [given] = await fitted(model, "", [piece]);
  try {
    const text = (await model.prompt(simplerPrompt(given), { signal })).replace(/\s+/g, " ").trim().slice(0, 1200);
    return text.length >= 10 && holdsOnly(text, `${given.title} ${given.text}`) ? text : null;
  } catch {
    return null;
  }
}
