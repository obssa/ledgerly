"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ActionMessages, DialogFooter } from "@/components/document/ActionDialog";
import { renumberDocument } from "@/app/(app)/renumber-actions";
import { LineText } from "@/components/LineText";

/**
 * Another number for a posted document, from the More menu's pop-up. A posted invoice, credit note, expense or cash
 * sale changes its number, and a bill or supplier credit the supplier's number (its Bill no.), with a reason; the
 * number before stays in the history. Behind a menu and asked for a reason, so it is never changed by accident. (The
 * edit form of a posted document carries its number too: another typed there is taken with the edit.)
 */
export function ChangeNumber({ id, current, field, noun }: { id: string; current: string; field: "number" | "reference"; noun: string }) {
  const [state, action, pending] = useActionState(renumberDocument, undefined);
  const label = field === "reference" ? `${noun === "supplier credit" ? "supplier credit" : "bill"} no. (the supplier's number)` : `${noun} number`;

  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-muted">
        {current ? <>Now <span className="num font-semibold text-ink">{current}</span>. </> : "No number yet. "}
        The amounts and the books stay as they are. The {field === "reference" ? "supplier's number" : "number"} before is kept in the history, with who changed it and why.
      </p>
      <div>
        <label className="field-label" htmlFor="renumber-number">New {label}</label>
        <input className={`field num ${state?.fields?.number ? "!border-bad" : ""}`} id="renumber-number" name="number" defaultValue={current}
          maxLength={field === "reference" ? 60 : 40} required aria-invalid={Boolean(state?.fields?.number) || undefined} />
      </div>
      <div>
        <label className="field-label" htmlFor="renumber-reason">Why</label>
        <LineText className={`field ${state?.fields?.reason ? "!border-bad" : ""}`} id="renumber-reason" name="reason" minLength={3} maxLength={500} required
          placeholder="For example: matches the printed copy" />
      </div>
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save new number"}</button>
      </DialogFooter>
    </ActionForm>
  );
}
