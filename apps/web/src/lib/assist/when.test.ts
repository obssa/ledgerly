import { describe, expect, it } from "vitest";
import { fromGregorian, toGregorian } from "@/lib/ethiopian";
import { resolveAsOf, resolveRange, type PeriodContext } from "@/lib/periods";
import { pickAsOf, pickRange } from "@/lib/periodParams";
import { dateAt, figure, monthNamed, periodAt, periodQuery, periodWords, unreadPeriodAt, type Day, type Period } from "./when";

// Tuesday 22 December 2026 is Tahsas 13, 2019.
const greg: Day = { today: "2026-12-22", calendar: "gregorian", dateFormat: "DD/MM/YYYY" };
const usa: Day = { ...greg, dateFormat: "MM/DD/YYYY" };
const eth: Day = { ...greg, calendar: "ethiopian" };
const words = (text: string) => text.toLowerCase().split(/\s+/);
const date = (text: string, day: Day = greg) => dateAt(words(text), 0, day);
const period = (text: string, day: Day = greg, led = false) => periodAt(words(text), 0, day, { led });

describe("figures", () => {
  it("reads figures as typed and nothing else", () => {
    expect(figure("1,200")).toBe("1200");
    expect(figure("1200.50")).toBe("1200.5");
    expect(figure("12,500,000.25")).toBe("12500000.25");
    expect(figure("5k")).toBe("5000");
    expect(figure("1.5k")).toBe("1500");
    expect(figure("0.5")).toBe("0.5");
    expect(figure("007")).toBe("7");
    for (const not of ["", "abc", "1,20", "12,3456", "1.2.3", "-5", "5kg", "3m", "inv-12", "27/11/2026", undefined]) expect(figure(not)).toBeNull();
  });
});

describe("a date as said", () => {
  it("reads the days around today", () => {
    expect(date("today")).toEqual({ length: 1, value: "2026-12-22" });
    expect(date("yesterday")?.value).toBe("2026-12-21");
    expect(date("tomorrow")?.value).toBe("2026-12-23");
    expect(date("3 days ago")).toEqual({ length: 3, value: "2026-12-19" });
    expect(date("a week ago")?.value).toBe("2026-12-15");
    expect(date("last friday")).toEqual({ length: 2, value: "2026-12-18" });
    expect(date("last tuesday")?.value).toBe("2026-12-15");   // today is a Tuesday: the one before
  });

  it("reads figures in the company's own order, never the other", () => {
    expect(date("03/12/2026")?.value).toBe("2026-12-03");
    expect(date("03/12/2026", usa)?.value).toBe("2026-03-12");
    expect(date("2026-12-03", usa)?.value).toBe("2026-12-03");
    expect(date("31/12/2026", usa)).toBeNull();
    expect(date("3/12")?.value).toBe("2026-12-03");
    expect(date("12/3", usa)?.value).toBe("2026-12-03");
  });

  it("reads a date in words, with or without its year", () => {
    expect(date("3 december 2026")).toEqual({ length: 3, value: "2026-12-03" });
    expect(date("3rd of december")).toEqual({ length: 3, value: "2026-12-03" });
    expect(date("the 3rd of december 2025")).toEqual({ length: 5, value: "2025-12-03" });
    expect(date("december 3")).toEqual({ length: 2, value: "2026-12-03" });
    expect(date("dec 3 2026")).toEqual({ length: 3, value: "2026-12-03" });
    expect(date("28 novmber")?.value).toBe("2026-11-28");
    expect(date("30 february 2026")).toBeNull();
  });

  it("takes the nearest such day when the year is not said", () => {
    expect(date("3 january")?.value).toBe("2027-01-03");                              // twelve days ahead, not a year back
    expect(date("28 december", { ...greg, today: "2027-01-04" })?.value).toBe("2026-12-28");
    expect(date("15 june")?.value).toBe("2026-06-15");                                // the coming one is half a year away
    expect(date("20 february")?.value).toBe("2027-02-20");                            // sixty days ahead, and nearer
    expect(date("21 february")?.value).toBe("2026-02-21");
  });

  it("reads the Ethiopian calendar, for a company on it and by its month names for any company", () => {
    expect(fromGregorian("2026-12-22")).toEqual({ year: 2019, month: 4, day: 13 });
    expect(date("13/04/2019", eth)?.value).toBe("2026-12-22");
    expect(date("tahsas 3 2019", eth)).toEqual({ length: 3, value: toGregorian(2019, 4, 3) });
    expect(date("3 tahsas", eth)?.value).toBe(toGregorian(2019, 4, 3));
    expect(date("3 tahsas", greg)?.value).toBe(toGregorian(2019, 4, 3));             // the name says which calendar
    expect(date("3 december 2026", eth)?.value).toBe("2026-12-03");
    expect(date("6 pagume 2019", eth)?.value).toBe(toGregorian(2019, 13, 6));         // 2019 leaves 3 when divided by 4
    expect(date("6 pagume 2018", eth)).toBeNull();
    expect(date("31 meskerem 2019", eth)).toBeNull();
  });

  it("reads nothing that is not a date", () => {
    for (const not of ["5 bags", "december", "2026", "may", "march 2026", "1.5", "5-10", "abebe"]) expect(date(not)).toBeNull();
  });

  it("names the months of both calendars", () => {
    expect(monthNamed("sept")).toEqual({ calendar: "gregorian", month: 9 });
    expect(monthNamed("febuary")).toEqual({ calendar: "gregorian", month: 2 });
    expect(monthNamed("meskerem")).toEqual({ calendar: "ethiopian", month: 1 });
    expect(monthNamed("tekemt")).toEqual({ calendar: "ethiopian", month: 2 });
    expect(monthNamed("pagume")).toEqual({ calendar: "ethiopian", month: 13 });
    for (const not of ["marbles", "mars", "ma", "abebe", "decide", undefined]) expect(monthNamed(not)).toBeNull();
  });
});

describe("a period as said", () => {
  it("keeps a named period by its name, with the small word before it", () => {
    expect(period("last month")).toEqual({ length: 2, value: { preset: "last_month" } });
    expect(period("for last month")).toEqual({ length: 3, value: { preset: "last_month" } });
    expect(period("this month to date")?.value).toEqual({ preset: "this_month_to_date" });
    expect(period("ytd")?.value).toEqual({ preset: "this_year_to_date" });
    expect(period("this financial year")?.value).toEqual({ preset: "this_fiscal_year" });
    expect(period("last fiscal year")?.value).toEqual({ preset: "last_fiscal_year" });
    expect(period("in the last 12 months")).toEqual({ length: 5, value: { preset: "last_12_months" } });
    expect(period("last 12 months")?.value).toEqual({ preset: "last_12_months" });
    expect(period("all time")?.value).toEqual({ preset: "all" });
  });

  it("reads months, quarters and years of the company's calendar", () => {
    expect(period("november")).toEqual({ length: 1, value: { from: "2026-11-01", to: "2026-11-30" } });
    expect(period("in november 2025")).toEqual({ length: 3, value: { from: "2025-11-01", to: "2025-11-30" } });
    expect(period("january", { ...greg, today: "2026-01-10" })?.value).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(period("march", { ...greg, today: "2026-01-10" })?.value).toEqual({ from: "2025-03-01", to: "2025-03-31" });   // the latest one begun
    expect(period("q3")?.value).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(period("q1 2025")).toEqual({ length: 2, value: { from: "2025-01-01", to: "2025-03-31" } });
    expect(period("the second quarter of 2026")).toEqual({ length: 5, value: { from: "2026-04-01", to: "2026-06-30" } });
    expect(period("2025")?.value).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(period("for the year 2025")).toBeNull();
    expect(period("year 2025")?.value).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });

  it("reads an Ethiopian-calendar company's months and years as its own", () => {
    expect(period("hidar", eth)?.value).toEqual({ from: toGregorian(2019, 3, 1), to: toGregorian(2019, 3, 30) });
    expect(period("nehase 2018", eth)?.value).toEqual({ from: toGregorian(2018, 12, 1), to: toGregorian(2018, 13, 5) });   // Pagume counted with Nehase
    expect(period("2018", eth)?.value).toEqual({ from: toGregorian(2018, 1, 1), to: toGregorian(2018, 13, 5) });
    expect(period("2026", eth)?.value).toEqual({ from: "2026-01-01", to: "2026-12-31" });   // too far ahead to be its own year
    expect(period("q1", eth)?.value).toEqual({ from: toGregorian(2019, 1, 1), to: toGregorian(2019, 3, 30) });
    expect(period("november 2026", eth)?.value).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(period("hidar 2019", greg)?.value).toEqual({ from: toGregorian(2019, 3, 1), to: toGregorian(2019, 3, 30) });
  });

  it("reads from and to, since, and one day", () => {
    expect(period("from 1/11/2026 to 30/11/2026")).toEqual({ length: 4, value: { from: "2026-11-01", to: "2026-11-30" } });
    expect(period("between january and march")?.value).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(period("1 nov to 15 nov")).toEqual({ length: 5, value: { from: "2026-11-01", to: "2026-11-15" } });
    expect(period("from november to january", { ...greg, today: "2027-02-10" })?.value).toEqual({ from: "2026-11-01", to: "2027-01-31" });
    expect(period("since 1 july 2026")?.value).toEqual({ from: "2026-07-01", to: null });
    expect(period("from 1 july 2026")?.value).toEqual({ from: "2026-07-01", to: null });
    expect(period("on 3 december")?.value).toEqual({ from: "2026-12-03", to: "2026-12-03" });
    expect(period("last 45 days")?.value).toEqual({ from: "2026-11-08", to: "2026-12-22" });
    expect(period("the last 3 months")?.value).toEqual({ from: "2026-09-01", to: "2026-11-30" });
  });

  it("reads as of and up to", () => {
    expect(period("as of 30/11/2026")).toEqual({ length: 3, value: { from: null, to: "2026-11-30" } });
    expect(period("as at the end of last month")).toEqual({ length: 7, value: { preset: "last_month", end: true } });
    expect(period("end of november")?.value).toEqual({ from: null, to: "2026-11-30" });
    expect(period("up to yesterday")?.value).toEqual({ preset: "yesterday", end: true });
    expect(period("until 30 november")?.value).toEqual({ from: null, to: "2026-11-30" });
  });

  it("does not read a fiscal year named by a number, nor a bare month beside a name", () => {
    expect(unreadPeriodAt(words("for fy 2025"), 0)).toBe(3);
    expect(unreadPeriodAt(words("the financial year 2018"), 0)).toBe(4);
    expect(unreadPeriodAt(words("this fiscal year"), 0)).toBe(0);
    expect(period("fy 2025")).toBeNull();
    expect(period("jan", greg, true)).toBeNull();
    expect(period("tir", eth, true)).toBeNull();
    expect(period("in jan", greg, true)?.value).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(period("last month", greg, true)?.value).toEqual({ preset: "last_month" });
    for (const not of ["abebe", "5 bags", "the", "to abebe", "at 1200 each"]) expect(period(not)).toBeNull();
  });
});

describe("a period in a page's address", () => {
  // The company's own period context: fiscal year from July, as the report page has it.
  const ctx: PeriodContext = { today: greg.today, calendar: "gregorian", fiscalStartMonth: 7, dateFormat: "DD/MM/YYYY" };
  const shown = (mode: "range" | "closed" | "asOf", p: Period, day: Day = greg) => periodQuery(mode, p, day);

  it("gives a range report its own list's name, so the report works the dates out", () => {
    expect(shown("range", { preset: "last_month" })).toEqual({ range: "last_month" });
    expect(pickRange({ range: "last_month" }, ctx, "all")).toEqual({ preset: "last_month", from: "2026-11-01", to: "2026-11-30" });
    expect(shown("range", { preset: "this_fiscal_year" })).toEqual({ range: "this_fiscal_year" });
    expect(pickRange({ range: "this_fiscal_year" }, ctx, "all")).toMatchObject({ from: "2026-07-01", to: "2027-06-30" });
    expect(shown("range", { from: "2026-11-01", to: "2026-11-30" })).toEqual({ range: "custom", from: "2026-11-01", to: "2026-11-30" });
    expect(shown("range", { from: "2026-07-01", to: null })).toEqual({ range: "custom", from: "2026-07-01" });
    expect(shown("range", { preset: "last_month", end: true })).toEqual({ range: "custom", to: "2026-11-30" });
    expect(shown("range", { preset: "all" })).toEqual({ range: "all" });
  });

  it("gives a report that needs both ends only a period with both", () => {
    expect(shown("closed", { preset: "last_quarter" })).toEqual({ range: "last_quarter" });
    expect(shown("closed", { preset: "all" })).toBeNull();
    expect(shown("closed", { from: "2026-07-01", to: null })).toBeNull();
    expect(shown("closed", { preset: "last_month", end: true })).toBeNull();
  });

  it("gives a report at one date the end of the period", () => {
    expect(shown("asOf", { preset: "last_month" })).toEqual({ range: "end_of_last_month" });
    expect(pickAsOf({ range: "end_of_last_month" }, ctx)).toEqual({ preset: "end_of_last_month", asOf: "2026-11-30" });
    expect(shown("asOf", { preset: "last_fiscal_year" })).toEqual({ range: "end_of_last_fiscal_year" });
    expect(resolveAsOf("end_of_last_fiscal_year", ctx)).toBe("2026-06-30");
    expect(shown("asOf", { preset: "this_year_to_date" })).toEqual({ range: "today" });
    expect(shown("asOf", { preset: "this_week" })).toEqual({ range: "custom", as_of: resolveRange("this_week", ctx)!.to });
    expect(shown("asOf", { from: null, to: "2026-11-30" })).toEqual({ range: "custom", as_of: "2026-11-30" });
    expect(shown("asOf", { from: "2026-11-01", to: "2026-11-30" })).toEqual({ range: "custom", as_of: "2026-11-30" });
    expect(shown("asOf", { from: "2026-07-01", to: null })).toBeNull();
    expect(shown("asOf", { preset: "this_fiscal_quarter" })).toBeNull();                // its end depends on the fiscal year
  });

  it("names the period as the page will", () => {
    expect(periodWords("range", { preset: "last_month" }, greg)).toBe("Last month");
    expect(periodWords("asOf", { preset: "last_month" }, greg)).toBe("End of last month");
    expect(periodWords("range", { from: "2026-11-01", to: "2026-11-30" }, greg)).toBe("1 November 2026 – 30 November 2026");
    expect(periodWords("range", { from: "2026-11-01", to: "2026-11-30" }, usa)).toBe("November 1, 2026 – November 30, 2026");
    expect(periodWords("asOf", { from: null, to: "2026-11-30" }, greg)).toBe("As of 30 November 2026");
    expect(periodWords("asOf", { from: null, to: toGregorian(2019, 3, 30) }, eth)).toBe("As of Hidar 30, 2019");
    expect(periodWords("closed", { preset: "all" }, greg)).toBeNull();
  });
});
