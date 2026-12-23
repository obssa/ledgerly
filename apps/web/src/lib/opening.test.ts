import { describe, expect, it } from "vitest";
import { inBase, openingLines, openingTotals } from "./opening";

describe("openingTotals with the open items entered at conversion", () => {
  const typed = [{ debit: "1,596,208,707.23", credit: "" }, { debit: "", credit: "1,581,567,305.96" }];

  it("counts the open bills, so a gap they explain is no difference", () => {
    expect(openingTotals(typed).difference).toBe("14641401.27");
    expect(openingTotals(typed, [{ debit: "0.00", credit: "14641401.27" }])).toEqual({
      debit: "1596208707.23", credit: "1596208707.23", difference: "0.00",
    });
  });

  it("leaves what the open items do not explain", () => {
    const detail = [{ debit: "500320.00", credit: "0.00" }, { debit: "0.00", credit: "14641401.27" }];
    expect(openingTotals(typed, detail).difference).toBe("500320.00");
  });

  it("counts open items alone, before any balance is typed", () => {
    expect(openingTotals([], [{ debit: "0.00", credit: "3000.00" }])).toEqual({ debit: "0.00", credit: "3000.00", difference: "-3000.00" });
  });
});

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("openingLines", () => {
  it("sends one line per account with an amount and leaves empty rows out", () => {
    expect(openingLines(form([
      ["debit:bank", "50,000.00"], ["credit:bank", ""],
      ["debit:vat", ""], ["credit:vat", "5000"],
      ["debit:empty", "0"], ["credit:empty", "0.00"],
      ["version", "x"],
    ]))).toEqual([
      { account_id: "bank", debit: "50000.00" },
      { account_id: "vat", credit: "5000" },
    ]);
  });

  it("passes on a value that is not a number, so the API can name the field", () => {
    expect(openingLines(form([["debit:bank", "12a"]]))).toEqual([{ account_id: "bank", debit: "12a" }]);
  });

  it("sends an account in another currency with its foreign balance and the rate, in the order of the form", () => {
    expect(openingLines(form([
      ["debit:bank", "50,000.00"], ["credit:bank", ""],
      ["fx_rate:usd", "128.45"], ["foreign_debit:usd", "1,000.00"], ["foreign_credit:usd", ""],
      ["fx_rate:eur", "150"], ["foreign_debit:eur", ""], ["foreign_credit:eur", ""],
      ["fx_rate:gbp", ""], ["foreign_debit:gbp", ""], ["foreign_credit:gbp", "20"],
      ["debit:vat", ""], ["credit:vat", "5000"],
    ]))).toEqual([
      { account_id: "bank", debit: "50000.00" },
      { account_id: "usd", foreign_debit: "1000.00", fx_rate: "128.45" },
      { account_id: "gbp", foreign_credit: "20" },
      { account_id: "vat", credit: "5000" },
    ]);
  });
});

describe("openingTotals", () => {
  it("adds up exactly and shows the difference that goes to opening balance equity", () => {
    expect(openingTotals([{ debit: "0.10", credit: "" }, { debit: "0.20", credit: "" }, { debit: "", credit: "1,000.05" }])).toEqual({
      debit: "0.30", credit: "1000.05", difference: "-999.75",
    });
  });

  it("counts a foreign balance at its value in the company's currency, rounded half-up as the API books it", () => {
    expect(inBase("1,000.00", "128.4567")).toBe("128456.70");
    expect(inBase("0.05", "0.1")).toBe("0.01");
    expect(inBase("10", "")).toBeNull();
    expect(openingTotals([
      { debit: "", credit: "", foreignDebit: "1000", foreignCredit: "", rate: "128.45" },
      { debit: "", credit: "128,450.00" },
      { debit: "", credit: "", foreignDebit: "500", foreignCredit: "", rate: "" },
    ])).toEqual({ debit: "128450.00", credit: "128450.00", difference: "0.00" });
  });

  it("counts a half-typed field as zero", () => {
    expect(openingTotals([{ debit: "12.", credit: "abc" }])).toEqual({ debit: "0.00", credit: "0.00", difference: "0.00" });
  });
});
