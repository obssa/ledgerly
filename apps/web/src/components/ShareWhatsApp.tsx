"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState } from "react";
import { DialogFooter, useInDialog } from "@/components/document/ActionDialog";
import { shareOnWhatsApp, type ShareState } from "@/app/(app)/share-actions";

/**
 * Module 2: send an invoice or a quote by WhatsApp. The first step makes the link and the message; the second opens
 * WhatsApp with the message written, to the customer's number when it is in international form. Nothing goes until the
 * sender presses send in WhatsApp. In a pop-up (the Send menu of an invoice) the frame and the heading are the pop-up's.
 */
export function ShareWhatsApp({ kind, id, phone, draft, numbered = true }: { kind: "invoice" | "quote"; id: string; phone: string | null; draft?: boolean; numbered?: boolean }) {
  const [state, action, pending] = useActionState<ShareState | undefined, FormData>(shareOnWhatsApp, undefined);
  const hosted = useInDialog();
  return (
    <div className={hosted ? "" : "rounded-xl border border-line p-3"}>
      {!hosted && <h2 className="text-[15px] font-bold">Send by WhatsApp</h2>}
      {state?.error && <p role="alert" className="mt-2 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.whatsapp ? (
        <div className="mt-2 grid gap-2">
          <p className="text-[13px] text-muted">The message is ready, with a link to the {kind}{kind === "invoice" ? " and its PDF" : " to accept or decline it"}. It works until {state.expires}.</p>
          <a className={`btn btn-primary ${hosted ? "justify-self-start" : "justify-center"}`} href={state.whatsapp} target="_blank" rel="noopener noreferrer">Open WhatsApp{state.to ? "" : " and choose the chat"}</a>
          <label className="field-label" htmlFor={`share-${id}`}>Or copy the link</label>
          <input className="field text-[12px]" id={`share-${id}`} readOnly value={state.url} onFocus={(e) => e.currentTarget.select()} />
        </div>
      ) : (
        <ActionForm action={action} state={state} pending={pending} className="mt-1.5 grid gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <p className="text-[13px] text-muted">
            {phone ? <>To {phone}{phone.trim().startsWith("+") ? "" : " (not in international form, so you choose the chat)"}.</> : "The customer has no phone number: you choose the chat in WhatsApp."}
            {/* A draft is numbered when it is saved; only one saved before that takes its number now. */}
            {draft ? ` Sharing marks the quote as sent${numbered ? "" : " and numbers it"}.` : ""}
          </p>
          {hosted
            ? <DialogFooter cancelDisabled={pending}><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Preparing…" : "Write the WhatsApp message"}</button></DialogFooter>
            : <button type="submit" className="btn justify-center" disabled={pending}>{pending ? "Preparing…" : "Write the WhatsApp message"}</button>}
        </ActionForm>
      )}
    </div>
  );
}
