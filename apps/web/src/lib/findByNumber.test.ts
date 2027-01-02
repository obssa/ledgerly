import { describe, expect, it } from "vitest";
import type { FoundRecord } from "./api";
import { foundRows, numberAsTyped, numberToFind } from "./findByNumber";
import { lookupNumber } from "./assist/offer";

const record = (r: Partial<FoundRecord> & Pick<FoundRecord, "kind" | "id">): FoundRecord =>
  ({ number: null, reference: null, date: "2026-11-05", status: "posted", name: null, ...r });

describe("Ctrl+K's find by number", () => {
  it("looks up a number with a figure in it, as the API takes it, and nothing else", () => {
    for (const [typed, sent] of [["INV-0012", "INV-0012"], [" inv-0012 ", "inv-0012"], ["#45", "45"], ["12", "12"], ["DEP-3", "DEP-3"],
      ["SUP/4471-b", "SUP/4471-b"], ["JV-1809-001", "JV-1809-001"]] as const) {
      expect(numberToFind(typed), typed).toBe(sent);
    }
    // Words alone are pages and names; spaces, wildcards and quotes are never sent; at most 40 characters.
    for (const typed of ["invoice", "rent", "Abebe", "", "   ", "INV 0012", "INV-%", "12' OR '1'='1", "-12", ".*", "(12|13)", "1".repeat(41)]) {
      expect(numberToFind(typed), typed).toBeNull();
    }
    expect(numberToFind("1".repeat(40))).toBe("1".repeat(40));
    // The assistant's lookup takes numbers by the same rule (words included: "open invoice ABC" asks for ABC).
    expect(numberAsTyped("ABC")).toBe("ABC");
    for (const typed of ["INV-0012", "#45", "INV 0012", "", "x".repeat(41)]) expect(lookupNumber(typed)).toBe(numberAsTyped(typed));
  });

  it("shows each record found with what it is, whose and when, and opens its own page", () => {
    const rows = foundRows([
      record({ kind: "invoice", id: "i1", number: "INV-0012", name: "Abebe Trading" }),
      record({ kind: "bill", id: "b1", number: "BILL-0007", reference: "R-100", name: "Ethio Telecom", date: "2026-11-03" }),
      record({ kind: "bill", id: "b2", number: null, reference: null, status: "draft", name: "Ethio Telecom" }),
      record({ kind: "credit_note", id: "c1", number: "CN-0004", name: "Abebe Trading" }),
      record({ kind: "vendor_credit", id: "v1", number: "SC-0002" }),
      record({ kind: "payment_received", id: "p1", number: "FT-2611-9", name: "Abebe Trading" }),
      record({ kind: "payment_made", id: "p2", number: "TT-555" }),
      record({ kind: "refund", id: "r1", number: "RF-1" }),
      record({ kind: "deposit", id: "d1", number: "DEP-3", name: "Commercial Bank" }),
      record({ kind: "transfer", id: "t1", number: "TRF-2", name: "Commercial Bank to Cash on hand" }),
      record({ kind: "journal", id: "j1", number: "JV-1809-001", name: "Accrued audit fee" }),
      record({ kind: "quote", id: "q1", number: "QT-0042" }),
      record({ kind: "sales_order", id: "s1", number: "SO-0043" }),
      record({ kind: "sales_receipt", id: "s2", number: "SR-0045" }),
      record({ kind: "purchase_order", id: "o1", number: "PO-0046" }),
      record({ kind: "expense", id: "e1", number: "EXP-0003" }),
    ]);
    expect(rows.map((r) => [r.label, r.href])).toEqual([
      ["INV-0012", "/invoices/i1"], ["R-100 (our BILL-0007)", "/bills/b1"], ["Draft", "/bills/b2"], ["CN-0004", "/invoices/c1"],
      ["SC-0002", "/bills/v1"], ["FT-2611-9", "/payments/p1"], ["TT-555", "/payments-made/p2"], ["RF-1", "/refunds/r1"],
      ["DEP-3", "/banking/deposits/d1"], ["TRF-2", "/banking/transfers/t1"], ["JV-1809-001", "/journal/j1"], ["QT-0042", "/quotes/q1"],
      ["SO-0043", "/sales-orders/s1"], ["SR-0045", "/sales-receipts/s2"], ["PO-0046", "/purchase-orders/o1"], ["EXP-0003", "/expenses/e1"],
    ]);
    expect(rows[0].context).toBe("Invoice · Abebe Trading · 2026-11-05");
    expect(rows[1].context).toBe("Bill · Ethio Telecom · 2026-11-03");
    expect(rows[9].context).toBe("Transfer · Commercial Bank to Cash on hand · 2026-11-05");
    expect(rows[4].context).toBe("Supplier credit · 2026-11-05");
    expect([rows[0].icon, rows[1].icon, rows[8].icon, rows[10].icon]).toEqual(["sales", "purchases", "bank", "books"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    // The date as the company writes it.
    const dated = foundRows([record({ kind: "invoice", id: "i1", number: "INV-0012", name: "Abebe Trading" })], (iso) => iso.split("-").reverse().join("/"));
    expect(dated[0].context).toBe("Invoice · Abebe Trading · 05/11/2026");
    expect(foundRows([record({ kind: "invoice", id: "i1", number: "INV-0012", date: null })])[0].context).toBe("Invoice");
  });

  it("says both numbers of a record found by either, and opens a requisition", () => {
    const rows = foundRows([
      record({ kind: "expense", id: "e1", number: "PV-0007", reference: "R-7781", name: "Total Fuel" }),
      record({ kind: "invoice", id: "i1", number: "INV-0012", reference: "PO-4471", name: "Abebe Trading" }),
      record({ kind: "payment_made", id: "p1", number: "TT-555", reference: "000123", name: "Ethio Telecom" }),
      record({ kind: "payment_received", id: "p2", number: null, reference: "700001", name: "Abebe Trading" }),
      record({ kind: "deposit", id: "d1", number: "DEP-3", reference: "SLIP-31", name: "Commercial Bank" }),
      record({ kind: "deposit", id: "d2", number: null, reference: "SLIP-32", status: "draft", name: "Commercial Bank" }),
      record({ kind: "bill", id: "b1", number: "BILL-0007", reference: "R-100", name: "Ethio Telecom" }),
      record({ kind: "requisition", id: "r1", number: "PR-0004", status: "requested", name: "Ethio Telecom" }),
    ]);
    expect(rows.map((r) => [r.label, r.context, r.href])).toEqual([
      ["PV-0007", "Expense · Total Fuel · their no. R-7781 · 2026-11-05", "/expenses/e1"],
      ["INV-0012", "Invoice · Abebe Trading · their no. PO-4471 · 2026-11-05", "/invoices/i1"],
      ["TT-555", "Payment made · Ethio Telecom · cheque 000123 · 2026-11-05", "/payments-made/p1"],
      ["Cheque 700001", "Payment received · Abebe Trading · 2026-11-05", "/payments/p2"],
      ["DEP-3", "Deposit · Commercial Bank · slip SLIP-31 · 2026-11-05", "/banking/deposits/d1"],
      ["Draft", "Deposit · Commercial Bank · slip SLIP-32 · 2026-11-05", "/banking/deposits/d2"],
      ["R-100 (our BILL-0007)", "Bill · Ethio Telecom · 2026-11-05", "/bills/b1"],
      ["PR-0004", "Purchase requisition · Ethio Telecom · 2026-11-05", "/purchase-requisitions/r1"],
    ]);
    expect(rows[7].icon).toBe("purchases");
  });

  it("leaves out what it cannot open, and keeps an id safe in the address", () => {
    expect(foundRows([record({ kind: "goods_receipt", id: "g1", number: "GRN-1" }), record({ kind: "invoice", id: "", number: "INV-1" })])).toEqual([]);
    expect(foundRows([record({ kind: "invoice", id: "a/b?c", number: "INV-1" })])[0].href).toBe("/invoices/a%2Fb%3Fc");
  });
});
