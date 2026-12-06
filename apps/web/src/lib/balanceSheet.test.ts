import { describe, expect, it } from "vitest";
import type { BalanceSheet, BalanceSheetAccount, BalanceSheetGroup } from "./api";
import { shows } from "./compare";
import { balanceSheetFolds, balanceSheetLines, lineCells } from "./compareLines";
import { pickCollapse } from "./trialTree";

const layout: BalanceSheetGroup[] = [
  { key: "assets", label: "Assets", children: [
    { key: "current_assets", label: "Current assets", children: [
      { key: "bank_and_cash", label: "Bank and cash", children: [] },
      { key: "accounts_receivable", label: "Accounts receivable", children: [] },
      { key: "other_current_assets", label: "Other current assets", children: [] },
    ] },
    { key: "fixed_assets", label: "Fixed assets", children: [] },
    { key: "other_assets", label: "Other assets", children: [] },
  ] },
  { key: "liabilities", label: "Liabilities", children: [
    { key: "current_liabilities", label: "Current liabilities", children: [
      { key: "accounts_payable", label: "Accounts payable", children: [] },
      { key: "other_current_liabilities", label: "Other current liabilities", children: [] },
    ] },
    { key: "long_term_liabilities", label: "Long-term liabilities", children: [] },
  ] },
  { key: "equity", label: "Equity", children: [] },
];

const acc = (o: Partial<BalanceSheetAccount> & { account_id: string; code: string; group: string; amount: string }): BalanceSheetAccount =>
  ({ name: o.code, type: "asset", parent_id: null, has_activity: true, ...o });

// Bank 1,000; Equipment 1520 with Roaster 1521 (600) and Grinder 1522 (150) under it; an unused loan; capital 1,500;
// profit to date 250.
const sheet = (accounts: BalanceSheetAccount[]): BalanceSheet => ({
  sections: { assets: [], liabilities: [], equity: [] }, accounts, layout,
  equation: { assets: "1750.00", liabilities: "0.00", equity: "1500.00", profit_to_date: "250.00", liabilities_and_equity: "1750.00", difference: "0.00", balanced: true },
});
const accounts = [
  acc({ account_id: "bank", code: "1100", name: "Bank account", group: "bank_and_cash", amount: "1000.00" }),
  acc({ account_id: "eq", code: "1520", name: "Equipment", group: "fixed_assets", amount: "0.00" }),
  acc({ account_id: "roaster", code: "1521", name: "Roaster", group: "fixed_assets", amount: "600.00", parent_id: "eq" }),
  acc({ account_id: "grinder", code: "1522", name: "Grinder", group: "fixed_assets", amount: "150.00", parent_id: "eq" }),
  acc({ account_id: "loan", code: "2500", name: "Loans payable", type: "liability", group: "long_term_liabilities", amount: "0.00", has_activity: false }),
  acc({ account_id: "cap", code: "3000", name: "Share capital", type: "equity", group: "equity", amount: "1500.00" }),
];

describe("the balance sheet in its groups", () => {
  it("puts each account in its group, sub-accounts under their parent, with every total", () => {
    const lines = balanceSheetLines([sheet(accounts)]).filter(shows);
    expect(lines.map((l) => [l.label, l.depth ?? null, l.values[0]])).toEqual([
      ["Assets", 0, null],
      ["Current assets", 1, null],
      ["Bank and cash", 2, null],
      ["Bank account", 3, "1000.00"],
      ["Total bank and cash", 2, "1000.00"],
      ["Total current assets", 1, "1000.00"],
      ["Fixed assets", 1, null],
      ["Equipment", 2, "0.00"],
      ["Roaster", 3, "600.00"],
      ["Grinder", 3, "150.00"],
      ["Total Equipment", 2, "750.00"],
      ["Total fixed assets", 1, "750.00"],
      ["Total assets", 0, "1750.00"],
      ["Liabilities", 0, null],
      ["Long-term liabilities", 1, null],
      ["Loans payable", 2, "0.00"],
      ["Total long-term liabilities", 1, "0.00"],
      ["Total liabilities", 0, "0.00"],
      ["Equity", 0, null],
      ["Share capital", 1, "1500.00"],
      ["Profit for the year, not yet closed", 1, "250.00"],
      ["Total equity", 0, "1750.00"],
      ["Total liabilities and equity", null, "1750.00"],
    ]);
    // A parent's total drills into it with its sub-accounts; an account into its own.
    expect(lines.find((l) => l.label === "Total Equipment")).toMatchObject({ code: "1520", subs: true, drill: true });
    expect(lines.find((l) => l.label === "Roaster")).toMatchObject({ code: "1521", drill: true });
    expect(lines.find((l) => l.label === "Roaster")?.subs).toBeUndefined();
  });

  it("folds a group or a parent into one line, or everything below the three sections", () => {
    const parent = balanceSheetLines([sheet(accounts)], pickCollapse("1520")).filter(shows);
    expect(parent.find((l) => l.label === "Equipment")).toMatchObject({ values: ["750.00"], subs: true, fold: { key: "1520", folded: true } });
    expect(parent.some((l) => l.label === "Roaster")).toBe(false);

    const group = balanceSheetLines([sheet(accounts)], pickCollapse("g.current_assets")).filter(shows);
    expect(group.find((l) => l.label === "Current assets")).toMatchObject({ kind: "total", values: ["1000.00"], fold: { key: "g.current_assets", folded: true } });
    expect(group.some((l) => l.label === "Bank account")).toBe(false);

    const all = balanceSheetLines([sheet(accounts)], pickCollapse("all")).filter(shows).map((l) => l.label);
    expect(all).toEqual(["Assets", "Current assets", "Fixed assets", "Total assets", "Liabilities", "Long-term liabilities", "Total liabilities",
      "Equity", "Share capital", "Profit for the year, not yet closed", "Total equity", "Total liabilities and equity"]);
    expect(balanceSheetFolds(balanceSheetLines([sheet(accounts)]))).toEqual(["g.current_assets", "g.bank_and_cash", "g.fixed_assets", "1520", "g.long_term_liabilities"]);
  });

  it("joins the dates by account, and the file has the same lines, indented, with or without codes", () => {
    const earlier = sheet([acc({ account_id: "bank", code: "1100", name: "Bank account", group: "bank_and_cash", amount: "400.00" })]);
    const lines = balanceSheetLines([sheet(accounts), earlier]);
    expect(lines.find((l) => l.label === "Bank account")?.values).toEqual(["1000.00", "400.00"]);
    expect(lines.find((l) => l.label === "Roaster")?.values).toEqual(["600.00", null]);

    const cells = lineCells(balanceSheetLines([sheet(accounts)]), ["30/11/2026"], "none", undefined, "Account", false);
    expect(cells[0]).toEqual(["Account", "30/11/2026"]);
    expect(cells).toContainEqual(["            Roaster", "600.00"]);
    expect(lineCells(balanceSheetLines([sheet(accounts)]), ["30/11/2026"], "none")).toContainEqual(["1521", "            Roaster", "600.00"]);
  });

  it("falls back to the flat sections from an API without groups", () => {
    const flat: BalanceSheet = { sections: { assets: [{ code: "1100", name: "Bank", amount: "10.00" }], liabilities: [], equity: [] },
      equation: { assets: "10.00", liabilities: "0.00", equity: "10.00", profit_to_date: "0.00", liabilities_and_equity: "10.00", difference: "0.00", balanced: true } };
    expect(balanceSheetLines([flat]).filter(shows).map((l) => l.label)).toEqual(["Assets", "Bank", "Total assets", "Liabilities", "Equity", "Total equity", "Total liabilities and equity"]);
  });
});
