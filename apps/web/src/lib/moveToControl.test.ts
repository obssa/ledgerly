import { describe, expect, it } from "vitest";
import { moveHref, moveNote } from "./moveToControl";

const payable = { account: { code: "20001", name: "Global CARS dealers" }, side: "payable" as const, label: "Accounts payable", direction: "credit" as const };

describe("what a move to the control account says it does", () => {
  it("says the amount, the sub-account, whose account and that nothing is applied yet", () => {
    expect(moveNote(payable, "1,000,000.00", "Global CARS dealers"))
      .toBe("This posts one journal entry: 1,000,000.00 leaves 20001 and goes on Global CARS dealers' account under Accounts payable. It is not applied to a bill yet.");
  });

  it("speaks of the supplier until one is chosen, and of the amount until one is typed", () => {
    expect(moveNote(payable, "", null)).toBe("This posts one journal entry: The amount leaves 20001 and goes on the supplier's account under Accounts payable. It is not applied to a bill yet.");
  });

  it("says an amount owed is paid like an invoice", () => {
    expect(moveNote({ account: { code: "11001", name: "Old balances" }, side: "receivable", label: "Accounts receivable", direction: "owed" }, "500", "Kaldi Cafe"))
      .toBe("This posts one journal entry: 500.00 leaves 11001 and goes on Kaldi Cafe's account under Accounts receivable. It is owed by the customer and is paid like an invoice.");
  });

  it("links to the form", () => {
    expect(moveHref("a b")).toBe("/accounts/a%20b/move");
  });
});
