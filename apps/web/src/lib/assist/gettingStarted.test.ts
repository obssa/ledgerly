import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tourById } from "@/content/assist/tours";
import { pathOfStart } from "./tours";
import { CHART_MONEY_ACCOUNTS, madeOwn, openingFact, SKIPPABLE, skippedAfter, startProgress, startSteps, type StartFacts } from "./gettingStarted";

const nothing: StartFacts = { banks: false, opening: false, tax: false, team: false, invoice: false };
const keys = (facts: StartFacts, skipped: string[] = []) => startSteps(facts, skipped).map((s) => `${s.key}:${s.state}`);

describe("Getting started", () => {
  it("lists the five first steps in the order they are best done, all to do in a company with nothing yet", () => {
    expect(keys(nothing)).toEqual(["banks:todo", "opening:todo", "tax:todo", "team:todo", "invoice:todo"]);
    expect(startProgress(startSteps(nothing, []))).toMatchObject({ settled: 0, of: 5, next: { key: "banks" } });
  });

  it("ticks a step when the books say it is done, and names the next one to do", () => {
    const steps = startSteps({ ...nothing, banks: true, tax: true }, []);
    expect(steps.map((s) => s.state)).toEqual(["done", "todo", "done", "todo", "todo"]);
    expect(startProgress(steps)).toMatchObject({ settled: 2, of: 5, next: { key: "opening" } });
    // A step that is done says what was found, not what to do.
    expect(steps[0].note).toBe("You have a bank, wallet or cash account of your own.");
    expect(steps[1].note).toContain("on the day its books start here");
  });

  it("leaves out the steps a person's role cannot do", () => {
    // Someone in sales: invoices only. An accountant without the team or the bank accounts.
    expect(keys({ banks: null, opening: null, tax: null, team: null, invoice: false })).toEqual(["invoice:todo"]);
    expect(keys({ banks: null, opening: true, tax: true, team: null, invoice: false })).toEqual(["opening:done", "tax:done", "invoice:todo"]);
    // Someone who can do none of it is shown no list at all.
    expect(startSteps({ banks: null, opening: null, tax: null, team: null, invoice: null }, [])).toEqual([]);
  });

  it("counts a step marked as not needed as settled, for the three steps that can be", () => {
    expect(SKIPPABLE).toEqual(["banks", "opening", "team"]);
    const steps = startSteps({ ...nothing, banks: true }, ["opening", "team"]);
    expect(steps.map((s) => s.state)).toEqual(["done", "skipped", "todo", "skipped", "todo"]);
    expect(steps.filter((s) => s.skippable).map((s) => s.key)).toEqual(["banks", "opening", "team"]);
    expect(startProgress(steps)).toMatchObject({ settled: 3, of: 5, next: { key: "tax" } });
    expect(steps[1].note).toMatch(/^Marked as not needed/);
    // A business content with the accounts its chart came with says so, and the list moves on.
    const content = startSteps(nothing, ["banks"]);
    expect(content[0]).toMatchObject({ state: "skipped", note: "Marked as not needed: the accounts the chart came with are enough." });
    expect(startProgress(content)).toMatchObject({ settled: 1, next: { key: "opening" } });
    // Only those three: a mark on any other step is not believed.
    expect(keys(nothing, ["tax", "invoice", "else"])).toEqual(["banks:todo", "opening:todo", "tax:todo", "team:todo", "invoice:todo"]);
    // Done in the books counts before the mark: a team invited after all is simply done.
    expect(keys({ ...nothing, team: true }, ["team"])[3]).toBe("team:done");
  });

  it("has nothing next when every step is settled", () => {
    const all: StartFacts = { banks: true, opening: true, tax: true, team: true, invoice: true };
    expect(startProgress(startSteps(all, []))).toEqual({ settled: 5, of: 5, next: null });
    expect(startProgress(startSteps({ ...all, opening: false, team: false }, ["team", "opening"]))).toMatchObject({ settled: 5, next: null });
    expect(startProgress(startSteps({ ...all, opening: false }, []))).toMatchObject({ settled: 4, next: { key: "opening" } });
  });

  it("counts the opening balances as done only once they are locked, and asks to finish them once they are in (168)", () => {
    expect(openingFact({ entered: false, locked: false, canLock: true })).toBe(false);
    expect(openingFact({ entered: true, locked: true, canLock: false })).toBe(true);
    // Nothing was brought in, and locked so: done all the same.
    expect(openingFact({ entered: false, locked: true, canLock: false })).toBe(true);
    expect(openingFact({ entered: true, locked: false, canLock: true })).toMatchObject({ href: "/opening-balances?do=lock-opening", action: "Finish" });
    expect(openingFact({ entered: true, locked: false, canLock: false })).toMatchObject({ href: "/opening-balances#finish", action: "Check" });
    const begun = openingFact({ entered: true, locked: false, canLock: true });
    const steps = startSteps({ ...nothing, banks: true, opening: begun }, []);
    expect(steps[1]).toMatchObject({ key: "opening", state: "todo", action: "Finish", note: "Your opening balances are in. Check them and lock them to finish." });
    expect(startProgress(steps)).toMatchObject({ settled: 1, next: { key: "opening" } });
    // Begun counts before "not needed": what is in the books is still to finish.
    expect(startSteps({ ...nothing, opening: begun }, ["opening"])[1]).toMatchObject({ state: "todo", action: "Finish" });
    expect(startSteps({ ...nothing, opening: true }, [])[1]).toMatchObject({ state: "done", note: "Your opening balances are in and locked." });
  });

  it("keeps the marks in the steps' own order, whatever is marked or taken back", () => {
    expect(skippedAfter([], "team", true)).toEqual(["team"]);
    expect(skippedAfter(["team"], "opening", true)).toEqual(["opening", "team"]);
    expect(skippedAfter(["opening", "team"], "opening", false)).toEqual(["team"]);
    expect(skippedAfter(["team"], "team", true)).toEqual(["team"]);
    expect(skippedAfter(["team", "else"], "tax", true)).toEqual(["team"]);
    expect(skippedAfter(["team"], "banks", true)).toEqual(["banks", "team"]);
  });

  it("takes a money account as the company's own only once somebody has added, renamed or filled it in", () => {
    // As the chart made them: placeholders, whatever is in them.
    for (const [code, name] of Object.entries(CHART_MONEY_ACCOUNTS)) expect(madeOwn({ code, name, bank_details: {}, float_amount: null }), name).toBe(false);
    expect(madeOwn({ code: "1100", name: "Bank account", bank_details: { bank_name: "  " } })).toBe(false);
    expect(madeOwn({ code: "1100", name: "Bank account" })).toBe(false);
    // Renamed, added under a new code, given its bank's details, or a petty cash box given its float.
    expect(madeOwn({ code: "1100", name: "CBE current account", bank_details: {} })).toBe(true);
    expect(madeOwn({ code: "1101", name: "Bank account", bank_details: {} })).toBe(true);
    expect(madeOwn({ code: "1100", name: "Bank account", bank_details: { account_number: "1000123456789" } })).toBe(true);
    expect(madeOwn({ code: "1150", name: "Mobile money", bank_details: { provider: "telebirr" } })).toBe(true);
    expect(madeOwn({ code: "1010", name: "Petty cash", bank_details: {}, float_amount: "2000.00" })).toBe(true);
  });

  it("knows the money accounts a chart starts with exactly as the API's chart has them", () => {
    const chart = JSON.parse(readFileSync(join(process.cwd(), "../api/database/country-packs/_chart_ifrs_sme.json"), "utf8")) as
      { accounts: { code: string; name: string; subtype?: string; system_key?: string }[] };
    const money = chart.accounts.filter((a) => ["bank", "cash", "mobile_money"].includes(a.subtype ?? "") && a.system_key !== "undeposited_funds");
    expect(Object.fromEntries(money.map((a) => [a.code, a.name]))).toEqual({ ...CHART_MONEY_ACCOUNTS });
  });

  it("points each step at a page of the app and at a guided tour that starts on that page", () => {
    for (const step of startSteps(nothing, [])) {
      const tour = tourById(step.tour);
      expect(tour, `${step.key}: no tour called ${step.tour}`).not.toBeNull();
      expect(pathOfStart(tour!.start), `${step.key}: the tour starts elsewhere`).toBe(step.href.split("?")[0]);
    }
  });

  it("can mark as not needed exactly the steps the API lets a company mark", () => {
    const php = readFileSync(join(process.cwd(), "../api/app/Domain/Assist/AssistantSetting.php"), "utf8");
    const kept = /const SKIPPABLE = \[([^\]]*)\]/.exec(php)?.[1].split(",").map((s) => s.trim().replace(/'/g, "")).filter(Boolean);
    expect(kept).toEqual([...SKIPPABLE]);
  });
});
