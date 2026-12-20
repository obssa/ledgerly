"use client";

import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { ActionMessages, CloseDialog } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import { todayIn } from "@/lib/dates";
import { batchInvoice } from "../actions";

/** Batch invoices: these lines and notes invoiced to several customers at once, one invoice each, due by their terms. */
export function BatchInvoice({ invoiceId, customers, canPost }: { invoiceId: string; customers: { id: string; name: string }[]; canPost: boolean }) {
  const [state, action, pending] = useActionState(batchInvoice, undefined);
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={invoiceId} />
      <fieldset className="max-h-[240px] overflow-y-auto rounded-lg border border-line p-2">
        <legend className="sr-only">Customers</legend>
        {customers.map((c) => (
          <label key={c.id} className="flex min-h-7 items-center gap-2 text-[13.5px]">
            <input type="checkbox" name="contact_ids" value={c.id} className="size-4" /> {c.name}
          </label>
        ))}
      </fieldset>
      <div>
        <label className="field-label" htmlFor="batch-date">Dated</label>
        <DateInput className="field num" id="batch-date" name="issue_date" defaultValue={today} />
      </div>
      {canPost && (
        <label className="flex items-center gap-2 text-[13.5px]" htmlFor="batch-post">
          <input type="checkbox" id="batch-post" name="post" className="size-4" /> Post them now (otherwise drafts to review)
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Making…" : "Make the invoices"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
