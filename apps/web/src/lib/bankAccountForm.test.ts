import { describe, expect, it } from "vitest";
import { afterCurrencyChange, currencyChoices, currencyInName, currencyNote, keptIn, mainAccountsFor, movedNote } from "./bankAccountForm";

const bank = { id: "b", code: "1100", name: "Bank account", kind: "bank", currency: null };
const birrSavings = { id: "s", code: "11001", name: "CBE savings", kind: "bank", currency: "ETB" };
const dollars = { id: "u", code: "1101", name: "Dashen USD account", kind: "bank", currency: "USD" };
const till = { id: "t", code: "1000", name: "Cash on hand", kind: "cash", currency: null };
const accounts = [bank, birrSavings, dollars, till];

describe("a new bank, wallet or cash account", () => {
  it("is kept in the company's currency when the account names none", () => {
    expect(keptIn(bank, "ETB")).toBe("ETB");
    expect(keptIn(dollars, "ETB")).toBe("USD");
  });

  it("goes only under accounts of its kind kept in the chosen currency", () => {
    expect(mainAccountsFor(accounts, "bank", "ETB", "ETB").map((a) => a.code)).toEqual(["1100", "11001"]);
    expect(mainAccountsFor(accounts, "bank", "USD", "ETB").map((a) => a.code)).toEqual(["1101"]);
    expect(mainAccountsFor(accounts, "bank", "EUR", "ETB")).toEqual([]);
    expect(mainAccountsFor(accounts, "cash", "ETB", "ETB").map((a) => a.code)).toEqual(["1000"]);
  });

  it("offers the company's currency, then those in use, then every other one, each once", () => {
    expect(currencyChoices("ETB", ["USD", "EUR", "ETB", "USD"], ["ETB", "USD", "EUR", "GBP", "AED"])).toEqual({ base: "ETB", on: ["EUR", "USD"], others: ["AED", "GBP"] });
    expect(currencyChoices("ETB", [], [])).toEqual({ base: "ETB", on: [], others: [] });
  });

  it("moves to the top of the chart when the currency leaves the main account's, and says from where", () => {
    expect(afterCurrencyChange(bank, "USD", "ETB")).toEqual({ parentId: "", moved: bank });
    expect(afterCurrencyChange(bank, "ETB", "ETB")).toEqual({ parentId: "b", moved: null });
    expect(afterCurrencyChange(dollars, "USD", "ETB")).toEqual({ parentId: "u", moved: null });
    expect(afterCurrencyChange(undefined, "USD", "ETB")).toEqual({ parentId: "", moved: null });
    expect(movedNote(bank, "USD", "ETB")).toBe("A sub-account keeps its main account's currency, and 1100 Bank account is kept in ETB: this USD account sits beside it in the chart, as a main account.");
  });

  it("says how a foreign account is kept, and who turns a new currency on", () => {
    expect(currencyNote("ETB", "ETB", ["USD"], true)).toBeNull();
    expect(currencyNote("USD", "ETB", ["USD"], false)).toEqual({ text: "Amounts are kept in USD and in ETB at each day's rate; revalue it at month end under Accounting.", refused: false });
    expect(currencyNote("EUR", "ETB", ["USD"], true)?.text).toMatch(/^EUR is turned on for the company when this account opens\. Amounts are kept in EUR/);
    expect(currencyNote("EUR", "ETB", ["USD"], false)).toEqual({ text: "EUR is not turned on for the company yet: ask an owner or admin to turn it on in Settings, under Accounting.", refused: true });
  });

  it("starts in a currency the name already says", () => {
    const codes = ["ETB", "USD", "EUR"];
    expect(currencyInName("CBE1000123456788-USD", "ETB", codes)).toBe("USD");
    expect(currencyInName("Dashen EUR account", "ETB", codes)).toBe("EUR");
    expect(currencyInName("CBE Bole ETB account", "ETB", codes)).toBeNull();   // the company's own
    expect(currencyInName("CBE Bole current account", "ETB", codes)).toBeNull();
    expect(currencyInName("usd savings", "ETB", codes)).toBeNull();   // only a code written as one
    expect(currencyInName("CBE savings", "ETB", codes)).toBeNull();   // CBE is no currency
    expect(currencyInName(undefined, "ETB", codes)).toBeNull();
  });
});
