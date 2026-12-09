import { describe, expect, it } from "vitest";
import { applyBody, applyTotals, itemHref, itemLabel, otherHref, otherLabel, spreadCredit, targetsFor, type OpenItemLine } from "./applications";
import { paymentBody, settledIn, spreadOverOwed } from "./payments";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

const line = (over: Partial<OpenItemLine>): OpenItemLine => ({
  kind: "bill", id: "b1", journal_entry_id: null, number: "BILL-1", reference: null, memo: null, date: "2026-11-10", due_date: null,
  currency: "ETB", fx_rate: "1", original: "100.00", open: "100.00", ...over,
});

describe("applying a credit", () => {
  it("sends the credit, the day and each amount typed, leaving blanks and zeros out", () => {
    expect(applyBody(form([["credit_type", "journal"], ["credit_id", "c1"], ["date", "2026-11-15"],
      ["apply:bill:b1", "1,000,000.00"], ["apply:bill:b2", ""], ["apply:journal:j1", "0.00"], ["apply:journal:j2", "250"]])))
      .toEqual({ credit: { type: "journal", id: "c1" }, date: "2026-11-15", targets: [{ type: "bill", id: "b1", amount: "1000000.00" }, { type: "journal", id: "j2", amount: "250" }] });
    expect(applyBody(form([["credit_type", "credit_note"], ["credit_id", "c1"]]))).toEqual({ credit: { type: "credit_note", id: "c1" }, targets: [] });
  });

  it("spreads a credit over what is owed in the order given, and says what is left", () => {
    expect(spreadCredit("500.00", ["300.00", "500.00", "40.00"])).toEqual(["300.00", "200.00", ""]);
    expect(spreadCredit("1000.00", ["300.00", "200.00"])).toEqual(["300.00", "200.00"]);
    expect(applyTotals("500.00", ["300.00", "1,50.00", ""])).toEqual({ applied: "450.00", left: "50.00" });
    expect(applyTotals("100.00", ["300"]).left).toBe("-200.00");
  });

  it("offers what is owed in the credit's currency, a journal against a journal only to whoever writes journals", () => {
    const owed = [line({}), line({ id: "b2", currency: "USD" }), line({ kind: "journal", id: "j1", journal_entry_id: "e1", number: "JV-1" })];
    expect(targetsFor(line({ kind: "vendor_credit", id: "c" }), owed, false).map((o) => o.id)).toEqual(["b1", "j1"]);
    expect(targetsFor(line({ kind: "journal", id: "c" }), owed, false).map((o) => o.id)).toEqual(["b1"]);
    expect(targetsFor(line({ kind: "journal", id: "c" }), owed, true).map((o) => o.id)).toEqual(["b1", "j1"]);
    expect(targetsFor(line({ kind: "payment_made", id: "c", currency: "USD" }), owed, true).map((o) => o.id)).toEqual(["b2"]);
  });

  it("names the other side and links to its page", () => {
    expect(otherLabel({ type: "invoice", number: "INV-0004" })).toBe("Invoice INV-0004");
    expect(otherLabel({ type: "journal", number: "JV-12" })).toBe("Journal JV-12");
    expect(otherLabel({ type: "payment_made", number: "Payment of 2026-11-06" })).toBe("Payment of 2026-11-06");
    expect(otherLabel({ type: "payment_received", number: "TT-778" })).toBe("Payment TT-778");
    expect(otherLabel({ type: "vendor_credit", number: "" })).toBe("Supplier credit");
    expect(otherHref({ type: "credit_note", id: "n1" })).toBe("/invoices/n1");
    expect(otherHref({ type: "payment_made", id: "p1" })).toBe("/payments-made/p1");
    expect(otherHref({ type: "journal", id: null })).toBeNull();
    expect(itemLabel(line({ reference: "R-100" }))).toBe("Bill R-100");
    expect(itemHref(line({ kind: "journal", id: "item", journal_entry_id: "entry" }))).toBe("/journal/entry");
  });
});

describe("a payment that pays amounts owed by journal", () => {
  it("sends them as items beside the allocations, and counts them as settled", () => {
    const f = form([["contact_id", "s1"], ["account_id", "a1"], ["payment_date", "2026-11-14"], ["method", "cash"], ["currency", "ETB"], ["amount", "400"],
      ["alloc:b1", "150"], ["item:j1", "250.00"], ["item:j2", ""]]);
    expect(paymentBody(f, "bill")).toMatchObject({ allocations: [{ bill_id: "b1", amount: "150" }], items: [{ item_id: "j1", amount: "250.00" }] });
    expect(settledIn(f)).toEqual(["150", "250.00", ""]);
    expect(paymentBody(form([["amount", "5"], ["alloc:b1", "5"]]), "bill")).not.toHaveProperty("items");
  });

  it("spreads the amount over bills and journals together, the earliest due first", () => {
    expect(spreadOverOwed("500.00", [
      [{ due: "2026-11-10", open: "300.00" }, { due: "2026-11-20", open: "300.00" }],
      [{ due: "2026-11-15", open: "150.00" }],
    ])).toEqual([["300.00", "50.00"], ["150.00"]]);
    expect(spreadOverOwed("100.00", [[], [{ due: null, open: "80.00" }]])).toEqual([[], ["80.00"]]);
  });
});
