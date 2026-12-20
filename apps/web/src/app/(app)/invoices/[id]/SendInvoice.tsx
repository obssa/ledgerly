"use client";

import { ActionForm } from "@/components/ActionForm";
import { EmailNotSaved } from "@/components/EmailNotSaved";
import { useActionState, useState } from "react";
import { Card } from "@/components/ui";
import { emailInvoice } from "../actions";

/**
 * Module 2: print the invoice or save it as PDF (the browser's print dialog), or email it to the customer. While it
 * prints, the page is titled as the PDF is ("Tax invoice INV-0042"): the browser puts the title on the paper and
 * makes the file name of it.
 */
export function PrintInvoice({ title }: { title?: string }) {
  return (
    <button type="button" className="btn print:hidden" onClick={() => {
      const before = document.title;
      if (title) document.title = title;
      window.print();
      document.title = before;
    }}>Print or save as PDF</button>
  );
}

/**
 * Sent to the addresses in the To box. It starts as the API would send it: the invoice's own Customer email, else the
 * customer's (lib/invoice invoiceRecipients). Another address typed here is for this email only, and said so.
 */
export function SendInvoice({ invoiceId, recipients, cc, label, saved, customer }: {
  invoiceId: string; recipients: string[]; cc?: string | null; label: string;
  /** The address saved on the customer, and their name: the card says when the email goes elsewhere. */
  saved?: string | null; customer?: string;
}) {
  const [state, action, pending] = useActionState(emailInvoice, undefined);
  const [to, setTo] = useState(recipients.join(", "));
  const what = label.toLowerCase();
  return (
    <Card label={`Send the ${label.toLowerCase()}`}>
      <h2 className="text-[17px] font-bold">Send to the customer</h2>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <ActionForm action={action} state={state} pending={pending} draft={false} resetOnSuccess={false} className="mt-2 flex flex-col gap-2">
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
        <label className="field-label" htmlFor="send-note">Message</label>
        <textarea className="field min-h-[64px]" id="send-note" name="note" maxLength={500} placeholder="Thank you for your order." />
        <button type="submit" className="btn justify-center" disabled={pending || to.trim() === ""}>{pending ? "Sending…" : `Email the ${what}`}</button>
      </ActionForm>
    </Card>
  );
}
