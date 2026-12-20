"use client";

import { ActionForm } from "@/components/ActionForm";
import { EmailNotSaved } from "@/components/EmailNotSaved";
import { ActionMessages, CloseDialog } from "@/components/document/ActionDialog";
import { useActionState, useState } from "react";
import { emailInvoice } from "../actions";

/**
 * Module 2: emails the invoice or credit note to the customer, from the Send menu's pop-up. It goes to the addresses
 * in the To box, which starts as the API would send it: the invoice's own Customer email, else the customer's
 * (lib/invoice invoiceRecipients). Another address typed here is for this email only, and said so.
 */
export function SendInvoice({ invoiceId, recipients, cc, label, saved, customer }: {
  invoiceId: string; recipients: string[]; cc?: string | null; label: string;
  /** The address saved on the customer, and their name: the form says when the email goes elsewhere. */
  saved?: string | null; customer?: string;
}) {
  const [state, action, pending] = useActionState(emailInvoice, undefined);
  const [to, setTo] = useState(recipients.join(", "));
  const what = label.toLowerCase();
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} resetOnSuccess={false} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={invoiceId} />
      <div>
        <label className="field-label" htmlFor="send-to">To</label>
        <input className="field" id="send-to" name="to" type="text" inputMode="email" maxLength={500} value={to} onChange={(e) => setTo(e.target.value)}
          placeholder="name@example.com" aria-describedby="send-to-hint" />
        <EmailNotSaved typed={to} saved={saved} name={customer ?? ""} what={what} />
        <p id="send-to-hint" className="mt-1.5 text-[13px] text-muted">
          {recipients.length === 0 ? `Neither the ${what} nor the customer has an email address yet: type one here. ` : ""}
          {cc ? <>Copy to {cc}. </> : null}Sent with its lines and totals; replies come to the company&apos;s email.
        </p>
      </div>
      <div>
        <label className="field-label" htmlFor="send-note">Message</label>
        <textarea className="field min-h-[88px]" id="send-note" name="note" maxLength={500} placeholder="Thank you for your order." />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending || to.trim() === ""}>{pending ? "Sending…" : `Email the ${what}`}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
