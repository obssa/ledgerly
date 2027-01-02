"use client";

import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";
import { ActionMessages, useLatestState } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import type { InvoiceRetention } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { formatAmount } from "@/lib/format";
import { holdRetention, releaseRetention } from "../actions";
import { MoneyInput } from "@/components/MoneyInput";

/**
 * Module 9a, construction: retention the customer holds back on this invoice until the work is complete. Held, it is
 * owed later rather than now; released, the invoice owes it again.
 */
export function RetentionPanel({ invoiceId, retentions, canHold, canManage, currency }: { invoiceId: string; currency: string; retentions: InvoiceRetention[]; canHold: boolean; canManage: boolean }) {
  const [holdState, hold, holding] = useActionState(holdRetention, undefined);
  const [releaseState, release, releasing] = useActionState(releaseRetention, undefined);
  const state = useLatestState(holdState, releaseState);
  const held = retentions.filter((r) => r.released_on === null);
  const heldTotal = held.reduce((sum, r) => sum + Number(r.amount), 0);
  const today = todayIn();
  return (
    <>
      <ActionMessages state={state} className="mb-3" />
      {retentions.length === 0 ? (
        <p className="text-sm text-muted">None held. If the customer holds back part of this invoice until the work is complete, record it here.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-[13.5px]">
          {retentions.map((r) => (
            <li key={r.id}>
              <span className="num font-semibold">{formatAmount(r.amount)}</span> held on <span className="num"><Dt v={r.held_on} /></span>
              {r.released_on ? <>, released on <span className="num"><Dt v={r.released_on} /></span></> : ", still held"}
            </li>
          ))}
        </ul>
      )}
      {canManage && canHold && (
        <ActionForm action={hold} state={holdState} pending={holding} className="mt-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={invoiceId} />
          <div><label className="field-label" htmlFor="r-percent">%</label><input className="field num w-[70px]" id="r-percent" name="percent" inputMode="decimal" data-format="off" placeholder="10" /></div>
          <div><label className="field-label" htmlFor="r-amount">or amount</label><MoneyInput wrap="w-[150px]" currency={currency} id="r-amount" name="amount" /></div>
          <div><label className="field-label" htmlFor="r-held">Held on</label><DateInput className="field" id="r-held" name="held_on" max={today} defaultValue={today} required /></div>
          <button type="submit" className="btn btn-primary" disabled={holding}>{holding ? "Saving…" : "Hold"}</button>
        </ActionForm>
      )}
      {canManage && held.length > 0 && (
        <ActionForm action={release} state={releaseState} pending={releasing} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <input type="hidden" name="id" value={invoiceId} />
          <div><label className="field-label" htmlFor="r-released">Released on</label><DateInput className="field" id="r-released" name="released_on" max={today} defaultValue={today} required /></div>
          <button type="submit" className="btn btn-primary" disabled={releasing}>{releasing ? "Releasing…" : `Release ${formatAmount(heldTotal.toFixed(2))}`}</button>
        </ActionForm>
      )}
    </>
  );
}
