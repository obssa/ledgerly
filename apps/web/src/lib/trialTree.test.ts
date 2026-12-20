import { describe, expect, it } from "vitest";
import type { TrialBalanceRow } from "./api";
import { PERIOD_GROSS, balanceSide, collapseParam, parentCodes, periodResults, pickCollapse, pickShowCodes, pickTbMode, pickTbRows, toggleCollapse, trialBalanceTree } from "./trialTree";

const row = (o: Partial<TrialBalanceRow> & { account_id: string; code: string }): TrialBalanceRow => ({
  name: o.code, type: "expense", parent_id: null, debit: "0.00", credit: "0.00", has_activity: true, ...o,
});

// Office costs 6900 (5.00 of its own), Printing 6910 under it (40.00), Toner 6911 under Printing (12.00), a refund
// credited to Printing at the second date, and the bank.
const first = [
  row({ account_id: "bank", code: "1010", name: "Bank", type: "asset", credit: "57.00" }),
  row({ account_id: "office", code: "6900", name: "Office costs", debit: "5.00" }),
  row({ account_id: "print", code: "6910", name: "Printing", parent_id: "office", debit: "40.00" }),
  row({ account_id: "toner", code: "6911", name: "Toner", parent_id: "print", debit: "12.00" }),
];
const second = [
  row({ account_id: "bank", code: "1010", name: "Bank", type: "asset", debit: "50.00" }),
  row({ account_id: "print", code: "6910", name: "Printing", parent_id: "office", credit: "50.00" }),
];

describe("trialBalanceTree", () => {
  it("puts each sub-account under its parent, with the parent's total after them", () => {
    const lines = trialBalanceTree([first]);
    expect(lines.map((l) => [l.kind, l.name, l.depth, l.values])).toEqual([
      ["account", "Bank", 0, ["0.00", "57.00"]],
      ["account", "Office costs", 0, ["5.00", "0.00"]],
      ["account", "Printing", 1, ["40.00", "0.00"]],
      ["account", "Toner", 2, ["12.00", "0.00"]],
      ["total", "Total Printing", 1, ["52.00", "0.00"]],
      ["total", "Total Office costs", 0, ["57.00", "0.00"]],
    ]);
    expect(lines.filter((l) => l.parent).map((l) => l.code)).toEqual(["6900", "6910", "6910", "6900"]);
    expect(parentCodes(lines)).toEqual(["6900", "6910"]);
  });

  it("folds a parent into one line of its total, or every parent", () => {
    const one = trialBalanceTree([first], pickCollapse("6910"));
    expect(one.map((l) => [l.name, l.values, l.folded])).toEqual([
      ["Bank", ["0.00", "57.00"], false],
      ["Office costs", ["5.00", "0.00"], false],
      ["Printing", ["52.00", "0.00"], true],
      ["Total Office costs", ["57.00", "0.00"], false],
    ]);
    const all = trialBalanceTree([first], pickCollapse("all"));
    expect(all.map((l) => [l.name, l.values])).toEqual([["Bank", ["0.00", "57.00"]], ["Office costs", ["57.00", "0.00"]]]);
  });

  it("nets a total to one side, and leaves a date with nothing for an account blank", () => {
    const lines = trialBalanceTree([first, second]);
    const total = lines.find((l) => l.name === "Total Office costs")!;
    // 57.00 debit at the first date; at the second, Printing's 50.00 credit alone.
    expect(total.values).toEqual(["57.00", "0.00", "0.00", "50.00"]);
    expect(lines.find((l) => l.name === "Toner")!.values).toEqual(["12.00", "0.00", null, null]);
  });

  it("lists a sub-account whose parent is missing at the top, and survives a loop", () => {
    expect(trialBalanceTree([[row({ account_id: "a", code: "1", parent_id: "gone" })]]).map((l) => [l.code, l.depth])).toEqual([["1", 0]]);
    const loop = trialBalanceTree([[row({ account_id: "a", code: "1", parent_id: "b" }), row({ account_id: "b", code: "2", parent_id: "a" })]]);
    expect(loop.length).toBeLessThanOrEqual(4);
  });
});

describe("the options", () => {
  it("reads rows, codes and folded parents, and drops what is not a code", () => {
    expect([pickTbRows(undefined), pickTbRows("active"), pickTbRows("non_zero"), pickTbRows("x")]).toEqual(["all", "active", "non_zero", "all"]);
    expect([pickShowCodes(undefined), pickShowCodes("hide")]).toEqual([true, false]);
    expect([...pickCollapse("6900,<b>,6910").codes]).toEqual(["6900", "6910"]);
    expect(collapseParam(pickCollapse(""))).toBeUndefined();
    expect(collapseParam(pickCollapse("all"))).toBe("all");
  });

  it("toggles one parent, and unfolding one of all folds the others", () => {
    expect(collapseParam(toggleCollapse(pickCollapse(""), "6900", ["6900", "6910"]))).toBe("6900");
    expect(collapseParam(toggleCollapse(pickCollapse("6900"), "6900", ["6900", "6910"]))).toBeUndefined();
    expect(collapseParam(toggleCollapse(pickCollapse("all"), "6900", ["6900", "6910"]))).toBe("6910");
  });
});

describe("the trial balance for a period", () => {
  // Printing 6910 under Office costs 6900: 40.00 brought forward, 30.00 bought and 5.00 given back in the period.
  // Office costs has 5.00 of its own brought forward and a 2.00 credit in the period.
  const period = [
    row({ account_id: "bank", code: "1010", name: "Bank", type: "asset", opening_debit: "0.00", opening_credit: "45.00", period_debit: "7.00", period_credit: "30.00", credit: "68.00" }),
    row({ account_id: "office", code: "6900", name: "Office costs", opening_debit: "5.00", opening_credit: "0.00", period_debit: "0.00", period_credit: "2.00", debit: "3.00" }),
    row({ account_id: "print", code: "6910", name: "Printing", parent_id: "office", opening_debit: "40.00", opening_credit: "0.00", period_debit: "30.00", period_credit: "5.00", debit: "65.00" }),
  ];

  it("lines up the balance brought forward, the period and the balance at the end", () => {
    const lines = trialBalanceTree(periodResults(period), undefined, PERIOD_GROSS);
    expect(lines.map((l) => [l.kind, l.name, l.values])).toEqual([
      ["account", "Bank", ["0.00", "45.00", "7.00", "30.00", "0.00", "68.00"]],
      ["account", "Office costs", ["5.00", "0.00", "0.00", "2.00", "3.00", "0.00"]],
      ["account", "Printing", ["40.00", "0.00", "30.00", "5.00", "65.00", "0.00"]],
      // The parent with its sub-account: balances net, the period's debits and credits each added up as they stand.
      ["total", "Total Office costs", ["45.00", "0.00", "30.00", "7.00", "68.00", "0.00"]],
    ]);
  });

  it("folds a parent into one line with the same figures as its total", () => {
    const folded = trialBalanceTree(periodResults(period), pickCollapse("6900"), PERIOD_GROSS);
    expect(folded.map((l) => [l.name, l.folded, l.values])).toEqual([
      ["Bank", false, ["0.00", "45.00", "7.00", "30.00", "0.00", "68.00"]],
      ["Office costs", true, ["45.00", "0.00", "30.00", "7.00", "68.00", "0.00"]],
    ]);
  });

  it("without the period's flag nets every pair, as at a date", () => {
    expect(trialBalanceTree(periodResults(period)).at(-1)?.values).toEqual(["45.00", "0.00", "23.00", "0.00", "68.00", "0.00"]);
  });

  it("shows a balance as one figure with its side", () => {
    expect(balanceSide("68.00", "0.00")).toEqual({ amount: "68.00", side: "Dr" });
    expect(balanceSide("0.00", "45.00")).toEqual({ amount: "45.00", side: "Cr" });
    expect(balanceSide("10.00", "12.50")).toEqual({ amount: "2.50", side: "Cr" });
    expect(balanceSide("0.00", "0.00")).toBeNull();
    expect(balanceSide(null, null)).toBeNull();
  });

  it("is asked for by mode=period, and nothing else", () => {
    expect(pickTbMode("period")).toBe("period");
    expect(pickTbMode(undefined)).toBe("date");
    expect(pickTbMode("anything")).toBe("date");
  });
});
