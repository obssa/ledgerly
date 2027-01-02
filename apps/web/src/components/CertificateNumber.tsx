"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ActionMessages, DialogFooter } from "@/components/document/ActionDialog";
import { setWithholdingCertificate } from "@/app/(app)/renumber-actions";
import { LineText } from "@/components/LineText";

/** What the number is called on each side: a customer's certificate, or the receipt the company gives a supplier. */
export const CERTIFICATE_WORDS = {
  theirs: { title: "Their certificate number", label: "Their certificate number", enter: "Enter certificate number", change: "Change certificate number",
    why: "The customer's withholding certificate often arrives with their payment or after it." },
  ours: { title: "Withholding receipt number", label: "Withholding receipt number", enter: "Enter receipt number", change: "Change receipt number",
    why: "The number of the withholding receipt you give the supplier." },
} as const;

/**
 * The certificate number of the tax withheld on a posted invoice, bill, expense or cash sale, from the More menu's
 * pop-up: entered once it is known, also on a paid document, which can no longer be edited (181). The amounts and the
 * books stay as they are; the number before is kept in the history. A reason is asked only when one is corrected.
 */
export function CertificateNumber({ id, current, side }: { id: string; current: string | null; side: keyof typeof CERTIFICATE_WORDS }) {
  const [state, action, pending] = useActionState(setWithholdingCertificate, undefined);
  const words = CERTIFICATE_WORDS[side];

  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionMessages state={state} />
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-muted">
        {current ? <>Now <span className="num font-semibold text-ink">{current}</span>. </> : "None entered yet. "}
        {words.why} The amounts and the books stay as they are, and what it was before is kept in the history.
      </p>
      <div>
        <label className="field-label" htmlFor="certificate-number">{words.label}</label>
        <input className={`field num ${state?.fields?.certificate ? "!border-bad" : ""}`} id="certificate-number" name="certificate" defaultValue={current ?? ""}
          maxLength={60} required={!current} aria-invalid={Boolean(state?.fields?.certificate) || undefined} aria-describedby={current ? "certificate-number-help" : undefined} />
        {current && <p id="certificate-number-help" className="mt-1 text-[12px] text-muted">Leave it empty to take the number away.</p>}
      </div>
      {current && (
        <div>
          <label className="field-label" htmlFor="certificate-reason">Why</label>
          <LineText className={`field ${state?.fields?.reason ? "!border-bad" : ""}`} id="certificate-reason" name="reason" minLength={3} maxLength={500}
            placeholder="For example: misread the certificate" />
        </div>
      )}
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save number"}</button>
      </DialogFooter>
    </ActionForm>
  );
}
