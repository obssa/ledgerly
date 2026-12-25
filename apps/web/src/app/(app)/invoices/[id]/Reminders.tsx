"use client";

import { ActionForm } from "@/components/ActionForm";
import { ActionMessages, DialogFooter } from "@/components/document/ActionDialog";
import { useActionState } from "react";
import type { InvoiceReminderSent } from "@/lib/api";
import { sessionTime } from "@/lib/sessions";
import { remindInvoice } from "../actions";

/** Module 2, collections: the payment reminders this invoice's customer was sent, and sending one now. */
export function Reminders({ invoiceId, sent, canSend }: { invoiceId: string; sent: InvoiceReminderSent[]; canSend: boolean }) {
  const [state, action, pending] = useActionState(remindInvoice, undefined);
  return (
    <>
      <ActionMessages state={state} className="mb-3" />
      {sent.length === 0 ? (
        <p className="text-sm text-muted">None sent yet. Turn on automatic reminders in Settings.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-[13.5px]">
          {sent.map((r, i) => (
            <li key={i}>
              <span className="num">{sessionTime(r.sent_at)}</span> · {r.kind === "scheduled" ? `automatic, ${r.step} days after due` : "sent by hand"} · {r.sent_to}
            </li>
          ))}
        </ul>
      )}
      {canSend && (
        <ActionForm action={action} state={state} pending={pending} className="mt-4">
          <input type="hidden" name="id" value={invoiceId} />
          <DialogFooter cancelDisabled={pending}><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Sending…" : "Send a reminder now"}</button></DialogFooter>
        </ActionForm>
      )}
    </>
  );
}
