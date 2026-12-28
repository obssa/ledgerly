import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getAttachments, getExpense, getExpenseOptions } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";

export const metadata = { title: "Edit expense" };

/**
 * E1: a draft expense is changed in the form it was made in, then saved again or posted. A posted expense is edited
 * there too, with a reason, when the API says it can be: the expense keeps its number and shows the new figures, and
 * the version before stays in its History. One the bank statement agrees with (reconciled, or matched to a statement
 * line) or dated in closed books is edited after the pop-up on its page is confirmed; what was confirmed arrives here
 * as `?ack=` and is sent with the save.
 */
export default async function EditExpensePage({ params, searchParams }: PageProps<"/expenses/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [expense, options] = await Promise.all([getExpense(id), getExpenseOptions()]);
  if (!expense) notFound();
  const back = `/expenses/${encodeURIComponent(id)}`;
  const draft = expense.status === "draft";
  if (draft ? !expense.can?.edit : !expense.can?.correct) redirect(back);
  // Its files, added to and taken off from the form as on its own page.
  const files = await getAttachments("expense", id);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Expense {expense.number ?? "(draft)"}</Link>, "Edit"]}
        title={draft ? <>Edit expense <Pill>Draft</Pill></> : <>Edit expense <span className="num">{expense.number}</span> <Pill tone="brand">Posted</Pill></>}
        actions={<CustomizeFormLink />}
      />
      <InvoiceForm options={options} kind="expense" draft={expense as unknown as Parameters<typeof InvoiceForm>[0]["draft"]} acknowledged={draft ? [] : acknowledged}
        attachments={files ? { files: files.data, canAdd: files.can.add } : null} />
    </>
  );
}
