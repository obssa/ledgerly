"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";

import { useActionState, useState, type ReactNode } from "react";
import type { TimeEntry } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { billTime, changeTime, logTime, removeTime } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { LineText } from "@/components/LineText";
import { MoneyInput } from "@/components/MoneyInput";

type Option = { id: string; code: string; name: string; parent_id?: string | null };

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** Log hours against a project: the day, how long, billable or not, at a rate of their own or the project's. */
export function LogTime({ projects, projectId }: { projects: Option[]; projectId?: string }) {
  const [state, action, pending] = useActionState(logTime, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[200px]">
          <label className="field-label" htmlFor="project_id">Project</label>
          <select className={`field ${bad("project_id") ? "!border-bad" : ""}`} id="project_id" name="project_id" defaultValue={projectId ?? ""} required>
            <option value="">Choose…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
        </div>
        <div><label className="field-label" htmlFor="work_date">Day</label><DateInput className={`field ${bad("work_date") ? "!border-bad" : ""}`} id="work_date" name="work_date" max={today} defaultValue={today} required /></div>
        <div><label className="field-label" htmlFor="hours">Hours</label><input className={`field num w-[90px] ${bad("hours") ? "!border-bad" : ""}`} id="hours" name="hours" inputMode="decimal" required placeholder="2.5" /></div>
        <div><label className="field-label" htmlFor="rate">Rate</label><MoneyInput wrap="w-[150px]" className={bad("rate") ? "!border-bad" : ""} id="rate" name="rate" /></div>
        <label className="flex items-center gap-2 pb-2 text-[14px]"><input type="checkbox" name="billable" defaultChecked /> Billable</label>
        <div className="min-w-[200px] flex-1"><label className="field-label" htmlFor="note">What was done</label><LineText className="field" id="note" name="note" maxLength={500} /></div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Logging…" : "Log hours"}</button>
      </div>
    </ActionForm>
  );
}

/**
 * One entry in the list of hours. Hours not billed yet can be changed in place (Edit opens the form under the row) or
 * removed; billed hours are fixed until their invoice is voided.
 */
export function TimeRow({ entry, projects, cells, billing }: { entry: TimeEntry; projects: Option[]; cells: ReactNode; billing: ReactNode }) {
  const [open, setOpen] = useState(false);
  const editable = entry.invoice === null;
  return (
    <>
      <tr>
        {cells}
        <td>
          <span className="flex flex-wrap items-center gap-2">
            {billing}
            {editable && (
              <>
                <button type="button" className="btn !px-2 !py-0.5 text-[12px]" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Edit"}</button>
                <RemoveTime id={entry.id} />
              </>
            )}
          </span>
        </td>
      </tr>
      {open && editable && <tr><td colSpan={7}><EditTime entry={entry} projects={projects} /></td></tr>}
    </>
  );
}

/** Change hours not billed yet: the project, day, hours, rate, billable or not, and what was done. */
export function EditTime({ entry, projects }: { entry: TimeEntry; projects: Option[] }) {
  const [state, action, pending] = useActionState(changeTime, undefined);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const today = todayIn();
  const id = (n: string) => `${n}-${entry.id}`;
  // A project no longer active still shows as chosen; saving asks for an active one.
  const choices = projects.some((p) => p.id === entry.project.id) ? projects : [entry.project, ...projects];
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3 py-1" resetOnSuccess={false} draft={false}>
      <Message state={state} />
      <input type="hidden" name="id" value={entry.id} />
      <input type="hidden" name="user_id" value={entry.user.id} />
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[200px]">
          <label className="field-label" htmlFor={id("project")}>Project</label>
          <select className={`field ${bad("project_id") ? "!border-bad" : ""}`} id={id("project")} name="project_id" defaultValue={entry.project.id} required>
            {choices.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
        </div>
        <div><label className="field-label" htmlFor={id("day")}>Day</label><DateInput className={`field ${bad("work_date") ? "!border-bad" : ""}`} id={id("day")} name="work_date" max={today} defaultValue={entry.work_date} required /></div>
        <div><label className="field-label" htmlFor={id("hours")}>Hours</label><input className={`field num w-[90px] ${bad("hours") ? "!border-bad" : ""}`} id={id("hours")} name="hours" inputMode="decimal" defaultValue={entry.hours} required /></div>
        <div><label className="field-label" htmlFor={id("rate")}>Rate</label><MoneyInput wrap="w-[150px]" className={bad("rate") ? "!border-bad" : ""} id={id("rate")} name="rate" defaultValue={entry.rate ?? ""} /></div>
        <label className="flex items-center gap-2 pb-2 text-[14px]"><input type="checkbox" name="billable" defaultChecked={entry.billable} /> Billable</label>
        <div className="min-w-[200px] flex-1"><label className="field-label" htmlFor={id("note")}>What was done</label><LineText className="field" id={id("note")} name="note" maxLength={500} defaultValue={entry.note ?? ""} /></div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </ActionForm>
  );
}

export function RemoveTime({ id }: { id: string }) {
  const [state, action, pending] = useActionState(removeTime, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn !px-2 !py-0.5 text-[12px]" disabled={pending} aria-label="Remove these hours">Remove</button>
      {state?.error && <span role="alert" className="ml-1 text-[12px] text-bad">{state.error}</span>}
    </ActionForm>
  );
}

/** Bill the billable, unbilled hours (up to a day, if given) on a draft invoice for the project's customer. */
export function BillTime({ projectId, incomeAccounts, above }: {
  projectId: string; incomeAccounts: Option[];
  /** The main accounts above the income accounts that the list leaves out: headings. */
  above?: Option[];
}) {
  const [state, action, pending] = useActionState(billTime, undefined);
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <input type="hidden" name="project_id" value={projectId} />
      <div className="flex flex-wrap items-end gap-2.5">
        <div><label className="field-label" htmlFor="issue_date">Invoice date</label><DateInput className="field" id="issue_date" name="issue_date" max={today} defaultValue={today} required /></div>
        <div><label className="field-label" htmlFor="up_to">Hours up to</label><DateInput className="field" id="up_to" name="up_to" /></div>
        <div className="min-w-[200px]">
          <label className="field-label" htmlFor="income_account_id">Income account</label>
          <select className="field" id="income_account_id" name="income_account_id" required><AccountOptions accounts={incomeAccounts} all={above} /></select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Billing…" : "Bill the hours"}</button>
      </div>
      <p className="text-[13px] text-muted">A draft invoice is made, one line per entry; check it and post it as usual. Voiding it frees the hours again.</p>
    </ActionForm>
  );
}
