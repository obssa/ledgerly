"use client";

import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import { useActionState } from "react";
import type { BillDetail, InvoiceDetail } from "@/lib/api";
import { billAction } from "../../bills/actions";
import { invoiceAction } from "../actions";

/** What can be done with this invoice or bill now, for this role. The API checks again on every call. */
export function InvoiceActions({ invoice }: { invoice: InvoiceDetail | BillDetail }) {
  const bill = invoice.type === "bill" || invoice.type === "vendor_credit";   // both go through the bill routes
  const [state, action, pending] = useActionState(bill ? billAction : invoiceAction, undefined);
  const open = invoice.status === "draft" || invoice.status === "awaiting_approval";
  const posted = invoice.status === "posted";
  const draft = invoice.status === "draft";
  // A registered e-invoice is corrected with a credit note, not voided (tax-authority rule; the API refuses too).
  const registered = invoice.einvoice_submissions?.some((s) => s.status === "cleared" || s.status === "submitted") ?? false;
  // A draft is voided as it is; a posted document has its entry reversed. 124: a supplier credit too, even once applied
  // (it comes off the bills it settled). A credit note is never voided here, and nothing awaiting approval is (reject it first).
  const supplierCredit = invoice.type === "vendor_credit";
  const voidable = invoice.type !== "credit_note" && (draft || (posted && (supplierCredit || !registered)));

  return (
    <div className="flex flex-col gap-3">
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}

      {open && invoice.can.approve && (
        <ActionForm action={action} state={state} pending={pending}>
          <input type="hidden" name="id" value={invoice.id} />
          <input type="hidden" name="action" value="approve" />
          <button type="submit" className="btn btn-primary w-full justify-center" disabled={pending}>{pending ? "Posting…" : "Approve and post"}</button>
        </ActionForm>
      )}
      {invoice.status === "draft" && invoice.can.edit && !invoice.can.approve && (
        <ActionForm action={action} state={state} pending={pending}>
          <input type="hidden" name="id" value={invoice.id} />
          <input type="hidden" name="action" value="submit" />
          <button type="submit" className="btn w-full justify-center" disabled={pending}>Send for approval</button>
        </ActionForm>
      )}
      {/* Awaiting approval: sent back to draft with the reason, for whoever made it to change. */}
      {(invoice.type === "invoice" || invoice.type === "bill") && invoice.status === "awaiting_approval" && invoice.can.approve && (
        <ActionForm action={action} state={state} pending={pending} className="rounded-xl border border-line p-3">
          <input type="hidden" name="id" value={invoice.id} />
          <input type="hidden" name="action" value="reject" />
          <label className="field-label" htmlFor="reject-reason">Reject: reason</label>
          <input className="field" id="reject-reason" name="reason" minLength={3} maxLength={500} required placeholder={bill ? "Wrong supplier" : "Wrong customer"} />
          <p className="mt-1.5 text-[13px] text-muted">It goes back to draft, unposted. The reason is kept in its history.</p>
          <button type="submit" className="btn mt-2" disabled={pending}>Reject</button>
        </ActionForm>
      )}
      {posted && registered && (
        <p className="rounded-xl border border-line p-3 text-[13px] text-muted">
          Registered with the tax authority: correct it with a credit note and, if needed, a new invoice.
        </p>
      )}
      {voidable && invoice.can.void && (
        <ActionForm action={action} state={state} pending={pending} confirmVerb="void" className="rounded-xl border border-line p-3">
          <input type="hidden" name="id" value={invoice.id} />
          <input type="hidden" name="action" value="void" />
          <label className="field-label" htmlFor="reason">Void: reason</label>
          <input className="field" id="reason" name="reason" minLength={3} maxLength={500} required />
          <p className="mt-1.5 text-[13px] text-muted">
            {draft
              ? "Nothing was posted, so nothing is reversed. It no longer counts anywhere, and its number is kept."
              : supplierCredit
              ? "It comes off the bills it was applied to, so they are owed again. The entry is reversed and the number kept."
              : <>The entry is reversed and the number kept.{bill ? "" : " A registered e-invoice is corrected with a credit note instead."}</>}
          </p>
          {/* A posted one the bank statement agrees with, or dated in closed books, asks first; a draft has nothing to ask. */}
          <ConfirmSubmit warnings={posted ? invoice.edit_warnings : undefined} verb="void" className="btn mt-2" disabled={pending}>{supplierCredit ? "Void supplier credit" : bill ? "Void bill" : "Void invoice"}</ConfirmSubmit>
        </ActionForm>
      )}
    </div>
  );
}
