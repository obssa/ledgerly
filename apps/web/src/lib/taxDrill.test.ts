import { describe, expect, it } from "vitest";
import type { TaxDocumentRow, TaxWithholdingRegister } from "./api";
import { documentsAtRate, matchWithholding, MAX_TAX_DOCUMENTS, ON_PAYMENTS, rateDrillable, withheldByTax } from "./taxDrill";
import { parse, toString } from "./decimal";

const doc = (id: string, by_rate?: TaxDocumentRow["by_rate"]): TaxDocumentRow =>
  ({ id, type: "invoice", number: id, date: "2026-11-10", contact: "Selam Trading", tax_id: null, taxable: "0.00", tax: "0.00", by_rate });
const docs = [
  doc("a", { VAT15: { taxable: "1000.00", tax: "150.00" }, ZERO: { taxable: "200.00", tax: "0.00" } }),
  doc("b", { VAT15: { taxable: "-100.00", tax: "-15.00" } }),
  doc("c", { ZERO: { taxable: "50.00", tax: "0.00" } }),
];

describe("the documents behind a rate of the tax worksheet", () => {
  it("are those with something at the rate, each with its amount at that rate alone", () => {
    const at = documentsAtRate(docs, "VAT15");
    expect(at.map((d) => [d.id, d.taxable, d.tax])).toEqual([["a", "1000.00", "150.00"], ["b", "-100.00", "-15.00"]]);
    // They add up to the rate's row (900.00 taxable, 135.00 tax).
    expect(toString(at.reduce((t, d) => t + parse(d.taxable), 0n))).toBe("900.00");
    expect(toString(at.reduce((t, d) => t + parse(d.tax), 0n))).toBe("135.00");
  });
  it("a rate no document has gives none; a document with no rates (an empty list from the API) is left out", () => {
    expect(documentsAtRate(docs, "TOT2")).toEqual([]);
    expect(documentsAtRate([doc("d", [] as unknown as TaxDocumentRow["by_rate"])], "VAT15")).toEqual([]);
  });
  it("a rate opens its documents only when every document says what it has at each rate and the list is whole", () => {
    expect(rateDrillable({ rates: [], documents: docs })).toBe(true);
    expect(rateDrillable({ rates: [], documents: [...docs, doc("old")] })).toBe(false);   // a return filed before
    expect(rateDrillable({ rates: [], documents: Array.from({ length: MAX_TAX_DOCUMENTS }, (_, i) => doc(String(i), {})) })).toBe(false);
    expect(rateDrillable(undefined)).toBe(false);
  });
});

describe("a withholding register by tax", () => {
  type Row = TaxWithholdingRegister["payments"][number];
  const row = (id: string, contact: string, withheld: string, rest: Partial<Row> = {}): Row =>
    ({ id, date: "2026-12-05", contact, tax_id: null, reference: null, certificate: null, gross: "0.00", withheld, ...rest });
  const tax = (id: string | null, name: string, rate: string | null, base: string | null, withheld: string) => ({ tax_rate_id: id, name, rate, base, withheld });
  const register = (payments: Row[]): TaxWithholdingRegister =>
    ({ payments, gross: "0.00", tax: toString(payments.reduce((t, p) => t + parse(p.withheld), 0n)) });
  const rows = [
    row("p1", "Nile Supplies", "45.00", { type: "payment", base: "1500.00" }),
    row("b1", "Nile Supplies", "60.00", { type: "bill", number: "BILL-1", taxes: [tax("w3", "Withholding 3%", "0.030000", "2000.00", "60.00")] }),
    row("b2", "Abay Rentals", "330.00", { type: "bill", number: "BILL-2", taxes: [tax("w3", "Withholding 3%", "0.030000", "1000.00", "30.00"), tax("w30", "Withholding 30% (no TIN)", "0.300000", "1000.00", "300.00")] }),
    row("c1", "Nile Supplies", "-30.00", { type: "vendor_credit", number: "SC-1", taxes: [tax("w3", "Withholding 3%", "0.030000", "-1000.00", "-30.00")] }),
    row("e1", "Abay Rentals", "12.00", { type: "expense", number: "EXP-1", taxes: [tax(null, "Tax withheld", null, null, "12.00")] }),
  ];

  it("puts each line under its tax and rate, what names no tax after them, the payments last; the parts add up to the total", () => {
    const by = withheldByTax(register(rows));
    expect(by.map((t) => [t.name, t.rate, t.base, t.withheld, t.count])).toEqual([
      ["Withholding 3%", "0.030000", "2000.00", "60.00", 3],   // 60 + 30 − 30 on 2,000 + 1,000 − 1,000, from three documents
      ["Withholding 30% (no TIN)", "0.300000", "1000.00", "300.00", 1],
      ["Tax withheld", null, null, "12.00", 1],
      [ON_PAYMENTS, null, "1500.00", "45.00", 1],
    ]);
    expect(toString(by.reduce((t, x) => t + parse(x.withheld), 0n))).toBe(register(rows).tax);
  });
  it("splits what the Filter kept, and still adds up to its total", () => {
    const kept = matchWithholding(register(rows), { party: "abay" });
    const by = withheldByTax(kept);
    expect(by.map((t) => [t.name, t.withheld])).toEqual([["Withholding 3%", "30.00"], ["Withholding 30% (no TIN)", "300.00"], ["Tax withheld", "12.00"]]);
    expect(toString(by.reduce((t, x) => t + parse(x.withheld), 0n))).toBe(kept.tax);
  });
  it("a tax whose rate changed is two rows; a document of a return filed before taxes were kept names none", () => {
    const by = withheldByTax(register([
      row("b1", "Nile Supplies", "20.00", { type: "bill", taxes: [tax("w", "Withholding", "0.020000", "1000.00", "20.00")] }),
      row("b2", "Nile Supplies", "30.00", { type: "bill", taxes: [tax("w", "Withholding", "0.030000", "1000.00", "30.00")] }),
      row("x1", "Nile Supplies", "9.00", { type: "expense" }),
    ]));
    expect(by.map((t) => [t.name, t.rate, t.withheld])).toEqual([["Withholding", "0.020000", "20.00"], ["Withholding", "0.030000", "30.00"], ["Tax withheld", null, "9.00"]]);
  });
  it("says nothing when no line names a tax: the split would only repeat the total", () => {
    expect(withheldByTax(register([rows[0], rows[4]]))).toEqual([]);
    expect(withheldByTax(register([row("old", "Nile Supplies", "45.00")]))).toEqual([]);   // a return filed before types were kept: a payment
    expect(withheldByTax(register([]))).toEqual([]);
  });
});
