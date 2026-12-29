import { describe, expect, it } from "vitest";
import { fieldsFor } from "./handoff";
import { LISTS, REPORTS } from "./intents";
import { prepare } from "./match";
import { DOCUMENTS, documentHref, documentOffer, findOffer, lookupNumber, partyHref, reportOffer, withQuery } from "./offer";
import { understand } from "./parse";
import type { Day } from "./when";

const DAY: Day = { today: "2026-12-22", calendar: "gregorian", dateFormat: "DD/MM/YYYY" };
const said = (text: string) => understand(text, DAY);

describe("what the assistant offers", () => {
  it("adds a query to an address, keeping one it had", () => {
    expect(withQuery("/reports", null)).toBe("/reports");
    expect(withQuery("/reports", { range: "last_month" })).toBe("/reports?range=last_month");
    expect(withQuery("/tax?kind=withholding", { range: "this_month" })).toBe("/tax?kind=withholding&range=this_month");
  });

  it("opens a report for the period said, in the way the report takes it", () => {
    const u = said("profit and loss last month");
    expect(u.kind).toBe("report");
    if (u.kind !== "report") return;
    const offer = reportOffer(u, DAY)!;
    expect(offer.href).toMatch(/^\/reports\?/);
    expect(new URLSearchParams(offer.href.split("?")[1]).get("range")).toBe("last_month");
    expect(offer.period).toBeTruthy();
    expect(offer.unread).toBeNull();

    // A balance sheet is as at a day: the period's end.
    const bs = said("balance sheet at the end of last month");
    if (bs.kind !== "report") throw new Error(bs.kind);
    const q = new URLSearchParams(reportOffer(bs, DAY)!.href.split("?")[1] ?? "");
    expect([...q.keys()].some((k) => k === "range" || k === "as_of")).toBe(true);

    // With no period said, the report's own default.
    const plain = said("trial balance");
    if (plain.kind !== "report") throw new Error(plain.kind);
    expect(reportOffer(plain, DAY)!.href).toBe(REPORTS.find((r) => r.label === "Trial balance")!.href);
  });

  it("searches a list only through the search box it has, and says the words back otherwise", () => {
    const customers = said("find customer Abebe");
    if (customers.kind !== "find") throw new Error(customers.kind);
    const c = findOffer(customers, DAY);
    expect(c.searched).toBe(true);
    expect(c.href).toBe("/customers?q=Abebe");

    const bills = findOffer({ kind: "find", list: "bills", text: "R-100", period: null }, DAY);
    expect(bills.href).toBe("/bills?search=R-100");
    expect(bills.party).toBe("supplier");

    // Quotes have a search box now (step 13): number, reference or the customer's name; there is no report of one customer's.
    const quotes = findOffer({ kind: "find", list: "quotes", text: "Abebe", period: null }, DAY);
    expect(quotes.searched).toBe(true);
    expect(quotes.href).toBe("/quotes?search=Abebe");
    expect(quotes.party).toBeNull();

    // Invoices are searched in their own list, and one customer's are on their report too.
    const invoices = findOffer({ kind: "find", list: "invoices", text: "Abebe", period: null }, DAY);
    expect([invoices.searched, invoices.href, invoices.party]).toEqual([true, "/invoices?search=Abebe", "customer"]);

    // Every list has a search box now; with nothing said to look for, the list opens as it is.
    expect(LISTS.filter((l) => l.search === undefined)).toEqual([]);
    expect(findOffer({ kind: "find", list: "quotes", text: "", period: null }, DAY)).toMatchObject({ searched: false, href: "/quotes" });
  });

  it("opens one customer's or supplier's documents on the report that lists them, for all dates unless a period was said", () => {
    expect(partyHref("invoices", "c1", null, DAY)).toBe("/reports/invoice-list?contact_id=c1&range=all");
    expect(partyHref("payments_made", "s1", { preset: "last_month" }, DAY)).toBe("/reports/payments-made?contact_id=s1&range=last_month");
    expect(partyHref("quotes", "c1", null, DAY)).toBeNull();
    for (const list of LISTS.filter((l) => l.by)) expect(partyHref(list.id, "x", null, DAY)).toMatch(/^\/reports\/[a-z-]+\?contact_id=x&range=all$/);
  });

  it("looks a document up by its number, of the kind said when it has a lookup, and opens a list that has none", () => {
    expect(documentOffer({ kind: "document", number: "INV-2026-0012", list: "invoices" })).toEqual({ number: "INV-2026-0012", lookup: { number: "INV-2026-0012", kind: "invoice" }, instead: null });
    expect(documentOffer({ kind: "document", number: "#45", list: null }).lookup).toEqual({ number: "45", kind: null });
    expect(documentOffer({ kind: "document", number: "45", list: "bills" }).lookup).toEqual({ number: "45", kind: "bill" });
    // Journal entries and payments have no lookup by number here: they are found by their own list's search (and by Ctrl+K).
    expect(documentOffer({ kind: "document", number: "JE-7", list: "journal" })).toEqual({ number: "JE-7", lookup: null, instead: { href: "/journal?search=JE-7", label: "Journal entries", searched: true } });
    expect(documentOffer({ kind: "document", number: "PAY-3", list: "payments" }).instead).toEqual({ href: "/payments?search=PAY-3", label: "Payments received", searched: true });
    expect(documentOffer({ kind: "document", number: "a b", list: null })).toEqual({ number: "a b", lookup: null, instead: null });
  });

  it("takes a number for the lookup only as the API takes it", () => {
    expect(lookupNumber(" INV-0012 ")).toBe("INV-0012");
    expect(lookupNumber("##12")).toBe("12");
    for (const bad of ["", "%", "INV 12", "12'", "-12", "x".repeat(41), "(12|13)"]) expect(lookupNumber(bad)).toBeNull();
    expect(lookupNumber("1".repeat(40))).toBe("1".repeat(40));
  });

  it("has a page for every kind of document", () => {
    expect(documentHref("credit_note", "a/b")).toBe("/invoices/a%2Fb");
    expect(documentHref("vendor_credit", "x")).toBe("/bills/x");
    expect(Object.keys(DOCUMENTS).sort()).toEqual(["bill", "credit_note", "expense", "invoice", "purchase_order", "quote", "sales_order", "sales_receipt", "vendor_credit"]);
  });
});

describe("plain fields of a new customer, supplier or product", () => {
  it("are only what was said, by each form's own field names", () => {
    expect(fieldsFor("customer", { name: "Selam Trading", email: "a@b.et", taxNumber: "0012345678" })).toEqual([["name", "Selam Trading"], ["email", "a@b.et"], ["tax_id", "0012345678"]]);
    expect(fieldsFor("supplier", { name: "Blue Nile", phone: "+251 911 000000" })).toEqual([["name", "Blue Nile"], ["phone", "+251 911 000000"]]);
    expect(fieldsFor("product", { name: "Consulting", service: true, price: "1500.00" })).toEqual([["name", "Consulting"], ["type", "service"], ["sale_price", "1500.00"]]);
    expect(fieldsFor("product", { name: "Coffee", unit: "bag", cost: "900.00", sku: "C-1" })).toEqual([["name", "Coffee"], ["sku", "C-1"], ["unit", "bag"], ["purchase_price", "900.00"]]);
    expect(fieldsFor("invoice", { name: "x" })).toEqual([]);
  });
});

describe("what a bill's line was spent on", () => {
  const accounts = [{ id: "a1", name: "Fuel", also: "6120" }, { id: "a2", name: "Office rent", also: "6200" }];
  it("is an account for words that are no product, and nothing for a product's line", () => {
    const ready = prepare({ party: "Total", lines: [{ item: "fuel", price: "2000.00" }, { item: "coffee" }] },
      { parties: [{ id: "s1", name: "Total Ethiopia" }], items: [{ id: "i1", name: "Coffee" }], categories: accounts });
    expect(ready.categories[0]?.choices.map((c) => c.id)).toEqual(["a1"]);
    expect(ready.categories[1]).toBeNull();
    expect(ready.items[1]?.choices.map((c) => c.id)).toEqual(["i1"]);
  });
  it("is left out where the form has no such accounts", () => {
    expect(prepare({ lines: [{ item: "fuel" }] }, { items: [] }).categories).toEqual([null]);
  });
});
