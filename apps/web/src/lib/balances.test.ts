import { describe, expect, it } from "vitest";
import { balanceParts, creditsHref, netBalanceText } from "./balances";

describe("the one balance of a customer or supplier", () => {
  it("shows the two parts only when something is not applied", () => {
    expect(balanceParts({ open_balance: "1000.00", owes: "1000.00", not_applied: "0.00", overdue: "250.00" }))
      .toEqual({ net: "1000.00", owes: "1000.00", notApplied: "0.00", overdue: "250.00", hasCredits: false, canUseCredits: false });
    expect(balanceParts({ open_balance: "1000000.00", owes: "2000000.00", not_applied: "1000000.00" }))
      .toMatchObject({ net: "1000000.00", owes: "2000000.00", notApplied: "1000000.00", hasCredits: true, canUseCredits: true });
  });

  it("offers Use credits only when something is owed too", () => {
    expect(balanceParts({ open_balance: "-90.00", owes: "0.00", not_applied: "90.00" })).toMatchObject({ hasCredits: true, canUseCredits: false });
  });

  it("reads an answer with the net figure alone", () => {
    expect(balanceParts({ open_balance: "460.00" })).toMatchObject({ net: "460.00", owes: "460.00", notApplied: "0.00", hasCredits: false });
  });

  it("leads to where credits are applied", () => {
    expect(creditsHref("payable", "s 1")).toBe("/payments-made/new?supplier=s%201");
    expect(creditsHref("receivable", "c1")).toBe("/payments/new?customer=c1");
  });
});

describe("a balance below zero, in words", () => {
  it("is a customer's credit or an advance to a supplier, never a bare minus", () => {
    expect(netBalanceText("-2000.00", "receivable")).toEqual({ amount: "2,000.00", word: "credit" });
    expect(netBalanceText("-90.00", "payable")).toEqual({ amount: "90.00", word: "advance" });
    expect(netBalanceText("1000.00", "receivable")).toBeNull();
    expect(netBalanceText("0.00", "payable")).toBeNull();
    expect(netBalanceText("-0.00", "payable")).toBeNull();
  });
});
