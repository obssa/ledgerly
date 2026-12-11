import { describe, expect, it } from "vitest";
import { canBeMarked, isBillAccount, payingAccounts } from "./payingAccounts";

const account = (id: string, subtype: string | null, over: { is_active?: boolean; pays_bills?: boolean } = {}) => ({ id, subtype, is_active: true, pays_bills: false, ...over });

describe("payingAccounts", () => {
  it("lists the money accounts first, then the marked ones, in use only", () => {
    expect(payingAccounts([
      account("general", null, { pays_bills: true }), account("bank", "bank"), account("capital", "capital", { pays_bills: true }),
      account("loan", "loan"), account("old", "loan", { pays_bills: true, is_active: false }), account("shut", "cash", { is_active: false }), account("wallet", "mobile_money"),
    ]).map((a) => a.id)).toEqual(["bank", "wallet", "general", "capital"]);
  });
});

describe("canBeMarked", () => {
  const kinds = ["prepayment", "deposit", "accrual", "loan", "capital", "drawings"];
  it("is for General accounts and the kinds listed, on the balance sheet only", () => {
    expect(canBeMarked("equity", "capital", kinds)).toBe(true);
    expect(canBeMarked("asset", null, kinds)).toBe(true);
    expect(canBeMarked("asset", "", kinds)).toBe(true);
    expect(canBeMarked("asset", "bank", kinds)).toBe(false);
    expect(canBeMarked("liability", "payable", kinds)).toBe(false);
    expect(canBeMarked("expense", null, kinds)).toBe(false);
  });
});

describe("isBillAccount", () => {
  it("keeps what bills are for and leaves out banks, receivables and deposits", () => {
    const yes: [string, string | null][] = [["expense", "operating"], ["expense", "cogs"], ["expense", null], ["asset", "inventory"], ["asset", "fixed_asset"], ["asset", "prepayment"]];
    const no: [string, string | null][] = [["asset", "bank"], ["asset", "receivable"], ["asset", "tax_receivable"], ["asset", null], ["liability", "payable"], ["income", "sales"]];
    expect(yes.map(([type, subtype]) => isBillAccount({ type, subtype }))).toEqual(yes.map(() => true));
    expect(no.map(([type, subtype]) => isBillAccount({ type, subtype }))).toEqual(no.map(() => false));
  });
});
