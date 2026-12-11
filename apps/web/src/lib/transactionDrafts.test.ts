import { describe, expect, it } from "vitest";
import { draftTabs, draftsHref, field, postedHref, reopenHref, rows, savedDraftHref } from "./transactionDrafts";

const ID = "6f1c2b9e-4d3a-4f5e-9a7b-1c2d3e4f5a6b";

describe("transaction drafts", () => {
  it("lists each kind's drafts in its own list's Drafts tab; a transfer's under its form", () => {
    expect(draftsHref("journal")).toBe("/journal?tab=drafts");
    expect(draftsHref("deposit")).toBe("/banking/deposits?tab=drafts");
    expect(draftsHref("receive_payment")).toBe("/payments?tab=drafts");
    expect(draftsHref("pay_bills")).toBe("/payments-made?tab=drafts");
    expect(draftsHref("refund")).toBe("/refunds?tab=drafts");
    expect(draftsHref("transfer")).toBe("/banking?tab=transfer");
    expect(savedDraftHref("deposit")).toBe("/banking/deposits?tab=drafts&saved=draft");
  });

  it("opens the list first, and the Drafts tab when asked, with its count", () => {
    expect(draftTabs({}, "Entries", 2).tab).toBe("list");
    const { tabs, tab } = draftTabs({ tab: "drafts" }, "Entries", 2);
    expect(tab).toBe("drafts");
    expect(tabs[1]).toMatchObject({ key: "drafts", label: "Drafts", count: 2 });
    expect(draftTabs({ tab: "nonsense" }, "Entries", 0).tab).toBe("list");
  });

  it("reads a payload's fields and lines, and nothing else", () => {
    const payload = { memo: "Rent", amount: 12, lines: [{ account_id: "a" }, "junk", null, [1]], other: { x: 1 } };
    expect(field(payload, "memo")).toBe("Rent");
    expect(field(payload, "amount")).toBe("12");
    expect(field(payload, "other")).toBeUndefined();
    expect(field(null, "memo")).toBeUndefined();
    expect(rows(payload, "lines")).toEqual([{ account_id: "a" }]);
    expect(rows(payload, "memo")).toEqual([]);
  });

  it("opens a draft again in its own form", () => {
    expect(reopenHref({ id: ID, kind: "journal", payload: {} })).toBe(`/journal/new?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "deposit", payload: {} })).toBe(`/banking/deposits/new?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "receive_payment", payload: { contact_id: "c1" } })).toBe(`/payments/new?customer=c1&draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "pay_bills", payload: { contact_id: "s1" } })).toBe(`/payments-made/new?supplier=s1&draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "transfer", payload: {} })).toBe(`/banking?tab=transfer&draft=${ID}`);
  });

  it("opens a refund draft on the credit or payment it refunds, for its side", () => {
    expect(reopenHref({ id: ID, kind: "refund", payload: { side: "customer", credit_id: "n1" } })).toBe(`/invoices/n1?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "refund", payload: { side: "supplier", credit_id: "b1" } })).toBe(`/bills/b1?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "refund", payload: { side: "customer", payment_id: "p1" } })).toBe(`/payments/p1?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "refund", payload: { side: "supplier", payment_id: "p2" } })).toBe(`/payments-made/p2?draft=${ID}`);
    expect(reopenHref({ id: ID, kind: "refund", payload: { side: "supplier" } })).toBe("/refunds?tab=drafts");
  });

  it("goes to the posted document, as the form does", () => {
    expect(postedHref({ kind: "journal", document: { id: "j1" } })).toBe("/journal/j1");
    expect(postedHref({ kind: "journal", document: { request: { id: "r1" } } })).toBe("/journal/requests/r1");
    expect(postedHref({ kind: "deposit", document: { id: "d1" } })).toBe("/banking/deposits/d1");
    expect(postedHref({ kind: "receive_payment", document: { id: "p1" } })).toBe("/payments/p1");
    expect(postedHref({ kind: "pay_bills", document: { id: "p2", warnings: [] } })).toBe("/payments-made/p2");
    expect(postedHref({ kind: "pay_bills", document: { id: "p2", warnings: [{ type: "cash_limit", message: "Over" }] } })).toBe("/payments-made/p2?cash=over");
    expect(postedHref({ kind: "refund", document: { id: "f1" } })).toBe("/refunds/f1");
    expect(postedHref({ kind: "transfer", document: { id: "t1" } })).toBe("/banking/transfers/t1");
  });
});
