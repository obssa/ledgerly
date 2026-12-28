import { describe, expect, it } from "vitest";
import { documentBasis, isGoods, withheldAmount, withheldProblem, withheldRows } from "./documentWithholding";
import { suggestedWithholding, withholdingHint } from "./payments";
import { parse } from "./decimal";
import { savedTotals } from "../components/DocumentTotals";

// Ethiopia's pack (ET.json): 3% of the price before VAT, goods above 20,000, services above 10,000.
const ET = { rate: "0.03", goods_above: "20000.00", services_above: "10000.00", code: "WHT3" };

describe("tax withheld on an expense or a cash sale (172)", () => {
  it("is never below zero, always less than the total, and none from an exempt supplier", () => {
    const total = parse("2300.00");
    expect(withheldProblem("expense", "", total)).toBeNull();
    expect(withheldProblem("expense", "0", total)).toBeNull();
    expect(withheldProblem("expense", "60.00", total)).toBeNull();
    expect(withheldProblem("expense", "1,000", total)).toBeNull();
    expect(withheldProblem("expense", "-30", total)).toBe("The tax withheld is never below zero.");
    expect(withheldProblem("expense", "60.005", total)).toMatch(/up to 2 decimal places/);
    expect(withheldProblem("expense", "2300", total)).toBe("The tax withheld is less than the total: the rest is what the supplier is paid.");
    expect(withheldProblem("sales_receipt", "2400", total)).toBe("The tax withheld is less than the total: the rest is what the customer paid you.");
    expect(withheldProblem("expense", "60", total, true)).toBe("This supplier holds a withholding exemption certificate: no tax is withheld.");
    // A customer's exemption is no reason to refuse what they withheld: it is their certificate that counts.
    expect(withheldProblem("sales_receipt", "60", total, true)).toBeNull();
    expect(withheldAmount("1,060.50")).toBe(parse("1060.50"));
    expect(withheldAmount("-3")).toBe(0n);
  });

  it("shows what was withheld and what moved under the total, which stays", () => {
    expect(withheldRows("expense", parse("60.00"), parse("2300.00"))).toEqual({
      label: "Tax withheld from the supplier", amount: parse("60.00"), rest: { label: "Paid to the supplier", amount: parse("2240.00") },
    });
    expect(withheldRows("sales_receipt", parse("60.00"), parse("2300.00"))?.rest).toEqual({ label: "Received", amount: parse("2240.00") });
    expect(withheldRows("expense", 0n, parse("2300.00"))).toBeNull();
    // A saved expense's page shows the same rows: its total is the same 2,300.00.
    const saved = savedTotals({ currency: "ETB", subtotal: "2000.00", tax_total: "300.00", total: "2300.00" }, null,
      { withheld: withheldRows("expense", parse("60.00"), parse("2300.00")) });
    expect(saved.total).toBe(parse("2300.00"));
    expect(saved.withheld?.rest.amount).toBe(parse("2240.00"));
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
