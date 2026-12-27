import { describe, expect, it } from "vitest";
import {
  bankedBad, bankedBody, blankDepositLine, cleanAmount, depositablePayments, depositInBase, depositLinesBody, depositLinesFrom, depositTotals, exchangeDifference, moneyKind,
  moneyLineNote, newDepositLine, paymentAmount, refusedForDeposit, rowOfSentLine, soundsLikeCapital, waitingElsewhereNote,
} from "./deposit";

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

describe("a deposit in any currency (170)", () => {
  const usd = { id: "u1", currency: "USD", amount: "98.00", booked: "15190.00" };
  const usd2 = { id: "u2", currency: "USD", amount: "50.00", booked: "7700.00" };
  const etb = { id: "e1", currency: "ETB", amount: "1000.00", booked: "1000.00" };
  const etb2 = { id: "e2", currency: "ETB", amount: "500.00", booked: "500.00" };
  const eur = { id: "x1", currency: "EUR", amount: "200.00", booked: "34000.00" };
  const waiting = [etb, usd, eur, etb2, usd2];

  it("takes the payments in its own currency, and into the company's currency those in any other", () => {
    expect(depositablePayments(waiting, "USD", "ETB")).toEqual({ here: [usd, usd2], cross: [], elsewhere: [etb, eur, etb2] });
    expect(depositablePayments(waiting, "ETB", "ETB")).toEqual({ here: [etb, etb2], cross: [usd, eur, usd2], elsewhere: [] });
  });

  it("names what waits in other currencies, the company's first, and where it goes", () => {
    expect(waitingElsewhereNote([etb, eur, etb2], "ETB")).toBe(
      "Also waiting in other currencies: ETB 1,500.00 (2 payments), EUR 200.00 (1 payment). Deposit them into an account in their own currency, or into one in ETB for what the bank gave.");
    expect(waitingElsewhereNote([etb], "ETB")).toBe("Also waiting in other currencies: ETB 1,000.00 (1 payment). Deposit them into an account in ETB.");
    expect(waitingElsewhereNote([], "ETB")).toBeNull();
  });

  it("counts a payment in another currency at what the bank gave, else at what it was booked at", () => {
    expect(paymentAmount(usd, "USD", {})).toBe("98.00");
    expect(paymentAmount(usd, "ETB", {})).toBe("15190.00");
    expect(paymentAmount(usd, "ETB", { u1: "15,800" })).toBe("15,800");
    expect(paymentAmount(etb, "ETB", { e1: "5" })).toBe("1000.00");
    const t = depositTotals([etb, usd].map((p) => paymentAmount(p, "ETB", { u1: "15,800" })), [], "");
    expect(t.payments).toBe("16800.00");
    expect(exchangeDifference([etb, usd], "ETB", { u1: "15,800" })).toBe("610.00");
    expect(exchangeDifference([usd], "ETB", { u1: "15000" })).toBe("-190.00");
    expect(exchangeDifference([usd], "ETB", {})).toBe("0.00");
  });

  it("sends what the bank gave for each payment in another currency, and refuses nothing or less", () => {
    expect(bankedBody([etb, usd, eur], "ETB", { u1: "15,800.00", e1: "1" })).toEqual({ u1: "15800.00", x1: "34000.00" });
    expect(bankedBody([usd], "USD", { u1: "1" })).toEqual({});
    expect(bankedBad(usd, "ETB", { u1: "0" })).toBe(true);
    expect(bankedBad(usd, "ETB", { u1: "-5" })).toBe(true);
    expect(bankedBad(usd, "ETB", { u1: "12a" })).toBe(true);
    expect(bankedBad(usd, "ETB", { u1: " " })).toBe(false);
    expect(bankedBad(usd, "USD", { u1: "0" })).toBe(false);
  });

  it("puts a dollar deposit in the company's currency as the API books it", () => {
    // USD 98.00 booked at 15,190.00; USD 50.00 of other money and USD 20.00 cash back at 156.
    const lines = [line({ account_id: "eq", amount: "50" }), line({})];
    expect(depositTotals(["98.00"], lines, "20").total).toBe("128.00");
    expect(depositInBase(["15190.00"], lines, "20", "156")).toBe("19870.00");
    // Each amount rounded once to the cent: 0.01 × 155.5 is 1.555, so 1.56; −0.01 is −1.56.
    expect(depositInBase([], [line({ account_id: "a", amount: "0.01" })], "", "155.5")).toBe("1.56");
    expect(depositInBase([], [line({ account_id: "a", amount: "-0.01" })], "", "155.5")).toBe("-1.56");
    expect(depositInBase(["15190.00"], lines, "20", "")).toBeNull();
    expect(depositInBase(["15190.00"], lines, "20", "0")).toBeNull();
  });

  it("greys the accounts kept in a third currency, saying why", () => {
    const accounts = [{ id: "a", currency: "ETB" }, { id: "b", currency: "USD" }, { id: "c", currency: "EUR" }, { id: "d", currency: null }];
    expect(refusedForDeposit(accounts, "USD", "ETB")).toEqual({
      c: "Kept in EUR: a deposit in USD takes accounts in USD or ETB. Move money between currencies with a transfer.",
    });
    expect(refusedForDeposit(accounts, "ETB", "ETB")).toEqual({
      b: "Kept in USD: a deposit in ETB takes accounts in ETB. Move money between currencies with a transfer.",
      c: "Kept in EUR: a deposit in ETB takes accounts in ETB. Move money between currencies with a transfer.",
    });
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
