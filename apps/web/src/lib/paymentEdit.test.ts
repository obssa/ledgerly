import { describe, expect, it } from "vitest";
import { editingOf, owedWithout, withCurrentAccount } from "./paymentEdit";
import type { PaymentReceived } from "./api";

const payment: PaymentReceived = {
  id: "p1", contact_id: "c1", account_id: "a1", payment_date: "2026-11-12T00:00:00.000000Z", method: "cheque", reference: "RC-1", currency: "ETB", fx_rate: "1.000000",
  amount: "300.00", fee: "0.00", withholding: "6.00", status: "posted", cheque_number: "700001", lock_version: "abc",
  allocations: [{ id: "x", amount: "306.00", document_id: "i1" }],
};

describe("editingOf", () => {
  it("reads a posted payment as its form does, leaving out what is empty", () => {
    const e = editingOf(payment);
    expect(e).toMatchObject({ id: "p1", lockVersion: "abc" });
    expect(e.payload).toEqual({
      contact_id: "c1", currency: "ETB", account_id: "a1", payment_date: "2026-11-12", method: "cheque", amount: "300.00", reference: "RC-1",
      cheque_number: "700001", withholding: "6.00", allocations: [{ invoice_id: "i1", amount: "306.00" }],
    });
  });

  it("keeps the company's payment method the payment was made by (173)", () => {
    expect(editingOf({ ...payment, method: "mobile_money", payment_method_id: "pm-telebirr" }).payload).toMatchObject({ method: "mobile_money", payment_method_id: "pm-telebirr" });
    expect(editingOf(payment).payload).not.toHaveProperty("payment_method_id");
  });

  it("keeps what the account moved, and the rate, of a payment in another currency", () => {
    expect(editingOf({ ...payment, currency: "USD", fx_rate: "155.000000" }, "bill_id").payload).toMatchObject({ fx_rate: "155.000000", allocations: [{ bill_id: "i1", amount: "306.00" }] });
    const moved = editingOf({ ...payment, currency: "USD", fx_rate: "155.000000", account_amount: "46500.00" }).payload;
    expect(moved.account_amount).toBe("46500.00");
    expect(moved.fx_rate).toBe("155.000000");
  });
});

describe("owedWithout", () => {
  it("shows each document owing what it would without the payment, those it paid in full first", () => {
    const open = [{ id: "i1", amount_due: "694.00" }, { id: "i3", amount_due: "50.00" }];
    const paid = [{ id: "i2", amount_due: "0.00" }, { id: "i1", amount_due: "694.00" }, { id: "i9", amount_due: "0.00" }];
    const settled = [{ document_id: "i1", amount: "306.00" }, { document_id: "i2", amount: "400.10" }];
    expect(owedWithout(open, paid, settled)).toEqual([{ id: "i2", amount_due: "400.10" }, { id: "i1", amount_due: "1000.00" }, { id: "i3", amount_due: "50.00" }]);
  });
});

describe("withCurrentAccount", () => {
  const offered = [{ id: "a1", code: "1010", name: "Bank" }, { id: "a2", code: "1000", name: "Cash" }];

  it("adds the payment's own account when the list leaves it out, first, so the form selects it", () => {
    const list = withCurrentAccount(offered, { id: "a9", code: "1015", name: "Old bank", is_active: false });
    expect(list).toEqual([{ id: "a9", code: "1015", name: "Old bank (inactive)" }, ...offered]);
    // What the form shows selected: the payment's account, never the first one offered.
    expect(list.find((a) => a.id === "a9")?.id).toBe("a9");
    expect(withCurrentAccount(offered, { id: "a8", code: "1090", name: "Undeposited funds", is_active: true })[0]).toEqual({ id: "a8", code: "1090", name: "Undeposited funds" });
  });

  it("leaves the list as it is when the account is already in it, or is not known", () => {
    expect(withCurrentAccount(offered, { id: "a2", code: "1000", name: "Cash", is_active: true })).toEqual(offered);
    expect(withCurrentAccount(offered, null)).toEqual(offered);
  });
});
