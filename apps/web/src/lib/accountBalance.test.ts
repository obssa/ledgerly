import { describe, expect, it } from "vitest";
import { balanceHint, balanceNote } from "./accountBalance";

const bank = { balance: "1250000.00", balance_currency: "TZS", money: true };

describe("balanceNote", () => {
  it("shows the currency and amount, or nothing without a balance", () => {
    expect(balanceNote(bank)).toBe("TZS 1,250,000.00");
    expect(balanceNote({})).toBeUndefined();
  });
});

describe("balanceHint", () => {
  it("says the balance now and after the payment", () => {
    expect(balanceHint(bank, "300,000", "out")).toEqual({ text: "Balance TZS 1,250,000.00 · after this payment TZS 950,000.00", short: false });
    expect(balanceHint(bank, "50", "in")?.text).toBe("Balance TZS 1,250,000.00 · after this TZS 1,250,050.00");
  });
  it("warns when a bank or cash account would go below zero", () => {
    expect(balanceHint(bank, "1300000", "out")?.short).toBe(true);
    expect(balanceHint({ ...bank, money: false }, "1300000", "out")?.short).toBe(false);
  });
  it("shows only the balance when no amount is typed, it is not a number, or it is in another currency", () => {
    expect(balanceHint(bank, "", "out")?.text).toBe("Balance TZS 1,250,000.00");
    expect(balanceHint(bank, "abc", "out")?.text).toBe("Balance TZS 1,250,000.00");
    expect(balanceHint(bank, "100", "out", "USD")?.text).toBe("Balance TZS 1,250,000.00");
  });
  it("is null when the role may not see balances", () => {
    expect(balanceHint({}, "100", "out")).toBeNull();
  });
});

describe("withoutBalances", () => {
  it("drops the balance and the home-currency balance and keeps the rest", async () => {
    const { withoutBalances } = await import("./accountBalance");
    const list = [{ id: "a", name: "CBE", currency: "ETB", balance: "790490.00", balance_base: "790490.00" }];
    expect(withoutBalances(list)).toEqual([{ id: "a", name: "CBE", currency: "ETB" }]);
    expect(list[0].balance).toBe("790490.00");   // the list it was given is left as it was
  });
});
