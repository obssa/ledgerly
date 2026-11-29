import { describe, expect, it } from "vitest";
import { apiDates, pickAsOf, pickRange } from "./periodParams";
import type { PeriodContext } from "./periods";

const ctx: PeriodContext = { today: "2026-11-26", calendar: "gregorian", fiscalStartMonth: 7 };

describe("which period a page shows", () => {
  it("nothing chosen: the page's default preset", () => {
    expect(pickRange({}, ctx, "this_fiscal_year_to_date")).toEqual({ preset: "this_fiscal_year_to_date", from: "2026-07-01", to: "2026-11-26" });
    expect(pickRange({}, ctx, "all")).toEqual({ preset: "all", from: null, to: null });
  });

  it("a preset picked from the list wins over the dates still in the form", () => {
    expect(pickRange({ range: "last_month", shown: "this_fiscal_year_to_date", from: "2026-07-01", to: "2026-11-26" }, ctx, "all"))
      .toEqual({ preset: "last_month", from: "2026-10-01", to: "2026-10-31" });
  });

  it("the same preset with other dates typed: Custom with those dates", () => {
    expect(pickRange({ range: "last_month", shown: "last_month", from: "2026-10-05", to: "2026-10-31" }, ctx, "all"))
      .toEqual({ preset: "custom", from: "2026-10-05", to: "2026-10-31" });
    expect(pickRange({ range: "last_month", shown: "last_month", from: "2026-10-01", to: "2026-10-31" }, ctx, "all"))
      .toEqual({ preset: "last_month", from: "2026-10-01", to: "2026-10-31" });
  });

  it("dates without a preset (a link, a drill-down) are named after the preset they match", () => {
    expect(pickRange({ from: "2026-10-01", to: "2026-10-31" }, ctx, "all")).toEqual({ preset: "last_month", from: "2026-10-01", to: "2026-10-31" });
    expect(pickRange({ from: "2026-10-03", to: "2026-10-09" }, ctx, "all")).toEqual({ preset: "custom", from: "2026-10-03", to: "2026-10-09" });
  });

  it("a preset the page does not allow, or nonsense, is ignored", () => {
    expect(pickRange({ range: "all" }, ctx, "last_month", ["last_month", "this_month", "custom"])).toEqual({ preset: "last_month", from: "2026-10-01", to: "2026-10-31" });
    expect(pickRange({ range: "drop table", from: "x" }, ctx, "today")).toEqual({ preset: "today", from: "2026-11-26", to: "2026-11-26" });
  });

  it("open ends become the widest dates for an API that wants both", () => {
    expect(apiDates({ from: null, to: null })).toEqual({ from: "1900-01-01", to: "2999-12-31" });
    expect(apiDates({ from: "2026-10-27", to: null })).toEqual({ from: "2026-10-27", to: "2999-12-31" });
  });
});

describe("which date an as-of report shows", () => {
  it("defaults to today, follows presets, and keeps a typed date", () => {
    expect(pickAsOf({}, ctx)).toEqual({ preset: "today", asOf: "2026-11-26" });
    expect(pickAsOf({ range: "end_of_last_month", shown: "today", as_of: "2026-11-26" }, ctx)).toEqual({ preset: "end_of_last_month", asOf: "2026-10-31" });
    // The same preset still selected but another date typed: that date.
    expect(pickAsOf({ range: "today", shown: "today", as_of: "2026-09-15" }, ctx)).toEqual({ preset: "custom", asOf: "2026-09-15" });
    expect(pickAsOf({ as_of: "2026-09-30" }, ctx)).toEqual({ preset: "end_of_last_quarter", asOf: "2026-09-30" });
  });

  it("reads dates typed in the filter the company's way, and stored dates from links", () => {
    expect(pickRange({ range: "last_month", shown: "last_month", from: "05/10/2026", to: "31/10/2026" }, ctx, "all"))
      .toEqual({ preset: "custom", from: "2026-10-05", to: "2026-10-31" });
    const usa: PeriodContext = { ...ctx, dateFormat: "MM/DD/YYYY" };
    expect(pickRange({ from: "10/01/2026", to: "10/31/2026" }, usa, "all")).toEqual({ preset: "last_month", from: "2026-10-01", to: "2026-10-31" });
    expect(pickRange({ from: "31/10/2026" }, usa, "all")).toEqual({ preset: "all", from: null, to: null });   // not a date in MM/DD
    const ethiopian: PeriodContext = { ...ctx, calendar: "ethiopian" };
    expect(pickAsOf({ range: "custom", as_of: "10/03/2019" }, ethiopian)).toEqual({ preset: "custom", asOf: "2026-11-19" });
    expect(pickAsOf({ as_of: "2026-09-30" }, ethiopian).asOf).toBe("2026-09-30");
  });
});

describe("a period typed the wrong way round", () => {
  it("is read the right way round, never sent to the API backwards", () => {
    expect(pickRange({ range: "custom", from: "2026-11-30", to: "2026-11-01" }, ctx, "this_month")).toEqual({ preset: "custom", from: "2026-11-01", to: "2026-11-30" });
  });
  it("a date of a new As-of preset in a link is named after it", () => {
    expect(pickAsOf({ as_of: "2026-11-30" }, ctx).preset).toBe("end_of_this_month");
  });
});
