import { describe, expect, it } from "vitest";
import { blankDepositLine, cleanAmount, depositLinesBody, depositLinesFrom, depositTotals, moneyKind, moneyLineNote, newDepositLine, rowOfSentLine, soundsLikeCapital } from "./deposit";

const line = (more: Partial<ReturnType<typeof newDepositLine>>) => ({ ...newDepositLine(), ...more });

describe("bank deposit form", () => {
  it("adds the payments chosen and the other funds, less the cash back", () => {
    const t = depositTotals(["300.00", "195.00"], [line({ account_id: "eq", amount: "1,000.50" }), line({ account_id: "fee", amount: "-20" }), line({})], "20");
    expect(t).toEqual({ payments: "495.00", other: "980.50", cashBack: "20.00", total: "1455.50" });
  });

  it("counts nothing for an amount that is not one yet", () => {
    expect(depositTotals([], [line({ amount: "12a" }), line({ amount: "-" })], "")).toEqual({ payments: "0.00", other: "0.00", cashBack: "0.00", total: "0.00" });
    expect(cleanAmount(" 1 200.5 ")).toBe("1200.5");
    expect(cleanAmount("1.234")).toBeNull();
  });

  it("sends only the lines with something in them, numbered as the API will number them", () => {
    const rows = [line({}), line({ account_id: "eq", amount: "50", description: " Owner put in ", contact_id: "c1" }), line({}), line({ account_id: "loan", amount: "25" })];
    expect(depositLinesBody(rows)).toEqual([
      { account_id: "eq", amount: "50", description: "Owner put in", contact_id: "c1" },
      { account_id: "loan", amount: "25" },
    ]);
    expect(rowOfSentLine(rows, 1)).toBe(rows[3].key);
    expect(rowOfSentLine(rows, 2)).toBeNull();
    expect(blankDepositLine(rows[0])).toBe(true);
  });

  it("opens an edit with the deposit's other lines, not its payments", () => {
    const back = depositLinesFrom([
      { kind: "payment", contact_id: "c1", account: null, description: null, method: "cheque", reference: "CHQ-1", amount: "300.00", location_id: null, class_id: null, project_id: null },
      { kind: "other", contact_id: null, account: { id: "eq" }, description: "Owner put in", method: "cash", reference: null, amount: "125000.00", location_id: "hq", class_id: null, project_id: null },
    ]);
    expect(back).toHaveLength(1);
    // Grouped as a typed amount is, and sent back without the commas.
    expect(back[0]).toMatchObject({ account_id: "eq", description: "Owner put in", method: "cash", amount: "125,000.00", location_id: "hq", contact_id: "" });
    expect(depositLinesBody(back)[0].amount).toBe("125000.00");
  });
});

describe("a deposit line from another money account", () => {
  const nib = { code: "11003", name: "NIB current", subtype: "bank", system_key: null };
  const cbe = { name: "CBE current" };

  it("knows a bank, wallet or cash account, and not undeposited funds or an ordinary account", () => {
    expect(moneyKind(nib)).toBe("bank");
    expect(moneyKind({ subtype: "mobile_money" })).toBe("mobile_money");
    expect(moneyKind({ subtype: "cash" })).toBe("cash");
    expect(moneyKind({ subtype: "cash", system_key: "undeposited_funds" })).toBeNull();
    expect(moneyKind({ subtype: null })).toBeNull();
    expect(moneyKind({ subtype: "toString" })).toBeNull();
    expect(moneyKind(undefined)).toBeNull();
  });

  it("says money from another bank moves between the company's own accounts, and points capital to the capital account", () => {
    expect(moneyLineNote(nib, cbe, "capital")).toEqual({
      text: "11003 is a bank account: this moves money from NIB current to CBE current. For money between your banks, use", transfer: true,
      capital: "For money the owner put in, choose the owner's capital account.",
    });
    expect(moneyLineNote(nib, undefined, "")).toMatchObject({ text: expect.stringContaining("to the deposit account."), capital: null });
    expect(moneyLineNote({ ...nib, subtype: "mobile_money", code: "1150", name: "Telebirr" }, cbe, "")?.text)
      .toBe("1150 is a wallet account: this moves money from Telebirr to CBE current. For money between your accounts, use");
  });

  it("calls cash from a cash account banked, without offering a transfer", () => {
    expect(moneyLineNote({ code: "1000", name: "Cash on hand", subtype: "cash" }, cbe, "Till 2")).toEqual({ text: "Cash from 1000 Cash on hand banked.", transfer: false, capital: null });
    expect(moneyLineNote({ code: "3000", name: "Owner's capital", subtype: null }, cbe, "capital")).toBeNull();
  });

  it("hears capital in the words owners use", () => {
    for (const d of ["capital", "Owner's money", "owner put in", "Investment by Abebe", "CAPITAL injection"]) expect(soundsLikeCapital(d)).toBe(true);
    for (const d of ["", "Till 2", "Refund from supplier", "Loan from the bank"]) expect(soundsLikeCapital(d)).toBe(false);
  });
});
