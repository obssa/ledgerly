import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveRange, type RangePreset } from "@/lib/periods";
import { formOf, listOf, type ListId, type Understood } from "./intents";
import { understand } from "./parse";
import { plain } from "./text";
import type { Day, Period } from "./when";

/*
 * The sealed set: 160 requests written apart from the reader, by someone who never saw its ways of asking, with the
 * action each must give (said.heldout.json). The reader is never tuned on it: only its score and how many of each kind
 * missed are looked at, and a miss is put right from new requests of our own, never from this file. Nothing of it is
 * printed here, a case's words least of all.
 *
 * The bar, set before it was first run: at least 80% fully right, and at most 5% offering an action that is wrong.
 */

interface Case { say: string; calendar: "gregorian" | "ethiopian"; expect: { kind: string } & Record<string, unknown> }

const cases = JSON.parse(readFileSync(join(__dirname, "said.heldout.json"), "utf8")) as Case[];
const dayOf = (c: Case): Day => ({ today: "2026-12-22", calendar: c.calendar, dateFormat: "DD/MM/YYYY" });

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
function fieldsWrong(want: Record<string, unknown>, got: Said): string[] {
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
const saidOf = (want: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(want).filter(([k]) => !["kind", "form", "or"].includes(k)));

/** Whether what was read is the action the case asks for. */
function right(c: Case, got: Understood): boolean {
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

describe("the sealed set of things people say", () => {
  it("is read right at least 80% of the time, and offers a wrong action at most 5% of the time", () => {
    expect(cases.length).toBe(160);
    const missed: Record<string, number> = {};
    // Counts only: what kind was wanted, what kind was offered, and for a form whether it was the right form.
    const wrongly: Record<string, number> = {};
    const fields: Record<string, number> = {};
    let ok = 0, wrong = 0;
    for (const c of cases) {
      const got = understand(c.say, dayOf(c));
      if (right(c, got)) { ok++; continue; }
      missed[c.expect.kind] = (missed[c.expect.kind] ?? 0) + 1;
      if (got.kind !== "guide") {
        wrong++;
        const sameForm = c.expect.kind === "create" && got.kind === "create" ? (c.expect.form === got.form ? " same form" : " other form") : "";
        const key = `${c.expect.kind} as ${got.kind}${sameForm}`;
        wrongly[key] = (wrongly[key] ?? 0) + 1;
        if (sameForm === " same form" && got.kind === "create") {
          const said = saidOf(c.expect);
          for (const f of fieldsWrong(said, got.said)) fields[f] = (fields[f] ?? 0) + 1;
        }
      }
    }
    const score = { right: ok, of: cases.length, share: Math.round((ok / cases.length) * 1000) / 10, wronglyOffered: wrong, missedByKind: missed, wronglyByKind: wrongly, fieldsWrong: fields };
    // The score alone, never a case: for the person tuning the reader to read without opening the file.
    if (process.env.HELDOUT_SCORE) writeFileSync(process.env.HELDOUT_SCORE, JSON.stringify(score));
    expect(ok / cases.length).toBeGreaterThanOrEqual(0.8);
    expect(wrong / cases.length).toBeLessThanOrEqual(0.05);
  });
});
