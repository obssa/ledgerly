"use client";

import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import { useActionState } from "react";
import { Card } from "@/components/ui";
import { voidExpense } from "../actions";

/** An expense that should not be in the books: the entry is reversed and the number kept. Needs a reason. A draft (E1) is voided as it is. A mistake on a posted expense is edited instead. */
export function VoidExpense({ id, draft = false, warnings }: { id: string; draft?: boolean; warnings?: EditWarning[] }) {
  const [state, action, pending] = useActionState(voidExpense, undefined);

  return (
    <Card label="Void expense">
      <h2 className="text-[17px] font-bold">Void this expense</h2>
      <p className="mt-1.5 text-[13px] text-muted">{draft
        ? "For a draft that should not be posted. Nothing was posted, so nothing is reversed; the number is kept, marked Void."
        : "For an expense that should never have been recorded. The entry is reversed and the number kept. To correct a figure, a date or an account, edit the expense instead."}</p>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <ActionForm action={action} state={state} pending={pending} confirmVerb="void" className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div>
          <label className="field-label" htmlFor="reason">Reason</label>
          <input className="field" id="reason" name="reason" minLength={3} maxLength={500} required />
        </div>
        <ConfirmSubmit warnings={warnings} verb="void" className="btn self-start" disabled={pending}>{pending ? "Voiding…" : "Void expense"}</ConfirmSubmit>
      </ActionForm>
    </Card>
  );
}
