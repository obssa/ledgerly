import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { ConfirmLink } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";

/**
 * The head of a payment or refund form that edits a posted one in place (147): what the edit does, and the reason for
 * it, which the API requires. `noun` is "payment" or "refund".
 */
export function EditingPosted({ noun, invalid, placeholder, form, children }: { noun: string; invalid?: boolean; placeholder: string; /** The id of the form the reason belongs to, when this card stands outside it. */ form?: string; children?: ReactNode }) {
  return (
    <Card label={`Editing a recorded ${noun}`} className="border-brand/40 bg-brand-tint/40">
      <h2 className="text-[17px] font-bold">Editing a recorded {noun}</h2>
      <p className="mt-1.5 max-w-[760px] text-[13px] text-muted">
        Change what is wrong and save: the books and every report show the new figures. The {noun} keeps its entry number, and its
        history keeps the version before this change with your name, the time and the reason.{children ? <> {children}</> : null}
      </p>
      <div className="mt-3 max-w-[640px]">
        <label className="field-label" htmlFor="reason">Reason for the change</label>
        <textarea className={`field min-h-[64px] ${invalid ? "!border-bad" : ""}`} id="reason" name="reason" form={form} required minLength={3} maxLength={500}
          placeholder={placeholder} aria-invalid={invalid || undefined} />
      </div>
    </Card>
  );
}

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
 * "Fix a mistake" on a posted payment or refund, as on an invoice, a bill or an expense: edit it in place (it keeps its
 * entry number; the version before stays in its History). One the bank statement agrees with (reconciled, or matched to
 * a statement line) or dated in closed books is edited too: Edit opens a pop-up first (`warnings`), and goes on only
 * when it is confirmed. When the API says it cannot be edited as it is (on a bank deposit, in a filed return and so on),
 * its reason is shown instead of the button.
 */
export function FixPayment({ href, noun, canCorrect, blocked, changes, warnings }: { href: string; noun: "payment" | "refund"; canCorrect: boolean; blocked?: string | null; changes: string; warnings?: EditWarning[] }) {
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {canCorrect ? (
          <Option title={`Edit this ${noun}`} action={<ConfirmLink href={href} warnings={warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            {changes} Say why, and save. The {noun} keeps its number and shows the new figures; the version before stays in its History.
          </Option>
        ) : blocked ? (
          <Option title={`This ${noun} cannot be edited as it is`}>{blocked}</Option>
        ) : (
          <Option title={`Edit this ${noun}`}>
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a recorded {noun}. Ask your admin.
          </Option>
        )}
      </ul>
    </Card>
  );
}
