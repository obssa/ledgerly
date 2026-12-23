import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { understand } from "./parse";
import { dayOf, fieldsWrong, right, saidOf, type Case } from "./saidScore";

/*
 * The sealed set: 160 requests written apart from the reader, by someone who never saw its ways of asking, with the
 * action each must give (said.heldout.json). The reader is never tuned on it: only its score and how many of each kind
 * missed are looked at, and a miss is put right from new requests of our own, never from this file. Nothing of it is
 * printed here, a case's words least of all.
 *
 * The bar, set before it was first run: at least 80% fully right, and at most 5% offering an action that is wrong.
 */

const cases = JSON.parse(readFileSync(join(__dirname, "said.heldout.json"), "utf8")) as Case[];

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
