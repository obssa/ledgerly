"use client";
import { ActionForm } from "@/components/ActionForm";

import { useActionState } from "react";
import type { PurchaseRequisition } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { orderRequisition } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { ActionProblem, CloseDialog } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import { DANGER_BUTTON } from "@/components/document/ReasonForm";

/*
 * The steps on a requisition's page (084, 132), each in its pop-up; writing and changing one is the purchase form
 * (InvoiceForm). Submit and Approve are buttons in the page's header.
 */

/** Rejected, with the reason the person who asked is shown: sent as the page's "decide" action. */
export function RejectRequisition({ id }: { id: string }) {
  const { action, state, pending } = usePageAction("decide");
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value="reject" />
      <div>
        <label className="field-label" htmlFor="reject-note">Reason</label>
        <input className="field" id="reject-note" name="note" maxLength={500} required />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={DANGER_BUTTON} disabled={pending}>{pending ? "Rejecting…" : "Reject"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/** Taken back by the person who asked: sent as the page's "withdraw" action. */
export function WithdrawRequisition({ id, draft }: { id: string; draft: boolean }) {
  const { action, state, pending } = usePageAction("withdraw");
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-muted">{draft ? "The draft is kept, marked Withdrawn. Nobody is asked to decide on it." : "Nobody is asked to decide on it any more. It is kept, marked Withdrawn."}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={DANGER_BUTTON} disabled={pending}>{pending ? "Withdrawing…" : draft ? "Withdraw the draft" : "Withdraw the request"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/**
 * Turns an approved requisition into a draft purchase order, which opens: to its supplier unless another is chosen,
 * each line as asked; a price typed replaces the estimate. Lines asked for before 132 have no account: one is chosen.
 */
export function OrderRequisition({ r }: { r: PurchaseRequisition }) {
  const [state, action, pending] = useActionState(orderRequisition, undefined);
  const options = r.options ?? { suppliers: [], accounts: [], needs_account: false };
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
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
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending || options.suppliers.length === 0}>{pending ? "Ordering…" : "Make the purchase order"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
