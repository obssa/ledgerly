import type { ReactNode } from "react";
import Link from "@/components/Link";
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
 * "Fix a mistake" on a posted cash sale (155), as on an expense: edit it in place (it keeps its number; the version before
 * stays in its History), correct it with a credit note when part of it came back, or void it when it should never have
 * been recorded. One the bank statement agrees with, or dated in closed books, is edited too: Edit opens a pop-up first
 * (`warnings`). When the API says it cannot be edited (registered with the tax authority, credited…), its reason is
 * shown instead of the button.
 */
export function FixCashSale({ id, canCorrect, blocked, canCredit, canVoid, warnings }: {
  id: string; canCorrect: boolean; blocked?: string | null; canCredit: boolean; canVoid: boolean; warnings?: EditWarning[];
}) {
  const base = `/sales-receipts/${encodeURIComponent(id)}`;
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {canCorrect ? (
          <Option title="Edit this cash sale" action={<ConfirmLink href={`${base}/edit`} warnings={warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            Change the customer, the date, the account it was received into, how it was paid, the slip number, the lines or the amounts, say why, and save.
            The cash sale keeps its number and shows the new figures; its goods leave again at the new quantities, and the version before stays in its History.
          </Option>
        ) : blocked ? (
          <Option title="This cash sale cannot be edited as it is">{blocked}</Option>
        ) : (
          <Option title="Edit this cash sale">
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a posted cash sale. Ask your admin.
          </Option>
        )}
        {canCredit && (
          <Option title="Goods came back, or part was refunded" action={<Link href={`${base}/credit-note`} className="btn">Issue a credit note</Link>}>
            The sale stands as it was; the credit note records what came back or was taken off, and its goods return to stock.
          </Option>
        )}
        {canVoid && (
          <Option title="Void the whole cash sale">
            When it should never have been recorded: use Void with a reason. Its entry is reversed, its goods come back, and its number is kept.
          </Option>
        )}
      </ul>
    </Card>
  );
}
