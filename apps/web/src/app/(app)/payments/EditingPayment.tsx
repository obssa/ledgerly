import type { ReactNode } from "react";
import { Card } from "@/components/ui";

/**
 * The head of a payment or refund form that edits a posted one in place (147): what the edit does, and the reason for
 * it, which the API requires. `noun` is "payment" or "refund".
 */
export function EditingPosted({ noun, invalid, placeholder, form, children }: { noun: string; invalid?: boolean; placeholder: string; /** The id of the form the reason belongs to, when this card stands outside it. */ form?: string; children?: ReactNode }) {
  return (
    <Card label={`Editing a recorded ${noun}`} className="border-brand/40 bg-brand-tint/40">
      <h2 className="text-[17px] font-bold">Editing a recorded {noun}</h2>
      <p className="mt-1.5 max-w-[760px] text-[13px] text-muted">
        Change what is wrong and save: the books and every report show the new figures. The {noun} keeps its entry number, and its
        history keeps the version before this change with your name, the time and the reason.{children ? <> {children}</> : null}
      </p>
      <div className="mt-3 max-w-[640px]">
        <label className="field-label" htmlFor="reason">Reason for the change</label>
        <textarea className={`field min-h-[64px] ${invalid ? "!border-bad" : ""}`} id="reason" name="reason" form={form} required minLength={3} maxLength={500}
          placeholder={placeholder} aria-invalid={invalid || undefined} />
      </div>
    </Card>
  );
}
