import { describe, expect, it } from "vitest";
import { budgetActualHref, cashFlowHref, customHref, dimensionHref, equityHref, projectAccountHref } from "./reportDrills";
import { columnDrill } from "./pnlColumns";

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const NOV = { from: "2026-11-01", to: "2026-11-30" };
/** The filters a link carries, without the way back. */
const q = (href: string | null) => { const u = new URLSearchParams((href ?? "").split("?")[1]); u.delete("back"); u.delete("range"); return Object.fromEntries(u); };

describe("the cash flow statement's amounts", () => {
  it("indirect: a line is its account's change in the period, as the statement counts it", () => {
    expect(q(cashFlowHref({ key: "1200|Accounts receivable", code: "1200" }, { direct: false, range: NOV, dims: { class_id: ID }, back: "/reports/cash-flow" })))
      .toEqual({ account_code: "1200", ...NOV, class_id: ID, leave_out: "closing,revaluation,opening" });
  });
  it("indirect: a figure that is worked out stays plain", () => {
    expect(cashFlowHref({ key: "r:net_profit" }, { direct: false, range: NOV, dims: {}, back: "/reports/cash-flow" })).toBeNull();
  });
  it("direct: a line is its accounts, only the entries that moved cash", () => {
    expect(q(cashFlowHref({ key: "customers" }, { direct: true, range: NOV, dims: {}, back: "/reports/cash-flow?method=direct", accounts: ["1200", "4000", "1200"] })))
      .toEqual({ account_codes: "1200,4000", ...NOV, moved_cash: "1", leave_out: "opening" });
    expect(cashFlowHref({ key: "employees" }, { direct: true, range: NOV, dims: {}, back: "/reports/cash-flow", accounts: [] })).toBeNull();
    expect(cashFlowHref({ key: "suppliers" }, { direct: true, range: NOV, dims: {}, back: "/reports/cash-flow", accounts: Array.from({ length: 201 }, (_, i) => `6${i}`) })).toBeNull();
  });
});

describe("the other statements' amounts", () => {
  it("changes in equity: the movement of the period, and the balance at its end", () => {
    expect(q(equityHref("movement", "3000", NOV, "/reports/changes-in-equity"))).toEqual({ account_code: "3000", ...NOV, leave_out: "closing,opening" });
    expect(q(equityHref("closing", "3000", NOV, "/reports/changes-in-equity"))).toEqual({ account_code: "3000", to: NOV.to, leave_out: "closing" });
  });
  it("profit by location, class or project: the kind of account, the lines with that tag or with none", () => {
    expect(q(dimensionHref("project", ID, "income", NOV, "/reports/profit-by-dimension"))).toEqual({ account_type: "income", ...NOV, project_id: ID, leave_out: "closing" });
    expect(q(dimensionHref("location", null, "expenses", NOV, "/reports/profit-by-dimension"))).toEqual({ account_type: "other_expenses", ...NOV, location_id: "none", leave_out: "closing" });
    expect(q(dimensionHref("class", ID, "profit", NOV, "/reports/profit-by-dimension"))).toEqual({ account_type: "income_and_expenses", ...NOV, class_id: ID, leave_out: "closing" });
    expect(dimensionHref("colour", ID, "profit", NOV, "/reports/profit-by-dimension")).toBeNull();
  });
  it("the custom report: the row, with the report's own filters", () => {
    const back = "/reports/custom";
    expect(q(customHref({ rows: "account", account_type: "expense", class_id: ID }, { key: ID, code: "6100" }, NOV, back))).toEqual({ account_code: "6100", ...NOV, class_id: ID, leave_out: "closing" });
    expect(customHref({ rows: "account" }, { key: ID, code: null }, NOV, back)).toBeNull();
    expect(q(customHref({ rows: "account_type" }, { key: "income" }, NOV, back))).toEqual({ account_type: "income", ...NOV, leave_out: "closing" });
    expect(q(customHref({ rows: "contact", account_type: "income" }, { key: null }, NOV, back))).toEqual({ account_type: "income", ...NOV, contact_id: "none", leave_out: "closing" });
    expect(q(customHref({ rows: "project", location_id: ID }, { key: ID }, NOV, back))).toEqual({ ...NOV, location_id: ID, project_id: ID, leave_out: "closing" });
    expect(customHref({ rows: "colour" }, { key: ID }, NOV, back)).toBeNull();
  });
  it("budget vs actuals: the account from the first day of the first period to the last day of the last", () => {
    const periods = [{ start: "2026-07-01", end: "2026-07-31" }, { start: "2026-08-01", end: "2026-08-31" }, { start: "2026-09-01", end: "2026-09-30" }];
    expect(q(budgetActualHref("6100", periods, 2, 2, null, "/reports/budget-vs-actuals"))).toEqual({ account_code: "6100", from: "2026-08-01", to: "2026-08-31", leave_out: "closing" });
    expect(q(budgetActualHref("6100", periods, 1, 3, { kind: "class", id: ID }, "/reports/budget-vs-actuals"))).toEqual({ account_code: "6100", from: "2026-07-01", to: "2026-09-30", class_id: ID, leave_out: "closing" });
    expect(budgetActualHref("6100", periods, 1, 12, null, "/reports/budget-vs-actuals")).toBeNull();
  });
  it("a project's page: the account's lines of the project, for the page's own period", () => {
    expect(q(projectAccountHref("4000", ID, NOV, `/projects/${ID}`))).toEqual({ account_code: "4000", ...NOV, project_id: ID, leave_out: "closing" });
    expect(q(projectAccountHref("4000", ID, {}, `/projects/${ID}`))).toEqual({ account_code: "4000", project_id: ID, leave_out: "closing" });
  });
  it("the profit and loss in columns: a column's own days, name or tag", () => {
    const o = { keys: ["1", "2", "3"], starts: ["2026-10-01", "2026-11-01", "2026-12-01"], from: "2026-10-01", to: "2026-12-20", dims: { class_id: ID } };
    expect(columnDrill({ ...o, by: "period" }, 0)).toEqual({ from: "2026-10-01", to: "2026-10-31", dims: { class_id: ID } });
    expect(columnDrill({ ...o, by: "period" }, 2)).toEqual({ from: "2026-12-01", to: "2026-12-20", dims: { class_id: ID } });
    expect(columnDrill({ ...o, by: "period" }, "total")).toEqual({ from: "2026-10-01", to: "2026-12-20", dims: { class_id: ID } });
    expect(columnDrill({ ...o, by: "contact", keys: [ID, ""], starts: [] }, 1)).toMatchObject({ contact: "none", from: "2026-10-01", to: "2026-12-20" });
    expect(columnDrill({ ...o, by: "project", keys: [ID, ""], starts: [] }, 0).dims).toEqual({ class_id: ID, project_id: ID });
    expect(columnDrill({ ...o, by: "class", keys: [ID, ""], starts: [] }, 1).dims).toEqual({ class_id: "none" });
  });
});
