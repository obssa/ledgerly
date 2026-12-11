import { describe, expect, it } from "vitest";
import type { TransferDetail } from "./api";
import { transferAmounts, transferBody, transferFields, transferFilters, typed } from "./transfers";

const form = (values: Record<string, string>) => (name: string) => values[name] || undefined;

const transfer = (over: Partial<TransferDetail> = {}): TransferDetail => ({
  id: "t1", number: "TRF-7", version: 1, lock_version: 1, status: "posted", date: "2026-11-12",
  from_account: { id: "a1", code: "1100", name: "CBE current", kind: "bank", currency: "ETB" },
  to_account: { id: "a2", code: "1000", name: "Cash on hand", kind: "cash", currency: "ETB" },
  amount: "300.00", currency: "ETB", amount_received: "300.00", received_currency: "ETB", fx_rate: null, fx_rate_to: null, fee: "0.00", memo: null,
  base_currency: "ETB", journal_entry: { id: "e1", number: 41 }, out_entry: null, entries: [{ id: "e1", number: 41 }], reversal_entries: [],
  created_by: "Selam", created_at: "2026-11-12T08:00:00Z", voided: null, edit_reason: null, replaced_by: null, standing: null,
  versions: [], correct_blocked: null, can: { correct: true, void: true }, ...over,
});

describe("transfers", () => {
  it("sends what was typed, without thousands separators, and leaves empty fields out", () => {
    expect(typed(" 1,250.50 ")).toBe("1250.50");
    expect(transferBody(form({ from_account_id: "a1", to_account_id: "a2", date: "2026-11-12", amount: "1,250.50", fee: "", memo: "" })))
      .toEqual({ from_account_id: "a1", to_account_id: "a2", date: "2026-11-12", amount: "1250.50" });
    expect(transferBody(form({ from_account_id: "a1", to_account_id: "a3", date: "2026-11-12", amount: "155,000", amount_received: "1 000", fx_rate: "154.5",
      fx_rate_to: "170", fee: "15", memo: "Dollars for the shipment" })))
      .toEqual({ from_account_id: "a1", to_account_id: "a3", date: "2026-11-12", amount: "155000", fee: "15", amount_received: "1000", fx_rate: "154.5", fx_rate_to: "170",
        memo: "Dollars for the shipment" });
  });

  it("fills the edit form from the transfer as it stands", () => {
    expect(transferFields(transfer())).toEqual({ from_account_id: "a1", to_account_id: "a2", date: "2026-11-12", amount: "300.00" });
    expect(transferFields(transfer({ to_account: { id: "a3", code: "1120", name: "CBE dollars", kind: "bank", currency: "USD" }, amount: "155000.00",
      amount_received: "1000.00", received_currency: "USD", fx_rate: "154.5", fee: "15.00", memo: "Dollars for the shipment" })))
      .toEqual({ from_account_id: "a1", to_account_id: "a3", date: "2026-11-12", amount: "155000.00", amount_received: "1000.00", fx_rate: "154.5", fee: "15.00",
        memo: "Dollars for the shipment" });
    // What the form is filled with is what it sends back unchanged.
    const fields = transferFields(transfer({ fee: "5.00", memo: "Float" }));
    expect(transferBody((n) => fields[n])).toEqual(fields);
  });

  it("names both amounts only across currencies", () => {
    const same = (v: string) => v;
    expect(transferAmounts(transfer(), same)).toBe("300.00 ETB");
    expect(transferAmounts({ amount: "500.00", currency: "USD", amount_received: "450.00", received_currency: "EUR" }, same)).toBe("500.00 USD → 450.00 EUR");
  });

  it("takes only its own filters from the URL", () => {
    const id = "6f1c2b9e-4d3a-4f5e-9a7b-1c2d3e4f5a6b";
    expect(transferFilters({ account: id, status: "voided", search: "  till ", page: "3" })).toEqual({ account_id: id, status: "voided", search: "till", page: "3" });
    expect(transferFilters({ account: "1 or 1=1", status: "replaced", search: "", page: "0" })).toEqual({});
    expect(transferFilters({ account: [id], page: "1" })).toEqual({});
  });
});
