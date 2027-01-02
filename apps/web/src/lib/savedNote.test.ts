import { describe, expect, it } from "vitest";
import { nextFormHref, savedLine, savedName, savedNote, wantsNew } from "./savedNote";

const ID = "0b9f6a52-3c1e-4d7a-9e2b-5f1c8a7d6e40";

describe("Save and new: where it goes", () => {
  it("opens the empty form of the same kind with the number and the id of what was saved", () => {
    expect(nextFormHref("invoice", { id: ID, number: "INV-0007" })).toBe(`/invoices/new?saved=INV-0007&open=${ID}`);
    expect(nextFormHref("sales_receipt", { id: ID, number: "SR 12/a" })).toBe(`/sales-receipts/new?saved=SR%2012%2Fa&open=${ID}`);
    expect(nextFormHref("transfer", { id: ID, number: "TRF-3" })).toBe(`/banking/transfers/new?saved=TRF-3&open=${ID}`);
  });

  it("leaves the number out for what has none, and adds what became of the posting", () => {
    expect(nextFormHref("payment", { id: ID })).toBe(`/payments/new?open=${ID}`);
    expect(nextFormHref("payment_made", { id: ID, number: null })).toBe(`/payments-made/new?open=${ID}`);
    expect(nextFormHref("bill", { id: ID, number: "B-1" }, "posted=0")).toBe(`/bills/new?saved=B-1&open=${ID}&posted=0`);
    expect(nextFormHref("invoice", { id: ID, number: 12 }, "posted=sent")).toBe(`/invoices/new?saved=12&open=${ID}&posted=sent`);
    expect(nextFormHref("quote", { id: ID, number: "Q-1" }, "left=1")).toBe(`/quotes/new?saved=Q-1&open=${ID}&left=1`);
  });

  it("is asked for by the button's own field, nothing else", () => {
    const form = new FormData();
    expect(wantsNew(form)).toBe(false);
    form.set("then", "close");
    expect(wantsNew(form)).toBe(false);
    form.set("then", "new");
    expect(wantsNew(form)).toBe(true);
  });
});

describe("Save and new: what the empty form says", () => {
  it("says nothing on a form opened on its own, or with an id that is not one", () => {
    expect(savedNote("invoice", {})).toBeNull();
    expect(savedNote("invoice", { saved: "INV-1" })).toBeNull();
    expect(savedNote("invoice", { saved: "INV-1", open: "../../settings" })).toBeNull();
    expect(savedNote("invoice", { saved: "INV-1", open: [ID, ID] })).toBeNull();
  });

  it("reads the number, the page and what became of it", () => {
    expect(savedNote("invoice", { saved: "INV-0007", open: ID })).toEqual({ id: ID, number: "INV-0007", state: "saved", href: `/invoices/${ID}` });
    expect(savedNote("expense", { saved: "EXP-2", open: ID.toUpperCase(), posted: "0" })).toEqual({ id: ID, number: "EXP-2", state: "draft", href: `/expenses/${ID}` });
    expect(savedNote("bill", { saved: "B-9", open: ID, posted: "sent" })?.state).toBe("sent");
    expect(savedNote("purchase_order", { saved: "PO-4", open: ID, left: "1" })?.state).toBe("left");
    expect(savedNote("payment", { open: ID })).toEqual({ id: ID, number: "", state: "saved", href: `/payments/${ID}` });
  });

  it("takes a flag it does not know, or one that is not this kind's, as saved", () => {
    expect(savedNote("invoice", { saved: "INV-1", open: ID, posted: "yes" })?.state).toBe("saved");
    // An invoice has no step after saving that can be left undone.
    expect(savedNote("invoice", { saved: "INV-1", open: ID, left: "1" })?.state).toBe("saved");
  });

  it("keeps the number to one line of a number's length", () => {
    expect(savedNote("invoice", { saved: `  INV\n-1\u0007  `, open: ID })?.number).toBe("INV -1");
    expect(savedNote("invoice", { saved: "x".repeat(200), open: ID })?.number).toHaveLength(40);
  });

  it("says it was saved, with the number when it has one", () => {
    const saved = savedNote("invoice", { saved: "INV-0007", open: ID })!;
    expect(savedLine("invoice", saved)).toEqual({ lead: "Saved INV-0007.", tail: "This is a new invoice." });
    expect(savedLine("payment_made", savedNote("payment_made", { open: ID })!)).toEqual({ lead: "Saved the payment.", tail: "This is a new payment." });
    expect(savedLine("sales_receipt", savedNote("sales_receipt", { saved: "SR-1", open: ID })!).tail).toBe("This is a new cash sale.");
  });

  it("says a refused posting left a draft, with the reason when it is known", () => {
    const saved = savedNote("expense", { saved: "EXP-2", open: ID, posted: "0" })!;
    expect(savedLine("expense", saved, "The period is closed.").lead).toBe("EXP-2 is saved as a draft, not posted. The period is closed.");
    expect(savedLine("expense", saved).lead).toBe("EXP-2 is saved as a draft, not posted. Open it and click Post to see why.");
  });

  it("says it went for approval, or which step was left", () => {
    expect(savedLine("bill", savedNote("bill", { saved: "B-9", open: ID, posted: "sent" })!).lead).toBe("B-9 is saved and sent for approval. Someone who may approve it posts it.");
    expect(savedLine("quote", savedNote("quote", { saved: "Q-1", open: ID, left: "1" })!).lead).toBe("Q-1 is saved, but not marked as sent. Open it to see why.");
    expect(savedLine("sales_order", savedNote("sales_order", { saved: "SO-1", open: ID, left: "1" })!).lead).toBe("SO-1 is saved, but not confirmed. Open it to see why.");
    expect(savedLine("purchase_order", savedNote("purchase_order", { open: ID, left: "1" })!).lead).toBe("The purchase order is saved, but not issued. Open it to see why.");
  });

  it("names each kind as a person would", () => {
    expect(savedName("purchase_requisition")).toBe("requisition");
    expect(savedName("sales_receipt")).toBe("cash sale");
  });
});
