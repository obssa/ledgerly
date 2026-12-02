import { describe, expect, it } from "vitest";
import { fiscalYearContaining, fiscalYearWords } from "./fiscalYear";

describe("the fiscal year, as the API works it out (FiscalCalendar::yearContaining)", () => {
  it("Gregorian, starting in July: 1 July to 30 June", () => {
    expect(fiscalYearContaining("2026-12-01", "gregorian", 7)).toEqual({ start: "2026-07-01", end: "2027-06-30" });
    expect(fiscalYearContaining("2026-06-30", "gregorian", 7)).toEqual({ start: "2025-07-01", end: "2026-06-30" });
    expect(fiscalYearContaining("2026-03-15", "gregorian", 1)).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  });

  it("Ethiopian, starting in Hamle: 1 Hamle to the last day before the next Hamle", () => {
    // 1 Hamle 2018 E.C. is 8 July 2026; the year ends on 30 Sene 2019, 7 July 2027.
    expect(fiscalYearContaining("2026-12-01", "ethiopian", 11)).toEqual({ start: "2026-07-08", end: "2027-07-07" });
    expect(fiscalYearContaining("2026-07-07", "ethiopian", 11)).toEqual({ start: "2025-07-08", end: "2026-07-07" });
  });

  it("Ethiopian, starting in Meskerem: Pagume ends the year", () => {
    // 1 Meskerem 2019 E.C. is 11 September 2026; Pagume 2019 has 6 days (2019 % 4 = 3), so the year ends 11 September 2027.
    expect(fiscalYearContaining("2026-12-01", "ethiopian", 1)).toEqual({ start: "2026-09-11", end: "2027-09-11" });
  });

  it("says the year both ways for the Ethiopian calendar", () => {
    expect(fiscalYearWords({ start: "2026-07-08", end: "2027-07-07" }, "ethiopian")).toBe("1 Hamle 2018 – 30 Sene 2019 E.C. (8 July 2026 – 7 July 2027)");
    expect(fiscalYearWords({ start: "2026-07-01", end: "2027-06-30" }, "gregorian")).toBe("1 July 2026 – 30 June 2027");
  });
});
