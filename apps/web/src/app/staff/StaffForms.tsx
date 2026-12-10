"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState, useState } from "react";
import type { StaffResetState } from "@/lib/staff";
import { staffCompleteSetup, staffResetAuthenticator, staffSignIn, staffStartSession, staffUpdateIssue } from "./actions";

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

const ROLE_NAMES: Record<string, string> = { owner: "Owner", admin: "Admin", accountant: "Accountant", bookkeeper: "Bookkeeper", sales: "Sales",
  purchasing: "Purchasing", approver: "Approver", viewer: "Viewer", custom: "Custom role" };

/**
 * A lost authenticator (145, SECURITY.md S8d): the email of the account, why, and how the person was checked; then a
 * confirm step that names the account; then what was done. The reset signs the person out everywhere and emails them.
 */
export function ResetAuthenticatorForm() {
  const [state, action, pending] = useActionState(staffResetAuthenticator, undefined);
  // An answer the staff member has left (Back, or Reset another): the form shows again, filled as it was after Back.
  const [left, setLeft] = useState<{ state: StaffResetState; typed?: StaffResetState["typed"] } | null>(null);
  const [round, setRound] = useState(0);
  const now = left?.state === state ? undefined : state;
  const typed = now?.typed ?? (left && left.state === state ? left.typed : undefined);
  const leave = (keep: boolean) => { if (state) setLeft({ state, typed: keep ? state.typed : undefined }); setRound((n) => n + 1); };

  if (now?.done) {
    const d = now.done;
    return (
      <div className="grid gap-3">
        <Alert good text={`The authenticator of ${d.name} (${d.email}) is reset.`} />
        <ul className="list-disc pl-5 text-[13.5px]">
          <li>Signed out everywhere: {d.sign_ins_ended} sign-in{d.sign_ins_ended === 1 ? "" : "s"} ended.</li>
          <li>Recovery codes removed: {d.recovery_codes_removed}.</li>
          <li>Recorded in the staff log, and in the audit log of {d.companies_told} compan{d.companies_told === 1 ? "y" : "ies"}.</li>
          <li>{d.emailed ? "The person was emailed that support reset it." : "The email to the person could not be sent: tell them yourself that support reset it."}</li>
        </ul>
        <p className="text-[13.5px]">They now sign in with their password and set up their authenticator app again. The password was not changed.</p>
        <button type="button" className="btn justify-self-start" onClick={() => leave(false)}>Reset another</button>
      </div>
    );
  }

  if (now?.account && now.typed) {
    const a = now.account;
    return (
      <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
        <input type="hidden" name="step" value="reset" />
        <input type="hidden" name="email" value={now.typed.email} />
        <input type="hidden" name="reason" value={now.typed.reason} />
        <input type="hidden" name="checked" value={now.typed.checked} />
        <h2 className="text-[16px] font-bold">Reset the authenticator of {a.name}?</h2>
        <dl className="grid gap-1 text-[13.5px]">
          <div><dt className="inline font-semibold">Account: </dt><dd className="inline">{a.name}, {a.email}</dd></div>
          <div><dt className="inline font-semibold">Works in: </dt><dd className="inline">{a.companies.length === 0 ? "no company" : a.companies.map((c) => `${c.name} (${ROLE_NAMES[c.role] ?? c.role})`).join(", ")}</dd></div>
          <div><dt className="inline font-semibold">Why: </dt><dd className="inline">{now.typed.reason}</dd></div>
          <div><dt className="inline font-semibold">How you checked who they are: </dt><dd className="inline">{now.typed.checked}</dd></div>
        </dl>
        {a.recovery_codes > 0 && (
          <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">
            This account still has {a.recovery_codes} unused recovery code{a.recovery_codes === 1 ? "" : "s"}. One of them signs the person in without a reset: reset only if they have lost the codes too.
          </p>
        )}
        <p className="text-[13.5px] text-muted">
          The reset removes the authenticator app and the recovery codes and signs the person out everywhere. The password, the roles and the books stay as they are.
          The person is emailed, and your reason and check are kept in the staff log.
        </p>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Resetting…" : "Reset the authenticator"}</button>
          <button type="button" className="btn" disabled={pending} onClick={() => leave(true)}>Back</button>
        </div>
      </ActionForm>
    );
  }

  return (
    <ActionForm key={round} action={action} state={state} pending={pending} className="grid gap-3">
      <Alert text={now?.error} />
      <input type="hidden" name="step" value="check" />
      <div><label className="field-label" htmlFor="reset-email">Email address of the account</label>
        <input className="field max-w-[420px]" id="reset-email" name="email" type="email" autoComplete="off" maxLength={190} required defaultValue={typed?.email} /></div>
      <div><label className="field-label" htmlFor="reset-reason">Why the authenticator is reset (kept in the staff log)</label>
        <textarea className="field min-h-[70px]" id="reset-reason" name="reason" minLength={10} maxLength={300} required defaultValue={typed?.reason}
          placeholder="Phone lost on 9 December, no recovery codes left" /></div>
      <div><label className="field-label" htmlFor="reset-checked">How you checked who the person is (kept in the staff log)</label>
        <textarea className="field min-h-[70px]" id="reset-checked" name="checked" minLength={10} maxLength={300} required defaultValue={typed?.checked}
          placeholder="Called back on the phone number on the company profile" /></div>
      <button type="submit" className="btn btn-primary justify-self-start" disabled={pending}>{pending ? "Finding the account…" : "Find the account"}</button>
    </ActionForm>
  );
}
