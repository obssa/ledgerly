import { describe, expect, it } from "vitest";
import { bankingFormLink, byType, kindLabel, levelsBelow, looksLikeBankAccount, moveRefusal, nextAccountCode, naturalBalance } from "./chart";

describe("naturalBalance", () => {
  it("shows credit-normal accounts with the sign turned", () => {
    expect(naturalBalance("asset", "1250.00")).toBe("1250.00");
    expect(naturalBalance("expense", "-15.00")).toBe("-15.00");
    expect(naturalBalance("liability", "-5000.00")).toBe("5000.00");
    expect(naturalBalance("income", "-1200.50")).toBe("1200.50");
    expect(naturalBalance("equity", "300.00")).toBe("-300.00");
    expect(naturalBalance("income", "0.00")).toBe("0.00");
    expect(naturalBalance("liability", "-0.00")).toBe("0.00");
  });
});

describe("byType", () => {
  it("groups in balance sheet then income statement order and leaves out empty groups", () => {
    const groups = byType([
      { type: "expense" as const, code: "6100" }, { type: "asset" as const, code: "1100" }, { type: "income" as const, code: "4000" }, { type: "asset" as const, code: "1000" },
    ]);
    expect(groups.map((g) => [g.label, g.accounts.map((a) => a.code)])).toEqual([["Assets", ["1100", "1000"]], ["Income", ["4000"]], ["Expenses", ["6100"]]]);
  });
});

describe("nextAccountCode", () => {
  const chart = ["1400", "1500", "4000", "4100", "4900", "4950", "4960", "5000", "5100", "6000", "6900", "6950", "6980", "6990", "7000"];
  it("takes the next ten after the highest code in the range", () => {
    expect(nextAccountCode(chart, 4000, 4899)).toBe("4110");
    expect(nextAccountCode(chart, 4900, 4999)).toBe("4970");
    expect(nextAccountCode(chart, 1500, 1599)).toBe("1510");
  });
  it("starts the range when nothing is in it, and ignores codes that are not numbers", () => {
    expect(nextAccountCode(["4000", "SALES-1", "6100.5"], 6000, 6999)).toBe("6000");
  });
  it("fills the first free number when the tens are used up, and gives up on a full range", () => {
    expect(nextAccountCode(chart, 6000, 6999)).toBe("6001");
    expect(nextAccountCode(["10", "11", "12"], 10, 12)).toBeNull();
  });
});

describe("moveRefusal", () => {
  const fixedAsset = { kind: "fixed_asset" };
  it("lets an account go under a General main account, or one of its own kind, or take the kind when it can", () => {
    expect(moveRefusal({ kind: "prepayment", has_entries: true }, { kind: null })).toBeUndefined();
    expect(moveRefusal({ kind: "fixed_asset", has_entries: true }, fixedAsset)).toBeUndefined();
    expect(moveRefusal({ kind: null, has_entries: true }, fixedAsset)).toBeUndefined();
    expect(moveRefusal({ kind: "prepayment", has_entries: false }, fixedAsset)).toBeUndefined();
  });
  it("says why an account whose kind must stay does not go under another kind", () => {
    expect(moveRefusal({ kind: "prepayment", has_entries: true }, fixedAsset)).toBe("It has entries made as Prepayment, so it cannot take the kind Fixed asset by moving.");
    expect(moveRefusal({ kind: "sales", is_system: true }, { kind: "other_income" })).toMatch(/^A system account keeps its kind/);
    expect(moveRefusal({ kind: "inventory" }, fixedAsset)).toMatch(/^Kept by its documents as Inventory/);
    expect(moveRefusal({ kind: "bank", is_money: true }, fixedAsset)).toMatch(/^A bank, wallet or cash account/);
  });
});

describe("levelsBelow", () => {
  it("counts the levels of sub-accounts under an account", () => {
    const chart = [{ id: "a", parent_id: null }, { id: "b", parent_id: "a" }, { id: "c", parent_id: "b" }, { id: "d", parent_id: null }];
    expect([levelsBelow("a", chart), levelsBelow("b", chart), levelsBelow("c", chart), levelsBelow("d", chart)]).toEqual([2, 1, 0, 0]);
  });
  it("names a kind, and General for none", () => {
    expect([kindLabel("cogs"), kindLabel(null), kindLabel("something_new")]).toEqual(["Cost of sales", "General", "something_new"]);
  });
});

describe("looksLikeBankAccount", () => {
  const names = ["Commercial Bank of Ethiopia", "CBE", "telebirr", "Awash", "M-PESA"];
  it("knows a bank, a wallet, the words for one and an account number", () => {
    for (const yes of ["CBE Bole current account", "Awash", "Telebirr wallet", "m-pesa till", "Savings", "Petty cash", "Acc 1000 1234 5678", "Current account"]) {
      expect(looksLikeBankAccount(yes, names), yes).toBe(true);
    }
  });
  it("leaves other names alone, whole words only", () => {
    for (const no of ["Office furniture", "Staff advances", "Rent deposit", "Awashed goods", "Invoice 123", "Bankruptcy reserve", "", "  "]) {
      expect(looksLikeBankAccount(no, names), no).toBe(false);
    }
  });
});

describe("bankingFormLink", () => {
  it("opens Banking's form with the name, and comes back to the chart", () => {
    expect(bankingFormLink("CBE Bole current account")).toBe("/banking?tab=new&from=chart&name=CBE+Bole+current+account");
    expect(bankingFormLink(" ", "cash")).toBe("/banking?tab=new&from=chart&kind=cash");
  });
});
