import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getExpense, getExpenseOptions } from "@/lib/data";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";

export const metadata = { title: "Edit expense" };

/**
 * E1: a draft expense is changed in the form it was made in, then saved again or posted. A posted expense is not
 * changed: it is voided and recorded again, so this page sends it back to its own.
 */
export default async function EditExpensePage({ params }: PageProps<"/expenses/[id]/edit">) {
  const { id } = await params;
  const [expense, options] = await Promise.all([getExpense(id), getExpenseOptions()]);
  if (!expense) notFound();
  const back = `/expenses/${encodeURIComponent(id)}`;
  if (expense.status !== "draft" || !expense.can?.edit) redirect(back);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Expense {expense.number ?? "(draft)"}</Link>, "Edit"]}
        title={<>Edit expense <Pill>Draft</Pill></>}
      />
      <InvoiceForm options={options} kind="expense" draft={expense as unknown as Parameters<typeof InvoiceForm>[0]["draft"]} />
    </>
  );
}
