import { describe, expect, it } from "vitest";
import type { OpenItemLine } from "./applications";
import { blankDepositLine, newDepositLine } from "./deposit";
import {
  afterQuickPayment, dismissNote, fillOldestFirst, lineStartAmount, nameNote, nameOpenFromDocuments, nameOpenFromItems, noteDismissed, recordedNotice,
  waitingFrom, waitingWith,
} from "./depositNames";

const item = (more: Partial<OpenItemLine> & Pick<OpenItemLine, "kind" | "id" | "open">): OpenItemLine => ({
  journal_entry_id: null, number: null, reference: null, memo: null, date: "2026-11-01", due_date: null, currency: "ETB", fx_rate: "1.000000", original: more.open, ...more,
});
const line = (more: Partial<ReturnType<typeof newDepositLine>>) => ({ ...newDepositLine(), ...more });

// Abebe Trading owes two invoices in birr (the later one first, as an API might give them) and one in dollars; a
// credit note and a journal's amount are not invoices, and a paid invoice is not open.
const abebe = nameOpenFromItems("customer", {
  owed: [
    item({ kind: "invoice", id: "inv3", number: "INV-0003", date: "2026-11-01", due_date: "2026-11-30", open: "8000.00" }),
    item({ kind: "invoice", id: "inv2", number: "INV-0002", date: "2026-10-01", due_date: "2026-10-31", open: "4400.00" }),
    item({ kind: "invoice", id: "usd1", number: "INV-0004", date: "2026-11-05", due_date: "2026-12-05", currency: "USD", open: "300.00" }),
    item({ kind: "invoice", id: "paid", number: "INV-0001", open: "0.00" }),
    item({ kind: "journal", id: "jv1", number: "JV-1", open: "50.00" }),
  ],
  credits: [item({ kind: "credit_note", id: "cn1", number: "CN-1", open: "100.00" })],
});

// Selam Supplies: three bills in birr (known by their own numbers when they have them), a supplier credit and an advance.
const selam = nameOpenFromItems("supplier", {
  owed: [
    item({ kind: "bill", id: "b1", number: "BILL-0001", reference: "S-71", date: "2026-10-02", due_date: "2026-11-01", open: "10000.00" }),
    item({ kind: "bill", id: "b2", number: "BILL-0002", date: "2026-10-15", due_date: null, open: "12000.00" }),
    item({ kind: "bill", id: "b3", number: "BILL-0003", reference: "S-77", date: "2026-11-03", due_date: "2026-12-03", open: "18000.00" }),
  ],
  credits: [
    item({ kind: "payment_made", id: "adv", number: "TT-9", reference: "TT-9", date: "2026-11-06", open: "90.00" }),
    item({ kind: "vendor_credit", id: "vc1", number: "VC-0001", reference: "RC-1", date: "2026-10-20", open: "5000.00" }),
    item({ kind: "journal", id: "jv2", number: "JV-2", open: "70.00" }),
  ],
});

describe("what is open for the name on a deposit line", () => {
  it("names a customer's open invoices in the deposit's currency, and offers to receive against them", () => {
    const note = nameNote(abebe, "Abebe Trading", "ETB")!;
    expect(note.text).toBe("Abebe Trading has 2 open invoices, ETB 12,400.00.");
    // Oldest first, by due date.
    expect(note.owed.map((o) => o.number)).toEqual(["INV-0002", "INV-0003"]);
    expect(note.others).toEqual([{ currency: "USD", count: 1, documents: 1, journals: 0, total: "300.00" }]);
    expect(note).toMatchObject({ receive: true, refund: false, pay: false, credits: [], creditText: null });
    expect(nameNote({ ...abebe, owed: abebe.owed.slice(0, 1) }, "Abebe Trading", "ETB")!.text).toBe("Abebe Trading has 1 open invoice, ETB 4,400.00.");
  });

  it("tells a supplier's open bills and what they hold of ours, with nothing to receive", () => {
    const note = nameNote(selam, "Selam Supplies", "ETB")!;
    expect(note.text).toBe("You owe Selam Supplies 3 open bills, ETB 40,000.00.");
    // A bill by the supplier's own number; one with no due date by its date (15 Oct, before S-71's due date of 1 Nov).
    expect(note.owed.map((o) => o.number)).toEqual(["BILL-0002", "S-71", "S-77"]);
    expect(note.credits.map((c) => c.label)).toEqual(["Supplier credit RC-1", "Advance TT-9"]);
    expect(note.creditText).toBe("Selam Supplies holds 1 supplier credit and 1 advance of ours, ETB 5,090.00.");
    expect(note).toMatchObject({ receive: false, refund: true, pay: true, others: [] });
  });

  it("speaks of a credit alone, or of other currencies alone, and of nothing when nothing is open", () => {
    const creditOnly = nameNote({ ...selam, owed: [] }, "Selam Supplies", "ETB")!;
    expect(creditOnly.text).toBeNull();
    expect(creditOnly.refund).toBe(true);

    const dollarsOnly = nameNote(abebe, "Abebe Trading", "EUR")!;
    expect(dollarsOnly.text).toBe("Abebe Trading has no open invoices in EUR.");
    expect(dollarsOnly.others.map((o) => `${o.currency} ${o.total}`)).toEqual(["ETB 12400.00", "USD 300.00"]);
    expect(dollarsOnly.receive).toBe(false);

    expect(nameNote({ side: "customer", owed: [], credits: [], full: true }, "Hana", "ETB")).toBeNull();
  });

  it("shows the list of open bills or invoices to a role that cannot settle them, without the quick payment", () => {
    const listed = nameOpenFromDocuments("customer", [
      { id: "i2", number: "INV-0002", issue_date: "2026-10-01", due_date: "2026-10-31", currency: "ETB", amount_due: "4400.00" },
      { id: "i9", number: "INV-0009", issue_date: "2026-09-01", due_date: null, currency: "ETB", amount_due: "0.00" },
    ]);
    const note = nameNote(listed, "Abebe Trading", "ETB")!;
    expect(note.text).toBe("Abebe Trading has 1 open invoice, ETB 4,400.00.");
    expect(note.receive).toBe(false);
    // A supplier's bills from their list: named by the supplier's own number, and Pay bills not offered.
    const bills = nameOpenFromDocuments("supplier", [{ id: "b", number: "BILL-0001", reference: "S-71", issue_date: "2026-10-02", due_date: null, currency: "ETB", amount_due: "10.00" }]);
    expect(bills.owed[0].number).toBe("S-71");
    expect(nameNote(bills, "Selam Supplies", "ETB")).toMatchObject({ text: "You owe Selam Supplies 1 open bill, ETB 10.00.", pay: false, refund: false, creditText: null });
  });

  it("fills the invoices oldest first, up to what the payment settles", () => {
    const owed = nameNote(abebe, "Abebe Trading", "ETB")!.owed;
    expect(fillOldestFirst("5,000", owed)).toEqual(["4400.00", "600.00"]);
    expect(fillOldestFirst("12400.00", owed)).toEqual(["4400.00", "8000.00"]);
    // More than is owed: every invoice in full, the rest a credit (the payment's acknowledgement says so).
    expect(fillOldestFirst("20000", owed)).toEqual(["4400.00", "8000.00"]);
    expect(fillOldestFirst("", owed)).toEqual(["", ""]);
    expect(lineStartAmount({ amount: "12,400" })).toBe("12400.00");
    expect(lineStartAmount({ amount: "-50" })).toBe("");
    expect(lineStartAmount({ amount: "12a" })).toBe("");
  });

  it("puts a note away for the line and the name, and shows another name's", () => {
    const put = dismissNote({}, "l1", "abebe");
    expect(noteDismissed(put, "l1", "abebe")).toBe(true);
    expect(noteDismissed(put, "l1", "selam")).toBe(false);
    expect(noteDismissed(put, "l2", "abebe")).toBe(false);
    expect(dismissNote(put, "l1", "selam")).toEqual({ l1: "selam" });
  });
});

describe("a payment recorded from a deposit line", () => {
  const recorded = { id: "p1", contact_id: "abebe", contact: { name: "Abebe Trading" }, payment_date: "2026-11-10", method: "cheque", reference: "CHQ-88", currency: "ETB", amount: "12400.00" };

  it("waits as the API lists it, booked in the company's currency", () => {
    expect(waitingFrom(recorded, "ETB")).toEqual({ id: "p1", date: "2026-11-10", contact_id: "abebe", received_from: "Abebe Trading", method: "cheque", reference: "CHQ-88", currency: "ETB", amount: "12400.00", booked: "12400.00" });
    expect(waitingFrom({ ...recorded, amount: "1000.00", fee: "15.00" }, "ETB")).toMatchObject({ amount: "985.00", booked: "985.00" });
    // 100.00 USD at 134.523333 is 13,452.33; a 2.00 fee at the rate is 269.05.
    const usd = { ...recorded, currency: "USD", amount: "100.00", fx_rate: "134.523333" };
    expect(waitingFrom(usd, "ETB")).toMatchObject({ amount: "100.00", booked: "13452.33" });
    expect(waitingFrom({ ...usd, fee: "2.00" }, "ETB")).toMatchObject({ amount: "98.00", booked: "13183.28" });
    expect(waitingFrom({ ...usd, fee: "2.00", account_amount: "13500.00" }, "ETB")).toMatchObject({ booked: "13230.95" });
  });

  it("keeps the company's payment method it was recorded by (173), so the deposit names it", () => {
    expect(waitingFrom({ ...recorded, method: "mobile_money", payment_method_id: "telebirr" }, "ETB"))
      .toMatchObject({ method: "mobile_money", payment_method_id: "telebirr" });
    // One recorded by a built-in method carries no id: it reads as its kind's built-in.
    expect(waitingFrom(recorded, "ETB")).not.toHaveProperty("payment_method_id");
  });

  it("takes the line's place, ticked, and leaves every other line and tick as it was", () => {
    const abebeLine = line({ contact_id: "abebe", amount: "12,400.00", account_id: "sales" });
    const owner = line({ account_id: "equity", amount: "500" });
    const blank = line({});
    const payment = waitingFrom(recorded, "ETB");
    const after = afterQuickPayment({ lines: [abebeLine, owner, blank], selected: ["p0"], waiting: [] }, abebeLine.key, payment);
    expect(after.lines).toEqual([owner, blank]);
    expect(after.selected).toEqual(["p0", "p1"]);
    expect(after.waiting).toEqual([payment]);
    expect(after.rest).toBeNull();
    expect(recordedNotice("payment", "Abebe Trading", payment, after.rest)).toBe("Payment from Abebe Trading, ETB 12,400.00, is recorded into undeposited funds and ticked on this deposit.");
    // Recorded once: the same payment again adds nothing.
    const again = afterQuickPayment({ lines: after.lines, selected: after.selected, waiting: after.waiting }, abebeLine.key, payment);
    expect(again.selected).toEqual(["p0", "p1"]);
    expect(again.waiting).toHaveLength(1);
  });

  it("keeps what is over on the line when the payment is less, and opens a blank line when none is left", () => {
    const abebeLine = line({ contact_id: "abebe", amount: "15,000.00" });
    const payment = waitingFrom(recorded, "ETB");
    const less = afterQuickPayment({ lines: [abebeLine], selected: [], waiting: [] }, abebeLine.key, payment);
    expect(less.rest).toBe("2600.00");
    expect(less.lines[0]).toEqual({ ...abebeLine, amount: "2,600.00" });
    expect(less.lines).toHaveLength(2);
    expect(blankDepositLine(less.lines[1])).toBe(true);
    expect(recordedNotice("payment", "Abebe Trading", payment, less.rest)).toBe(
      "Payment from Abebe Trading, ETB 12,400.00, is recorded into undeposited funds and ticked on this deposit. The line keeps the other ETB 2,600.00.");

    // A payment of more than the line: the line goes, nothing is kept.
    const more = afterQuickPayment({ lines: [line({ contact_id: "abebe", amount: "10000" })], selected: [], waiting: [] }, "gone", payment);
    expect(more.lines).toHaveLength(2);
    const only = line({ contact_id: "abebe", amount: "10000" });
    const taken = afterQuickPayment({ lines: [only], selected: [], waiting: [] }, only.key, payment);
    expect(taken.rest).toBeNull();
    expect(taken.lines).toHaveLength(1);
    expect(blankDepositLine(taken.lines[0])).toBe(true);
  });

  it("lists the payments recorded here after the API's, each once", () => {
    const given = [{ id: "p0" }, { id: "p1" }];
    expect(waitingWith(given, [{ id: "p1" }, { id: "p2" }]).map((p) => p.id)).toEqual(["p0", "p1", "p2"]);
    expect(recordedNotice("refund", "Selam Supplies", { ...waitingFrom(recorded, "ETB"), amount: "60.00" }, null)).toBe(
      "Refund from Selam Supplies, ETB 60.00, is recorded into undeposited funds and ticked on this deposit.");
  });
});
