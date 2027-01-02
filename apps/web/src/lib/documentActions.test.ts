import { describe, expect, it } from "vitest";
import { actionInAddress, menu, menus, summaryOf, withoutAction, workflowOf, type MenuItem } from "./documentActions";

const all = { approve: true, edit: true, void: true };
const doc = (type: string, status: string, can = all, einvoice_submissions: { status: string }[] = []) => ({ type, status, can, einvoice_submissions });

describe("menu", () => {
  const send: MenuItem = { kind: "action", label: "Email", name: "send" };
  const pdf: MenuItem = { kind: "link", label: "Download PDF", href: "/invoices/1/pdf", download: true };

  it("keeps the items that apply, in order", () => {
    expect(menu("Send", send, false, null, undefined, pdf)).toEqual({ label: "Send", items: [send, pdf] });
  });

  it("is no menu at all when nothing applies", () => {
    expect(menu("Send", false, null)).toBeNull();
    expect(menu("Send")).toBeNull();
  });

  it("is no menu when all it holds is an explanation", () => {
    expect(menu("More", { kind: "note", text: "Registered with the tax authority." })).toBeNull();
  });

  it("keeps an explanation beside something to choose", () => {
    const note: MenuItem = { kind: "note", text: "Registered with the tax authority." };
    expect(menu("More", send, note)?.items).toEqual([send, note]);
  });

  it("drops the menus that are not there", () => {
    const more = menu("More", send);
    expect(menus(menu("Send"), more, null, false)).toEqual([more]);
    expect(menus()).toEqual([]);
  });
});

describe("workflowOf", () => {
  it("offers Approve on a draft and on one awaiting approval, to whoever may post", () => {
    expect(workflowOf(doc("invoice", "draft")).approve).toBe(true);
    expect(workflowOf(doc("invoice", "awaiting_approval")).approve).toBe(true);
    expect(workflowOf(doc("invoice", "posted")).approve).toBe(false);
    expect(workflowOf(doc("invoice", "draft", { ...all, approve: false })).approve).toBe(false);
  });

  it("offers Send for approval only on a draft of someone who may not post it", () => {
    expect(workflowOf(doc("bill", "draft", { approve: false, edit: true, void: false })).submit).toBe(true);
    expect(workflowOf(doc("bill", "draft")).submit).toBe(false);
    expect(workflowOf(doc("bill", "awaiting_approval", { approve: false, edit: true, void: false })).submit).toBe(false);
    expect(workflowOf(doc("bill", "draft", { approve: false, edit: false, void: false })).submit).toBe(false);
  });

  it("offers Reject on an invoice or bill awaiting approval, never on a credit", () => {
    expect(workflowOf(doc("invoice", "awaiting_approval")).reject).toBe(true);
    expect(workflowOf(doc("bill", "awaiting_approval")).reject).toBe(true);
    expect(workflowOf(doc("credit_note", "awaiting_approval")).reject).toBe(false);
    expect(workflowOf(doc("vendor_credit", "awaiting_approval")).reject).toBe(false);
    expect(workflowOf(doc("invoice", "draft")).reject).toBe(false);
    expect(workflowOf(doc("invoice", "awaiting_approval", { ...all, approve: false })).reject).toBe(false);
  });

  it("voids a draft or a posted invoice or bill, not one part paid, paid, or awaiting approval", () => {
    for (const type of ["invoice", "bill"]) {
      expect(workflowOf(doc(type, "draft")).void).toBe(true);
      expect(workflowOf(doc(type, "posted")).void).toBe(true);
      for (const status of ["awaiting_approval", "part_paid", "paid", "void"]) expect(workflowOf(doc(type, status)).void).toBe(false);
    }
    expect(workflowOf(doc("invoice", "posted", { ...all, void: false })).void).toBe(false);
  });

  it("never voids a credit note, and voids a supplier credit", () => {
    expect(workflowOf(doc("credit_note", "draft")).void).toBe(false);
    expect(workflowOf(doc("credit_note", "posted")).void).toBe(false);
    expect(workflowOf(doc("vendor_credit", "posted")).void).toBe(true);
  });

  it("does not void an invoice registered with the tax authority, and says it is registered", () => {
    for (const status of ["cleared", "submitted"]) {
      const flow = workflowOf(doc("invoice", "posted", all, [{ status }]));
      expect(flow.void).toBe(false);
      expect(flow.registered).toBe(true);
    }
    const rejected = workflowOf(doc("invoice", "posted", all, [{ status: "rejected" }]));
    expect(rejected.void).toBe(true);
    expect(rejected.registered).toBe(false);
  });

  it("still voids a registered supplier credit: only what the company issues is registered", () => {
    expect(workflowOf(doc("vendor_credit", "posted", all, [{ status: "cleared" }])).void).toBe(true);
  });

  it("names the document and tells bills from invoices", () => {
    expect(workflowOf(doc("invoice", "draft"))).toMatchObject({ bill: false, noun: "invoice", draft: true });
    expect(workflowOf(doc("credit_note", "posted"))).toMatchObject({ bill: false, noun: "credit note", draft: false });
    expect(workflowOf(doc("bill", "posted"))).toMatchObject({ bill: true, noun: "bill" });
    expect(workflowOf(doc("vendor_credit", "posted"))).toMatchObject({ bill: true, noun: "supplier credit" });
  });

  it("works without the e-invoice list (a bill has none)", () => {
    expect(workflowOf({ type: "bill", status: "posted", can: all }).void).toBe(true);
    expect(workflowOf({ type: "bill", status: "posted", can: all, einvoice_submissions: null }).registered).toBe(false);
  });
});

describe("summaryOf", () => {
  const sum = (type: string, status: string, total: string, amount_due: string, applications: { kind: string }[] = []) => ({ type, status, total, amount_due, applications });

  it("shows an open invoice's total, nothing paid, and the whole of it due", () => {
    expect(summaryOf(sum("invoice", "posted", "1180.00", "1180.00"))).toEqual({
      open: { label: "Balance due", amount: "1180.00" }, idle: null,
      rows: [{ label: "Total", amount: "1180.00" }, { label: "Paid", amount: "0.00" }],
    });
  });

  it("works out what was paid from what is left", () => {
    const s = summaryOf(sum("invoice", "part_paid", "1180.00", "680.00", [{ kind: "payment_allocation" }]));
    expect(s.open.amount).toBe("680.00");
    expect(s.rows).toEqual([{ label: "Total", amount: "1180.00" }, { label: "Paid", amount: "500.00" }]);
  });

  it("says Paid or credited once a credit is among what settled it", () => {
    const s = summaryOf(sum("bill", "paid", "2500.00", "0.00", [{ kind: "payment_allocation" }, { kind: "item_application" }]));
    expect(s.rows[1]).toEqual({ label: "Paid or credited", amount: "2500.00" });
    expect(summaryOf(sum("invoice", "paid", "100.00", "0.00", [{ kind: "credit_application" }])).rows[1].label).toBe("Paid or credited");
  });

  it("keeps the tax withheld on the document out of Paid: what is due started at the total less it", () => {
    // A bill of 2,300.00 with 60.00 withheld: 2,240.00 is owed and nothing is paid yet.
    expect(summaryOf({ ...sum("bill", "posted", "2300.00", "2240.00"), withholding: "60.00" })).toEqual({
      open: { label: "Balance due", amount: "2240.00" }, idle: null,
      rows: [{ label: "Total", amount: "2300.00" }, { label: "Paid", amount: "0.00" }, { label: "Tax withheld", amount: "60.00" }],
    });
    // Paid in full by the 2,240.00.
    expect(summaryOf({ ...sum("invoice", "paid", "2300.00", "0.00", [{ kind: "payment_allocation" }]), withholding: "60.00" }).rows)
      .toEqual([{ label: "Total", amount: "2300.00" }, { label: "Paid", amount: "2240.00" }, { label: "Tax withheld", amount: "60.00" }]);
    // A credit of half of it gives 30.00 back: 1,120.00 of credit, none used.
    expect(summaryOf({ ...sum("credit_note", "posted", "1150.00", "1120.00"), withholding: "30.00" }).rows)
      .toEqual([{ label: "Credit total", amount: "1150.00" }, { label: "Used or paid back", amount: "0.00" }, { label: "Tax withheld given back", amount: "30.00" }]);
    // None, or a draft: as before.
    expect(summaryOf({ ...sum("bill", "posted", "100.00", "100.00"), withholding: "0.00" }).rows).toHaveLength(2);
    expect(summaryOf({ ...sum("bill", "draft", "2300.00", "2240.00"), withholding: "60.00" }).rows).toHaveLength(1);
  });

  it("keeps a write-off out of Paid and on a line of its own", () => {
    const s = summaryOf(sum("invoice", "part_paid", "1000.00", "0.00", [{ kind: "payment_allocation" }]), { writtenOff: "400.00" });
    expect(s.rows).toEqual([{ label: "Total", amount: "1000.00" }, { label: "Paid", amount: "600.00" }, { label: "Written off", amount: "400.00" }]);
  });

  it("keeps retention the customer holds back out of Paid too", () => {
    // 1,000.00 invoiced, 100.00 held until the work is complete, 300.00 paid: 600.00 is owed now.
    const s = summaryOf(sum("invoice", "part_paid", "1000.00", "600.00", [{ kind: "payment_allocation" }]), { retained: "100.00" });
    expect(s.open).toEqual({ label: "Balance due", amount: "600.00" });
    expect(s.rows).toEqual([{ label: "Total", amount: "1000.00" }, { label: "Paid", amount: "300.00" }, { label: "Retention held", amount: "100.00" }]);
    // Held and nothing paid: Paid stays at nothing.
    expect(summaryOf(sum("invoice", "posted", "1000.00", "900.00"), { retained: "100.00" }).rows[1]).toEqual({ label: "Paid", amount: "0.00" });
    // A credit note holds nothing back.
    expect(summaryOf(sum("credit_note", "posted", "200.00", "200.00"), { retained: "50.00", writtenOff: "50.00" }).rows).toHaveLength(2);
  });

  it("never shows a negative Paid, whatever the figures", () => {
    expect(summaryOf(sum("invoice", "posted", "100.00", "100.00"), { writtenOff: "50.00" }).rows[1]).toEqual({ label: "Paid", amount: "0.00" });
  });

  it("speaks of credit on a credit note or a supplier credit", () => {
    for (const type of ["credit_note", "vendor_credit"]) {
      expect(summaryOf(sum(type, "part_paid", "300.00", "120.00"))).toEqual({
        open: { label: "Remaining credit", amount: "120.00" }, idle: null,
        rows: [{ label: "Credit total", amount: "300.00" }, { label: "Used or paid back", amount: "180.00" }],
      });
    }
  });

  it("owes nothing on a draft or a void document, and shows only its total", () => {
    for (const [status, idle] of [["draft", "draft"], ["awaiting_approval", "draft"], ["void", "void"]] as const) {
      expect(summaryOf(sum("invoice", status, "500.00", "500.00"))).toEqual({ open: { label: "Balance due", amount: "0.00" }, idle, rows: [{ label: "Total", amount: "500.00" }] });
    }
  });

  it("reads figures with thousands separators, and takes a missing one as nothing", () => {
    expect(summaryOf(sum("invoice", "posted", "1,180.00", "1,180.00")).open.amount).toBe("1180.00");
    expect(summaryOf({ type: "invoice", status: "posted", total: "", amount_due: "" }).rows[0].amount).toBe("0.00");
  });
});

describe("a pop-up opened from the address", () => {
  it("reads the name after do=", () => {
    expect(actionInAddress("?do=send")).toBe("send");
    expect(actionInAddress("?attachment=added&do=write-off")).toBe("write-off");
    expect(actionInAddress("")).toBeNull();
    expect(actionInAddress("?done=send")).toBeNull();
  });

  it("takes only small letters, digits and dashes, so nothing else reaches the page", () => {
    for (const bad of ["?do=", "?do=Send", "?do=a b", "?do=%3Cscript%3E", "?do=../x", `?do=${"a".repeat(41)}`]) expect(actionInAddress(bad)).toBeNull();
  });

  it("takes do out of the address and keeps the rest", () => {
    expect(withoutAction("https://app.example/invoices/abc?do=send")).toBe("/invoices/abc");
    expect(withoutAction("https://app.example/invoices/abc?posted=0&do=send#history")).toBe("/invoices/abc?posted=0#history");
    expect(withoutAction("/bills/abc?attachment=added")).toBe("/bills/abc?attachment=added");
  });
});
