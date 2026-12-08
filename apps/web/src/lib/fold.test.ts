import { describe, expect, it } from "vitest";
import type { BalanceSheet, BalanceSheetAccount, BalanceSheetGroup, TrialBalanceRow } from "./api";
import { balanceSheetLines } from "./compareLines";
import { foldUnion, isHidden, withCollapse } from "./fold";
import { pickCollapse, trialBalanceTree, type Collapse } from "./trialTree";

// Office costs 6900 > Printing 6910 > Toner 6911 (a parent inside a parent), and the bank.
const tb = (o: Partial<TrialBalanceRow> & { account_id: string; code: string }): TrialBalanceRow =>
  ({ name: o.code, type: "expense", parent_id: null, debit: "0.00", credit: "0.00", has_activity: true, ...o });
const rows = [
  tb({ account_id: "bank", code: "1010", name: "Bank", type: "asset", credit: "57.00" }),
  tb({ account_id: "office", code: "6900", name: "Office costs", debit: "5.00" }),
  tb({ account_id: "print", code: "6910", name: "Printing", parent_id: "office", debit: "40.00" }),
  tb({ account_id: "toner", code: "6911", name: "Toner", parent_id: "print", debit: "12.00" }),
  tb({ account_id: "post", code: "6920", name: "Postage", parent_id: "office", debit: "3.00" }),
];

const layout: BalanceSheetGroup[] = [
  { key: "assets", label: "Assets", children: [
    { key: "current_assets", label: "Current assets", children: [{ key: "bank_and_cash", label: "Bank and cash", children: [] }] },
    { key: "fixed_assets", label: "Fixed assets", children: [] },
  ] },
  { key: "liabilities", label: "Liabilities", children: [{ key: "long_term_liabilities", label: "Long-term liabilities", children: [] }] },
  { key: "equity", label: "Equity", children: [] },
];
const acc = (o: Partial<BalanceSheetAccount> & { account_id: string; code: string; group: string; amount: string }): BalanceSheetAccount =>
  ({ name: o.code, type: "asset", parent_id: null, has_activity: true, ...o });
const sheet: BalanceSheet = {
  sections: { assets: [], liabilities: [], equity: [] }, layout,
  accounts: [
    acc({ account_id: "bank", code: "1100", name: "Bank account", group: "bank_and_cash", amount: "1000.00" }),
    acc({ account_id: "cbe", code: "11001", name: "CBE", group: "bank_and_cash", amount: "300.00", parent_id: "bank" }),
    acc({ account_id: "eq", code: "1520", name: "Equipment", group: "fixed_assets", amount: "0.00" }),
    acc({ account_id: "roaster", code: "1521", name: "Roaster", group: "fixed_assets", amount: "450.00", parent_id: "eq" }),
    acc({ account_id: "loan", code: "2500", name: "Loan", type: "liability", group: "long_term_liabilities", amount: "0.00" }),
    acc({ account_id: "cap", code: "3000", name: "Share capital", type: "equity", group: "equity", amount: "1500.00" }),
  ],
  equation: { assets: "1750.00", liabilities: "0.00", equity: "1500.00", profit_to_date: "250.00", liabilities_and_equity: "1750.00", difference: "0.00", balanced: true },
};

const shown = <T,>(lines: { line: T; hiders: string[]; variantOf?: string }[], c: Collapse) => lines.filter((l) => !isHidden(l, c)).map((l) => l.line);

describe("folding in place", () => {
  it("shows on the trial balance exactly the lines the page would draw for every fold", () => {
    const build = (c: Collapse) => trialBalanceTree([rows], c);
    const union = foldUnion(build, (l) => `${l.kind}-${l.account_id}${l.folded ? "-folded" : ""}`,
      (l) => (l.parent && l.kind === "account" ? { key: l.code, folded: l.folded } : undefined));
    expect(new Set(union.map((l) => l.id)).size).toBe(union.length);
    for (const v of ["", "all", "6900", "6910", "6900,6910"]) expect(shown(union, pickCollapse(v)), v).toEqual(build(pickCollapse(v)));
    // A parent's folded line sits just before its open one.
    const i = union.findIndex((l) => l.variantOf === "6910");
    expect(union[i + 1].id).toBe("account-print");
  });

  it("shows on the balance sheet exactly the lines the page would draw for every fold, sections included", () => {
    const build = (c: Collapse) => balanceSheetLines([sheet], c);
    const union = foldUnion(build, (l) => `${l.key}${l.fold?.folded ? ":folded" : ""}`, (l) => l.fold);
    expect(new Set(union.map((l) => l.id)).size).toBe(union.length);
    for (const v of ["", "all", "g.assets", "g.fixed_assets", "1520", "1100", "g.fixed_assets,1520", "g.current_assets,1100", "g.liabilities,g.equity"]) {
      expect(shown(union, pickCollapse(v)), v).toEqual(build(pickCollapse(v)));
    }
  });

  it("keeps what is folded in the links that leave the page", () => {
    expect(withCollapse("/reports/export/trial-balance?as_of=2026-12-08", "6900", "self")).toBe("/reports/export/trial-balance?as_of=2026-12-08&collapse=6900");
    expect(withCollapse("/reports/export/trial-balance?as_of=2026-12-08&collapse=6900", undefined, "self")).toBe("/reports/export/trial-balance?as_of=2026-12-08");
    const ledger = `/reports/general-ledger?${new URLSearchParams({ account_code: "6910", back: "/reports/trial-balance?as_of=2026-12-08&collapse=6900" })}`;
    const back = new URLSearchParams(withCollapse(ledger, "all", "back").split("?")[1]).get("back");
    expect(back).toBe("/reports/trial-balance?as_of=2026-12-08&collapse=all");
    expect(withCollapse("/reports/general-ledger?account_code=1", "all", "back")).toBe("/reports/general-ledger?account_code=1");
  });
});
