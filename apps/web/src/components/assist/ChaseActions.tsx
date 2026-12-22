"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { remindInvoice } from "@/app/(app)/invoices/actions";
import { emailStatements } from "@/app/(app)/customers/statements/actions";
import type { ReminderStage } from "@/lib/api";

/**
 * Who to chase first (the assistant, step 10): the two sends, each through the route that already does it and checks
 * and audits for itself. The person has read the words above the button; pressing it is theirs to do.
 */
export function SendReminder({ invoiceId, stage, primary }: { invoiceId: string; stage: ReminderStage; primary: boolean }) {
  const [state, action, pending] = useActionState(remindInvoice, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={invoiceId} />
      <input type="hidden" name="stage" value={stage} />
      <button type="submit" className={`btn min-h-8 px-3 text-[13px] ${primary ? "btn-primary" : ""}`} disabled={pending || Boolean(state?.notice)} data-assist="chase-remind">
        {pending ? "Sending…" : "Send this reminder"}
      </button>
      {state?.error && <span role="alert" className="text-[12.5px] font-semibold text-bad">{state.error}</span>}
      {state?.notice && <span role="status" className="text-[12.5px] font-semibold text-good">{state.notice}</span>}
    </ActionForm>
  );
}

export function SendStatement({ contactId, asOf, primary }: { contactId: string; asOf: string; primary: boolean }) {
  const [state, action, pending] = useActionState(emailStatements, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="contact_ids" value={contactId} />
      <input type="hidden" name="type" value="open_item" />
      <input type="hidden" name="to" value={asOf} />
      <button type="submit" className={`btn min-h-8 px-3 text-[13px] ${primary ? "btn-primary" : ""}`} disabled={pending || Boolean(state?.notice)} data-assist="chase-statement">
        {pending ? "Sending…" : "Email a statement"}
      </button>
      {state?.error && <span role="alert" className="text-[12.5px] font-semibold text-bad">{state.error}</span>}
      {state?.notice && <span role="status" className="text-[12.5px] font-semibold text-good">{state.notice}</span>}
    </ActionForm>
  );
}
