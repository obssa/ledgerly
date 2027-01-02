"use client";

import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";
import { ActionMessages, useLatestState } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import type { InvoiceWriteOff } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { formatAmount } from "@/lib/format";
import { reverseBadDebt, writeOffBadDebt } from "../actions";
import { LineText } from "@/components/LineText";
import { MoneyInput } from "@/components/MoneyInput";

/**
 * Module 2: a customer who will not pay. What the invoice still owes, or part of it, is written off as a bad debt
 * (Dr Bad debts, Cr Accounts receivable); nothing goes to the customer. If they pay after all, the write-off is
 * reversed and the invoice is owed again.
 */
export function BadDebtPanel({ invoiceId, writeOffs, canManage, owed, issueDate, currency }: { invoiceId: string; currency: string; writeOffs: InvoiceWriteOff[]; canManage: boolean; owed: string; issueDate: string }) {
  const [offState, writeOff, writingOff] = useActionState(writeOffBadDebt, undefined);
  const [backState, reverse, reversing] = useActionState(reverseBadDebt, undefined);
  const state = useLatestState(offState, backState);
  const standing = writeOffs.filter((w) => w.reversed_on === null);
  const today = todayIn();
  return (
    <>
      <ActionMessages state={state} className="mb-3" />
      {writeOffs.length === 0 ? (
        <p className="text-sm text-muted">If the customer will not pay, write off what this invoice still owes. It can be reversed if they pay after all.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-[13.5px]">
          {writeOffs.map((w) => (
            <li key={w.id}>
              <span className="num font-semibold">{formatAmount(w.amount)}</span> written off on <span className="num"><Dt v={w.written_off_on} /></span>: {w.reason}
              {w.reversed_on && <>; reversed on <span className="num"><Dt v={w.reversed_on} /></span></>}
            </li>
          ))}
        </ul>
      )}
      {canManage && Number(owed) > 0 && (
        <ActionForm action={writeOff} state={offState} pending={writingOff} className="mt-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={invoiceId} />
          <div><label className="field-label" htmlFor="bd-amount">Amount</label><MoneyInput wrap="w-[160px]" currency={currency} id="bd-amount" name="amount" placeholder={formatAmount(owed)} /></div>
          <div><label className="field-label" htmlFor="bd-date">Date</label><DateInput className="field" id="bd-date" name="date" min={issueDate} max={today} defaultValue={today} /></div>
          <div className="min-w-[180px] flex-1"><label className="field-label" htmlFor="bd-reason">Reason</label><LineText className="field w-full" id="bd-reason" name="reason" required minLength={3} maxLength={500} placeholder="Customer closed the business" /></div>
          <button type="submit" className="btn btn-primary" disabled={writingOff}>{writingOff ? "Writing off…" : "Write off"}</button>
        </ActionForm>
      )}
      {canManage && standing.length > 0 && (
        <ActionForm action={reverse} state={backState} pending={reversing} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <input type="hidden" name="id" value={invoiceId} />
          <div><label className="field-label" htmlFor="bd-back">Reversed on</label><DateInput className="field" id="bd-back" name="date" min={standing[0].written_off_on} max={today} defaultValue={today} /></div>
          <div className="min-w-[160px] flex-1"><label className="field-label" htmlFor="bd-why">Reason</label><LineText className="field w-full" id="bd-why" name="reason" maxLength={500} placeholder="Paid after all" /></div>
          <button type="submit" className="btn" disabled={reversing}>{reversing ? "Reversing…" : `Reverse ${formatAmount(standing[0].amount)}`}</button>
        </ActionForm>
      )}
    </>
  );
}
