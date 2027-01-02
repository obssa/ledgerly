import { describe, expect, it } from "vitest";
import type { Application } from "./applications";
import { creditNoteEditBody, creditNoteEditProblem, creditNoteFix } from "./creditNote";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

const applied = (over: Partial<Application> = {}): Application => ({
  kind: "credit_application", id: "a1", role: "credit", date: "2026-11-10", amount: "200.00", currency: "ETB",
  other: { type: "invoice", id: "i1", number: "INV-0004" }, can_unapply: true, ...over,
});

describe("what a credit note's page says about editing it", () => {
  it("offers Edit on a posted one the member may correct", () => {
    expect(creditNoteFix({ status: "posted", can: { correct: true }, correct_blocked: null })).toEqual({ state: "edit" });
  });

  it("says nothing for a draft, one awaiting approval or a void one", () => {
    for (const status of ["draft", "awaiting_approval", "void"]) expect(creditNoteFix({ status, can: { correct: false } })).toBeNull();
  });

  it("points to un-applying when its credit is in use", () => {
    const reason = "CN-0001 has credit applied to an invoice or paid back: un-apply it (or reverse the refund) first, then edit it.";
    expect(creditNoteFix({ status: "paid", can: { correct: false }, correct_blocked: reason, applications: [applied()] }))
      .toEqual({ state: "applied", reason, unapply: true });
    // Paid back only: a refund is reversed on its own page, so there is no Un-apply to point to.
    expect(creditNoteFix({ status: "part_paid", can: { correct: false }, correct_blocked: reason, applications: [applied({ kind: "payment_allocation", can_unapply: false })] }))
      .toEqual({ state: "applied", reason, unapply: false });
    // A role that may not edit still reads why (the API sends the reason whatever the role).
    expect(creditNoteFix({ status: "paid", can: { correct: false }, correct_blocked: null })?.state).toBe("applied");
  });

  it("gives the API's reason when something else is in the way, and names the role when nothing is", () => {
    expect(creditNoteFix({ status: "posted", can: { correct: false }, correct_blocked: "CN-0001 is registered with the tax authority; issue a credit note and a new invoice instead." }))
      .toEqual({ state: "blocked", reason: "CN-0001 is registered with the tax authority; issue a credit note and a new invoice instead." });
    expect(creditNoteFix({ status: "posted", can: { correct: false }, correct_blocked: null })).toEqual({ state: "role" });
  });
});

describe("the edit of a posted credit note, as sent", () => {
  const lines = JSON.stringify([{ description: "Coffee returned", quantity: "3", unit_price: "1,150.00", account_id: "acc", tax_rate_id: "", item_id: "item", project_id: "" }]);

  it("sends the date, the printed reason, the lines, why it changed and the version read", () => {
    expect(creditNoteEditBody(form([["credit_id", "cn1"], ["contact_id", "c1"], ["currency", "ETB"], ["issue_date", "2026-11-10"], ["notes", " Three bags came back "],
      ["reason", " It was 3 bags, not 2 "], ["lock_version", "4"], ["lines", lines], ["restock", "1"], ["tax_mode", "inclusive"], ["due_date", "2026-12-01"]])))
      .toEqual({
        contact_id: "c1", currency: "ETB", issue_date: "2026-11-10", notes: "Three bags came back", reason: "It was 3 bags, not 2", lock_version: 4,
        lines: [{ description: "Coffee returned", quantity: "3", unit_price: "1150.00", account_id: "acc", tax_rate_id: null, item_id: "item" }],
      });
  });

  it("sends the number the form shows, so another one typed is taken with the edit", () => {
    const body = creditNoteEditBody(form([["contact_id", "c1"], ["currency", "ETB"], ["issue_date", "2026-11-10"], ["notes", "Returned"], ["reason", "Wrong price"],
      ["number", " CN-BOOK-12 "], ["lines", lines]]));
    expect(body.number).toBe("CN-BOOK-12");
    expect("number" in creditNoteEditBody(form([["contact_id", "c1"], ["currency", "ETB"], ["issue_date", "2026-11-10"], ["notes", "Returned"], ["reason", "Wrong price"], ["lines", lines]]))).toBe(false);
  });

  it("sends the class and location when the form has them, and no version it does not know", () => {
    const body = creditNoteEditBody(form([["contact_id", "c1"], ["currency", "USD"], ["issue_date", "2026-11-10"], ["notes", "Returned"], ["reason", "Wrong price"],
      ["class_id", "k1"], ["location_id", "l1"], ["lock_version", ""], ["lines", lines]]));
    expect(body).toMatchObject({ class_id: "k1", location_id: "l1", currency: "USD" });
    expect(body).not.toHaveProperty("lock_version");
    expect(body).not.toHaveProperty("restock");
  });

  it("asks for what changed and why, then for the printed reason", () => {
    expect(creditNoteEditProblem(form([["reason", "ab"], ["notes", "Returned"]]))?.fields).toEqual({ reason: ["Required"] });
    expect(creditNoteEditProblem(form([["reason", "Wrong quantity"], ["notes", " "]]))?.fields).toEqual({ notes: ["Required"] });
    expect(creditNoteEditProblem(form([["reason", "Wrong quantity"], ["notes", "Returned"]]))).toBeNull();
  });
});
