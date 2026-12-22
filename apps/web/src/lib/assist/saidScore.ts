import { resolveRange, type RangePreset } from "@/lib/periods";
import { formOf, listOf, type ListId, type Understood } from "./intents";
import { plain } from "./text";
import type { Day, Period } from "./when";

/**
 * How a request of the sealed set (said.heldout.json) is scored: whether what was read is the action it asks for. Kept
 * apart from the test so the replay of the AI in the browser (e2e/on-device-gate.mjs) scores it the same way. Nothing
 * of the set is here: only the rule.
 */

export interface Case { say: string; calendar: "gregorian" | "ethiopian"; expect: { kind: string } & Record<string, unknown> }

export const dayOf = (c: Case): Day => ({ today: "2026-12-22", calendar: c.calendar, dateFormat: "DD/MM/YYYY" });

const text = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" && plain(a) === plain(b);
const figure = (a: unknown, b: unknown) => (a === undefined && b === undefined) || (a !== undefined && b !== undefined && Number(a) === Number(b));

/** Two periods are the same when they cover the same days; a fiscal one, which depends on the company's year, by its name. */
function samePeriod(a: Period | null | undefined, b: Period | null | undefined, day: Day): boolean {
  if (!a || !b) return !a && !b;
  if ("preset" in a && "preset" in b && a.preset === b.preset) return true;
  const days = (p: Period) => ("preset" in p ? (p.preset.includes("fiscal") ? null : resolveRange(p.preset as RangePreset, { today: day.today, calendar: day.calendar, fiscalStartMonth: 1 })) : p);
  const x = days(a), y = days(b);
  return x !== null && y !== null && (x.from ?? null) === (y.from ?? null) && (x.to ?? null) === (y.to ?? null);
}

type Said = Extract<Understood, { kind: "create" }>["said"];
const SAID_TEXTS = ["party", "memo", "name", "email", "phone", "taxNumber", "unit", "sku"] as const;
const SAID_FIGURES = ["amount", "price", "cost"] as const;

function sameSaid(want: Record<string, unknown>, got: Said): boolean {
  const keys = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined).map(([k]) => k).sort();
  if (keys(want).join() !== keys(got).join()) return false;
  const g = got as Record<string, unknown>;
  for (const k of SAID_TEXTS) if (k in want && !text(want[k], g[k])) return false;
  for (const k of SAID_FIGURES) if (!figure(want[k], g[k])) return false;
  for (const k of ["date", "due", "currency", "service"] as const) if (want[k] !== g[k]) return false;
  if ("lines" in want) {
    const w = want.lines as Record<string, unknown>[], l = got.lines ?? [];
    if (w.length !== l.length) return false;
    for (const [i, line] of w.entries()) {
      const have = l[i] as Record<string, unknown>;
      if (keys(line).join() !== keys(have).join()) return false;
      if ("item" in line && !text(line.item, have.item)) return false;
      if ("unit" in line && !text(line.unit, have.unit)) return false;
      if (!figure(line.quantity, have.quantity) || !figure(line.price, have.price)) return false;
    }
  }
  if ("entries" in want) {
    const w = want.entries as Record<string, unknown>[], e = got.entries ?? [];
    if (w.length !== e.length) return false;
    for (const [i, entry] of w.entries()) if (!text(entry.account, e[i].account) || entry.side !== e[i].side || !figure(entry.amount, e[i].amount)) return false;
  }
  return true;
}

/** For the score only: the names of the fields read wrong, so a miss can be fixed from new phrasings of one's own. */
export function fieldsWrong(want: Record<string, unknown>, got: Said): string[] {
  const g = got as Record<string, unknown>;
  const all = [...new Set([...Object.keys(want), ...Object.keys(g).filter((k) => g[k] !== undefined)])].sort();
  return all.filter((k) => {
    if (!(k in want)) return true;
    if (g[k] === undefined) return true;
    const one = { [k]: want[k] } as Record<string, unknown>;
    return !sameSaid(one, { [k]: g[k] } as Said);
  }).map((k) => (!(k in want) ? `${k} extra` : g[k] === undefined ? `${k} missing` : k));
}

/** What a case says was said: all of it but what kind of action, and which form. */
export const saidOf = (want: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(want).filter(([k]) => !["kind", "form", "or"].includes(k)));

/** Whether what was read is the action the case asks for. */
export function right(c: Case, got: Understood): boolean {
  const want = c.expect;
  const day = dayOf(c);
  // A list asked for with nothing to look for and no period is that list's page, whichever way it is read.
  if (want.kind === "find" && want.text === "" && (want.period ?? null) === null && got.kind === "page") return got.href === listOf(want.list as ListId).href;
  if (want.kind !== got.kind) return false;
  switch (got.kind) {
    case "guide": case "page": case "tour": return true;
    case "create": {
      if (want.form !== got.form || (want.or ?? null) !== (got.or ?? null)) return false;
      if (formOf(got.form).fill === "open") return true;
      const said = saidOf(want);
      return sameSaid(said, got.said);
    }
    case "report": return want.href === got.href && (!("period" in want) || samePeriod(want.period as Period | null, got.period, day));
    case "find": return want.list === got.list && text(want.text || " ", got.text || " ") && (!("period" in want) || samePeriod(want.period as Period | null, got.period, day));
    case "document": return String(want.number).toLowerCase() === got.number.toLowerCase() && (want.list ?? null) === got.list;
  }
}

