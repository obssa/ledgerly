import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { ConfirmLink } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";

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
 * "Fix a mistake" on a posted expense, as on an invoice or a bill: edit it in place (it keeps its number; the version
 * before stays in its History), or void it when it should never have been recorded. An expense the bank statement
 * agrees with (reconciled, or matched to a statement line) or dated in closed books is edited too: Edit opens a pop-up
 * first (`warnings`), and goes on only when it is confirmed. When the API says it cannot be edited as it is (its VAT is
 * in a filed return…), its reason is shown instead of the button.
 */
export function FixExpense({ id, canCorrect, blocked, canVoid, warnings }: { id: string; canCorrect: boolean; blocked?: string | null; canVoid: boolean; warnings?: EditWarning[] }) {
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {canCorrect ? (
          <Option title="Edit this expense" action={<ConfirmLink href={`/expenses/${encodeURIComponent(id)}/edit`} warnings={warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            Change the date, who was paid, the account it was paid from, the receipt number, the lines or the amounts, say why, and save.
            The expense keeps its number and shows the new figures; the version before stays in its History.
          </Option>
        ) : blocked ? (
          <Option title="This expense cannot be edited as it is">{blocked}</Option>
        ) : (
          <Option title="Edit this expense">
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a posted expense. Ask your admin.
          </Option>
        )}
        {canVoid && (
          <Option title="Void the whole expense">
            When it should never have been recorded: use Void with a reason. Its entry is reversed and it no longer counts in the books; its number is kept.
          </Option>
        )}
      </ul>
    </Card>
  );
}
