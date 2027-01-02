import { describe, expect, it } from "vitest";
import {
  ADD_CUSTOMER, ADD_SUPPLIER, addsName, withName, type DepositName, amountsAreOf, bankedBad, bankedBody, blankDepositLine, cleanAmount, depositablePayments, depositInBase, depositLineTax, depositLinesBody, depositLinesFrom, depositTotals, exchangeDifference, moneyKind,
  moneyLineNote, newDepositLine, paymentAmount, refusedForDeposit, rowOfSentLine, soundsLikeCapital, waitingElsewhereNote,
} from "./deposit";

const line = (more: Partial<ReturnType<typeof newDepositLine>>) => ({ ...newDepositLine(), ...more });

describe("bank deposit form", () => {
  it("adds the payments chosen and the other funds, less the cash back", () => {
    const t = depositTotals(["300.00", "195.00"], [line({ account_id: "eq", amount: "1,000.50" }), line({ account_id: "fee", amount: "-20" }), line({})], "20");
    expect(t).toEqual({ payments: "495.00", other: "980.50", subtotal: "1475.50", taxes: [], tax: "0.00", cashBack: "20.00", total: "1455.50" });
  });

  it("counts nothing for an amount that is not one yet", () => {
    expect(depositTotals([], [line({ amount: "12a" }), line({ amount: "-" })], "")).toEqual({ payments: "0.00", other: "0.00", subtotal: "0.00", taxes: [], tax: "0.00", cashBack: "0.00", total: "0.00" });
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

  it("keeps a line's own payment method, and sends it with its kind (173)", () => {
    const back = depositLinesFrom([
      { kind: "other", contact_id: null, account: { id: "eq" }, description: "Owner put in", method: "mobile_money", payment_method_id: "pm-telebirr", reference: null, amount: "5000.00", location_id: null, class_id: null, project_id: null },
      { kind: "other", contact_id: null, account: { id: "eq" }, description: null, method: "cash", reference: null, amount: "10.00", location_id: null, class_id: null, project_id: null },
    ]);
    expect(depositLinesBody(back)).toEqual([
      { account_id: "eq", amount: "5000.00", description: "Owner put in", method: "mobile_money", payment_method_id: "pm-telebirr" },
      { account_id: "eq", amount: "10.00", method: "cash" },
    ]);
    // A line kept in this browser before 173 has no method id: still sent, by its kind.
    const old = line({ account_id: "eq", amount: "1", method: "cheque" });
    delete old.payment_method_id;
    expect(depositLinesBody([old])).toEqual([{ account_id: "eq", amount: "1", method: "cheque" }]);
    expect(blankDepositLine(line({ payment_method_id: "pm-telebirr" }))).toBe(false);
  });
});

describe("tax codes on other money (171)", () => {
  const vat = { id: "v15", code: "VAT15", name: "VAT 15%", kind: "vat", rate: "0.150000", effective_from: "2003-01-01", effective_to: null };
  const tot = { id: "t2", code: "TOT2", name: "Turnover tax 2%", kind: "tot", rate: "0.020000", effective_from: "2003-01-01", effective_to: null };
  const rates = [vat, tot];

  it("adds the tax to amounts before tax, by rate, money taken out taking its tax off", () => {
    // 1,000.00 at VAT 15%, a 200.00 repair paid out at VAT 15%, 100.00 at turnover tax 2%, 50.00 with none; 300.00 of
    // payments and 20.00 kept back: 1,250.00 before tax, 122.00 of tax, 1,352.00 into the bank.
    const lines = [line({ account_id: "s", amount: "1,000", tax_rate_id: "v15" }), line({ account_id: "r", amount: "-200", tax_rate_id: "v15" }),
      line({ account_id: "s", amount: "100", tax_rate_id: "t2" }), line({ account_id: "e", amount: "50" }), line({})];
    expect(depositTotals(["300.00"], lines, "20", rates)).toEqual({
      payments: "300.00", other: "950.00", subtotal: "1250.00", tax: "122.00", cashBack: "20.00", total: "1352.00",
      taxes: [{ id: "v15", code: "VAT15", name: "VAT 15%", taxable: "800.00", tax: "120.00" }, { id: "t2", code: "TOT2", name: "Turnover tax 2%", taxable: "100.00", tax: "2.00" }],
    });
  });

  it("splits amounts that include tax as the API does, rounding once", () => {
    // 1,150.00 is 1,000.00 and 150.00; 0.96 is 0.83 and 0.13, where 0.83 before tax takes 0.12.
    const lines = [line({ account_id: "s", amount: "1150", tax_rate_id: "v15" }), line({ account_id: "s", amount: "0.96", tax_rate_id: "v15" })];
    const t = depositTotals([], lines, "", rates, true);
    expect([t.other, t.tax, t.total]).toEqual(["1000.83", "150.13", "1150.96"]);
    expect(depositLineTax({ amount: "0.96", tax_rate_id: "v15" }, rates, true)).toEqual({ net: 83n, tax: 13n });
    expect(depositLineTax({ amount: "0.83", tax_rate_id: "v15" }, rates, false)).toEqual({ net: 83n, tax: 12n });
    expect(depositLineTax({ amount: "-0.96", tax_rate_id: "v15" }, rates, true)).toEqual({ net: -83n, tax: -13n });
    expect(depositLineTax({ amount: "500", tax_rate_id: "" }, rates, true)).toEqual({ net: 50000n, tax: 0n });
    expect(depositLineTax({ amount: "500", tax_rate_id: "gone" }, rates, false)).toEqual({ net: 50000n, tax: 0n });
  });

  it("sends each line's tax code, and opens an edit with what was typed", () => {
    const sent = depositLinesBody([line({ account_id: "s", amount: "1,150", tax_rate_id: "v15" }), line({ account_id: "e", amount: "5" })]);
    expect(sent).toEqual([{ account_id: "s", amount: "1150", tax_rate_id: "v15" }, { account_id: "e", amount: "5" }]);
    const kept = [{ kind: "other", contact_id: null, account: { id: "s" }, description: null, method: null, reference: null, amount: "1000.00", location_id: null, class_id: null,
      project_id: null, tax_rate_id: "v15", tax_amount: "150.00" }];
    expect(depositLinesFrom(kept, true)[0]).toMatchObject({ amount: "1,150.00", tax_rate_id: "v15" });
    expect(depositLinesFrom(kept)[0]).toMatchObject({ amount: "1,000.00", tax_rate_id: "v15" });
  });

  it("Received from: the two choices that add a name, and the name listed once in its place", () => {
    expect([addsName(ADD_CUSTOMER), addsName(ADD_SUPPLIER), addsName(""), addsName("c1")]).toEqual(["customer", "supplier", null, null]);
    const names: DepositName[] = [{ id: "a", name: "Abebe", kind: "customer" }, { id: "z", name: "Zewdu", kind: "supplier" }];
    const more = withName(names, { id: "m", name: "mesfin", kind: "customer" });
    expect(more.map((n) => n.id)).toEqual(["a", "m", "z"]);
    expect(withName(more, { id: "m", name: "Mesfin Trading", kind: "customer" }).map((n) => n.name)).toEqual(["Abebe", "Mesfin Trading", "Zewdu"]);
    expect(names).toHaveLength(2);   // the list it was given is left as it was
  });

  it("a class, location or project column turned off for the form is not sent", () => {
    const lines = [line({ account_id: "eq", amount: "100", class_id: "c1", location_id: "l1", project_id: "p1", description: "Slip 12" })];
    expect(depositLinesBody(lines)[0]).toEqual({ account_id: "eq", amount: "100", description: "Slip 12", location_id: "l1", class_id: "c1", project_id: "p1" });
    expect(depositLinesBody(lines, false, ["class", "project"])[0]).toEqual({ account_id: "eq", amount: "100", description: "Slip 12", location_id: "l1" });
    expect(depositLinesBody(lines, false, ["class", "location", "project"])[0]).toEqual({ account_id: "eq", amount: "100", description: "Slip 12" });
  });

  it("out of scope of tax (182): no line sends or counts its tax code, and the choice is one of the three", () => {
    const lines = [line({ account_id: "eq", amount: "1,000", tax_rate_id: "v15" }), line({ account_id: "fee", amount: "-50" })];
    expect(depositLinesBody(lines, true)).toEqual([{ account_id: "eq", amount: "1000" }, { account_id: "fee", amount: "-50" }]);
    expect(depositLinesBody(lines)[0]).toEqual({ account_id: "eq", amount: "1000", tax_rate_id: "v15" });
    // The form counts with no rates: what is typed is what is banked, and in another currency too.
    expect(depositTotals(["500.00"], lines, "", [])).toMatchObject({ other: "950.00", subtotal: "1450.00", taxes: [], tax: "0.00", total: "1450.00" });
    expect(depositInBase([], lines, "", "156", [])).toBe("148200.00");
    expect(["exclusive", "inclusive", "out_of_scope"].map((v) => amountsAreOf(v))).toEqual(["exclusive", "inclusive", "out_of_scope"]);
    expect([amountsAreOf(undefined), amountsAreOf("gross", "inclusive"), amountsAreOf(null, "out_of_scope")]).toEqual(["exclusive", "inclusive", "out_of_scope"]);
  });

  it("values a dollar line and its tax at the rate, each rounded once, as its entry has them", () => {
    // USD 100.00 at VAT 15%, at 156: ETB 15,600.00 and 2,340.00.
    expect(depositInBase([], [line({ account_id: "s", amount: "100", tax_rate_id: "v15" })], "", "156", rates)).toBe("17940.00");
    // USD 0.03 at VAT 15% (0.0045, so no tax) and USD 0.10 (0.015, so 0.02), at 155.5: 4.67 + 15.55 + 3.11.
    expect(depositInBase([], [line({ account_id: "s", amount: "0.03", tax_rate_id: "v15" }), line({ account_id: "s", amount: "0.10", tax_rate_id: "v15" })], "", "155.5", rates)).toBe("23.33");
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
