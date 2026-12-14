"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import { voidDeposit } from "./actions";

/** Print the deposit summary (the page prints without the app's menus). */
export function PrintDeposit() {
  return <button type="button" className="btn print:hidden" onClick={() => window.print()}>Print</button>;
}

/**
 * Void a deposit, with the reason: its entry is reversed on its own date and its payments wait to be deposited again.
 * One the bank statement agrees with, or in closed books, asks first (`warnings`, a pop-up).
 */
export function VoidDeposit({ id, number, warnings }: { id: string; number: number; warnings?: EditWarning[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(voidDeposit, undefined);
  if (state?.notice) return <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  if (!open) return <button type="button" className="btn print:hidden" onClick={() => setOpen(true)}>Void</button>;
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} confirmVerb="void" className="flex w-full flex-wrap items-end gap-3 rounded-xl border border-line bg-canvas p-3 print:hidden">
      <input type="hidden" name="id" value={id} />
      <div className="min-w-[260px] flex-1">
        <label className="field-label" htmlFor="void_reason">Why is deposit {number} voided?</label>
        <input className={`field ${state?.fields?.reason ? "!border-bad" : ""}`} id="void_reason" name="reason" required minLength={3} maxLength={500} autoFocus
          placeholder="Entered twice" />
        {state?.error && <p role="alert" className="mt-1 text-[12px] text-bad">{state.error}</p>}
      </div>
      <button type="button" className="btn" onClick={() => setOpen(false)}>Keep it</button>
      <ConfirmSubmit warnings={warnings} verb="void" className="btn !border-bad !text-bad" disabled={pending}>{pending ? "Voiding…" : "Void deposit"}</ConfirmSubmit>
    </ActionForm>
  );
}
