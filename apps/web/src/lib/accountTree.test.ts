import { describe, expect, it } from "vitest";
import { accountChoices, ancestorsOf, ancestorsOfLists, inTreeOrder, treeLabel } from "./accountTree";

const a = (id: string, code: string, parent_id: string | null = null) => ({ id, code, name: id, parent_id });

describe("accounts in tree order", () => {
  it("puts each sub-account straight under its parent, a level in", () => {
    const rows = [a("cash", "1000"), a("wallet", "1150"), a("bank", "1100"), a("savings", "1160", "bank"), a("usd", "1105", "bank"), a("term", "1161", "savings")];
    expect(inTreeOrder(rows).map((r) => [r.code, r.depth])).toEqual([
      ["1000", 0], ["1100", 0], ["1105", 1], ["1160", 1], ["1161", 2], ["1150", 0],
    ]);
  });

  it("keeps an account whose parent is not listed, and one caught in a loop", () => {
    expect(inTreeOrder([a("x", "1200", "gone"), a("y", "1100")]).map((r) => [r.code, r.depth])).toEqual([["1100", 0], ["1200", 0]]);
    expect(inTreeOrder([a("p", "1", "q"), a("q", "2", "p")]).map((r) => r.code).sort()).toEqual(["1", "2"]);
  });

  it("shows a main account the list leaves out as a heading above its sub-accounts, at any depth", () => {
    const all = [a("exp", "6000"), a("office", "6100", "exp"), a("paper", "6110", "office"), a("ink", "6120", "office"), a("rent", "6200", "exp"), a("bank", "1100")];
    const listed = [all[2], all[3], all[4]];   // the parents 6000 and 6100 are not choosable here
    expect(accountChoices(listed, all).map((r) => [r.code, r.depth, r.heading])).toEqual([
      ["6000", 0, true], ["6100", 1, true], ["6110", 2, false], ["6120", 2, false], ["6200", 1, false],
    ]);
    // Without a list to find them in, the listed accounts stand on their own.
    expect(accountChoices(listed).map((r) => [r.code, r.depth, r.heading])).toEqual([["6110", 0, false], ["6120", 0, false], ["6200", 0, false]]);
  });

  it("finds each missing ancestor once, and only those", () => {
    const all = [a("exp", "6000"), a("office", "6100", "exp"), a("paper", "6110", "office"), a("ink", "6120", "office")];
    expect(ancestorsOf([all[2], all[3]], all).map((r) => r.code)).toEqual(["6100", "6000"]);
    expect(ancestorsOf([all[1], all[2]], all).map((r) => r.code)).toEqual(["6000"]);
    expect(ancestorsOf([a("x", "1", "y")], [a("y", "2", "x"), a("x", "1", "y")]).map((r) => r.code)).toEqual(["2"]);
  });

  it("keeps each list's own headings when one loader sends them for several lists", () => {
    const all = [a("ppe", "1500"), a("acc", "1590", "ppe"), a("car", "1510", "ppe")];
    // The asset list offers 1500; the accumulated depreciation list does not, so 1500 heads 1590 there.
    expect(ancestorsOf([all[0], all[2], all[1]], all)).toEqual([]);
    expect(ancestorsOfLists([[all[0], all[2]], [all[1]]], all).map((r) => r.code)).toEqual(["1500"]);
  });

  it("indents the label with spaces a list keeps", () => {
    expect(treeLabel({ code: "1160", name: "Savings", depth: 1 })).toBe("    1160 Savings");
    expect(treeLabel({ code: "1100", name: "Bank" })).toBe("1100 Bank");
  });
});
