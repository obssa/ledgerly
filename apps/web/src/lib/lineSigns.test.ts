import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { discountedAmounts, parse, toString } from "./decimal";
import { CREDIT_LINE, isSignedDecimal, lineSignProblem, negativeLineNote, REQUISITION_LINE, stockMessage, totalProblem } from "./lineSigns";
import { savedTotals, taxShares } from "../components/DocumentTotals";

interface FixtureLine { quantity: string; unit_price: string; tax_rate: string; subtotal: string; tax: string; share?: string }
interface FixtureCase {
  name: string; inclusive: boolean; discount: { type: "percent" | "amount"; value: string } | null; lines: FixtureLine[];
  subtotal: string; discount_total: string; taxable: string; tax: string; total: string;
}

describe("negative lines: the same totals as the API", () => {
  // The worked examples the API's TaxCalculatorTest runs too: what the form shows while typing is what is saved.
  const fixture = resolve(__dirname, "../../../api/tests/fixtures/document-totals.json");
  it("gives every shared worked example to the cent", () => {
    if (!existsSync(fixture)) return; // the web app checked on its own
    const { cases } = JSON.parse(readFileSync(fixture, "utf8")) as { cases: FixtureCase[] };
    expect(cases.length).toBeGreaterThan(5);
    for (const c of cases) {
      const r = discountedAmounts(c.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unit_price, taxRate: l.tax_rate })), "ETB", c.inclusive, c.discount);
      expect([c.name, toString(r.subtotal), toString(r.discount), toString(r.taxable), toString(r.tax), toString(r.total)])
        .toEqual([c.name, c.subtotal, c.discount_total, c.taxable, c.tax, c.total]);
      expect(r.lines.map((l) => [toString(l.subtotal), toString(l.tax), toString(l.share)]))
        .toEqual(c.lines.map((l) => [l.subtotal, l.tax, l.share ?? "0.00"]));
    }
  });
});

describe("what a negative line does, in words", () => {
  it("says what it takes off the subtotal and the tax", () => {
    expect(negativeLineNote({ subtotal: parse("-500"), tax: parse("-75") }, "VAT 15%", false)).toBe("Takes 500.00 off the subtotal and 75.00 off VAT 15%.");
    expect(negativeLineNote({ subtotal: parse("-100"), tax: parse("-15") }, "VAT 15%", true)).toBe("Takes 115.00 off the total: 100.00 before tax and 15.00 of VAT 15%.");
    expect(negativeLineNote({ subtotal: parse("-1250.5"), tax: 0n }, null, false)).toBe("Takes 1,250.50 off the subtotal.");
    expect(negativeLineNote({ subtotal: parse("500"), tax: parse("75") }, "VAT 15%", false)).toBeNull();
  });

  it("reads a minus sign and thousands commas as a number", () => {
    expect(["-500", "-1,250.50", "12", "0.5", " -3 "].every(isSignedDecimal)).toBe(true);
    expect(["-", "--5", "5-", "abc", "", "1.2.3"].some(isSignedDecimal)).toBe(false);
  });
});

describe("what is refused, with the reason", () => {
  it("refuses a negative quantity of a stock item only, in the words for each side", () => {
    expect(lineSignProblem("invoice", { quantity: "-2", unitPrice: "100", stock: true })).toBe("Goods coming back go on a credit note, so stock and cost stay right.");
    expect(lineSignProblem("sales_order", { quantity: "-2", unitPrice: "100", stock: true })).toBe(stockMessage("invoice"));
    expect(lineSignProblem("bill", { quantity: "-2", unitPrice: "100", stock: true })).toBe("Goods going back go on a supplier credit, so stock and cost stay right.");
    // A service, or a stock item at a negative price (a price correction), is a line like any other.
    for (const kind of ["invoice", "bill", "expense", "sales_receipt", "quote", "sales_order", "purchase_order"] as const) {
      expect(lineSignProblem(kind, { quantity: "-2", unitPrice: "100", stock: false })).toBeNull();
      expect(lineSignProblem(kind, { quantity: "2", unitPrice: "-100", stock: true })).toBeNull();
    }
    expect(lineSignProblem("purchase_requisition", { quantity: "1", unitPrice: "-5", stock: false })).toBe(REQUISITION_LINE);
    expect(lineSignProblem("purchase_requisition", { quantity: "-1", unitPrice: "5", stock: false })).toBe(REQUISITION_LINE);
    expect(lineSignProblem("purchase_requisition", { quantity: "1", unitPrice: "0", stock: false })).toBeNull();
  });

  it("refuses a total below zero, and an expense's or a cash sale's at zero", () => {
    expect(totalProblem("invoice", parse("-200"))).toBe("The total is −200.00. Record a credit note instead.");
    expect(totalProblem("sales_receipt", parse("-200"))).toBe("The total is −200.00. Record a credit note instead.");
    expect(totalProblem("bill", parse("-1234.5"))).toBe("The total is −1,234.50. Record a supplier credit instead.");
    expect(totalProblem("quote", parse("-1"))).toBe("The total is −1.00. It cannot be below zero.");
    expect(totalProblem("expense", 0n)).toBe("The total is 0.00. An expense is money paid, so its total is above zero.");
    expect(totalProblem("sales_receipt", 0n)).toBe("The total is 0.00. A cash sale is money received, so its total is above zero.");
    expect(totalProblem("invoice", 0n)).toBeNull();
    expect(totalProblem("expense", parse("0.01"))).toBeNull();
  });

  it("uses the API's words, so a refusal reads the same before and after Save", () => {
    const php = resolve(__dirname, "../../../api/app/Domain/Sales/LineSigns.php");
    if (!existsSync(php)) return; // the web app checked on its own
    const api = readFileSync(php, "utf8");
    for (const words of [CREDIT_LINE, REQUISITION_LINE, stockMessage("invoice"), stockMessage("bill"), "Record a credit note instead.", "Record a supplier credit instead.",
      "It cannot be below zero.", "An expense is money paid, so its total is above zero.", "A cash sale is money received, so its total is above zero."]) {
      expect(api).toContain(words);
    }
  });
});

describe("the totals box of a saved document", () => {
  const doc = {
    currency: "ETB", subtotal: "700.00", tax_total: "105.00", total: "805.00", discount_total: "100.00", discount_type: "percent", discount_value: "10.000000",
    tax_mode: "exclusive", lines: [
      { tax_rate_id: "vat", line_subtotal: "900.00", line_tax: "135.00" },
      { tax_rate_id: "vat", line_subtotal: "-200.00", line_tax: "-30.00" },
      { tax_rate_id: null, line_subtotal: "0.00", line_tax: "0.00" },
    ],
  };

  it("shows the same rows as the form: before the discount, the discount, and tax by code after it", () => {
    const f = savedTotals(doc, [{ id: "vat", name: "VAT 15%" }]);
    expect([toString(f.subtotal), toString(f.discount), f.discountLabel, toString(f.tax), toString(f.total)]).toEqual(["800.00", "100.00", "Discount (10%)", "105.00", "805.00"]);
    expect(f.taxes.map((g) => [g.name, toString(g.base), toString(g.tax)])).toEqual([["VAT 15%", "700.00", "105.00"]]);
    // The form's own figures for the same lines (the shared fixture's fifth case) give the same rows.
    const typed = discountedAmounts([{ quantity: "1", unitPrice: "1000", taxRate: "0.15" }, { quantity: "1", unitPrice: "-200", taxRate: "0.15" }], "ETB", false, { type: "percent", value: "10" });
    const shares = taxShares(typed.lines.map((l) => ({ taxRateId: "vat", subtotal: l.subtotal, tax: l.tax })), () => "VAT 15%");
    expect(shares).toEqual(f.taxes);
    expect([typed.subtotal, typed.discount, typed.tax, typed.total]).toEqual([f.subtotal, f.discount, f.tax, f.total]);
  });

  it("shows one Tax row when a code has no name to show", () => {
    expect(savedTotals(doc, null).taxes).toEqual([]);
    expect(savedTotals(doc, [{ id: "other", name: "Other" }]).taxes).toEqual([]);
    expect(savedTotals({ ...doc, tax_mode: "out_of_scope" }, null).outOfScope).toBe(true);
    expect(savedTotals({ ...doc, tax_mode: null, prices_include_tax: true }, null).inclusive).toBe(true);
  });
});
