"use client";

import type { ReactNode } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import { DateInput } from "@/components/DateInput";
import { todayIn } from "@/lib/dates";
import type { ConfirmVerb, EditWarning } from "@/lib/editWarnings";
import { ActionProblem, DialogFooter } from "./ActionDialog";
import { usePageAction } from "./PageActions";
import { LineText } from "@/components/LineText";

/** The red outline of a button that takes something out of the books. */
export const DANGER_BUTTON = "btn !border-[#f3b5ae] !text-bad hover:!bg-bad-tint";

/**
 * Void, reverse, a bounced cheque: one of the page's actions (PageActions) asked for in a pop-up, with the reason it is
 * done and, when it has one, the day it takes effect. What it touches that the bank statement already agrees with, or
 * that is in closed books, is confirmed first (`warnings`). A refusal stays here, beside what was typed.
 */
export function ReasonForm({ name, id, intro, date, fields, reasonLabel = "Reason", reasonRequired = true, placeholder, button, busy, verb, warnings, danger = true }: {
  /** The page action it sends (PageActions), and the start of its fields' ids. */
  name: string;
  id: string;
  intro?: ReactNode;
  /** A date field ("date"), today by default: when the reversal is booked. `max: "today"`: not after today. */
  date?: { label: string; min?: string; max?: string };
  /** More fields, between the date and the reason (the bank's charge on a bounced cheque). */
  fields?: ReactNode;
  reasonLabel?: string;
  reasonRequired?: boolean;
  placeholder?: string;
  button: string;
  busy: string;
  verb: ConfirmVerb;
  warnings?: readonly EditWarning[] | null;
  danger?: boolean;
}) {
  const { action, state, pending } = usePageAction(name);
  const today = todayIn();
  const wrong = (field: string) => Boolean(state?.fields?.[field]);
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} confirmVerb={verb} className="grid gap-3">
      <ActionProblem state={state} />
      {intro && <p className="text-sm text-muted">{intro}</p>}
      <input type="hidden" name="id" value={id} />
      {date && (
        <div>
          <label className="field-label" htmlFor={`${name}-date`}>{date.label}</label>
          <DateInput className={`field ${wrong("date") ? "!border-bad" : ""}`} id={`${name}-date`} name="date" min={date.min} max={date.max === "today" ? today : date.max} defaultValue={today} required />
        </div>
      )}
      {fields}
      <div>
        <label className="field-label" htmlFor={`${name}-reason`}>{reasonLabel}</label>
        <LineText className={`field ${wrong("reason") ? "!border-bad" : ""}`} id={`${name}-reason`} name="reason" minLength={reasonRequired ? 3 : undefined} maxLength={500}
          required={reasonRequired} placeholder={placeholder} aria-invalid={wrong("reason") || undefined} />
      </div>
      <DialogFooter cancelDisabled={pending}>
        <ConfirmSubmit warnings={warnings ?? undefined} verb={verb} className={danger ? DANGER_BUTTON : "btn btn-primary"} disabled={pending}>{pending ? busy : button}</ConfirmSubmit>
      </DialogFooter>
    </ActionForm>
  );
}
