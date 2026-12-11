import { describe, expect, it } from "vitest";
import { ageingDetailHref, analysisRow, analysisRowHref, binCardHref, budgetActualHref, cashFlowHref, customHref, dimensionHref, equityHref, oneWarehouse, projectAccountHref, unrealizedHref } from "./reportDrills";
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

const ID2 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

describe("the ageing summary's amounts", () => {
  const o = { asOf: "2026-11-30", interval: 30, periods: 4, dims: {} };
  it("a period opens the detail for that party and that period, at the same date", () => {
    expect(q(ageingDetailHref("/reports/ar-ageing", o, ID, "days_1_30", "/reports/ar-ageing?as_of=2026-11-30")))
      .toEqual({ view: "detail", group: "name", as_of: "2026-11-30", contact_id: ID, age: "days_1_30" });
  });
  it("the row's total opens the party's whole detail, with the report's own periods and filter", () => {
    const href = ageingDetailHref("/reports/ap-ageing", { ...o, interval: 15, periods: 6, dims: { location_id: ID2 } }, ID, "total", "/reports/ap-ageing");
    expect(href.startsWith("/reports/ap-ageing?")).toBe(true);
    expect(q(href)).toEqual({ view: "detail", group: "name", as_of: "2026-11-30", contact_id: ID, interval: "15", periods: "6", location_id: ID2 });
    expect(new URLSearchParams(href.split("?")[1]).get("back")).toBe("/reports/ap-ageing");
  });
});

describe("a stock value", () => {
  it("at a date opens the bin card up to that date", () => {
    expect(q(binCardHref(ID, ID2, { to: "2026-11-30" }, "/reports/inventory-valuation"))).toEqual({ item: ID, warehouse: ID2, to: "2026-11-30" });
  });
  it("at the start of a period opens the bin card for the period", () => {
    expect(q(binCardHref(ID, ID2, NOV, "/reports/stock-movement"))).toEqual({ item: ID, warehouse: ID2, ...NOV });
  });
  it("has no link without one warehouse", () => {
    expect(binCardHref(ID, undefined, NOV, "/reports/stock-movement")).toBeNull();
    expect(oneWarehouse(undefined, [{ id: ID }, { id: ID2 }])).toBeUndefined();
    expect(oneWarehouse(undefined, [{ id: ID2 }])).toBe(ID2);
    expect(oneWarehouse(ID, [{ id: ID }, { id: ID2 }])).toBe(ID);
  });
});

describe("a line of the unrealized gains", () => {
  const line = { document_id: null, payment_id: null, account_id: ID };
  it("a bank or wallet opens its ledger up to the date", () => {
    expect(q(unrealizedHref({ ...line, kind: "account" }, "2026-11-30", "/reports/exchange-gains/unrealized"))).toEqual({ account_id: ID, to: "2026-11-30" });
  });
  it("a document opens the document, a payment not applied the payment", () => {
    expect(unrealizedHref({ ...line, kind: "invoice", document_id: ID2 }, "2026-11-30", "/x")).toBe(`/invoices/${ID2}`);
    expect(unrealizedHref({ ...line, kind: "vendor_credit", document_id: ID2 }, "2026-11-30", "/x")).toBe(`/bills/${ID2}`);
    expect(unrealizedHref({ ...line, kind: "customer_credit", payment_id: ID2 }, "2026-11-30", "/x")).toBe(`/payments/${ID2}`);
    expect(unrealizedHref({ ...line, kind: "supplier_advance", payment_id: ID2 }, "2026-11-30", "/x")).toBe(`/payments-made/${ID2}`);
    expect(unrealizedHref({ ...line, kind: "journal" }, "2026-11-30", "/x")).toBeNull();
  });
});

describe("a row of the sales or purchases analysis", () => {
  const here = { range: "custom", ...NOV, class_id: ID2 };
  it("opens its documents on the same report, same period and filter", () => {
    const href = analysisRowHref("sales", "contact", here, ID)!;
    expect(href.startsWith("/reports/sales?")).toBe(true);
    expect(href.endsWith("#documents")).toBe(true);
    expect(q(href.split("#")[0])).toEqual({ ...NOV, class_id: ID2, group: "contact", row: ID });
  });
  it("the lines with no item are a row; there is no customer or month called none", () => {
    expect(q(analysisRowHref("purchases", "item", here, null)!.split("#")[0]).row).toBe("none");
    expect(analysisRowHref("sales", "contact", here, null)).toBeNull();
    expect(analysisRowHref("sales", "month", here, null)).toBeNull();
    expect(q(analysisRowHref("sales", "month", here, "2026-11")!.split("#")[0]).row).toBe("2026-11");
  });
  it("reads a row from the address only in its own shapes", () => {
    expect([analysisRow(ID), analysisRow("none"), analysisRow("2026-11")]).toEqual([ID, "none", "2026-11"]);
    expect([analysisRow("2026-13"), analysisRow("x' or 1=1"), analysisRow(["a"]), analysisRow(undefined)]).toEqual([undefined, undefined, undefined, undefined]);
  });
});
