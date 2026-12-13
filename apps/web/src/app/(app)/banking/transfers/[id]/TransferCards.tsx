"use client";

import { useActionState, type ReactNode } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Card } from "@/components/ui";
import { ConfirmLink, ConfirmSubmit } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import { voidTransfer } from "../../actions";

function Option({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="rounded-xl border border-line-soft p-3">
      <div className="text-[13.5px] font-semibold">{title}</div>
      <p className="mt-0.5 text-[12.5px] text-muted">{children}</p>
      {action && <div className="mt-2">{action}</div>}
    </li>
  );
}

/**
 * "Fix a mistake" on a posted transfer, as on an expense: edit it in place (it keeps its number; the version before
 * stays in its History), or void it. One the bank statement agrees with (reconciled, or matched to a statement line) or
 * dated in closed books is changed too: Edit opens a pop-up first (`warnings`), and goes on only when it is confirmed.
 * When the API says it cannot be changed as it is, its reason is shown instead of the button.
 */
export function FixTransfer({ id, canCorrect, blocked, canVoid, warnings }: { id: string; canCorrect: boolean; blocked?: string | null; canVoid: boolean; warnings?: EditWarning[] }) {
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {canCorrect ? (
          <Option title="Edit this transfer" action={<ConfirmLink href={`/banking/transfers/${encodeURIComponent(id)}/edit`} warnings={warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            Change the date, the accounts, the amounts, the rate, the fee or the memo, say why, and save.
            The transfer keeps its number and shows the new figures; the version before stays in its History.
          </Option>
        ) : blocked ? (
          <Option title="This transfer cannot be changed as it is">{blocked}</Option>
        ) : (
          <Option title="Edit this transfer">
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a posted transfer. Ask your admin.
          </Option>
        )}
        {canVoid && (
          <Option title="Void the whole transfer">
            When the money never moved: use Void with a reason. Its entry is reversed and it no longer counts in the books; its number is kept.
          </Option>
        )}
      </ul>
    </Card>
  );
}

/**
 * A transfer that should not be in the books: its entries are reversed on its own date and the number kept. Needs a
 * reason. One the bank statement agrees with, or in closed books, asks first (`warnings`, a pop-up).
 */
export function VoidTransfer({ id, warnings }: { id: string; warnings?: EditWarning[] }) {
  const [state, action, pending] = useActionState(voidTransfer, undefined);

  return (
    <Card label="Void transfer">
      <h2 className="text-[17px] font-bold">Void this transfer</h2>
      <p className="mt-1.5 text-[13px] text-muted">For a transfer that never happened. The entry is reversed and the number kept. To correct an amount, a date or an account, edit the transfer instead.</p>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <ActionForm action={action} state={state} pending={pending} draft={false} confirmVerb="void" className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div>
          <label className="field-label" htmlFor="void_reason">Reason</label>
          <input className={`field ${state?.fields?.reason ? "!border-bad" : ""}`} id="void_reason" name="reason" minLength={3} maxLength={500} required />
        </div>
        <ConfirmSubmit warnings={warnings} verb="void" className="btn self-start" disabled={pending}>{pending ? "Voiding…" : "Void transfer"}</ConfirmSubmit>
      </ActionForm>
    </Card>
  );
}
