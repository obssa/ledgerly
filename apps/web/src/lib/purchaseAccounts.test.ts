import { describe, expect, it } from "vitest";
import { lineGroups, lineKind, mayUse, takesTax, typedWithheld, withholdingLineProblem } from "./purchaseAccounts";

// The chart of the IFRS for SMEs pack, as the API's LineAccounts tests read it (BillLineAccountsTest).
const A = {
  expense: { type: "expense", subtype: "operating" },
  cogs: { type: "expense", subtype: "cogs" },
  fixed: { type: "asset", subtype: "fixed_asset" },
  prepaid: { type: "asset", subtype: "prepayment" },
  rentDeposit: { type: "asset", subtype: "deposit" },
  accrued: { type: "liability", subtype: "accrual" },
  loan: { type: "liability", subtype: "loan" },
  wages: { type: "liability", subtype: "payroll", system_key: "salaries_payable" },
  drawings: { type: "equity", subtype: "drawings" },
  sales: { type: "income", subtype: "sales", system_key: "sales" },
  cash: { type: "asset", subtype: "cash", system_key: "cash_on_hand" },
  bank: { type: "asset", subtype: "bank", system_key: "bank" },
  wallet: { type: "asset", subtype: "mobile_money" },
  receivable: { type: "asset", subtype: "receivable", system_key: "accounts_receivable" },
  payable: { type: "liability", subtype: "payable", system_key: "accounts_payable" },
  inventory: { type: "asset", subtype: "inventory", system_key: "inventory" },
  grni: { type: "liability", subtype: "accrual", system_key: "grni" },
  undeposited: { type: "asset", subtype: "cash", system_key: "undeposited_funds" },
  vatIn: { type: "asset", subtype: "tax_receivable", system_key: "vat_receivable" },
  vatOut: { type: "liability", subtype: "tax_payable", system_key: "vat_payable" },
  whtOut: { type: "liability", subtype: "tax_payable", system_key: "withholding_payable" },
  whtIn: { type: "asset", subtype: "tax_receivable", system_key: "withholding_receivable" },
  incomeTax: { type: "liability", subtype: "tax_payable", system_key: "income_tax_payable" },
  customerDeposits: { type: "liability", subtype: "deposit", system_key: "customer_deposits" },
  retained: { type: "equity", subtype: "retained_earnings", system_key: "retained_earnings" },
  opening: { type: "equity", subtype: "opening_balance", system_key: "opening_balance_equity" },
  depreciation: { type: "asset", subtype: "contra_asset" },
};
type Name = keyof typeof A;

describe("which accounts a purchase line may use", () => {
  const allowed = (use: "bill" | "credit" | "supplier" | "cost") => (Object.keys(A) as Name[]).filter((n) => mayUse(A[n], use, "ETB"));

  it("lets a bill clear an accrual, repay a loan, record drawings, and refuses what the documents, money and tax keep", () => {
    // 172: and pay the tax withheld to the authority, or tax in advance, on the two withholding accounts.
    expect(allowed("bill")).toEqual(["expense", "cogs", "fixed", "prepaid", "rentDeposit", "accrued", "loan", "wages", "drawings", "sales", "whtOut", "whtIn", "incomeTax"]);
  });

  it("takes a line below zero on withholding payable as tax withheld, and refuses one on tax paid in advance, in the API's words", () => {
    expect([typedWithheld(A.whtOut, true), typedWithheld(A.whtOut, false), typedWithheld(A.whtIn, true), typedWithheld(A.loan, true)]).toEqual([true, false, false, false]);
    expect(withholdingLineProblem({ ...A.whtOut, code: "2310", name: "Withholding tax payable" }, true)).toBeNull();
    expect(withholdingLineProblem({ ...A.whtIn, code: "1250", name: "Withholding tax receivable" }, true))
      .toBe("A line on 1250 Withholding tax receivable is never below zero: it is tax you paid in advance. Tax you withhold from a supplier goes on the withholding tax payable account.");
    expect(withholdingLineProblem(A.whtIn, false)).toBeNull();
    expect(withholdingLineProblem(A.loan, true)).toBeNull();
    expect([lineKind(A.whtOut), lineKind(A.whtIn)]).toEqual(["settlement", "settlement"]);
    expect(takesTax(A.whtIn)).toBe(false);
  });

  it("keeps the inventory account for a supplier credit and a supplier's usual account, never income for a supplier", () => {
    expect(allowed("credit")).toEqual([...allowed("bill").slice(0, 10), "inventory", "incomeTax"]);
    expect(allowed("supplier")).toEqual(["expense", "cogs", "fixed", "prepaid", "rentDeposit", "accrued", "loan", "wages", "drawings", "inventory", "incomeTax"]);
  });

  it("keeps orders, requisitions, claims and products to costs", () => {
    expect(allowed("cost")).toEqual(["expense", "cogs", "fixed", "prepaid"]);
  });

  it("never offers an archived account or one kept in another currency", () => {
    expect(mayUse({ ...A.accrued, is_active: false }, "bill", "ETB")).toBe(false);
    expect(mayUse({ ...A.prepaid, currency: "USD" }, "bill", "ETB")).toBe(false);
    expect(mayUse({ ...A.prepaid, currency: "ETB" }, "bill", "ETB")).toBe(true);
  });
});

describe("what a line is to the books", () => {
  it("counts an accrual as a cost and a loan or drawings as a settlement", () => {
    expect(["expense", "fixed", "accrued", "loan", "drawings", "rentDeposit", "sales"].map((n) => lineKind(A[n as Name])))
      .toEqual(["cost", "cost", "cost", "settlement", "settlement", "settlement", "income"]);
    expect(takesTax(A.accrued)).toBe(true);
    expect(takesTax(A.loan)).toBe(false);
  });

  it("groups the Category list costs first", () => {
    const groups = lineGroups([{ id: "l", type: "liability" }, { id: "e", type: "expense" }, { id: "q", type: "equity" }, { id: "x" }]);
    expect(groups.map((g) => [g.label, g.accounts.map((a) => a.id)])).toEqual([["Expenses", ["e", "x"]], ["Liabilities", ["l"]], ["Equity", ["q"]]]);
  });
});
