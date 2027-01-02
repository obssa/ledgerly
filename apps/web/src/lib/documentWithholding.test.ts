import { describe, expect, it } from "vitest";
import { creditWithheldOf, creditWithholding, documentBasis, isGoods, linesOfSaved, NOTHING_BOUGHT, percentOf, savedWithheld, suggestedLine, typedName, wasTyped, withheldAmount, withheldAt, withheldProblem, withheldRows, withholdingsJson, workLine, workWithholding,
  type WithheldLine } from "./documentWithholding";
import { suggestedWithholding, withholdingHint, withholdingOn } from "./payments";
import { parse } from "./decimal";
import { savedTotals } from "../components/DocumentTotals";

// Ethiopia's pack (ET.json): 3% of the price before VAT, goods above 20,000, services above 10,000.
const ET = { rate: "0.03", goods_above: "20000.00", services_above: "10000.00", code: "WHT3" };
// The company's withholding taxes, as the pack gives them.
const TAXES = [
  { id: "w3", code: "WHT3", name: "Withholding tax 3% (goods and services)", rate: "0.030000" },
  { id: "w30", code: "WHT30", name: "Withholding tax 30% (supplier without TIN)", rate: "0.300000" },
];
const line = (over: Partial<WithheldLine> = {}): WithheldLine => ({ key: 1, taxRateId: "w3", base: null, amount: null, ...over });

describe("tax withheld on an expense or a cash sale (172)", () => {
  it("is always less than the total, and none from an exempt supplier", () => {
    const total = parse("2300.00");
    expect(withheldProblem("expense", 0n, total)).toBeNull();
    expect(withheldProblem("expense", parse("60.00"), total)).toBeNull();
    expect(withheldProblem("expense", parse("2300.00"), total)).toBe("The tax withheld is less than the total: the rest is what the supplier is paid.");
    expect(withheldProblem("sales_receipt", parse("2400.00"), total)).toBe("The tax withheld is less than the total: the rest is what the customer paid you.");
    expect(withheldProblem("expense", parse("60.00"), total, true)).toBe("This supplier holds a withholding exemption certificate: no tax is withheld.");
    // A customer's exemption is no reason to refuse what they withheld: it is their certificate that counts.
    expect(withheldProblem("sales_receipt", parse("60.00"), total, true)).toBeNull();
    expect(withheldAmount("1,060.50")).toBe(parse("1060.50"));
    expect(withheldAmount("-3")).toBe(0n);
  });

  it("works a line out from its tax: the rate's part of the lines before VAT, until other figures are typed (179)", () => {
    const base = parse("2000.00");
    expect(withheldAt(base, "0.03")).toBe(parse("60.00"));
    // Half a cent goes up, as the suggestion rounds: 3% of 33.50 is 1.005.
    expect(withheldAt(parse("33.50"), "0.03")).toBe(parse("1.01"));
    expect(withheldAt(base, null)).toBe(0n);
    expect([percentOf("0.030000"), percentOf("0.025"), percentOf("0.30"), percentOf(null)]).toEqual(["3%", "2.5%", "30%", ""]);

    // Nothing typed: the tax's rate on the document's lines.
    expect(workLine(line(), TAXES, base)).toMatchObject({ name: "Withholding tax 3% (goods and services)", rate: "0.030000", base, usual: parse("60.00"), amount: parse("60.00"), blank: false, problem: null });
    // Another base typed: the rate on that.
    expect(workLine(line({ base: "1,000.00" }), TAXES, base)).toMatchObject({ base: parse("1000.00"), amount: parse("30.00"), problem: null });
    // The certificate's own amount typed: it stands, and the rate's is still known, to go back to.
    expect(workLine(line({ amount: "58.00" }), TAXES, base)).toMatchObject({ usual: parse("60.00"), amount: parse("58.00"), problem: null });
    // No tax named (a rate not listed): called Tax withheld, the amount typed, a base only when one is typed.
    expect(workLine(line({ taxRateId: "", amount: "45" }), TAXES, base)).toMatchObject({ taxRateId: null, name: "Tax withheld", rate: null, base: null, usual: null, amount: parse("45.00"), problem: null });
    // A tax of another company is not among the taxes: the line names none.
    expect(workLine(line({ taxRateId: "theirs", amount: "45" }), TAXES, base).taxRateId).toBeNull();
  });

  it("leaves a line with nothing in it out, and says what is wrong with one as typed, in the API's words", () => {
    const base = parse("2000.00");
    // Before any line has an amount there is nothing to work out: not a problem yet, and not saved.
    expect(workLine(line(), TAXES, 0n)).toMatchObject({ blank: true, amount: 0n, problem: null });
    expect(workLine(line({ taxRateId: "" }), TAXES, base)).toMatchObject({ blank: true, problem: null });
    expect(workLine(line({ amount: "0" }), TAXES, base)).toMatchObject({ blank: false, at: "amount", problem: "Enter the tax withheld, above zero, or remove the line." });
    expect(workLine(line({ taxRateId: "", base: "500" }), TAXES, base).problem).toBe("Enter the tax withheld, above zero, or remove the line.");
    expect(workLine(line({ amount: "-30" }), TAXES, base).problem).toBe("The tax withheld is never below zero.");
    expect(workLine(line({ amount: "60.005" }), TAXES, base).problem).toMatch(/up to 2 decimal places/);
    expect(workLine(line({ base: "0" }), TAXES, base)).toMatchObject({ at: "base", problem: "Enter what the tax is worked out on as an amount above zero, such as 2,000.00." });
    expect(workLine(line({ base: "100", amount: "100" }), TAXES, base)).toMatchObject({ at: "amount", problem: "The tax withheld is less than the amount it is worked out on." });
  });

  it("adds the lines up, holds the whole against the total, and sends each as plain decimals", () => {
    const total = parse("2300.00");
    const lines: WithheldLine[] = [line(), line({ key: 2, taxRateId: "", amount: "15" }), line({ key: 3, taxRateId: "w30" })];
    const work = workWithholding("expense", lines, TAXES, parse("2000.00"), total);
    // 60.00 at 3%, 15.00 typed, 600.00 at 30%.
    expect(work).toMatchObject({ amount: parse("675.00"), problem: null, wrong: false });
    expect(JSON.parse(withholdingsJson(work, lines))).toEqual([
      { tax_rate_id: "w3", base: "2000.00", amount: "60.00" },
      { tax_rate_id: null, base: null, amount: "15.00" },
      { tax_rate_id: "w30", base: "2000.00", amount: "600.00" },
    ]);
    // A blank line is not sent; a line that is wrong counts for nothing and stops the save.
    const partly = [line(), line({ key: 2, taxRateId: "" }), line({ key: 3, amount: "-5" })];
    const second = workWithholding("expense", partly, TAXES, parse("2000.00"), total);
    expect(second.kept.map((l) => l.key)).toEqual([1, 3]);
    expect(second).toMatchObject({ amount: parse("60.00"), problem: null, wrong: true });
    expect(JSON.parse(withholdingsJson(second, partly))[1]).toEqual({ tax_rate_id: "w3", base: "2000.00", amount: "-5" });
    // The whole: less than the total, none from an exempt supplier.
    expect(workWithholding("expense", [line({ base: "9,000", amount: "2,300" })], TAXES, 0n, total).problem).toBe("The tax withheld is less than the total: the rest is what the supplier is paid.");
    expect(workWithholding("expense", [line()], TAXES, parse("2000.00"), total, true)).toMatchObject({ wrong: true, problem: "This supplier holds a withholding exemption certificate: no tax is withheld." });
    expect(workWithholding("sales_receipt", [line()], TAXES, parse("2000.00"), total, true).problem).toBeNull();
    expect(workWithholding("expense", [], TAXES, parse("2000.00"), total)).toMatchObject({ amount: 0n, wrong: false, kept: [] });
  });

  it("shows a row for each line under the Subtotal and what moved after the Total, which stays", () => {
    const rows = withheldRows("expense", [{ key: 1, name: "Withholding tax 3% (goods and services)", base: parse("2000.00"), amount: parse("60.00") }], parse("2300.00"));
    expect(rows).toEqual({
      rows: [{ key: "1", name: "Withholding tax 3% (goods and services)", base: parse("2000.00"), amount: parse("60.00") }],
      amount: parse("60.00"), rest: { label: "Paid to the supplier", amount: parse("2240.00") },
    });
    expect(withheldRows("sales_receipt", [{ name: "Tax withheld", base: null, amount: parse("60.00") }], parse("2300.00"))?.rest).toEqual({ label: "Received", amount: parse("2240.00") });
    expect(withheldRows("expense", [], parse("2300.00"))).toBeNull();
    // A saved expense's page shows the same rows: its total is the same 2,300.00.
    const doc = { currency: "ETB", subtotal: "2000.00", tax_total: "300.00", total: "2300.00", withholding: "75.00", withholdings: [
      { line_no: 1, tax_rate_id: "w3", name: "Withholding tax 3% (goods and services)", rate: "0.030000", base: "2000.00", amount: "60.00" },
      { line_no: 2, tax_rate_id: null, name: "Tax withheld", rate: null, base: null, amount: "15.00" },
    ] };
    const saved = savedTotals(doc, null, { withheld: savedWithheld("expense", doc) });
    expect(saved.total).toBe(parse("2300.00"));
    expect(saved.withheld?.rows.map((r) => [r.name, r.base, r.amount])).toEqual([
      ["Withholding tax 3% (goods and services)", parse("2000.00"), parse("60.00")], ["Tax withheld", null, parse("15.00")]]);
    expect(saved.withheld?.rest.amount).toBe(parse("2225.00"));
    // One saved before lines were kept: its amount as one row, Tax withheld.
    expect(savedWithheld("sales_receipt", { total: "2300.00", withholding: "60.00" })).toEqual({
      rows: [{ key: "1", name: "Tax withheld", base: null, amount: parse("60.00") }], amount: parse("60.00"), rest: { label: "Received", amount: parse("2240.00") },
    });
    expect(savedWithheld("expense", { total: "2300.00", withholding: "0.00", withholdings: [] })).toBeNull();
  });

  it("opens a saved document's lines as they were: following the tax and the document where they did, typed where they did not", () => {
    const saved = [
      { line_no: 1, tax_rate_id: "w3", name: "Withholding tax 3% (goods and services)", rate: "0.030000", base: "2000.00", amount: "60.00" },
      { line_no: 2, tax_rate_id: "w3", name: "Withholding tax 3% (goods and services)", rate: "0.030000", base: "1000.00", amount: "28.00" },
      { line_no: 3, tax_rate_id: null, name: "Tax withheld", rate: null, base: null, amount: "15.00" },
    ];
    expect(linesOfSaved({ withholding: "103.00", withholdings: saved }, parse("2000.00"))).toEqual([
      { key: 1, taxRateId: "w3", base: null, amount: null },
      { key: 2, taxRateId: "w3", base: "1,000.00", amount: "28.00" },
      { key: 3, taxRateId: "", base: null, amount: "15.00" },
    ]);
    // Saved before lines were kept: the amount as one line with no tax named; nothing withheld, no line.
    expect(linesOfSaved({ withholding: "1060.50" })).toEqual([{ key: 1, taxRateId: "", base: null, amount: "1,060.50" }]);
    expect(linesOfSaved({ withholding: "0.00", withholdings: [] })).toEqual([]);
  });

  it("counts tax withheld typed as a line of the bill, under its own words, and sends it among the bill's lines only", () => {
    // The owner's bill: a book for 10,000.00 with VAT, and "withholding payable" of -300.00 on 2310.
    const total = parse("11500.00");
    const typed = [{ key: 2, description: "withholding payable", account: "Withholding tax payable", amount: parse("300.00") }];
    const work = workWithholding("bill", [], TAXES, parse("10000.00"), total, false, typed);
    expect(work).toMatchObject({ lines: [], amount: parse("300.00"), problem: null, wrong: false });
    expect(withholdingsJson(work, [])).toBe("[]");
    expect(withheldRows("bill", work.kept, total)).toEqual({
      rows: [{ key: "-2", name: "withholding payable", base: null, amount: parse("300.00") }], amount: parse("300.00"), rest: { label: "Owed to the supplier", amount: parse("11200.00") } });
    // Beside one added with Add withholding, it comes after it, and both count.
    const both = workWithholding("bill", [line()], TAXES, parse("10000.00"), total, false, typed);
    expect([both.kept.map((l) => l.name), both.amount]).toEqual([["Withholding tax 3% (goods and services)", "withholding payable"], parse("600.00")]);
    expect(JSON.parse(withholdingsJson(both, [line()]))).toEqual([{ tax_rate_id: "w3", base: "10000.00", amount: "300.00" }]);
    // The same rules: less than the total, none from an exempt supplier, and something is bought.
    expect(workWithholding("bill", [], TAXES, 0n, parse("300.00"), false, typed).problem).toBe("The tax withheld is less than the total: the rest is what is owed to the supplier.");
    expect(workWithholding("bill", [], TAXES, 0n, total, true, typed).problem).toBe("This supplier holds a withholding exemption certificate: no tax is withheld.");
    expect(workWithholding("expense", [], TAXES, 0n, 0n, false, typed)).toMatchObject({ problem: NOTHING_BOUGHT, wrong: true });
    // Never the plain name, which is a line added with Add withholding that names no tax: that is how a saved one is told apart.
    expect([typedName({ description: " ", account: "Withholding tax payable" }), typedName({ description: "Tax withheld", account: "Withholding tax payable" }), typedName({ description: " WHT on the book ", account: "x" })])
      .toEqual(["Withholding tax payable", "Withholding tax payable", "WHT on the book"]);
    const saved = [
      { line_no: 1, tax_rate_id: null, name: "Tax withheld", rate: null, base: null, amount: "15.00" },
      { line_no: 2, tax_rate_id: null, name: "withholding payable", rate: null, base: null, amount: "300.00" },
      { line_no: 3, tax_rate_id: "w3", name: "withholding payable", rate: "0.030000", base: "2000.00", amount: "60.00" },
    ];
    expect(saved.map(wasTyped)).toEqual([false, true, false]);
    expect(linesOfSaved({ withholding: "375.00", withholdings: saved }, null, true).map((l) => [l.key, l.taxRateId])).toEqual([[1, ""], [2, "w3"]]);
    // Every one typed: none is left for the Withholding card, and the whole amount is not taken for one.
    expect(linesOfSaved({ withholding: "300.00", withholdings: [saved[1]] }, null, true)).toEqual([]);
    expect(linesOfSaved({ withholding: "300.00", withholdings: [saved[1]] })).toHaveLength(1);
  });

  it("turns the country's suggestion into a line: its tax by code, on the parts above their thresholds", () => {
    const basis = { goods: "25000.00", services: "8000.00" };
    const on = parse(withholdingOn(ET, basis));
    expect(on).toBe(parse("25000.00"));
    const amount = parse(suggestedWithholding(ET, basis));
    // Only the goods are above their threshold: the base is theirs, typed, and the amount follows the rate on it.
    expect(suggestedLine(1, ET, TAXES, on, amount, parse("33000.00"))).toEqual({ key: 1, taxRateId: "w3", base: "25,000.00", amount: null });
    // The whole document is above: the line follows the document.
    expect(suggestedLine(1, ET, TAXES, parse("33000.00"), parse("990.00"), parse("33000.00"))).toEqual({ key: 1, taxRateId: "w3", base: null, amount: null });
    // A supplier without a TIN: the 30% tax, by its code.
    expect(suggestedLine(2, { code: "WHT30", rate: "0.30" }, TAXES, on, parse("7500.00"), on).taxRateId).toBe("w30");
    // The company keeps no such tax: no tax named, the figures as suggested.
    expect(suggestedLine(1, { code: "WHT5", rate: "0.05" }, TAXES, on, parse("1250.00"), on)).toEqual({ key: 1, taxRateId: "", base: "25,000.00", amount: "1,250.00" });
  });

  it("splits the lines into goods and services before tax, leaving out what is not a purchase", () => {
    expect(isGoods("inventory", null)).toBe(true);
    expect(isGoods("service", "inventory")).toBe(false);
    expect(isGoods(null, "fixed_asset")).toBe(true);
    expect(isGoods(null, "operating_expense")).toBe(false);
    const basis = documentBasis([
      { subtotal: parse("25000.00"), goods: true, purchased: true },
      { subtotal: parse("8000.00"), goods: false, purchased: true },
      // A loan repaid on the same expense: not bought, outside the base.
      { subtotal: parse("5000.00"), goods: false, purchased: false },
    ]);
    expect(basis).toEqual({ goods: "25000.00", services: "8000.00" });
    // Goods above 20,000 take 3% (750.00); services of 8,000 are within their threshold.
    expect(suggestedWithholding(ET, basis)).toBe("750.00");
    expect(withholdingHint(ET, basis)).toBe("WHT3: 3% of the price before VAT. This payment: goods 25,000.00, services 8,000.00; suggested 750.00.");
    // A line below zero never takes the base under zero.
    expect(documentBasis([{ subtotal: parse("-100.00"), goods: false, purchased: true }])).toEqual({ goods: "0.00", services: "0.00" });
  });

  it("holds an amount in another currency against the thresholds in the company's currency", () => {
    // USD 111 of services at 134.523333 is ETB 14,932.09: above 10,000, so 3% of the dollars, 3.33.
    expect(suggestedWithholding(ET, { goods: "0.00", services: "111.00" })).toBe("");
    expect(suggestedWithholding(ET, { goods: "0.00", services: "111.00" }, "134.523333")).toBe("3.33");
    // USD 70 is ETB 9,416.63: within the threshold.
    expect(suggestedWithholding(ET, { goods: "0.00", services: "70.00" }, "134.523333")).toBe("");
  });
});

describe("tax withheld on a bill, an invoice and their credits (180)", () => {
  const WHT3 = "Withholding tax 3% (goods and services)";
  // A bill of 2,000.00 plus VAT 300.00 with 3% withheld: 60.00 on 2,000.00, so 2,240.00 is owed.
  const bill = { total: "2300.00", amount_due: "2240.00", withholding: "60.00",
    withholdings: [{ line_no: 1, tax_rate_id: "w3", name: WHT3, rate: "0.030000", base: "2000.00", amount: "60.00" }] };

  it("is less than the total in each one's own words, and none from an exempt supplier on a bill", () => {
    const total = parse("2300.00");
    expect(withheldProblem("bill", parse("60.00"), total)).toBeNull();
    expect(withheldProblem("bill", parse("2300.00"), total)).toBe("The tax withheld is less than the total: the rest is what is owed to the supplier.");
    expect(withheldProblem("invoice", parse("2300.00"), total)).toBe("The tax withheld is less than the total: the rest is what the customer owes you.");
    expect(withheldProblem("bill", parse("60.00"), total, true)).toBe("This supplier holds a withholding exemption certificate: no tax is withheld.");
    expect(withheldProblem("invoice", parse("60.00"), total, true)).toBeNull();
    // After the Total: what is owed or due, not what moved.
    expect(savedWithheld("bill", bill)?.rest).toEqual({ label: "Owed to the supplier", amount: parse("2240.00") });
    expect(savedWithheld("invoice", bill)?.rest).toEqual({ label: "Due from the customer", amount: parse("2240.00") });
    expect(withheldRows("credit_note", [{ name: WHT3, base: parse("1000.00"), amount: parse("30.00") }], parse("1150.00"))?.rest).toEqual({ label: "Credit to the customer", amount: parse("1120.00") });
    expect(withheldRows("vendor_credit", [{ name: WHT3, base: null, amount: parse("30.00") }], parse("1150.00"))?.rest.label).toBe("Credit from the supplier");
  });

  it("gives a credit its part of the tax withheld, as the API works it out (inProportion)", () => {
    // Half of the bill credited: half of the tax, on half of what it was on.
    expect(creditWithholding(bill, parse("1150.00"))).toEqual([{ name: WHT3, base: parse("1000.00"), amount: parse("30.00") }]);
    // The whole of it: all of the tax.
    expect(creditWithholding(bill, parse("2300.00"))).toEqual([{ name: WHT3, base: parse("2000.00"), amount: parse("60.00") }]);
    // A third, to the cent, half a cent up: 766.67 of 2,300.00 is 20.00 on 666.67.
    expect(creditWithholding(bill, parse("766.67"))).toEqual([{ name: WHT3, base: parse("666.67"), amount: parse("20.00") }]);
    // Nothing withheld, nothing credited: no rows.
    expect(creditWithholding({ total: "2300.00", withholding: "0.00" }, parse("1150.00"))).toEqual([]);
    expect(creditWithholding(bill, 0n)).toEqual([]);
    // One saved before lines were kept: its part of the whole amount, with no tax named.
    expect(creditWithholding({ total: "2300.00", withholding: "60.00" }, parse("1150.00"))).toEqual([{ name: "Tax withheld", base: null, amount: parse("30.00") }]);
  });

  it("never gives back more than is left, and the last credit takes what is left when the others gave their part", () => {
    // Two thirds credited already (40.00 given back): the last third takes the 20.00 left.
    expect(creditWithholding(bill, parse("766.66"), { withholding: "40.00", total: "1533.34", without: "0.00" }))
      .toEqual([{ name: WHT3, base: parse("666.66"), amount: parse("20.00") }]);
    // A cent of rounding left over goes to the last one: 19.99 given back twice leaves 20.02.
    expect(creditWithholding(bill, parse("766.66"), { withholding: "39.98", total: "1533.34", without: "0.00" })[0].amount).toBe(parse("20.02"));
    // Everything already given back: nothing more.
    expect(creditWithholding(bill, parse("100.00"), { withholding: "60.00", total: "2200.00", without: "0.00" })).toEqual([]);
    // Less left than its part: what is left.
    expect(creditWithholding(bill, parse("1150.00"), { withholding: "45.00", total: "100.00", without: "0.00" })[0].amount).toBe(parse("15.00"));
    // After a credit that left the tax in place (its certificate stands), the last one gives back its own part only.
    expect(creditWithholding(bill, parse("1150.00"), { withholding: "0.00", total: "1150.00", without: "1150.00" }))
      .toEqual([{ name: WHT3, base: parse("1000.00"), amount: parse("30.00") }]);
  });

  it("tells the credit form what it needs: what is left to give back, and whether the tick starts on", () => {
    // A new credit of a bill still owed: ticked.
    expect(creditWithheldOf(bill)).toEqual({ original: { total: "2300.00", withholding: "60.00", withholdings: bill.withholdings },
      so: { withholding: "0.00", total: "0.00", without: "0.00" }, reverse: true });
    // Paid in full: the certificate usually stands, so it starts off.
    expect(creditWithheldOf({ ...bill, amount_due: "0.00" })?.reverse).toBe(false);
    // Nothing withheld, or all of it given back already: nothing to ask.
    expect(creditWithheldOf({ total: "2300.00", amount_due: "2300.00", withholding: "0.00" })).toBeNull();
    expect(creditWithheldOf({ ...bill, withholding_credited: { withholding: "60.00", total: "2300.00", without: "0.00" } })).toBeNull();
    // A posted credit being edited is left out of what the others gave back, and starts as it was saved.
    const credited = { ...bill, amount_due: "1120.00", withholding_credited: { withholding: "30.00", total: "1150.00", without: "0.00" } };
    expect(creditWithheldOf(credited, { withholding: "30.00", total: "1150.00", posted: true }))
      .toMatchObject({ so: { withholding: "0.00", total: "0.00", without: "0.00" }, reverse: true });
    expect(creditWithheldOf({ ...bill, withholding_credited: { withholding: "0.00", total: "1150.00", without: "1150.00" } }, { withholding: "0.00", total: "1150.00", posted: true }))
      .toMatchObject({ so: { withholding: "0.00", total: "0.00", without: "0.00" }, reverse: false });
    // A draft credit is not among the posted ones: they stay as they are.
    expect(creditWithheldOf(credited, { withholding: "15.00", total: "575.00", posted: false }))
      .toMatchObject({ so: { withholding: "30.00", total: "1150.00", without: "0.00" }, reverse: true });
  });
});
