import { describe, expect, it } from "vitest";
import { ledgerHref, safeBack } from "./drill";

describe("drill-down links", () => {
  it("open the account's ledger for the column's period, with the report's filter and the way back", () => {
    expect(ledgerHref({ code: "4000", from: "2026-07-01", to: "2026-11-30", dims: { class_id: "c1" }, back: "/reports?range=this_month" }))
      .toBe("/reports/general-ledger?account_code=4000&range=custom&from=2026-07-01&to=2026-11-30&class_id=c1&back=%2Freports%3Frange%3Dthis_month");
  });
  it("leave an open end open (a balance at a date)", () => {
    expect(ledgerHref({ code: "1100", from: "1900-01-01", to: "2026-11-30" })).toBe("/reports/general-ledger?account_code=1100&range=custom&to=2026-11-30");
  });
  it("open a parent's total with its sub-accounts", () => {
    expect(ledgerHref({ code: "6900", to: "2026-11-30", subs: true })).toBe("/reports/general-ledger?account_code=6900&range=custom&subs=1&to=2026-11-30");
    expect(safeBack("/reports/trial-balance?as_of=2026-11-30&collapse=6900,6910")).toBe("/reports/trial-balance?as_of=2026-11-30&collapse=6900,6910");
  });
  it("come back only to a report of this app", () => {
    expect(safeBack("/reports/balance-sheet?as_of=2026-11-30")).toBe("/reports/balance-sheet?as_of=2026-11-30");
    expect(safeBack("https://evil.example")).toBeNull();
    expect(safeBack("//evil.example/reports")).toBeNull();
    expect(safeBack("/settings")).toBeNull();
  });
});
