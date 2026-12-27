"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { EmailNotSaved } from "@/components/EmailNotSaved";
import { ActionMessages, DialogFooter } from "@/components/document/ActionDialog";
import type { FormState } from "@/lib/forms";
import { LineText } from "@/components/LineText";

type Props = {
  /** The server action that sends it: reads id, to and note. */
  send: (state: FormState | undefined, form: FormData) => Promise<FormState>;
  id: string;
  /** "purchase order", "delivery note": what the email carries. */
  what: string;
  /** Who it is to (the supplier or customer), and the address saved on them. */
  name: string;
  saved: string | null | undefined;
  /** The address it goes to unless another is typed: the document's own, else the saved one. */
  to: string;
  /** One line under the To box: what happens when it is sent. */
  hint: string;
};

/**
 * Sends a printed document by email: an editable To box, prefilled, a message, and Send. The document goes attached as
 * a PDF file, exactly as printed. An address typed here is for this email only; the contact's record keeps its own.
 */
export function EmailDocument({ send, id, what, name, saved, to, hint }: Props) {
  const [state, action, pending] = useActionState(send, undefined);
  const [mailTo, setMailTo] = useState(to);
  const key = what.replace(/[^a-z]+/gi, "-").toLowerCase();
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} resetOnSuccess={false} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="field-label" htmlFor={`${key}-to`}>To</label>
        <input className="field" id={`${key}-to`} name="to" type="text" inputMode="email" maxLength={500} value={mailTo} onChange={(e) => setMailTo(e.target.value)}
          placeholder="name@example.com" aria-describedby={`${key}-to-hint`} />
        <EmailNotSaved typed={mailTo} saved={saved} name={name} what={what} />
        <p id={`${key}-to-hint`} className="mt-1.5 text-[13px] text-muted">
          {mailTo.trim() === "" ? `${name || "They"} has no email address yet: type one here. ` : ""}{hint}
        </p>
      </div>
      <div>
        <label className="field-label" htmlFor={`${key}-note`}>Message</label>
        <LineText className="field" id={`${key}-note`} name="note" maxLength={500} />
      </div>
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className="btn btn-primary" disabled={pending || mailTo.trim() === ""}>{pending ? "Sending…" : "Send"}</button>
      </DialogFooter>
    </ActionForm>
  );
}
