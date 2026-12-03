import { describe, expect, it } from "vitest";
import { actionLabel, auditValue, changesOf } from "./audit";

const t = (text: string) => ({ kind: "text", text });

describe("changesOf", () => {
  it("lists only the fields that changed, by name", () => {
    expect(changesOf({ name: "Van", status: "active", cost: "60000.00" }, { name: "Isuzu van", status: "active", cost: "60000.00" }))
      .toEqual([{ key: "name", label: "Name", from: t("Van"), to: t("Isuzu van") }]);
  });
  it("shows a new record by its after, written out for a reader", () => {
    expect(changesOf(null, { code: "IT-001", options: { group: "item", rows: ["a", "b"] } })).toEqual([
      { key: "code", label: "Code", from: null, to: t("IT-001") }, { key: "options", label: "Options", from: null, to: t("Group: item, Rows: a; b") },
    ]);
    expect(changesOf({ is_active: true }, { is_active: false })).toEqual([{ key: "is_active", label: "Active", from: t("Yes"), to: t("No") }]);
  });
  it("shows what was delivered on each line, not the lines' ids", () => {
    const line = "01a23870-0000-7000-8000-000000000002";
    expect(changesOf(null, { number: "DN-0001", delivered: { [line]: "20.00" } })).toEqual([
      { key: "number", label: "Number", from: null, to: t("DN-0001") }, { key: "delivered", label: "Delivered", from: null, to: t("20.00") },
    ]);
  });
  it("leaves internal ids out and reads codes, amounts and dates", () => {
    const id = "01a23870-0000-7000-8000-000000000001";
    const changes = changesOf(null, { contact_id: id, method: "bank_transfer", amount: "1800000.00", pay_on: "2026-11-30", ref: id });
    expect(changes.map((c) => c.key)).toEqual(["method", "amount", "pay_on"]);
    expect(changes.map((c) => c.to)).toEqual([t("Bank transfer"), { kind: "amount", text: "1,800,000.00" }, { kind: "date", text: "2026-11-30" }]);
    expect(auditValue({ supplier_id: id, status: "awaiting_approval" })).toEqual(t("Status: Awaiting approval"));
  });
});

describe("words for codes and statuses", () => {
  it("names tax kinds by their letters and an issued order by its own word", () => {
    expect(auditValue({ kind: "vat", period: "2026-10" })).toEqual(t("Kind: VAT, Period: 2026-10"));
    expect(changesOf({ status: "draft" }, { status: "accepted" }, 8, "purchase_order")).toEqual([{ key: "status", label: "Status", from: t("Draft"), to: t("Issued") }]);
    expect(changesOf(null, { status: "accepted" }, 8, "sales_order")[0].to).toEqual(t("Confirmed"));
    expect(changesOf(null, { status: "accepted" }, 8, "quote")[0].to).toEqual(t("Accepted"));
  });
});

describe("actionLabel", () => {
  it("reads an action as words", () => {
    expect(actionLabel("journal_reversed")).toBe("Journal reversed");
  });
});
