"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Card } from "@/components/ui";
import { archiveCompany } from "./actions";

/**
 * Archive this company (owners and admins): it stays in full, read-only, and can still be opened and exported. Says what
 * archiving does before anything happens, and asks for the legal name typed exactly (the API checks it again).
 */
export function ArchiveCompany({ legalName }: { legalName: string }) {
  const [state, action, pending] = useActionState(archiveCompany, undefined);
  const [open, setOpen] = useState(false);

  return (
    <Card label="Archive this company">
      <h2 className="text-[19px] font-bold">Archive this company</h2>
      <p className="mt-1.5 text-sm text-muted">
        For a company you no longer keep books for: closed, sold, or replaced. Nothing is deleted.
      </p>
      {!open ? (
        <button type="button" className="btn mt-4" onClick={() => setOpen(true)}>Archive this company…</button>
      ) : (
        <>
          <div className="mt-3 rounded-lg bg-warn-tint px-3 py-2.5 text-[13px] text-warn">
            <p className="font-semibold">When you archive {legalName}:</p>
            <ul className="mt-1 list-disc pl-5">
              <li>its books become read-only for everyone: nothing can be added, changed or posted;</li>
              <li>everything stays: you can still open it, run its reports and download all its data;</li>
              <li>it moves under <b>Archived</b> in the company menu; its recurring invoices and journals, scheduled reports and reminders stop;</li>
              <li>the audit log records who archived it and why.</li>
            </ul>
            <p className="mt-1.5 font-semibold">It cannot be undone from the app.</p>
          </div>
          {/* Not kept as a draft: a half-typed confirmation must never come back by itself. */}
          <ActionForm action={action} state={state} pending={pending} draft={false} className="mt-4 grid gap-4">
            {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
            <div>
              <label className="field-label" htmlFor="archive_reason">Reason (optional)</label>
              <input className="field" id="archive_reason" name="reason" type="text" maxLength={500} autoComplete="off" placeholder="The business was sold" />
            </div>
            <div>
              <label className="field-label" htmlFor="archive_confirm">Type the company&apos;s legal name to confirm *</label>
              <input className={`field ${state?.fields?.confirm ? "!border-bad" : ""}`} id="archive_confirm" name="confirm" type="text" required maxLength={200}
                autoComplete="off" aria-describedby="archive_confirm_hint" aria-invalid={Boolean(state?.fields?.confirm) || undefined} />
              <p id="archive_confirm_hint" className="mt-1.5 text-[13px] text-muted">Exactly as it is: <b className="text-ink">{legalName}</b></p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn border-bad bg-bad text-white hover:bg-[#912018]" disabled={pending}>
                {pending ? "Archiving…" : "Archive the company"}
              </button>
              <button type="button" className="btn" disabled={pending} onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </ActionForm>
        </>
      )}
    </Card>
  );
}
