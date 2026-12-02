"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Card } from "@/components/ui";
import { renumberDocument } from "@/app/(app)/renumber-actions";

/**
 * QuickBooks lets a posted document take another number. Here a posted invoice or credit note changes its number, and a
 * bill or supplier credit the supplier's number (its Bill no.), with a reason; the number before stays in the history.
 * Closed until asked for, so it is never changed by accident.
 */
export function ChangeNumber({ id, current, field, noun }: { id: string; current: string; field: "number" | "reference"; noun: string }) {
  const [state, action, pending] = useActionState(renumberDocument, undefined);
  const [open, setOpen] = useState(false);
  const label = field === "reference" ? "Bill no. (the supplier's number)" : `${noun.charAt(0).toUpperCase()}${noun.slice(1)} number`;

  return (
    <Card label="Change number">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold">Change number</h2>
          <p className="mt-0.5 text-[13px] text-muted">{current ? <>Now <span className="num font-semibold text-ink">{current}</span></> : "No number yet"}</p>
        </div>
        {!open && <button type="button" className="btn" onClick={() => setOpen(true)}>Change</button>}
      </div>
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      {open && (
        <ActionForm action={action} state={state} pending={pending} className="mt-3 flex flex-col gap-3">
          {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
          <input type="hidden" name="id" value={id} />
          <div>
            <label className="field-label" htmlFor="renumber-number">New {label.charAt(0).toLowerCase()}{label.slice(1)} <span className="text-bad">*</span></label>
            <input className={`field num ${state?.fields?.number ? "!border-bad" : ""}`} id="renumber-number" name="number" defaultValue={current}
              maxLength={field === "reference" ? 60 : 40} required aria-invalid={Boolean(state?.fields?.number) || undefined} />
          </div>
          <div>
            <label className="field-label" htmlFor="renumber-reason">Why <span className="text-bad">*</span></label>
            <input className={`field ${state?.fields?.reason ? "!border-bad" : ""}`} id="renumber-reason" name="reason" minLength={3} maxLength={500} required
              placeholder="For example: matches the printed copy" />
          </div>
          <p className="text-[12.5px] text-muted">The amounts and the books stay as they are. The {field === "reference" ? "supplier's number" : "number"} before is kept in the history, with who changed it and why.</p>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save new number"}</button>
            <button type="button" className="btn" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
          </div>
        </ActionForm>
      )}
    </Card>
  );
}
