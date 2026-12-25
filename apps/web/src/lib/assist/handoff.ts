import { FORMS, type FormId, type Said, type SaidEntry, type SaidLine } from "./intents";
import type { Choice } from "./match";

/**
 * What the assistant prepared for a form, handed to it once as it opens. Kept in this tab only (session storage), for
 * two minutes at most, and gone the moment a form reads it, whichever form that is; signing out clears it too. It
 * holds what the person said and the records they chose by name, never a total: the form fills itself from it through
 * its own handlers, so prices, tax, terms and accounts follow the form's own rules.
 */

export interface Fill {
  form: FormId;
  /** What was said, as it reads once the names were looked up. */
  said: Said;
  /** Who it is for, as chosen among the company's customers or suppliers; left out when nobody was found or chosen. */
  party?: Choice;
  /** Each line's product or service, as chosen; null for a line with none (its words go in as typed). */
  items: (Choice | null)[];
  /** Each journal line's account, as chosen; null when none was. */
  accounts: (Choice | null)[];
  /** On a bill or an expense: the account a line's words name, for a line that is not a product; null when none was chosen. */
  categories?: (Choice | null)[];
}

export const HANDOFF_KEY = "eb-assist-fill";
/** How long a hand-over waits for its form: the time it takes a page to open, with room to spare. */
export const HANDOFF_MS = 120_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * `scope` is whose it is: the company worked in and the person (components/FormDrafts.tsx), so a hand-over made in
 * one company is never read by a form of another, should the company change before the form opens.
 */
export function give(store: Store, fill: Fill, now = Date.now(), scope: string | null = null): void {
  store.setItem(HANDOFF_KEY, JSON.stringify({ at: now, scope, fill }));
}

export function clearHandoff(store: Pick<Storage, "removeItem">): void {
  store.removeItem(HANDOFF_KEY);
}

const isText = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isFigure = (v: unknown): v is string => typeof v === "string" && /^\d{1,13}(\.\d{1,6})?$/.test(v);
const isChoice = (v: unknown): v is Choice => typeof v === "object" && v !== null && isText((v as Choice).id, 64) && isText((v as Choice).name);

/** A line as it may be handed over: only its known fields, each of the kind it must be. */
function line(v: unknown): SaidLine | null {
  if (typeof v !== "object" || v === null) return null;
  const l = v as SaidLine;
  return { ...(isText(l.item) ? { item: l.item } : {}), ...(isFigure(l.quantity) ? { quantity: l.quantity } : {}), ...(isText(l.unit, 40) ? { unit: l.unit } : {}), ...(isFigure(l.price) ? { price: l.price } : {}) };
}

function entry(v: unknown): SaidEntry | null {
  if (typeof v !== "object" || v === null) return null;
  const e = v as SaidEntry;
  return isText(e.account) && (e.side === "debit" || e.side === "credit") && isFigure(e.amount) ? { account: e.account, side: e.side, amount: e.amount } : null;
}

/** What was said, read back from storage as strictly as it was written: anything that is not what it should be is left out. */
function said(v: unknown): Said {
  if (typeof v !== "object" || v === null) return {};
  const s = v as Said;
  const texts = (["party", "memo", "name", "email", "phone", "taxNumber", "unit", "sku"] as const).filter((k) => isText(s[k], k === "memo" ? 500 : 200));
  const figures = (["amount", "price", "cost"] as const).filter((k) => isFigure(s[k]));
  return {
    ...Object.fromEntries([...texts, ...figures].map((k) => [k, s[k]])),
    ...(isDay(s.date) ? { date: s.date } : {}), ...(isDay(s.due) ? { due: s.due } : {}),
    ...(typeof s.currency === "string" && /^[A-Z]{3}$/.test(s.currency) ? { currency: s.currency } : {}),
    ...(s.service === true ? { service: true } : {}),
    ...(Array.isArray(s.lines) ? { lines: s.lines.slice(0, 50).map(line).filter((l): l is SaidLine => l !== null) } : {}),
    ...(Array.isArray(s.entries) ? { entries: s.entries.slice(0, 50).map(entry).filter((e): e is SaidEntry => e !== null) } : {}),
  };
}

/**
 * What was prepared for this form, if anything was, and it is gone from storage either way: a hand-over is read
 * once. Null when there is none, it is for another form or another company, it has waited too long, or it is not one
 * of ours.
 */
export function take(store: Store, form: FormId, now = Date.now(), scope: string | null = null): Fill | null {
  let raw: string | null;
  try {
    raw = store.getItem(HANDOFF_KEY);
    if (raw !== null) store.removeItem(HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const kept = JSON.parse(raw) as { at?: unknown; scope?: unknown; fill?: Partial<Fill> };
    const fill = kept.fill;
    if ((kept.scope ?? null) !== scope) return null;
    if (typeof kept.at !== "number" || now < kept.at || now - kept.at > HANDOFF_MS || !fill || fill.form !== form || !FORMS.some((f) => f.id === form)) return null;
    const what = said(fill.said);
    const choices = (v: unknown, n: number): (Choice | null)[] => Array.from({ length: n }, (_, i) => (Array.isArray(v) && isChoice(v[i]) ? { id: v[i].id, name: v[i].name } : null));
    return {
      form, said: what,
      ...(isChoice(fill.party) ? { party: { id: fill.party.id, name: fill.party.name } } : {}),
      items: choices(fill.items, what.lines?.length ?? 0),
      accounts: choices(fill.accounts, what.entries?.length ?? 0),
      ...(Array.isArray(fill.categories) ? { categories: choices(fill.categories, what.lines?.length ?? 0) } : {}),
    };
  } catch {
    return null;
  }
}

/** Whether a hand-over holds anything a form can use (a form opened with nothing said is just opened). */
export function worthGiving(fill: Fill): boolean {
  return Object.keys(fill.said).length > 0;
}

/**
 * A new customer's, supplier's or product's plain fields as said, by the name each has in its form: the form takes
 * them as typing would (components/FormDrafts.tsx `apply`). Only what was said; nothing for any other form.
 */
export function fieldsFor(form: FormId, said: Said): [name: string, value: string][] {
  const said_ = (pairs: [string, string | undefined][]) => pairs.filter((p): p is [string, string] => p[1] !== undefined && p[1] !== "");
  if (form === "customer" || form === "supplier") return said_([["name", said.name], ["email", said.email], ["phone", said.phone], ["tax_id", said.taxNumber]]);
  if (form === "product") {
    return said_([["name", said.name], ["sku", said.sku], ["type", said.service ? "service" : undefined], ["unit", said.unit], ["sale_price", said.price], ["purchase_price", said.cost]]);
  }
  return [];
}
