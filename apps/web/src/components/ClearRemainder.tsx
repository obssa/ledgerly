"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { clearRemainder } from "@/app/(app)/accounts/actions";
import { formatMoney } from "@/lib/format";
import { todayIn } from "@/lib/dates";

/**
 * An account kept in another currency that holds none of it, but still has value in the company's currency (it was
 * bought at one rate and spent at another): the value left over is cleared to exchange gain or loss, as a revaluation
 * would (137). Shown on the account's page and its register, to those who post revaluations.
 */
export function ClearRemainder({ accountId, currency, base, left }: { accountId: string; currency: string; base: string; left: string }) {
  const [state, action, pending] = useActionState(clearRemainder, undefined);
  const today = todayIn();
  if (state?.notice) return <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="rounded-lg bg-warn-tint px-3 py-2 text-[13px]">
      {state?.error && <p role="alert" className="mb-2 font-semibold text-bad">{state.error}</p>}
      <p>
        It holds no {currency}, but {formatMoney(left, base)} is left in its value in {base}: the {currency} came in at one rate and
        went out at another. Clearing it posts the difference to exchange gain or loss, so the account shows nothing in either currency.
      </p>
      <input type="hidden" name="id" value={accountId} />
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <div>
          <label className="field-label" htmlFor={`clear-date-${accountId}`}>Date</label>
          <DateInput className={`field ${state?.fields?.date ? "!border-bad" : ""}`} id={`clear-date-${accountId}`} name="date" defaultValue={today} max={today} required />
        </div>
        <button type="submit" className="btn" disabled={pending}>{pending ? "Clearing…" : `Clear the ${base} left over`}</button>
      </div>
    </ActionForm>
  );
}
