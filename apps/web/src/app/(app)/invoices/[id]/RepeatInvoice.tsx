"use client";

import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { ActionMessages, CloseDialog } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import { todayIn } from "@/lib/dates";
import { repeatInvoice } from "../actions";

/** 077: repeat this invoice on a schedule: the customer, lines and notes as they are now. Saved, the list of recurring invoices opens. */
export function RepeatInvoice({ invoiceId, canPost }: { invoiceId: string; canPost: boolean }) {
  const [state, action, pending] = useActionState(repeatInvoice, undefined);
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={invoiceId} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="field-label" htmlFor="repeat-frequency">Every</label>
          <select className="field" id="repeat-frequency" name="frequency" defaultValue="monthly" required>
            <option value="weekly">Week</option><option value="monthly">Month</option><option value="quarterly">Quarter</option><option value="yearly">Year</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="repeat-next">First on</label>
          <DateInput className="field num" id="repeat-next" name="next_on" defaultValue={today} min={today} required />
        </div>
        <div>
          <label className="field-label" htmlFor="repeat-ends">Until</label>
          <DateInput className="field num" id="repeat-ends" name="ends_on" min={today} />
        </div>
        <div>
          <label className="field-label" htmlFor="repeat-name">Name</label>
          <input className="field" id="repeat-name" name="name" maxLength={120} placeholder="Monthly retainer" />
        </div>
      </div>
      {canPost && (
        <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="post" className="size-4" /> Post each invoice (otherwise a draft to check and approve)</label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Setting up…" : "Make it recurring"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
