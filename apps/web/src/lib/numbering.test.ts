import { describe, expect, it } from "vitest";
import { exampleNumber, numberStems } from "./numbering";

describe("document number date parts (same as DocumentNumbers::stem)", () => {
  it("Gregorian, July to June: month and year of the document, or the fiscal year it ends in", () => {
    expect(numberStems("2026-11-02", "gregorian", 7)).toEqual({ month_year: "11-2026-", fiscal_year: "2027-", none: "" });
    expect(numberStems("2027-07-01", "gregorian", 7).fiscal_year).toBe("2028-");
  });

  it("Ethiopian, Hamle to Sene: the month and year in E.C.", () => {
    // 2 Nov 2026 is 23 Tikimt 2019 E.C.; its fiscal year (Hamle 2018 to Sene 2019) is named 2019.
    expect(numberStems("2026-11-02", "ethiopian", 11)).toEqual({ month_year: "02-2019-", fiscal_year: "2019-", none: "" });
  });

  it("Ethiopian: a Pagume date is numbered with Nehase, month 12 (twelve months in the books)", () => {
    // 8 Sep 2026 is 3 Pagume 2018 E.C.
    expect(numberStems("2026-09-08", "ethiopian", 11).month_year).toBe("12-2018-");
  });

  it("pads the counter to the company's digits", () => {
    expect(exampleNumber("INV-", "12-2026-", 4)).toBe("INV-12-2026-0001");
    expect(exampleNumber("INV-", "12-2026-", 6, 42)).toBe("INV-12-2026-000042");
    expect(exampleNumber("FV/", "", 1)).toBe("FV/1");
  });
});
