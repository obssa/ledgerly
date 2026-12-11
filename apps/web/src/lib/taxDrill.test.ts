import { describe, expect, it } from "vitest";
import type { TaxDocumentRow } from "./api";
import { documentsAtRate, MAX_TAX_DOCUMENTS, rateDrillable } from "./taxDrill";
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
