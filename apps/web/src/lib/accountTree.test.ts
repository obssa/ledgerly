import { describe, expect, it } from "vitest";
import { inTreeOrder, treeLabel } from "./accountTree";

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

  it("indents the label with spaces a list keeps", () => {
    expect(treeLabel({ code: "1160", name: "Savings", depth: 1 })).toBe("    1160 Savings");
    expect(treeLabel({ code: "1100", name: "Bank" })).toBe("1100 Bank");
  });
});
