import { describe, expect, it } from "vitest";
import { contactFilter, emptyPage, filterText, listQuery, listSearch, paged } from "./lists";

describe("a list's period and pages", () => {
  it("sends the period's ends, none for an open end, and a cursor only when it is one", () => {
    expect(listQuery({}, { preset: "all", from: null, to: null })).toEqual({ from: undefined, to: undefined });
    expect(listQuery({ cursor: "eyJpZCI6MX0" }, { preset: "this_month", from: "2026-11-01", to: "2026-11-30" }))
      .toEqual({ from: "2026-11-01", to: "2026-11-30", cursor: "eyJpZCI6MX0" });
    expect(listQuery({ cursor: "a b<script>" }, { preset: "since_30_days_ago", from: "2026-10-27", to: null })).toEqual({ from: "2026-10-27", to: undefined });
  });

  it("sends what the search box asks, trimmed and at most 60 characters, and nothing when it is empty", () => {
    const all = { preset: "all", from: null, to: null } as const;
    expect(listQuery({ search: "  INV-0012 " }, all)).toEqual({ from: undefined, to: undefined, search: "INV-0012" });
    expect(listQuery({ search: "R-100", cursor: "eyJpZCI6MX0" }, { preset: "this_month", from: "2026-11-01", to: "2026-11-30" }))
      .toEqual({ from: "2026-11-01", to: "2026-11-30", cursor: "eyJpZCI6MX0", search: "R-100" });
    for (const empty of [{}, { search: "" }, { search: "   " }, { search: ["INV", "BILL"] }]) expect(listQuery(empty, all)).toEqual({ from: undefined, to: undefined });
    // Too long: the first 60 characters, so the API never refuses the list; and only text, % and _ included (the API escapes them).
    expect(listSearch({ search: "x".repeat(80) })).toBe("x".repeat(60));
    expect(listSearch({ search: `${"x".repeat(59)} y` })).toBe("x".repeat(59));
    expect(listSearch({ search: "5% off_" })).toBe("5% off_");
    expect(listSearch({ search: ["5%"] })).toBe("");
  });

  it("keeps the rows as a list, with where the pages around it start", () => {
    const page = paged({ data: [1, 2, 3], next_cursor: "n", prev_cursor: null });
    expect([...page]).toEqual([1, 2, 3]);
    expect(page.map((x) => x * 2)).toEqual([2, 4, 6]);
    expect([page.next, page.prev]).toEqual(["n", null]);
    expect([emptyPage().length, emptyPage().next]).toEqual([0, null]);
  });

  it("narrows a list to one customer or supplier, one currency and open only, as the address asks and nothing else", () => {
    const id = "0198a7c2-5d1e-7b3a-9f10-2c4e6a8b0d12";
    const f = contactFilter({ customer: id, currency: "USD", open: "1" }, "customer");
    expect(f).toEqual({ api: { contact_id: id, currency: "USD", open: "1" }, keep: { customer: id, currency: "USD", open: "1" }, active: true });
    expect(filterText(f, "invoices", "Hamburg Kaffee Import GmbH")).toBe("Open invoices of Hamburg Kaffee Import GmbH in USD");
    // Not an id, not a currency code, another list's key: not sent.
    expect(contactFilter({ supplier: "1 OR 1=1", currency: "usd", open: "yes" }, "supplier")).toEqual({ api: {}, keep: { supplier: undefined, currency: undefined, open: undefined }, active: false });
    // Three capitals that are no currency (the API would refuse them, and the list would not open): not sent either.
    for (const currency of ["ZZZ", "XXX", "ABC"]) expect(contactFilter({ currency }, "customer").api).toEqual({});
    expect(contactFilter({ customer: id }, "supplier").active).toBe(false);
    // A list with no open filter (quotes, orders) leaves ?open= out.
    const orders = contactFilter({ supplier: id, currency: "EUR", open: "1" }, "supplier", { open: false });
    expect(orders.api).toEqual({ contact_id: id, currency: "EUR" });
    expect(filterText(orders, "purchase orders", "Ethio Telecom")).toBe("Purchase orders of Ethio Telecom in EUR");
    expect(filterText(contactFilter({ currency: "USD" }, "customer"), "quotes", "this customer")).toBe("Quotes in USD");
  });
});
