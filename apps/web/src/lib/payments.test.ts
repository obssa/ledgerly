import { describe, expect, it } from "vitest";
import { allocateOldestFirst, paymentBody, paymentTotals, settleProblem as problemOf, suggestedWithholding, withholdingBasis, withholdingHint, withholdingRate } from "./payments";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("paymentBody", () => {
  it("sends the header and only the invoices with an amount", () => {
    expect(paymentBody(form([
      ["contact_id", "c1"], ["account_id", "bank"], ["payment_date", "2026-11-10"], ["method", "cheque"], ["currency", "ETB"],
      ["amount", "1,115.50"], ["withholding", "34.50"], ["fee", "0"], ["reference", ""],
      ["alloc:i1", "1,150.00"], ["alloc:i2", ""], ["alloc:i3", "0.00"],
    ]))).toEqual({
      contact_id: "c1", account_id: "bank", payment_date: "2026-11-10", method: "cheque", currency: "ETB",
      amount: "1115.50", withholding: "34.50", allocations: [{ invoice_id: "i1", amount: "1150.00" }],
    });
  });
});

describe("allocateOldestFirst", () => {
  it("settles the oldest invoices first and stops when the money runs out", () => {
    expect(allocateOldestFirst("1500", ["1000.00", "300.00", "800.00"])).toEqual(["1000.00", "300.00", "200.00"]);
    expect(allocateOldestFirst("50", ["100.00", "100.00"])).toEqual(["50.00", ""]);
    expect(allocateOldestFirst("", ["100.00"])).toEqual([""]);
  });
});

describe("paymentTotals", () => {
  it("counts the tax withheld as part of what the payment settles, and shows the credit left over", () => {
    expect(paymentTotals("970", "30", ["900.00", "50"])).toEqual({ settles: "1000.00", allocated: "950.00", credit: "50.00" });
    expect(paymentTotals("abc", "", ["1"])).toEqual({ settles: "0.00", allocated: "1.00", credit: "-1.00" });
  });
});

describe("withholding on a payment made", () => {
  it("is worked out on the pre-VAT share of what is paid on each bill, as goods and services", () => {
    // 23,000.00 bill of which 20,000.00 before VAT; paying all of it, and half of a 1,150.00 bill (1,000.00 before VAT).
    expect(withholdingBasis(["23000", "575"], [{ subtotal: "20000.00", total: "23000.00" }, { subtotal: "1000.00", total: "1150.00" }]))
      .toEqual({ goods: "0.00", services: "20500.00" });
    expect(withholdingBasis(["", "0"], [{ subtotal: "100.00", total: "115.00" }, { subtotal: "1.00", total: "0.00" }])).toEqual({ goods: "0.00", services: "0.00" });
    // 22,000.00 + VAT = 25,300.00, 17,000.00 of it goods; 10,000.00 paid: 8,695.65 before VAT, 6,719.36 goods (as the API's WithholdingBase).
    expect(withholdingBasis(["10000"], [{ subtotal: "22000.00", goods_subtotal: "17000.00", total: "25300.00" }])).toEqual({ goods: "6719.36", services: "1976.29" });
    // A service of 15,000.00 + VAT and a loan repaid, 30,000.00, on one bill: only the service is bought (purchase_subtotal).
    expect(withholdingBasis(["47250"], [{ subtotal: "45000.00", purchase_subtotal: "15000.00", total: "47250.00" }])).toEqual({ goods: "0.00", services: "15000.00" });
  });

  const ET = { rate: "0.030000", goods_above: "20000.00", services_above: "10000.00" };

  it("holds goods and services each against its own threshold, at the rate, half-cents up", () => {
    expect(suggestedWithholding(ET, { goods: "0.00", services: "20500.00" })).toBe("615.00");
    expect(suggestedWithholding(ET, { goods: "0.00", services: "10000.00" })).toBe("");
    expect(suggestedWithholding(ET, { goods: "0.00", services: "10000.50" })).toBe("300.02");
    // Goods between the two thresholds: nothing (the services threshold does not apply to them).
    expect(suggestedWithholding(ET, { goods: "15000.00", services: "0.00" })).toBe("");
    expect(suggestedWithholding(ET, { goods: "20000.01", services: "0.00" })).toBe("600.00");
    // Mixed: only the part above its own threshold is withheld on.
    expect(suggestedWithholding(ET, { goods: "15000.00", services: "12000.00" })).toBe("360.00");
    expect(suggestedWithholding(ET, { goods: "25000.00", services: "4000.00" })).toBe("750.00");
    expect(suggestedWithholding(ET, { goods: "25000.00", services: "12000.00" })).toBe("1110.00");
    expect(suggestedWithholding({ ...ET, rate: null }, { goods: "50000.00", services: "50000.00" })).toBe("");
    expect(suggestedWithholding({ ...ET, goods_above: null }, { goods: "50000.00", services: "0.00" })).toBe("");
  });

  it("shows the rate of the tax withheld over its base before VAT", () => {
    const p = (v: string) => BigInt(v.replace(".", ""));
    expect(withholdingRate(p("600.00"), p("20000.00"))).toBe("3");     // the base before VAT: the rate applied
    expect(withholdingRate(p("600.00"), p("23000.00"))).toBe("2.61");  // what the certificate showed on the total with VAT
    expect(withholdingRate(p("399.13"), p("13304.34"))).toBe("3");
    expect(withholdingRate(p("75.00"), p("1000.00"))).toBe("7.5");
    expect(withholdingRate(p("10.00"), p("0.00"))).toBe("0");
  });

  it("says what the payment is and what is suggested", () => {
    expect(withholdingHint({ ...ET, code: "WHT3" }, { goods: "15000.00", services: "0.00" }))
      .toBe("WHT3: 3% of the price before VAT. This payment: goods 15,000.00, services 0.00; within the thresholds, nothing to withhold.");
    expect(withholdingHint({ ...ET, code: "WHT3" }, { goods: "0.00", services: "20500.00" }))
      .toBe("WHT3: 3% of the price before VAT. This payment: goods 0.00, services 20,500.00; suggested 615.00.");
  });
});

describe("paymentBody for a payment made", () => {
  it("names bills and keeps the withholding certificate", () => {
    const f = new FormData();
    for (const [k, v] of [["contact_id", "s1"], ["amount", "22,400.00"], ["withholding", "600"], ["withholding_certificate", " WHT-12 "], ["alloc:b1", "23,000"], ["alloc:b2", ""]]) f.append(k, v);
    expect(paymentBody(f, "bill")).toMatchObject({ amount: "22400.00", withholding: "600", withholding_certificate: "WHT-12", allocations: [{ bill_id: "b1", amount: "23000" }] });
  });
});

describe("cheque numbers", () => {
  it("are sent for a cheque and left out for any other method", () => {
    const base: [string, string][] = [["contact_id", "s1"], ["account_id", "bank"], ["payment_date", "2026-11-10"], ["currency", "ETB"], ["amount", "50"], ["cheque_number", "000101"]];
    expect(paymentBody(form([...base, ["method", "cheque"]]), "bill")).toMatchObject({ method: "cheque", cheque_number: "000101" });
    expect(paymentBody(form([...base, ["method", "bank_transfer"]]), "bill")).not.toHaveProperty("cheque_number");
  });
});


describe("a payment says what it settles", () => {
  it("refuses an empty Settle column while invoices are open", () => {
    expect(problemOf(["", ""], 2, false, "invoice")).toMatch(/Fill in the Settle column/);
    expect(problemOf(["0", "0.00"], 2, false, "bill")).toMatch(/Fill in the Pay column/);
  });
  it("accepts a settled amount, a deliberate credit, or nothing open", () => {
    expect(problemOf(["", "1,150.00"], 2, false, "invoice")).toBeNull();
    expect(problemOf(["", ""], 2, true, "invoice")).toBeNull();
    expect(problemOf([], 0, false, "invoice")).toBeNull();
  });
});

describe("a payment through an account in another currency", () => {
  it("offers accounts in the payment's currency first, then the company's, never a third", async () => {
    const { paymentAccounts } = await import("./payments");
    const accounts = [{ id: "birr", currency: null }, { id: "eur", currency: "EUR" }, { id: "usd", currency: "USD" }];
    expect(paymentAccounts(accounts, "USD", "ETB").map((a) => a.id)).toEqual(["usd", "birr"]);
    expect(paymentAccounts(accounts, "ETB", "ETB").map((a) => a.id)).toEqual(["birr"]);
  });

  it("lists the accounts in a third currency after them, greyed with why (27 Dec 2026)", async () => {
    const { paymentAccountChoices } = await import("./payments");
    const accounts = [{ id: "birr", currency: null }, { id: "eur", currency: "EUR" }, { id: "usd", currency: "USD" }];
    const usd = paymentAccountChoices(accounts, "USD", "ETB");
    expect(usd.usable.map((a) => a.id)).toEqual(["usd", "birr"]);
    expect(usd.listed.map((a) => a.id)).toEqual(["usd", "birr", "eur"]);
    expect(usd.refused).toEqual({ eur: "Kept in EUR: a payment in USD goes through an account in USD or ETB. Move money between currencies with a transfer." });
    const birr = paymentAccountChoices(accounts, "ETB", "ETB");
    expect(birr.listed.map((a) => a.id)).toEqual(["birr", "eur", "usd"]);
    expect(birr.refused.usd).toBe("Kept in USD: a payment in ETB goes through an account in ETB. Move money between currencies with a transfer.");
  });

  it("works out the bank's rate from what the account moved", async () => {
    const { bankRate } = await import("./payments");
    expect(bankRate("14000", "100")).toBe("140.000000");
    expect(bankRate("31,000.00".replace(/,/g, ""), "200")).toBe("155.000000");
    expect(bankRate("100", "3")).toBe("33.333333");
    expect(bankRate("", "100")).toBeNull();
    expect(bankRate("100", "0")).toBeNull();
  });

  it("lets a contact be paid in their own currency, their open documents' or the company's", async () => {
    const { paymentCurrencies } = await import("./payments");
    expect(paymentCurrencies(null, [{ currency: "USD" }, { currency: "USD" }], "ETB", ["USD"])).toEqual(["USD", "ETB"]);
    expect(paymentCurrencies("USD", [], "ETB", ["USD"])).toEqual(["USD", "ETB"]);
    expect(paymentCurrencies(null, [], "ETB", [])).toEqual(["ETB"]);
    expect(paymentCurrencies("GBP", [], "ETB", ["USD"])).toEqual(["ETB"]);   // a currency turned off is not offered
  });
});

describe("open in more than one currency", () => {
  const invoice = (currency: string, amount_due: string, due_date: string | null, issue_date = "2026-10-01") => ({ currency, amount_due, due_date, issue_date });
  const journal = (currency: string, open: string, due_date: string | null, date = "2026-09-01") => ({ currency, open, due_date, date });

  it("counts and totals what is open in each other currency, in the order of the choices", async () => {
    const { openAmounts, otherCurrencies } = await import("./payments");
    const open = openAmounts(
      [invoice("ETB", "500.00", "2026-11-01"), invoice("USD", "1000.00", "2026-11-05"), invoice("EUR", "10.00", null), invoice("USD", "200.50", null)],
      [journal("USD", "0.25", null), journal("GBP", "75.00", "2026-12-01")],
    );
    expect(otherCurrencies(open, "ETB", ["ETB", "USD", "EUR"])).toEqual([
      { currency: "USD", count: 3, documents: 2, journals: 1, total: "1200.75" },
      { currency: "EUR", count: 1, documents: 1, journals: 0, total: "10.00" },
      { currency: "GBP", count: 1, documents: 0, journals: 1, total: "75.00" },   // not a choice: after them
    ]);
    // Exact decimals, never floats: 0.1 + 0.2 is 0.30.
    expect(otherCurrencies(openAmounts([invoice("USD", "0.10", null), invoice("USD", "0.20", null)]), "ETB")[0].total).toBe("0.30");
    expect(otherCurrencies(open, "USD", ["ETB", "USD", "EUR"]).map((o) => o.currency)).toEqual(["ETB", "EUR", "GBP"]);
    // Nothing owed, or only in the form's own currency: nothing to point at.
    expect(otherCurrencies(openAmounts([invoice("USD", "0.00", null), invoice("ETB", "5.00", null)]), "ETB", ["ETB", "USD"])).toEqual([]);
  });

  it("says what is open in another currency, with the right words", async () => {
    const { otherCurrencyText, openElsewhere } = await import("./payments");
    expect(otherCurrencyText({ currency: "USD", count: 2, documents: 2, journals: 0, total: "1200.00" }, "invoice")).toBe("2 invoices, USD 1,200.00");
    expect(otherCurrencyText({ currency: "USD", count: 2, documents: 1, journals: 1, total: "300.00" }, "bill")).toBe("1 bill and 1 amount owed by journal, USD 300.00");
    expect(otherCurrencyText({ currency: "EUR", count: 2, documents: 0, journals: 2, total: "50.00" }, "bill")).toBe("2 amounts owed by journal, EUR 50.00");
    expect(otherCurrencyText({ currency: "EUR", count: 1, documents: 0, journals: 1, total: "5.00" }, "invoice")).toBe("1 amount owed by journal, EUR 5.00");
    const o = (currency: string, count: number) => ({ currency, count, documents: count, journals: 0, total: "1.00" });
    expect(openElsewhere([o("ETB", 2)])).toBe("2 are open in ETB");
    expect(openElsewhere([o("ETB", 1), o("EUR", 3)])).toBe("1 is open in ETB and 3 in EUR");
    expect(openElsewhere([o("ETB", 1), o("EUR", 3), o("GBP", 1)])).toBe("1 is open in ETB, 3 in EUR and 1 in GBP");
    expect(openElsewhere([])).toBe("");
  });

  it("opens a payment on a currency with something open", async () => {
    const { openAmounts, openingCurrency } = await import("./payments");
    const choices = ["ETB", "USD", "EUR"];
    const onlyUsd = openAmounts([invoice("USD", "1200.00", "2026-12-01")]);
    // A customer in birr whose only open invoices are in dollars opens on dollars, not on an empty birr list.
    expect(openingCurrency(choices, onlyUsd, "ETB")).toBe("USD");
    // The address wins when it names a choice (any case); a currency not offered is ignored.
    expect(openingCurrency(choices, onlyUsd, "ETB", "eur")).toBe("EUR");
    expect(openingCurrency(choices, onlyUsd, "ETB", "GBP")).toBe("USD");
    // The contact's own currency when something is open in it, even if something else is older.
    const both = openAmounts([invoice("USD", "10.00", "2026-01-01"), invoice("ETB", "10.00", "2026-06-01")]);
    expect(openingCurrency(choices, both, "ETB")).toBe("ETB");
    // No own currency: the open item due first, journals' amounts too (no due date: its date).
    expect(openingCurrency(choices, both, null)).toBe("USD");
    expect(openingCurrency(choices, openAmounts([invoice("USD", "10.00", "2026-03-01")], [journal("EUR", "5.00", null, "2026-02-01")]), null)).toBe("EUR");
    // Nothing open: the first choice, as before.
    expect(openingCurrency(choices, [], "ETB")).toBe("ETB");
    expect(openingCurrency(choices, openAmounts([invoice("USD", "0.00", null)]), null)).toBe("ETB");
    expect(openingCurrency([], [], null)).toBeUndefined();
  });
});
