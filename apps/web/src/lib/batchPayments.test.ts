import { describe, expect, it } from "vitest";
import { batchBody, paidElsewhere } from "./batchPayments";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("batch payments", () => {
  const suppliers = { b1: "s1", b2: "s1", b3: "s2" };

  it("sends the bills ticked, at the amount typed or all they owe", () => {
    expect(batchBody(form([["bill.b1", "on"], ["amount.b1", ""], ["bill.b3", "on"], ["amount.b3", "1,200.50"], ["amount.b2", "99"]]), suppliers).bills)
      .toEqual([{ bill_id: "b1" }, { bill_id: "b3", amount: "1200.50" }]);
  });

  it("sends tax withheld only for a supplier paid in the run, with its receipt", () => {
    const body = batchBody(form([["bill.b1", "on"], ["wh.s1", "600"], ["whcert.s1", " WHT-1 "], ["wh.s2", "50"], ["whcert.s2", "WHT-2"]]), suppliers);
    expect(body.withholding).toEqual([{ contact_id: "s1", amount: "600", certificate: "WHT-1" }]);
  });

  it("ignores a bill that is not on the list", () => {
    expect(batchBody(form([["bill.zz", "on"]]), suppliers).bills).toEqual([]);
  });
});

describe("bills open in another currency", () => {
  const bill = (currency: string, amount_due: string, contact: string, status = "posted") => ({ status, currency, amount_due, due_date: null, contact: { id: contact, name: contact === "s1" ? "Zebra Imports" : "Abay Freight" } });

  it("are counted per currency with the suppliers to pay in Pay bills, by name", () => {
    expect(paidElsewhere([
      bill("ETB", "100.00", "s1"), bill("USD", "1000.00", "s1"), bill("USD", "200.50", "s2", "part_paid"), bill("USD", "50.00", "s1"),
      bill("EUR", "0.00", "s1"), bill("EUR", "10.00", "s2", "draft"), bill("EUR", "9.99", "s2", "paid"),
    ], "ETB")).toEqual([
      { currency: "USD", count: 3, documents: 3, journals: 0, total: "1250.50", suppliers: [{ id: "s2", name: "Abay Freight" }, { id: "s1", name: "Zebra Imports" }] },
    ]);
    expect(paidElsewhere([bill("ETB", "100.00", "s1")], "ETB")).toEqual([]);
  });
});
