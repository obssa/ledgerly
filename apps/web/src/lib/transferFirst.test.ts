import { describe, expect, it } from "vitest";
import { greyedCurrencies, transferHref, transferStart } from "./transferFirst";

const accounts = [
  { id: "cash", currency: null }, { id: "birr", currency: "ETB" }, { id: "usd", currency: "USD" }, { id: "eur", currency: "EUR" }, { id: "usd2", currency: "USD" },
];

describe("transferHref", () => {
  it("carries the accounts it knows, and never the same one twice", () => {
    expect(transferHref()).toBe("/banking/transfers/new");
    expect(transferHref("usd")).toBe("/banking/transfers/new?from=usd");
    expect(transferHref("usd", "birr")).toBe("/banking/transfers/new?from=usd&to=birr");
    expect(transferHref("usd", "usd")).toBe("/banking/transfers/new?from=usd");
    expect(transferHref(null, "birr")).toBe("/banking/transfers/new?to=birr");
  });
});

describe("greyedCurrencies", () => {
  it("names each currency of the greyed accounts once", () => {
    expect(greyedCurrencies(accounts, {}, "ETB")).toBe("");
    expect(greyedCurrencies(accounts, { usd: "x", usd2: "x" }, "ETB")).toBe("USD");
    expect(greyedCurrencies(accounts, { usd: "x", eur: "x", usd2: "x" }, "ETB")).toBe("USD or EUR");
    expect(greyedCurrencies([...accounts, { id: "gbp", currency: "GBP" }], { usd: "x", eur: "x", gbp: "x" }, "ETB")).toBe("USD, EUR or GBP");
  });
});

describe("transferStart", () => {
  it("opens as it always did when nothing is asked", () => {
    expect(transferStart(accounts, {}, "ETB")).toEqual({ from: "cash", to: "birr" });
    expect(transferStart([], {}, "ETB")).toEqual({ from: "", to: "" });
  });
  it("opens with the accounts asked for", () => {
    expect(transferStart(accounts, { from: "usd", to: "birr" }, "ETB")).toEqual({ from: "usd", to: "birr" });
    expect(transferStart(accounts, { to: "cash" }, "ETB")).toEqual({ from: "birr", to: "cash" });
  });
  it("sends money from a foreign account to one in the company's currency when no To is asked", () => {
    expect(transferStart([accounts[2], accounts[3], accounts[1]], { from: "usd" }, "ETB")).toEqual({ from: "usd", to: "birr" });
  });
  it("leaves out an account that is not in the list, and the same account twice", () => {
    expect(transferStart(accounts, { from: "someone-else", to: "nope" }, "ETB")).toEqual({ from: "cash", to: "birr" });
    expect(transferStart(accounts, { from: "usd", to: "usd" }, "ETB")).toEqual({ from: "usd", to: "cash" });
  });
});
