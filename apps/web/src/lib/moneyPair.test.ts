import { describe, expect, it } from "vitest";
import { foldedForeignTotal, keptInBase, leftOver, mayBeForeign, moneyPairParts, moneyPairText, naturalSign, sheetForeign, trialForeign } from "./moneyPair";

describe("an account kept in another currency (137)", () => {
  it("is kept in the company's currency with none stored, or with that one", () => {
    expect(keptInBase({ currency: null }, "ETB")).toBe(true);
    expect(keptInBase({}, "ETB")).toBe(true);
    expect(keptInBase({ currency: "ETB" }, "ETB")).toBe(true);
    expect(keptInBase({ currency: "USD" }, "ETB")).toBe(false);
  });

  it("shows its own currency first, then the company's, each named", () => {
    expect(moneyPairParts("10000.00", "USD", "1234000.00", "ETB")).toEqual(["USD 10,000.00", "ETB 1,234,000.00"]);
    expect(moneyPairText("10000.00", "USD", "1234000.00", "ETB")).toBe("USD 10,000.00 · ETB 1,234,000.00");
    expect(moneyPairText("-5.50", "EUR", null, "ETB")).toBe("EUR −5.50");
  });

  it("shows an account in the company's currency once", () => {
    expect(moneyPairText("500.00", null, "500.00", "ETB")).toBe("ETB 500.00");
    expect(moneyPairText("500.00", "ETB", undefined, "ETB")).toBe("ETB 500.00");
  });

  it("is only a money account or a General asset or liability", () => {
    expect(mayBeForeign("asset", null)).toBe(true);
    expect(mayBeForeign("asset", "bank")).toBe(true);
    expect(mayBeForeign("liability", "loan")).toBe(true);
    expect(mayBeForeign("asset", "fixed_asset")).toBe(false);
    expect(mayBeForeign("expense", null)).toBe(false);
  });

  it("has value left over when it holds none of its currency but some of the company's", () => {
    expect(leftOver("asset", "bank", "0.00", "-1000.00")).toBe(true);
    expect(leftOver("asset", "bank", "0.00", "0.00")).toBe(false);
    expect(leftOver("asset", "bank", "1.00", "150.00")).toBe(false);
    expect(leftOver("asset", "fixed_asset", "0.00", "150.00")).toBe(false);
  });
});

describe("natural sign", () => {
  it("is positive for an asset's debit balance and a liability's credit balance", () => {
    expect(naturalSign("asset", "100.00")).toBe("100.00");
    expect(naturalSign("liability", "-250.00")).toBe("250.00");
    expect(naturalSign("liability", "40.00")).toBe("-40.00");
    expect(naturalSign("income", "0.00")).toBe("0.00");
  });
});

const rows = [
  { account_id: "a", code: "2100", type: "liability", parent_id: null, currency: "USD", foreign_balance: "-100.00" },
  { account_id: "b", code: "21001", type: "liability", parent_id: "a", currency: "USD", foreign_balance: "-50.00" },
  { account_id: "c", code: "210011", type: "liability", parent_id: "b", currency: "USD", foreign_balance: "-5.00" },
  { account_id: "d", code: "1000", type: "asset", parent_id: null, currency: null, foreign_balance: null },
];

describe("a main account folded into one line", () => {
  it("carries its sub-accounts' foreign balance with its own", () => {
    expect(foldedForeignTotal(rows, "a")).toBe("-155.00");
    expect(foldedForeignTotal(rows, "b")).toBe("-55.00");
    expect(foldedForeignTotal(rows, "d")).toBeNull();
  });

  it("on the trial balance, in the natural sign: its own, folded, or its total line", () => {
    expect(trialForeign(rows, { kind: "account", account_id: "a", folded: false })).toEqual({ currency: "USD", amount: "100.00" });
    expect(trialForeign(rows, { kind: "account", account_id: "a", folded: true })).toEqual({ currency: "USD", amount: "155.00" });
    expect(trialForeign(rows, { kind: "total", account_id: "a", folded: false })).toEqual({ currency: "USD", amount: "155.00" });
    expect(trialForeign(rows, { kind: "account", account_id: "d", folded: false })).toBeNull();
  });

  it("on the balance sheet (already in the natural sign): a row, a folded row, a total", () => {
    const accounts = rows.map((r) => ({ ...r, currency: r.currency ?? undefined, foreign_balance: r.foreign_balance?.replace("-", "") }));
    expect(sheetForeign(accounts, { code: "2100", kind: "row" })).toEqual({ currency: "USD", amount: "100.00" });
    expect(sheetForeign(accounts, { code: "2100", kind: "row", subs: true })).toEqual({ currency: "USD", amount: "155.00" });
    expect(sheetForeign(accounts, { code: "2100", kind: "total", subs: true })).toEqual({ currency: "USD", amount: "155.00" });
    expect(sheetForeign(accounts, { code: "2100", kind: "total" })).toBeNull();
    expect(sheetForeign(accounts, { code: "1000", kind: "row" })).toBeNull();
    expect(sheetForeign(accounts, { kind: "heading" })).toBeNull();
  });
});
