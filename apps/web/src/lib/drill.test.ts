import { describe, expect, it } from "vitest";
import { backLabel, ledgerChips, ledgerFilters, ledgerHref, safeBack, withBack, withoutChip, NONE } from "./drill";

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

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("the filters an amount sets on the ledger", () => {
  it("carry a customer, a tag, a kind of entry, a project, and what a statement leaves out", () => {
    expect(ledgerHref({ code: "4000", from: "2026-07-01", to: "2026-11-30", dims: { project_id: ID }, contact: ID, tag: ID, source: "invoice", leaveOut: ["closing", "opening"], back: "/projects/abc" }))
      .toBe(`/reports/general-ledger?account_code=4000&range=custom&from=2026-07-01&to=2026-11-30&project_id=${ID}&contact_id=${ID}&tag_id=${ID}&source=invoice&leave_out=closing%2Copening&back=%2Fprojects%2Fabc`);
  });
  it("name several accounts, or a kind of account, and only the entries that moved cash", () => {
    expect(ledgerHref({ codes: ["1200", "4000"], from: "2026-11-01", to: "2026-11-30", movedCash: true }))
      .toBe("/reports/general-ledger?account_codes=1200%2C4000&range=custom&from=2026-11-01&to=2026-11-30&moved_cash=1");
    expect(ledgerHref({ accountType: "income", dims: { location_id: NONE }, to: "2026-11-30" }))
      .toBe("/reports/general-ledger?account_type=income&range=custom&to=2026-11-30&location_id=none");
  });
  it("are read back from the address, anything malformed left out", () => {
    expect(ledgerFilters({ account_code: "4000", subs: "1", contact_id: ID, tag_id: ID, source: "invoice", leave_out: "closing,opening,everything", moved_cash: "1", project_id: "none", location_id: "x" }))
      .toEqual({ account_code: "4000", subs: "1", contact_id: ID, tag_id: ID, source: "invoice", leave_out: "closing,opening", moved_cash: "1", project_id: "none" });
    expect(ledgerFilters({ account_codes: "1200,4000,1200,bad code", account_type: "income", contact_id: "anyone", tag_id: "none", source: "DROP TABLE", subs: "1" }))
      .toEqual({ account_codes: "1200,4000", account_type: "income" });
    // One way to name the accounts: an id before a code before a list.
    expect(ledgerFilters({ account_id: ID, account_code: "4000", account_codes: "1,2" })).toEqual({ account_id: ID });
    expect(ledgerFilters({ account_type: "cash", leave_out: "" })).toEqual({});
  });
  it("show as chips that say why the list is short, each one removable on its own", () => {
    const f = ledgerFilters({ account_code: "4000", contact_id: ID, tag_id: ID, source: "invoice", leave_out: "closing,opening", moved_cash: "1", class_id: "none" });
    const chips = ledgerChips(f, { contact: "Abyssinia Coffee", tag: "Head office", source: () => "Invoice" });
    expect(chips.map((c) => c.label)).toEqual(["Name: Abyssinia Coffee", "Tag: Head office", "Only: Invoice", "No class",
      "Without year-end closing entries", "Without the opening position", "Only entries that moved cash"]);
    expect(withoutChip(f, chips[0]).contact_id).toBeUndefined();
    expect(withoutChip(f, chips[4]).leave_out).toBe("opening");
    expect(withoutChip(withoutChip(f, chips[4]), chips[5]).leave_out).toBeUndefined();
    expect(ledgerChips(ledgerFilters({ account_codes: "1200,4000", account_type: "income", contact_id: "none" })).map((c) => c.label))
      .toEqual(["Accounts 1200, 4000", "Income accounts", "No customer or supplier"]);
  });
});

describe("the way back", () => {
  it("leads to a report, a statement, a project, the bank, tax or stock pages of this app", () => {
    for (const ok of ["/reports?range=this_month", "/reports/cash-flow?method=direct", `/projects/${ID}?range=all`, `/customers/${ID}/statement?range=custom&from=2026-11-01`,
      `/suppliers/${ID}/statement`, `/banking/${ID}?from=2026-11-01`, "/tax?kind=vat&from=2026-11-01", "/inventory/bin-card?item_id=1", "/reports/ar-ageing?view=detail"]) {
      expect(safeBack(ok)).toBe(ok);
    }
  });
  it("leads nowhere else", () => {
    for (const bad of ["https://evil.example", "//evil.example/reports", "/\\evil.example", "/settings", "/reports/../settings", "/reportsx", "/reports?x=\"><script>", "/reports?a=b c",
      "javascript:alert(1)", "/invoices/1", "/reports\\@evil.example", 5, null, undefined, ["/reports"]]) {
      expect(safeBack(bad)).toBeNull();
    }
  });
  it("is named after the page it leads to", () => {
    expect(backLabel("/reports?range=this_month")).toBe("Back to the profit and loss");
    expect(backLabel("/reports/balance-sheet?as_of=2026-11-30")).toBe("Back to the balance sheet");
    expect(backLabel(`/projects/${ID}`)).toBe("Back to the project");
    expect(backLabel("/reports/saved")).toBe("Back to the report");
    expect(withBack("/reports/invoice-list?range=custom", "/reports/sales?group=item")).toBe("/reports/invoice-list?range=custom&back=%2Freports%2Fsales%3Fgroup%3Ditem");
    expect(withBack("/inventory/bin-card", null)).toBe("/inventory/bin-card");
  });
});
