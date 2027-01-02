import { describe, expect, it } from "vitest";
import { allocateOldestFirst, alreadyWithheld, paymentBody, paymentTotals, settleProblem as problemOf, suggestedWithholding, withholdingBasis, withholdingHint, withholdingRate } from "./payments";
import { exchangeNote, exchangeOnPayment, movedAt, rateSum, shortRate } from "./payments";
import { allocationBlock, allocationCheck, allocationNote, amountFollowing, applyDefault, applyProblem, keepLabel, keepsLeft, keptLeftOver, paymentAcknowledge } from "./payments";
import { baseStands, fromBase, howPaid, inBase, movedByRows, otherCurrencyGuess, paymentInFull, type PaymentSaid } from "./payments";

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

  it("sends the company's payment method with its kind, and the kind alone when none is chosen (173)", () => {
    const base: [string, string][] = [["contact_id", "c1"], ["account_id", "bank"], ["payment_date", "2026-12-28"], ["method", "mobile_money"], ["currency", "ETB"], ["amount", "2,500.00"]];
    expect(paymentBody(form([...base, ["payment_method_id", "pm-telebirr"]]))).toMatchObject({ method: "mobile_money", payment_method_id: "pm-telebirr", amount: "2500.00" });
    expect(paymentBody(form([...base, ["payment_method_id", ""]]))).not.toHaveProperty("payment_method_id");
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

  it("leaves out a bill that carries its own tax withheld, and says which", () => {
    // BILL-7 withheld 600.00 on its own date: paying the 22,400.00 left suggests nothing more; the other bill still counts.
    const bills = [
      { number: "BILL-7", reference: null, subtotal: "20000.00", total: "23000.00", withholding: "600.00" },
      { number: "BILL-8", reference: "SUP-44", subtotal: "1000.00", total: "1150.00", withholding: "0.00" },
    ];
    expect(withholdingBasis(["22400", "1150"], bills)).toEqual({ goods: "0.00", services: "1000.00" });
    expect(withholdingBasis(["22400", ""], bills)).toEqual({ goods: "0.00", services: "0.00" });
    expect(alreadyWithheld(["22400", "1150"], bills)).toBe("BILL-7 already has tax withheld on it, so nothing more is suggested for it.");
    // Only while it is being paid, by the supplier's own number when there is one, and several in one sentence.
    expect(alreadyWithheld(["", "1150"], bills)).toBe("");
    expect(alreadyWithheld(["1", "1"], [{ number: "BILL-7", withholding: "600.00" }, { number: "BILL-9", reference: "SUP-45", withholding: "30.00" }]))
      .toBe("BILL-7 and SUP-45 already have tax withheld on them, so nothing more is suggested for them.");
    expect(alreadyWithheld(["1", "1", "1", "1", "1"], ["A", "B", "C", "D", "E"].map((number) => ({ number, withholding: "1.00" }))))
      .toBe("A, B, C and 2 more already have tax withheld on them, so nothing more is suggested for them.");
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
    expect(usd.refused).toEqual({ eur: "Kept in EUR: a payment in USD goes through an account in USD or ETB." });
    const birr = paymentAccountChoices(accounts, "ETB", "ETB");
    expect(birr.listed.map((a) => a.id)).toEqual(["birr", "eur", "usd"]);
    expect(birr.refused.usd).toBe("Kept in USD: a payment in ETB goes through an account in ETB.");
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

// Step 3 (27 Dec 2026): the rate is filled in, the birr amount is worked out from it, and the exchange difference shows
// before saving. The figures are those of the API's PaymentReceivedTest and PaymentMadeTest, so both sides agree.
describe("a payment in another currency", () => {
  it("works out what a birr account moved from the rate, to the cent, half up, as the ledger books it", () => {
    expect(movedAt("100", "140.123456")).toBe("14012.35");
    expect(movedAt("1,000.00", "132.5")).toBe("132500.00");
    expect(movedAt("50", "155.5")).toBe("7775.00");
    expect(movedAt("", "140")).toBeNull();
    expect(movedAt("10", "")).toBeNull();
    expect(movedAt("10", "1.1234567")).toBeNull();   // more than 6 decimals: the API refuses it too
    expect(movedAt("10", "0")).toBeNull();
  });

  it("writes a rate as people read it, and the payment as a sum", () => {
    expect(shortRate("131.250000")).toBe("131.25");
    expect(shortRate("134.523333")).toBe("134.523333");
    expect(shortRate("140")).toBe("140.00");
    expect(rateSum({ amount: "1,000.00", currency: "USD", rate: "132.5", base: "ETB" })).toBe("USD 1,000.00 × 132.50 = ETB 132,500.00");
    expect(rateSum({ amount: "1000", currency: "USD", rate: "132.12346", base: "ETB", moved: "132,123.46", fromMoved: true }))
      .toBe("ETB 132,123.46 for USD 1,000.00: 132.12346 for 1 USD");
    expect(rateSum({ amount: "", currency: "USD", rate: "132.5", base: "ETB" })).toBeNull();
  });

  it("shows the gain or loss the payment's entry will book, line by line as the API posts it", () => {
    const invoice = [{ amount: "100", rate: "134.523333" }];
    // Only the rate typed: 14,012.35 into the birr bank against 13,452.33 receivable.
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "", withholding: "", rate: "140.123456", moved: "14012.35", settled: invoice })).toBe(56002n);
    // 14,000.00 received for 100 USD less a 2 USD fee at 140: the bank gets 13,720.00, the gain is still 547.67.
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "2", withholding: "", rate: "140.000000", moved: "14000", settled: invoice })).toBe(54767n);
    // Into a dollar account, at the rate alone.
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "", withholding: "", rate: "140", moved: null, settled: invoice })).toBe(54767n);
    // A 50 USD bill at 150 paid from the birr bank at 155.5: a loss of 275.00.
    expect(exchangeOnPayment({ direction: "out", amount: "50", fee: "", withholding: "", rate: "155.5", moved: "7775.00", settled: [{ amount: "50", rate: "150" }] })).toBe(-27500n);
    // What is not allocated stays at the payment's rate: no difference.
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "", withholding: "", rate: "140", moved: null, settled: [] })).toBe(0n);
    // Not worked out while something is missing, or more is allocated than the payment settles.
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "", withholding: "", rate: "", moved: null, settled: invoice })).toBeNull();
    expect(exchangeOnPayment({ direction: "in", amount: "100", fee: "", withholding: "", rate: "140", moved: "", settled: invoice })).toBeNull();
    expect(exchangeOnPayment({ direction: "in", amount: "50", fee: "", withholding: "", rate: "140", moved: null, settled: invoice })).toBeNull();
  });

  it("says what the difference comes from", () => {
    expect(exchangeNote(56002n, "ETB", [{ number: "INV-11-2026-0001", amount: "100", rate: "134.523333" }], "invoice"))
      .toBe("Exchange gain ETB 560.02: INV-11-2026-0001 was entered at 134.523333.");
    expect(exchangeNote(-27500n, "ETB", [{ number: "B-1", amount: "30", rate: "150.000000" }, { number: "B-2", amount: "20", rate: "150" }, { number: "B-3", amount: "", rate: "151" }], "bill"))
      .toBe("Exchange loss ETB 275.00: the bills were entered at 150.00.");
    expect(exchangeNote(100n, "ETB", [{ number: "B-1", amount: "30", rate: "150" }, { number: "B-2", amount: "20", rate: "151.25" }], "bill"))
      .toBe("Exchange gain ETB 1.00: each bill is settled at the rate it was entered at (150.00, 151.25).");
    expect(exchangeNote(0n, "ETB", [{ number: "B-1", amount: "30", rate: "150" }], "bill")).toBeNull();
    expect(exchangeNote(500n, "ETB", [{ number: "B-1", amount: "", rate: "150" }], "bill")).toBeNull();
  });
});

describe("allocated against received, while typing", () => {
  const rows = (...typed: [string, string][]) => typed.map(([owed, t], i) => ({ label: `INV-000${i + 1}`, owed, typed: t }));

  it("is even, under or over, and names a row typed above what it owes", () => {
    const even = allocationCheck("970", "30", rows(["1000", "1000"]));
    expect(even).toMatchObject({ received: "970.00", withheld: "30.00", settles: "1000.00", allocated: "1000.00", left: "0.00", state: "even", rowsOver: [] });
    expect(allocationCheck("1,500", "", rows(["1000", "1000"]))).toMatchObject({ left: "500.00", state: "under" });
    const over = allocationCheck("100", "", rows(["3000", "3000.01"], ["50", "50"]));
    expect(over).toMatchObject({ allocated: "3050.01", left: "-2950.01", state: "over" });
    expect(over.rowsOver).toEqual([{ index: 0, text: "INV-0001 owes only 3,000.00." }]);
    expect(allocationCheck("", "", [])).toMatchObject({ settles: "0.00", state: "even" });
  });

  it("says what happens to money left over, and what is too much", () => {
    const under = allocationCheck("2500", "", rows(["500", "500"]));
    expect(allocationNote(under, "ETB", "invoice", "Abebe Trading")).toEqual({ tone: "warn",
      text: "ETB 2,000.00 is not allocated. Saved like this it becomes a credit for Abebe Trading, and their balance shows ETB 2,000.00 credit until it is used." });
    expect(allocationNote(under, "ETB", "bill", "Selam Supplies")).toEqual({ tone: "warn",
      text: "ETB 2,000.00 is not allocated. Saved like this it becomes an advance to Selam Supplies, and their balance shows ETB 2,000.00 advance until it is used." });
    const over = allocationCheck("1000", "", rows(["2000", "1500"]));
    expect(allocationNote(over, "ETB", "invoice", "Abebe Trading")).toEqual({ tone: "bad", text: "ETB 500.00 more is allocated than was received. Lower an allocation or raise the amount." });
    expect(allocationNote(over, "USD", "bill", "Selam Supplies", true)?.text).toBe("USD 500.00 more is allocated than was paid and withheld. Lower an allocation or raise the amount.");
    expect(allocationNote(allocationCheck("500", "", rows(["500", "500"])), "ETB", "invoice", "A")).toBeNull();
  });

  it("keeps money left over only when ticked for at least that much, and keeps Save off until then", () => {
    const under = allocationCheck("2500", "", rows(["500", "500"]));
    expect(keepLabel(under, "ETB", "invoice")).toBe("Keep ETB 2,000.00 as a credit");
    expect(keepLabel(under, "ETB", "bill")).toBe("Keep ETB 2,000.00 as an advance");
    expect(keepsLeft(under, null)).toBe(false);
    expect(keepsLeft(under, "2000.00")).toBe(true);
    expect(keepsLeft(under, "1999.99")).toBe(false);   // more left than was ticked: asked again
    expect(keepsLeft(allocationCheck("500", "", rows(["500", "500"])), "10.00")).toBe(false);

    expect(allocationBlock(under, null, "invoice")).toBe("Allocate the rest, or tick Keep as a credit.");
    expect(allocationBlock(under, null, "bill")).toBe("Allocate the rest, or tick Keep as an advance.");
    expect(allocationBlock(under, "2000", "invoice")).toBeNull();
    expect(allocationBlock(allocationCheck("100", "", rows(["50", "60"])), null, "invoice")).toBe("INV-0001 owes only 50.00.");
    expect(allocationBlock(allocationCheck("100", "", rows(["500", "200"])), null, "invoice")).toBe("More is allocated than the payment settles.");
    expect(allocationBlock(allocationCheck("200", "", rows(["500", "200"])), null, "invoice")).toBeNull();
  });

  it("follows the allocations until an amount is typed, less the tax withheld", () => {
    expect(amountFollowing("1000.00", "30")).toBe("970.00");
    expect(amountFollowing("12500.00", "")).toBe("12,500.00");
    expect(amountFollowing("0.00", "")).toBe("");
    expect(amountFollowing("20.00", "30")).toBe("");
  });

  it("starts the tick set for what an edited payment, or a draft saved ticked, left over", () => {
    expect(keptLeftOver(null, true)).toBeNull();
    expect(keptLeftOver({ amount: "1500", allocations: [{ amount: "1000" }] }, true)).toBe("500.00");
    expect(keptLeftOver({ amount: "1500", allocations: [{ amount: "1000" }] }, false)).toBeNull();
    expect(keptLeftOver({ amount: "1500", withholding: "30", allocations: [{ amount: "1000" }], items: [{ amount: "30" }], acknowledge: ["unallocated"] }, false)).toBe("500.00");
    expect(keptLeftOver({ amount: "1000", allocations: [{ amount: "1000" }] }, true)).toBeNull();
  });

  it("limits what is applied to what is left and to what the document owes", () => {
    expect(applyProblem("600", "500", "1000", "INV-0003")).toBe("Only 500.00 is left to apply.");
    expect(applyProblem("400", "500", "300", "INV-0003")).toBe("INV-0003 owes only 300.00.");
    expect(applyProblem("1,000", "2000", null, "")).toBeNull();
    expect(applyProblem("2,000.01", "2000", null, "")).toBe("Only 2,000.00 is left to apply.");
    expect(applyDefault("500", "300")).toBe("300.00");
    expect(applyDefault("1500", "3000")).toBe("1,500.00");
  });

  it("confirms money left over only when the tick is set, beside what an edit confirmed", () => {
    expect(paymentAcknowledge(form([]))).toEqual({});
    expect(paymentAcknowledge(form([["keep_as_credit", "on"]]))).toEqual({ acknowledge: ["unallocated"] });
    expect(paymentAcknowledge(form([["acknowledge", "matched"], ["keep_as_credit", "on"]]))).toEqual({ acknowledge: ["matched", "unallocated"] });
    expect(paymentAcknowledge(form([["acknowledge", "closed_period"]]))).toEqual({ acknowledge: ["closed_period"] });
  });
});

describe("a payment in another currency, said in both", () => {
  it("names the currency in what a row owes, on a form that shows one", () => {
    const over = allocationCheck("100", "", [{ label: "BILL-0031", owed: "1000", typed: "150000" }], "USD");
    expect(over.rowsOver).toEqual([{ index: 0, text: "BILL-0031 owes only USD 1,000.00." }]);
    expect(allocationBlock(over, null, "bill")).toBe("BILL-0031 owes only USD 1,000.00.");
  });

  it("says how what is open in another currency is paid", () => {
    expect(howPaid("USD", "ETB", "bill")).toBe("This payment does not pay them: switch, and pay them from an account in USD or ETB.");
    expect(howPaid("ETB", "ETB", "bill")).toBe("This payment does not pay them: switch, and pay them from an account in ETB.");
    expect(howPaid("USD", "ETB", "invoice")).toBe("This payment does not settle them: switch, and receive for them into an account in USD or ETB.");
  });

  it("reads an amount in the company's currency as the payment's, and says one in the other", () => {
    expect(fromBase("150000", "150")).toBe("1000.00");
    expect(fromBase("75,000.00", "150.000000")).toBe("500.00");
    expect(fromBase("100", "3")).toBe("33.33");
    expect(fromBase("2", "3")).toBe("0.67");   // half up, as the ledger rounds
    expect(fromBase("", "150")).toBeNull();
    expect(fromBase("100", "")).toBeNull();
    expect(fromBase("100", "0")).toBeNull();
    expect(inBase("30", "150", "ETB")).toBe("= ETB 4,500.00");
    expect(inBase("", "150", "ETB")).toBeNull();
    expect(inBase("30", "", "ETB")).toBeNull();
  });

  it("catches a figure that only fits when read in the company's currency", () => {
    const usd = { rate: "150", currency: "USD", base: "ETB" };
    expect(otherCurrencyGuess({ typed: "150,000", limit: "1000", ...usd })).toEqual({ text: "If 150,000.00 is ETB, that is USD 1,000.00.", use: "1,000.00", label: "Use USD 1,000.00" });
    expect(otherCurrencyGuess({ typed: "75000", limit: "1000", ...usd })?.label).toBe("Use USD 500.00");
    expect(otherCurrencyGuess({ typed: "900", limit: "1000", ...usd })).toBeNull();      // within what it owes: nothing to ask
    expect(otherCurrencyGuess({ typed: "150000", limit: "1000", ...usd, rate: "" })).toBeNull();   // no rate yet
    expect(otherCurrencyGuess({ typed: "300000", limit: "1000", ...usd })).toBeNull();   // too much in birr as well
    expect(otherCurrencyGuess({ typed: "0.50", limit: "0.10", ...usd })).toBeNull();     // less than a cent: nothing to offer
    expect(otherCurrencyGuess({ typed: "150000", limit: "0", ...usd })).toBeNull();      // nothing owed to compare with
    expect(otherCurrencyGuess({ typed: "1500", limit: "1000", rate: "1", currency: "ETB", base: "ETB" })).toBeNull();   // the company's own currency
  });

  it("keeps a figure typed in the company's currency while its row still holds what it gave", () => {
    expect(baseStands({ base: "75,250", gives: "501.67" }, "501.67")).toBe(true);
    expect(baseStands({ base: "75,250", gives: "501.67" }, "400")).toBe(false);   // the row's own amount was typed over
    expect(baseStands(undefined, "501.67")).toBe(false);
  });

  it("adds up what the account moved from the figures typed in the company's currency", () => {
    // One bill, typed in birr: the bank's amount is exactly what was typed.
    expect(movedByRows([{ amount: "501.67", base: "75,250" }], "", "0.00", "150")).toBe("75250.00");
    // Another bill at the rate, what is not allocated at the rate, less the tax withheld at the rate.
    expect(movedByRows([{ amount: "501.67", base: "75,250" }, { amount: "100", base: null }], "10", "20.00", "150")).toBe("91750.00");
    expect(movedByRows([{ amount: "500", base: null }], "", "0", "150")).toBeNull();     // nothing typed in birr
    expect(movedByRows([{ amount: "", base: "75000" }], "", "0", "150")).toBeNull();     // the row was emptied
    expect(movedByRows([{ amount: "500", base: "75000" }], "", "0", "")).toBeNull();     // no rate for the rest
    expect(movedByRows([{ amount: "10", base: "1500" }], "10", "0", "150")).toBeNull();  // all of it withheld: nothing moves
  });

  it("states the payment in full above the save bar", () => {
    const paid: PaymentSaid = { direction: "out", currency: "USD", base: "ETB", noun: "bill", settled: [{ label: "BILL-0031", amount: "500" }],
      amount: "500", withholding: "", fee: "", rate: "150", moved: "75000.00", accountName: "CBE Birr" };
    expect(paymentInFull(paid)).toBe("Pays USD 500.00 of BILL-0031 · ETB 75,000.00 leaves CBE Birr at 150.00");
    expect(paymentInFull({ ...paid, moved: null, accountName: "Dollar account" }))
      .toBe("Pays USD 500.00 of BILL-0031 · USD 500.00 leaves Dollar account, booked at 150.00 (ETB 75,000.00)");
    expect(paymentInFull({ ...paid, settled: [{ label: "BILL-0031", amount: "400" }, { label: "BILL-0032", amount: "" }] }))
      .toBe("Pays USD 400.00 of BILL-0031, and USD 100.00 kept as an advance · ETB 75,000.00 leaves CBE Birr at 150.00");
    expect(paymentInFull({ ...paid, settled: [] })).toBe("Pays USD 500.00 as an advance · ETB 75,000.00 leaves CBE Birr at 150.00");
    expect(paymentInFull({ ...paid, amount: "485", withholding: "15", fee: "2", moved: "72750.00" }))
      .toBe("Pays USD 500.00 of BILL-0031 · USD 15.00 (ETB 2,250.00) withheld · ETB 72,750.00 leaves CBE Birr at 150.00 · plus the bank's fee of USD 2.00 (ETB 300.00)");
    expect(paymentInFull({ ...paid, direction: "in", noun: "invoice", settled: [{ label: "INV-0012", amount: "300" }, { label: "INV-0013", amount: "200" }], fee: "5", rate: "151.5", moved: "75750.00", accountName: "" }))
      .toBe("Receives USD 500.00 for 2 invoices · ETB 75,750.00 reaches the account at 151.50 · less the bank's fee of USD 5.00 (ETB 757.50)");
    expect(paymentInFull({ ...paid, direction: "in", noun: "invoice", settled: [] })).toBe("Receives USD 500.00 as a credit · ETB 75,000.00 reaches CBE Birr at 150.00");

    expect(paymentInFull({ ...paid, currency: "ETB" })).toBeNull();    // the company's own currency: nothing to translate
    expect(paymentInFull({ ...paid, rate: "" })).toBeNull();
    expect(paymentInFull({ ...paid, amount: "" })).toBeNull();
    expect(paymentInFull({ ...paid, moved: "0" })).toBeNull();
    expect(paymentInFull({ ...paid, settled: [{ label: "BILL-0031", amount: "600" }] })).toBeNull();   // over-allocated: the note above says so
  });
});
