import { describe, expect, it } from "vitest";
import { IMPORT_KINDS } from "./imports";
import { MIGRATION_GUIDE } from "./migration";

describe("moving from another accounting system (096)", () => {
  it("names only steps the import page has, each once, chart first and journals last", () => {
    const kinds = MIGRATION_GUIDE.steps.map((s) => s.kind);
    for (const kind of kinds) expect(Object.keys(IMPORT_KINDS)).toContain(kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds[0]).toBe("accounts");
    expect(kinds.indexOf("opening-balances")).toBeLessThan(kinds.indexOf("open-invoices"));
    expect(kinds.at(-1)).toBe("journals");
  });
  it("says how to export each step as CSV or Excel", () => {
    for (const step of MIGRATION_GUIDE.steps) expect(step.how).toMatch(/CSV or Excel/);
  });
});
