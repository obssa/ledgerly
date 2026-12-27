"use client";

import { ActionForm } from "@/components/ActionForm";
import { ActionMessages, DialogFooter } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import type { Invoice } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { openElsewhere, type OtherCurrency } from "@/lib/payments";
import { applySupplierCredit } from "../../bills/actions";
import { applyCredit } from "../actions";

/**
 * Credit left on a posted credit note (or supplier credit), applied to another open invoice (or bill) of the same
 * contact and currency. `available` is false once nothing is left to apply: the form is gone then, and this says so.
 * With nothing open in the credit's currency, `elsewhere` (what is open in the contact's other currencies) is named.
 */
export function ApplyCredit({ creditNoteId, left, invoices, bills = false, available = true, currency, elsewhere = [] }: {
  creditNoteId: string; left: string; invoices: Invoice[]; bills?: boolean; available?: boolean; currency?: string; elsewhere?: OtherCurrency[];
}) {
  const [state, action, pending] = useActionState(bills ? applySupplierCredit : applyCredit, undefined);
  return (
    <>
      <ActionMessages state={state} className="mb-3" />
      {!available ? (
        <p className="text-sm text-muted">No credit is left to apply.</p>
      ) : invoices.length === 0 && currency && elsewhere.length > 0 ? (
        <p className="text-sm text-muted">No other open {bills ? "bill" : "invoice"} in {currency}. {openElsewhere(elsewhere)}; a credit applies only in its own currency.</p>
      ) : invoices.length === 0 ? (
        <p className="text-sm text-muted">{bills ? "No other open bill of this supplier. The credit stays until the next bill." : "No other open invoice of this customer. The credit stays on their account."}</p>
      ) : (
        <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
          <input type="hidden" name="credit_note_id" value={creditNoteId} />
          <div>
            <label className="field-label" htmlFor="apply-to">{bills ? "Bill" : "Invoice"}</label>
            <select className="field" id="apply-to" name="invoice_id" required>
              {invoices.map((i) => <option key={i.id} value={i.id}>{i.number} · {bills ? "to pay" : "owes"} {formatAmount(i.amount_due)}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="apply-amount">Amount</label>
            <input className="field num" id="apply-amount" name="amount" inputMode="decimal" defaultValue={left} required />
          </div>
          <DialogFooter cancelDisabled={pending}>
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Applying…" : "Apply credit"}</button>
          </DialogFooter>
        </ActionForm>
      )}
    </>
  );
}
