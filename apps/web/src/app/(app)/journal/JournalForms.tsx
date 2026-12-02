"use client";
import { useStateDraft } from "@/components/FormDrafts";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";

import { Dt } from "@/components/Dt";

import { useActionState, useState } from "react";
import type { Account, Dimension, RecurringJournal } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { emptyLine, FREQUENCIES, journalTotals, type JournalLineInput } from "@/lib/journal";
import { decideJournalRequest, postDueRecurring, postJournal, reclassify, recurringStep, reverseJournal, reviewEntry, saveRecurring } from "./actions";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** Tracking columns, last on the line and in this order: class, project, location. */
const KINDS = [["class", "class_id", "Class"], ["project", "project_id", "Project"], ["location", "location_id", "Location"]] as const;

/** The lines of a journal: accounts, descriptions, dimensions when the company uses them, and the running balance. */
export function JournalLines({ lines, setLines, accounts, dimensions, bad }: {
  lines: JournalLineInput[]; setLines: (lines: JournalLineInput[]) => void; accounts: Account[]; dimensions: Dimension[]; bad: (name: string) => boolean;
}) {
  const totals = journalTotals(lines);
  const used = KINDS.filter(([kind]) => dimensions.some((d) => d.kind === kind));
  const set = (i: number, patch: Partial<JournalLineInput>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div className="overflow-x-auto">
        <table className="tbl line-cards">
          <thead>
            <tr>
              <th scope="col" className="min-w-[220px]">Account</th>
              <th scope="col" className="!text-right">Debit</th><th scope="col" className="!text-right">Credit</th><th scope="col">Description</th>
              {used.map(([, , label]) => <th key={label} scope="col">{label}</th>)}
              <th scope="col"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td data-label="Account" className="line-wide">
                  <label className="sr-only" htmlFor={`account-${i}`}>Account, line {i + 1}</label>
                  <select className={`field ${bad(`lines.${i}.account_id`) ? "!border-bad" : ""}`} id={`account-${i}`} value={l.account_id} onChange={(e) => set(i, { account_id: e.target.value })}>
                    <option value="">Choose…</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{`${a.code} ${a.name}`}</option>)}
                  </select>
                </td>
                <td data-label="Debit">
                  <label className="sr-only" htmlFor={`debit-${i}`}>Debit, line {i + 1}</label>
                  <input className={`field num text-right ${bad(`lines.${i}.debit`) ? "!border-bad" : ""}`} id={`debit-${i}`} inputMode="decimal" value={l.debit}
                    onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} />
                </td>
                <td data-label="Credit">
                  <label className="sr-only" htmlFor={`credit-${i}`}>Credit, line {i + 1}</label>
                  <input className="field num text-right" id={`credit-${i}`} inputMode="decimal" value={l.credit}
                    onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} />
                </td>
                <td data-label="Description" className="line-wide">
                  <label className="sr-only" htmlFor={`desc-${i}`}>Description, line {i + 1}</label>
                  <input className="field" id={`desc-${i}`} value={l.description} maxLength={255} onChange={(e) => set(i, { description: e.target.value })} />
                </td>
                {used.map(([kind, column, label]) => (
                  <td key={kind} data-label={label}>
                    <label className="sr-only" htmlFor={`${kind}-${i}`}>{label}, line {i + 1}</label>
                    <select className="field" id={`${kind}-${i}`} value={l[column] ?? ""} onChange={(e) => set(i, { [column]: e.target.value || undefined })}>
                      <option value="">—</option>
                      {dimensions.filter((d) => d.kind === kind).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </td>
                ))}
                <td className="line-remove">{lines.length > 2 && <button type="button" className="btn" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove line ${i + 1}`}>×</button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className="line-wide">{totals.balanced ? "Balanced" : totals.difference === "0.00" ? "Enter the amounts" : `Out by ${totals.difference.replace("-", "")}`}</td>
              <td data-label="Total debit" className="num text-right">{totals.debit}</td><td data-label="Total credit" className="num text-right">{totals.credit}</td><td colSpan={2 + used.length} className="max-sm:hidden" />
            </tr>
          </tfoot>
        </table>
      </div>
      <div><button type="button" className="btn" onClick={() => setLines([...lines, emptyLine()])}>Add a line</button></div>
    </>
  );
}

/** A manual journal: date, memo, and balanced lines; optionally the day it reverses (an accrual, a prepayment). */
export function NewJournal({ accounts, dimensions }: { accounts: Account[]; dimensions: Dimension[] }) {
  const [state, action, pending] = useActionState(postJournal, undefined);
  const today = todayIn();
  const [lines, setLines] = useState<JournalLineInput[]>([emptyLine(), emptyLine()]);
  const keptLines = useStateDraft("lines", lines, setLines); // the lines, kept with the rest until posted
  const bad = (n: string) => Boolean(state?.fields?.[n]);

  return (
    <ActionForm action={action} state={state} pending={pending} drafts={[keptLines]} className="grid gap-4">
      <Message state={state} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div>
          <label className="field-label" htmlFor="date">Date</label>
          <DateInput className={`field ${bad("date") ? "!border-bad" : ""}`} id="date" name="date" max={today} defaultValue={today} required />
        </div>
        <div className="col-span-2 min-w-0">
          <label className="field-label" htmlFor="memo">Memo</label>
          <input className={`field ${bad("memo") ? "!border-bad" : ""}`} id="memo" name="memo" maxLength={500} required placeholder="What the entry is for, such as November rent accrued" />
        </div>
        <div>
          <label className="field-label" htmlFor="reverse_on">Reverse on</label>
          <DateInput className={`field ${bad("reverse_on") ? "!border-bad" : ""}`} id="reverse_on" name="reverse_on" aria-describedby="reverse_on_help" />
          <p id="reverse_on_help" className="mt-1 text-[12px] text-muted">For an accrual: its reversal posts with it, dated this day.</p>
        </div>
      </div>
      <JournalLines lines={lines} setLines={setLines} accounts={accounts} dimensions={dimensions} bad={bad} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Posting…" : "Post entry"}</button>
        <span className="text-[13px] text-muted">A posted entry is never edited: to correct it, reverse it and post again.</span>
      </div>
    </ActionForm>
  );
}

/** Set up or edit a recurring journal: a name, a schedule, and the lines each posting carries. */
export function RecurringForm({ accounts, dimensions, template }: { accounts: Account[]; dimensions: Dimension[]; template?: RecurringJournal }) {
  const [state, action, pending] = useActionState(saveRecurring, undefined);
  const today = todayIn();
  const [lines, setLines] = useState<JournalLineInput[]>(template?.lines?.map((l) => ({
    account_id: l.account_id, debit: l.debit ?? "", credit: l.credit ?? "", description: l.description ?? "",
    ...(l.location_id ? { location_id: l.location_id } : {}), ...(l.class_id ? { class_id: l.class_id } : {}), ...(l.project_id ? { project_id: l.project_id } : {}),
  })) ?? [emptyLine(), emptyLine()]);
  const bad = (n: string) => Boolean(state?.fields?.[n]);

  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-4">
      <Message state={state} />
      {template && <input type="hidden" name="id" value={template.id} />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div className="min-w-0">
          <label className="field-label" htmlFor="name">Name</label>
          <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="name" name="name" maxLength={120} defaultValue={template?.name} required placeholder="Office rent" />
        </div>
        <div className="col-span-2 min-w-0">
          <label className="field-label" htmlFor="memo">Memo on each entry</label>
          <input className={`field ${bad("memo") ? "!border-bad" : ""}`} id="memo" name="memo" maxLength={500} defaultValue={template?.memo} required placeholder="Office rent for the month" />
        </div>
        <div>
          <label className="field-label" htmlFor="frequency">Repeats</label>
          <select className={`field ${bad("frequency") ? "!border-bad" : ""}`} id="frequency" name="frequency" defaultValue={template?.frequency ?? "monthly"} required>
            {FREQUENCIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="next_on">{template ? "Next entry on" : "First entry on"}</label>
          <DateInput className={`field ${bad("next_on") ? "!border-bad" : ""}`} id="next_on" name="next_on" defaultValue={template?.next_on ?? today} required />
        </div>
        <div>
          <label className="field-label" htmlFor="ends_on">Last entry by</label>
          <DateInput className={`field ${bad("ends_on") ? "!border-bad" : ""}`} id="ends_on" name="ends_on" defaultValue={template?.ends_on ?? ""} />
        </div>
      </div>
      <JournalLines lines={lines} setLines={setLines} accounts={accounts} dimensions={dimensions} bad={bad} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : template ? "Save changes" : "Set up recurring journal"}</button>
        <span className="text-[13px] text-muted">
          Each entry posts on its date without approval, so the total stays within the company&apos;s approval limit. {template ? "Saving makes it post as you." : ""}
        </span>
      </div>
    </ActionForm>
  );
}

type ReclassLine = { line_id: string; date: string; entry: number; entry_id: string; description: string | null; memo: string | null; debit: string; credit: string; movable: boolean };

/** Reclassify in bulk: tick lines of one account, choose where they go; one manual journal moves them. */
export function ReclassifyForm({ lines, accounts, fromAccountId }: { lines: ReclassLine[]; accounts: Account[]; fromAccountId: string }) {
  const [state, action, pending] = useActionState(reclassify, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-4">
      <Message state={state} />
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th scope="col"><span className="sr-only">Move</span></th><th scope="col">Date</th><th scope="col">Entry</th><th scope="col">What</th><th scope="col" className="!text-right">Debit</th><th scope="col" className="!text-right">Credit</th></tr></thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={6} className="text-muted">No lines in this period.</td></tr>}
            {lines.map((l) => (
              <tr key={l.line_id}>
                <td>
                  {l.movable ? (
                    <><label className="sr-only" htmlFor={`line-${l.line_id}`}>Move the line of entry #{l.entry}</label>
                    <input type="checkbox" id={`line-${l.line_id}`} name="line_ids" value={l.line_id} /></>
                  ) : <span className="text-[12px] text-muted">reversed</span>}
                </td>
                <td className="num"><Dt v={l.date} /></td>
                <td className="num">#{l.entry}</td>
                <td>{l.description ?? l.memo ?? ""}</td>
                <td className="num text-right">{l.debit === "0.00" ? "" : l.debit}</td>
                <td className="num text-right">{l.credit === "0.00" ? "" : l.credit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div className="min-w-0">
          <label className="field-label" htmlFor="to_account_id">Move them to</label>
          <select className={`field ${bad("to_account_id") || bad("lines.1.account_id") ? "!border-bad" : ""}`} id="to_account_id" name="to_account_id" defaultValue="" required>
            <option value="">Choose…</option>
            {accounts.filter((a) => a.id !== fromAccountId).map((a) => <option key={a.id} value={a.id}>{`${a.code} ${a.name}`}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="reclass_date">Date of the journal</label>
          <DateInput className={`field ${bad("date") ? "!border-bad" : ""}`} id="reclass_date" name="date" max={today} defaultValue={today} required />
        </div>
        <div className="col-span-2 min-w-0">
          <label className="field-label" htmlFor="reclass_memo">Memo</label>
          <input className="field" id="reclass_memo" name="memo" maxLength={500} placeholder="Reclassification from one account to the other" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Moving…" : "Move the ticked lines"}</button>
        <span className="text-[13px] text-muted">The lines stay where they were posted; one journal takes each off this account and puts it on the new one.</span>
      </div>
    </ActionForm>
  );
}

/** Mark one entry of the review queue reviewed, with an optional note. */
export function ReviewEntry({ id, number }: { id: string; number: number }) {
  const [state, action, pending] = useActionState(reviewEntry, undefined);
  if (state?.notice) return <p role="status" className="text-[13px] font-semibold text-good">{state.notice}</p>;
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`note-${id}`}>Note on entry #{number}</label>
      <input className="field !w-44 !py-1 text-[13px]" id={`note-${id}`} name="note" maxLength={500} placeholder="Note (optional)" />
      <button type="submit" className="btn !py-1 text-[13px]" disabled={pending}>Reviewed</button>
      {state?.error && <span role="alert" className="text-[12px] font-semibold text-bad">{state.error}</span>}
    </ActionForm>
  );
}

/** Pause a recurring journal, or resume it from its next date or a later one. */
export function RecurringStep({ id, active, nextOn }: { id: string; active: boolean; nextOn: string }) {
  const [state, action, pending] = useActionState(recurringStep, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2">
      <div className="w-full"><Message state={state} /></div>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="step" value={active ? "pause" : "resume"} />
      {!active && (
        <div>
          <label className="field-label" htmlFor="resume_next_on">Resume from</label>
          <DateInput className="field" id="resume_next_on" name="next_on" defaultValue={nextOn} />
        </div>
      )}
      <button type="submit" className="btn" disabled={pending}>{active ? "Pause" : "Resume"}</button>
    </ActionForm>
  );
}

/** Post every recurring journal that has come due now, instead of waiting for the hourly run. */
export function PostDue({ due }: { due: number }) {
  const [state, action, pending] = useActionState(postDueRecurring, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-center gap-2">
      <button type="submit" className="btn btn-primary" disabled={pending || due === 0}>{pending ? "Posting…" : `Post what is due (${due})`}</button>
      <Message state={state} />
    </ActionForm>
  );
}

export function ReverseJournal({ id, date }: { id: string; date: string }) {
  const [state, action, pending] = useActionState(reverseJournal, undefined);
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2">
      <div className="w-full"><Message state={state} /></div>
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="field-label" htmlFor="reverse_date">Reverse on</label>
        <DateInput className="field" id="reverse_date" name="date" min={date} max={today} defaultValue={today} required />
      </div>
      <div className="min-w-[260px] flex-1">
        <label className="field-label" htmlFor="reverse_reason">Why</label>
        <input className="field" id="reverse_reason" name="reason" maxLength={500} required />
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Reversing…" : "Reverse entry"}</button>
    </ActionForm>
  );
}

/** Approve or reject (with a note) a journal someone else asked for; or withdraw your own. */
export function DecideRequest({ id, canApprove, canWithdraw }: { id: string; canApprove: boolean; canWithdraw: boolean }) {
  const [state, action, pending] = useActionState(decideJournalRequest, undefined);
  return (
    <div className="grid gap-4">
      <Message state={state} />
      {canApprove && (
        <>
          <ActionForm action={action} state={state} pending={pending}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="step" value="approve" />
            <button type="submit" className="btn btn-primary" disabled={pending}>Approve and post</button>
            <span className="ml-3 text-[13px] text-muted">It is checked again and posted as asked, with you as the person who posted it.</span>
          </ActionForm>
          <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="step" value="reject" />
            <div className="min-w-[260px] flex-1">
              <label className="field-label" htmlFor="reject_note">Why reject it</label>
              <input className="field" id="reject_note" name="note" maxLength={500} required />
            </div>
            <button type="submit" className="btn" disabled={pending}>Reject</button>
          </ActionForm>
        </>
      )}
      {canWithdraw && (
        <ActionForm action={action} state={state} pending={pending}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="step" value="withdraw" />
          <button type="submit" className="btn" disabled={pending}>Withdraw my request</button>
        </ActionForm>
      )}
    </div>
  );
}
