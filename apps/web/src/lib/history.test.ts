import { describe, expect, it } from "vitest";
import { actionLabel, changesOf, diffStates, type HistoryAuditRow } from "./history";

const row = (action: string, before: unknown, after: unknown): HistoryAuditRow => ({
  id: 1, action, user_id: "u", user_name: "Hana", before, after, reason: null, created_at: "2026-11-21T09:00:00Z",
});

describe("document history", () => {
  it("names each kind of event in words", () => {
    expect(actionLabel("edited_after_posting")).toBe("Edited");
    expect(actionLabel("posted")).toBe("Approved and posted");
    expect(actionLabel("something_new")).toBe("Something new");
  });

  it("shows a renumber as the number before and after", () => {
    expect(actionLabel("document_renumbered")).toBe("Number changed");
    expect(changesOf(row("document_renumbered", JSON.stringify({ number: "INV-11-2026-0001" }), JSON.stringify({ number: "INV-11-2026-0100" }))))
      .toEqual([{ kind: "field", label: "Number", from: "INV-11-2026-0001", to: "INV-11-2026-0100" }]);
    expect(changesOf(row("document_renumbered", { reference: "R-100" }, { reference: "ET-55821-A" })))
      .toEqual([{ kind: "field", label: "Bill no. (supplier's number)", from: "R-100", to: "ET-55821-A" }]);
  });

  it("shows a certificate number entered after posting as the number before and after (181)", () => {
    expect(actionLabel("withholding_certificate_changed")).toBe("Certificate number changed");
    const changed = changesOf(row("withholding_certificate_changed", { withholding_certificate: "CUST-WHT-88" }, { withholding_certificate: "CUST-WHT-89" }));
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ kind: "field", from: "CUST-WHT-88", to: "CUST-WHT-89" });
    // Entered for the first time: nothing before.
    expect(changesOf(row("withholding_certificate_changed", { withholding_certificate: null }, { withholding_certificate: "CUST-WHT-88" }))).toHaveLength(1);
  });

  it("lists a draft's changed fields and lines", () => {
    const changes = changesOf(row("draft_saved",
      JSON.stringify({ total: "2000.00", due_date: null, lines: ["Roasting service × 2.0000 @ 1000.00"] }),
      JSON.stringify({ total: "3000.00", due_date: "2026-12-01", lines: ["Roasting service × 3.0000 @ 1000.00"] })));
    expect(changes).toEqual([
      { kind: "field", label: "Due date", from: "—", to: "2026-12-01" },
      { kind: "field", label: "Total", from: "2000.00", to: "3000.00" },
      { kind: "line", change: "removed", text: "Roasting service × 2 @ 1000.00" },
      { kind: "line", change: "added", text: "Roasting service × 3 @ 1000.00" },
    ]);
  });

  it("reads a correction's own field-by-field list, with lines as objects", () => {
    const changes = changesOf(row("edited_after_posting", null, {
      changes: {
        total: { old: "317400.00", new: "264500.00" },
        amount_due: { old: "317400.00", new: "264500.00" },
        lines: {
          old: [{ description: "Roasted coffee", quantity: "240.0000", unit_price: "1150.00" }],
          new: [{ description: "Roasted coffee", quantity: "200.0000", unit_price: "1150.00" }],
        },
      },
      version_saved: 1,
    }));
    expect(changes).toEqual([
      { kind: "field", label: "Total", from: "317400.00", to: "264500.00" },
      { kind: "line", change: "removed", text: "Roasted coffee × 240 @ 1150.00" },
      { kind: "line", change: "added", text: "Roasted coffee × 200 @ 1150.00" },
    ]);
  });

  it("reads an edited payment in its own words: its fields, and what it settles as lines", () => {
    const changes = changesOf({ ...row("edited_after_posting", null, null), subject_type: "payment", after: JSON.stringify({
      version_saved: 1,
      changes: {
        amount: { old: "300.00", new: "500.00" }, method: { old: "cash", new: "bank_transfer" }, account: { old: "1000 Cash", new: "1010 Bank" }, account_id: { old: "a", new: "b" },
        allocations: { old: [{ document_id: "i1", document: "INV-0001", amount: "300.00" }], new: [{ document_id: "i1", document: "INV-0001", amount: "100.00" }, { document_id: "i2", document: "INV-0002", amount: "400.00" }] },
      },
    }) });
    expect(changes).toEqual([
      { kind: "field", label: "Account", from: "1000 Cash", to: "1010 Bank" },
      { kind: "field", label: "Payment method", from: "cash", to: "bank transfer" },
      { kind: "field", label: "Amount", from: "300.00", to: "500.00" },
      { kind: "line", change: "removed", text: "INV-0001 · 300.00" },
      { kind: "line", change: "added", text: "INV-0001 · 100.00" },
      { kind: "line", change: "added", text: "INV-0002 · 400.00" },
    ]);
  });

  it("reads an edited expense in its own words: the receipt number, the account paid from and how it was paid", () => {
    const changes = changesOf({ ...row("edited_after_posting", null, {
      changes: {
        reference: { old: "R-0091", new: "R-0092" },
        paid_from: { old: "1000 Cash on hand", new: "1020 Bank account" },
        payment_method: { old: "cash", new: "bank_transfer" },
        total: { old: "2300.00", new: "2875.00" },
      },
      version_saved: 1,
    }), subject_type: "expense" });
    expect(changes).toEqual([
      { kind: "field", label: "Receipt number", from: "R-0091", to: "R-0092" },
      { kind: "field", label: "Paid from", from: "1000 Cash on hand", to: "1020 Bank account" },
      { kind: "field", label: "Payment method", from: "cash", to: "bank transfer" },
      { kind: "field", label: "Total", from: "2300.00", to: "2875.00" },
    ]);
  });

  it("reads a payment moved to another of the company's methods by its names, even of the same kind (173)", () => {
    const changes = changesOf({ ...row("edited_after_posting", null, null), subject_type: "payment", after: JSON.stringify({
      version_saved: 2,
      changes: { method_name: { old: "Telebirr", new: "Telebirr business" }, payment_method_id: { old: "m1", new: "m2" } },
    }) });
    expect(changes).toEqual([{ kind: "field", label: "Payment method", from: "Telebirr", to: "Telebirr business" }]);
    const expense = changesOf({ ...row("edited_after_posting", null, {
      changes: { payment_method: { old: "cash", new: "mobile_money" }, payment_method_name: { old: "Cash", new: "Telebirr business" } },
      version_saved: 1,
    }), subject_type: "expense" });
    expect(expense).toEqual([{ kind: "field", label: "Payment method", from: "Cash", to: "Telebirr business" }]);
  });

  it("shows nothing for events that change no fields, and keeps unchanged lines out", () => {
    expect(changesOf(row("posted", null, JSON.stringify({ number: "INV-1" })))).toEqual([]);
    expect(diffStates({ lines: ["A × 1 @ 5.00", "B × 2 @ 1.00"] }, { lines: ["B × 2 @ 1.00", "A × 1 @ 5.00"] })).toEqual([]);
    expect(changesOf(row("draft_saved", "not json", "{}"))).toEqual([]);
  });
});

describe("a transfer's history (148)", () => {
  it("shows what an edit changed with the transfer's own names, and nothing for the record of its second entry", () => {
    const before = { number: "TRF-7", version: 1, date: "2026-11-12", from_account: "1100 CBE current", to_account: "1000 Cash on hand", amount: "300.00", currency: "ETB",
      amount_received: "300.00", received_currency: "ETB", fx_rate: null, fx_rate_to: null, fee: "5.00", memo: "Float for the till" };
    const after = { ...before, version: 2, date: "2026-11-13", to_account: "1010 Petty cash", amount: "350.00", amount_received: "350.00", fee: "0.00", memo: null,
      version_saved: 1, journal_entry: 41, replaced_entry_id: "e1", mirror_entry_id: "e2", entry_id: "e3" };
    expect([actionLabel("money_transferred"), actionLabel("transfer_edited"), actionLabel("transfer_voided")]).toEqual(["Transfer made", "Edited", "Voided"]);
    expect(changesOf(row("transfer_edited", JSON.stringify(before), JSON.stringify(after)))).toEqual([
      { kind: "field", label: "Date", from: "2026-11-12", to: "2026-11-13" },
      { kind: "field", label: "To", from: "1000 Cash on hand", to: "1010 Petty cash" },
      { kind: "field", label: "Amount sent", from: "300.00", to: "350.00" },
      { kind: "field", label: "Amount received", from: "300.00", to: "350.00" },
      { kind: "field", label: "Fee", from: "5.00", to: "0.00" },
      { kind: "field", label: "Memo", from: "Float for the till", to: "—" },
    ]);
    // Between two foreign currencies the second entry has a record of its own: the entries it names, and no fields.
    expect(changesOf(row("transfer_edited", JSON.stringify({ number: "TRF-7", leg: "in" }),
      JSON.stringify({ number: "TRF-7", leg: "in", journal_entry: 42, replaced_entry_id: "e4", mirror_entry_id: "e5", entry_id: "e6" })))).toEqual([]);
    expect(changesOf(row("money_transferred", null, JSON.stringify({ to: "Cash on hand", amount: "300", transfer: "TRF-7" })))).toEqual([]);
  });
});

describe("a journal's history (130)", () => {
  it("shows an edit's fields and lines, before and after, with the journal's own names", () => {
    const before = { reference: "JE-7", date: "2026-11-10", memo: "Accrued rent", currency: "ETB", fx_rate: "1.000000", entry: 41,
      lines: [{ account: "6100 Rent", description: null, debit: "400.00", credit: "0.00", contact: null }, { account: "3000 Equity", debit: "0.00", credit: "400.00" }] };
    const after = { ...before, date: "2026-11-12", memo: "Accrued rent, corrected", entry: 44, version_saved: 1,
      lines: [{ account: "6100 Rent", description: "Rent", debit: "450.00", credit: "0.00", contact: "Abebe Traders" }, { account: "3000 Equity", debit: "0.00", credit: "450.00" }] };
    expect(actionLabel("journal_edited")).toBe("Edited");
    expect(changesOf(row("journal_edited", JSON.stringify(before), JSON.stringify(after)))).toEqual([
      { kind: "field", label: "Date", from: "2026-11-10", to: "2026-11-12" },
      { kind: "field", label: "Memo", from: "Accrued rent", to: "Accrued rent, corrected" },
      { kind: "line", change: "removed", text: "6100 Rent · Dr 400.00" },
      { kind: "line", change: "removed", text: "3000 Equity · Cr 400.00" },
      { kind: "line", change: "added", text: "6100 Rent · Dr 450.00 · Rent · Abebe Traders" },
      { kind: "line", change: "added", text: "3000 Equity · Cr 450.00" },
    ]);
  });
});
