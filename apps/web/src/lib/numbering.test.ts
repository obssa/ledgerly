import { describe, expect, it } from "vitest";
import { exampleNumber, numberStems, numberShown, withQuery } from "./numbering";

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

describe("the number a form showed, said on the saved page", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it("nothing when the document was saved under the number shown", () => {
    expect(numberShown(form({ number: "EXP-01-2027-0005", number_suggested: "EXP-01-2027-0005" }), "EXP-01-2027-0005")).toBe("");
  });

  it("the number shown when it was taken meanwhile and the next free one was given", () => {
    expect(numberShown(form({ number: "EXP-01-2027-0005", number_suggested: "EXP-01-2027-0005" }), "EXP-01-2027-0006")).toBe("was=EXP-01-2027-0005");
  });

  it("nothing for a number the person typed: that one is saved as typed or refused", () => {
    expect(numberShown(form({ number: "PV-77", number_suggested: "EXP-01-2027-0005" }), "PV-77")).toBe("");
    expect(numberShown(form({ number: "PV-77" }), "PV-77")).toBe("");
  });

  it("nothing from a book (no number was shown), or when the saved number is not known", () => {
    expect(numberShown(form({ number: "0042", number_suggested: "" }), "0042")).toBe("");
    expect(numberShown(form({ number: "INV-1", number_suggested: "INV-1" }), null)).toBe("");
  });

  it("is escaped for the address", () => {
    expect(numberShown(form({ number: "FV/12 A", number_suggested: "FV/12 A" }), "FV/13")).toBe("was=FV%2F12%20A");
  });
});

describe("pairs added to a page address", () => {
  it("starts the query, or adds to one, and leaves out empty pairs", () => {
    expect(withQuery("/expenses/1")).toBe("/expenses/1");
    expect(withQuery("/expenses/1", "")).toBe("/expenses/1");
    expect(withQuery("/expenses/1", "was=EXP-5")).toBe("/expenses/1?was=EXP-5");
    expect(withQuery("/invoices/1?was=INV-5", "posted=0")).toBe("/invoices/1?was=INV-5&posted=0");
    expect(withQuery("/sales-receipts/1", "", "was=SR-5")).toBe("/sales-receipts/1?was=SR-5");
    expect(withQuery("/quotes/1", "saved=1", "was=QT-5")).toBe("/quotes/1?saved=1&was=QT-5");
  });
});
