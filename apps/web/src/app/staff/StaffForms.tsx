"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState } from "react";
import { staffCompleteSetup, staffSignIn, staffStartSession, staffUpdateIssue } from "./actions";

const Alert = ({ text, good }: { text?: string; good?: boolean }) =>
  text ? <p role={good ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-[13px] font-semibold ${good ? "bg-good-tint text-good" : "bg-bad-tint text-bad"}`}>{text}</p> : null;

export function StaffSignInForm() {
  const [state, action, pending] = useActionState(staffSignIn, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Alert text={state?.error} />
      <div><label className="field-label" htmlFor="email">Email</label><input className="field" id="email" name="email" type="email" autoComplete="username" required /></div>
      <div><label className="field-label" htmlFor="password">Password</label><input className="field" id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <div><label className="field-label" htmlFor="code">Authenticator code <span className="font-normal text-muted">(only if your account has one)</span></label><input className="field num" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></div>
      <button type="submit" className="btn btn-primary justify-center" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </ActionForm>
  );
}

export function StaffSetupForm({ token, secret }: { token: string; secret: string | null }) {
  const [state, action, pending] = useActionState(staffCompleteSetup, undefined);
  if (state?.notice) return <Alert text={state.notice} good />;
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Alert text={state?.error} />
      <input type="hidden" name="token" value={token} />
      {secret && <input type="hidden" name="secret" value={secret} />}
      <div><label className="field-label" htmlFor="password">A password (14 characters or more, upper and lower case, a number)</label>
        <input className="field" id="password" name="password" type="password" autoComplete="new-password" minLength={14} required /></div>
      {secret && <div><label className="field-label" htmlFor="code">The code your authenticator shows now</label>
        <input className="field num" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required /></div>}
      <button type="submit" className="btn btn-primary justify-center" disabled={pending}>{pending ? "Setting up…" : "Set up the account"}</button>
    </ActionForm>
  );
}

export function StartSessionForm({ companyId, name }: { companyId: string; name: string }) {
  const [state, action, pending] = useActionState(staffStartSession, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-2">
      <Alert text={state?.error} />
      <input type="hidden" name="company_id" value={companyId} />
      <label className="field-label" htmlFor={`reason-${companyId}`}>Why you need to look into {name}&apos;s books (kept in the staff log)</label>
      <input className="field" id={`reason-${companyId}`} name="reason" minLength={10} maxLength={300} required placeholder="Owner asked why the trial balance looks wrong" />
      <div className="flex items-end gap-2">
        <div><label className="field-label" htmlFor={`minutes-${companyId}`}>For (minutes)</label>
          <input className="field num w-[90px]" id={`minutes-${companyId}`} name="minutes" inputMode="numeric" defaultValue="60" /></div>
        <button type="submit" className="btn btn-primary" disabled={pending}>Open a read-only session</button>
      </div>
    </ActionForm>
  );
}

/** Report an issue (127): move a report on and/or reply. Fixed and declined say what was done or why: the reporter reads it. */
export function StaffIssueForm({ id, status }: { id: string; status: string }) {
  const [state, action, pending] = useActionState(staffUpdateIssue, undefined);
  const done = status === "confirmed" || status === "closed" || status === "withdrawn";
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Alert text={state?.error} />
      <Alert text={state?.notice} good />
      <input type="hidden" name="id" value={id} />
      {!done && (
        <fieldset className="flex flex-wrap gap-3 text-[13.5px]">
          <legend className="field-label">Status</legend>
          <label className="flex items-center gap-1.5"><input type="radio" name="status" value="" defaultChecked /> Reply only</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="status" value="in_progress" /> In progress</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="status" value="fixed" /> Fixed</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="status" value="declined" /> Declined</label>
        </fieldset>
      )}
      <div>
        <label className="field-label" htmlFor="issue-body">Reply to the reporter</label>
        <textarea className="field min-h-[90px]" id="issue-body" name="body" maxLength={2000}
          placeholder="Fixed: what was done, and where to check it. Declined: why." />
      </div>
      <button type="submit" className="btn btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save and tell the reporter"}</button>
    </ActionForm>
  );
}
