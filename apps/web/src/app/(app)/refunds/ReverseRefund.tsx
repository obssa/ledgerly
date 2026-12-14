"use client";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import { DateInput } from "@/components/DateInput";

import { useActionState } from "react";
import { Card } from "@/components/ui";
import { reverseRefund } from "./actions";
import { todayIn } from "@/lib/dates";

/** A refund that did not go through: the entry is reversed and the credit is back. Needs a reason. One the bank statement agrees with asks first. */
export function ReverseRefund({ id, warnings }: { id: string; warnings?: EditWarning[] }) {
  const [state, action, pending] = useActionState(reverseRefund, undefined);
  const today = todayIn();
  return (
    <Card label="Reverse refund">
      <h2 className="text-[17px] font-bold">Reverse this refund</h2>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <ActionForm action={action} state={state} pending={pending} confirmVerb="reverse" className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div><label className="field-label" htmlFor="rr_date">Date</label><DateInput className="field" id="rr_date" name="date" defaultValue={today} required /></div>
        <div><label className="field-label" htmlFor="rr_reason">Reason</label><input className="field" id="rr_reason" name="reason" maxLength={500} required /></div>
        <ConfirmSubmit warnings={warnings} verb="reverse" className="btn self-start" disabled={pending}>{pending ? "Reversing…" : "Reverse refund"}</ConfirmSubmit>
      </ActionForm>
    </Card>
  );
}
