"use client";
import { ActionForm } from "@/components/ActionForm";

import { useActionState } from "react";
import type { PurchaseRequisition } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { formatAmount } from "@/lib/format";
import { decideRequisition, orderRequisition, submitRequisition, withdrawRequisition } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";

/* The steps on a requisition's page (084, 132); writing and changing one is the purchase form (InvoiceForm). */

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** A draft sent for approval as it stands. */
export function SubmitRequisition({ id }: { id: string }) {
  const [state, action, pending] = useActionState(submitRequisition, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn btn-primary w-full justify-center" disabled={pending}>{pending ? "Submitting…" : "Submit for approval"}</button>
    </ActionForm>
  );
}

export function DecideRequisition({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideRequisition, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-2">
      <Message state={state} />
      <input type="hidden" name="id" value={id} />
      <div><label className="field-label" htmlFor="note">Note (needed to reject)</label><input className="field" id="note" name="note" maxLength={500} /></div>
      <div className="flex gap-2">
        <button type="submit" name="decision" value="approve" className="btn btn-primary flex-1 justify-center" disabled={pending}>Approve</button>
        <button type="submit" name="decision" value="reject" className="btn flex-1 justify-center" disabled={pending}>Reject</button>
      </div>
    </ActionForm>
  );
}

export function WithdrawRequisition({ id, draft }: { id: string; draft: boolean }) {
  const [state, action, pending] = useActionState(withdrawRequisition, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn w-full justify-center" disabled={pending}>{pending ? "Withdrawing…" : draft ? "Withdraw the draft" : "Withdraw the request"}</button>
    </ActionForm>
  );
}

/**
 * Turns an approved requisition into a draft purchase order: to its supplier unless another is chosen, each line as
 * asked; a price typed replaces the estimate. Lines asked for before 132 have no account: one is chosen for them.
 */
export function OrderRequisition({ r }: { r: PurchaseRequisition }) {
  const [state, action, pending] = useActionState(orderRequisition, undefined);
  const options = r.options ?? { suppliers: [], accounts: [], needs_account: false };
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="lines" value={r.lines.length} />
      <div>
        <label className="field-label" htmlFor="contact_id">Supplier</label>
        <select className="field" id="contact_id" name="contact_id" defaultValue={r.contact_id ?? ""} required>
          {!r.contact_id && <option value="">Choose a supplier</option>}
          {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {options.needs_account && (
        <div>
          <label className="field-label" htmlFor="account_id">Bought as</label>
          <select className="field" id="account_id" name="account_id" required><AccountOptions accounts={options.accounts} all={options.accounts_above} /></select>
        </div>
      )}
      {r.lines.map((l, i) => (
        <div key={i}>
          <label className="field-label" htmlFor={`oprice-${i}`}>Price each: {l.description}</label>
          <input className="field num" id={`oprice-${i}`} name={`price.${i}`} inputMode="decimal" placeholder={formatAmount(l.unit_price)} />
        </div>
      ))}
      <button type="submit" className="btn btn-primary justify-center" disabled={pending || options.suppliers.length === 0}>{pending ? "Ordering…" : "Make the purchase order"}</button>
      <p className="text-[12px] text-muted">A draft purchase order to check and send; nothing posts.</p>
    </ActionForm>
  );
}

/** The requisition on paper (or as a PDF from the print dialog), as the page shows it. */
export function PrintRequisition() {
  return <button type="button" className="btn print:hidden" onClick={() => window.print()}>Print or save as PDF</button>;
}
