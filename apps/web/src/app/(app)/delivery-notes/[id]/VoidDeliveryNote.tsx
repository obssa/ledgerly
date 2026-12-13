"use client";

import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import { useActionState } from "react";
import { voidDeliveryNote } from "../../quotes/actions";

/** Voids a delivery note; the API refuses while its goods are invoiced (void or credit the invoice first). */
export function VoidDeliveryNote({ id, warnings }: { id: string; warnings?: EditWarning[] }) {
  const [state, action, pending] = useActionState(voidDeliveryNote, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} confirmVerb="void" className="rounded-xl border border-line p-3">
      <input type="hidden" name="id" value={id} />
      {state?.error && <p role="alert" className="mb-2 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mb-2 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <h2 className="text-[15px] font-bold">Recorded by mistake?</h2>
      <p className="mt-1 text-[13px] text-muted">Voiding brings its goods back into stock at the cost they left with and reverses its entry. Not possible once its goods are invoiced.</p>
      <label className="field-label mt-2" htmlFor="void-reason">Reason</label>
      <input className="field" id="void-reason" name="reason" maxLength={500} />
      <div className="mt-2"><ConfirmSubmit warnings={warnings} verb="void" disabled={pending}>Void the note</ConfirmSubmit></div>
    </ActionForm>
  );
}
