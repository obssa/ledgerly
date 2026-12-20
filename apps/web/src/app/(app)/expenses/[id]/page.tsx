import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getDocumentBooks, getExpense } from "@/lib/data";
import { TransactionJournal } from "@/components/TransactionJournal";
import { formatAmount, formatMoney } from "@/lib/format";
import { VoidExpense } from "./VoidExpense";
import { PostExpense } from "./PostExpense";
import { FixExpense } from "./FixExpense";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { AttachmentsPanel } from "../../attachments/AttachmentsPanel";
import { TagsPanel } from "../../tags/TagsPanel";
import { RecordHistory, RecordStamp } from "@/components/RecordStamp";

export const metadata = { title: "Expense" };

/**
 * One expense: who was paid, from which account, the lines and totals. A draft (E1) offers Edit, Post and Void. A
 * posted one offers Edit (in place, with a reason: it keeps its number, and the version before stays in its History)
 * beside Void.
 */
export default async function ExpensePage({ params, searchParams }: PageProps<"/expenses/[id]">) {
  const [{ id }, { attachment, corrected }] = await Promise.all([params, searchParams]);
  const expense = await getExpense(id);
  if (!expense) notFound();
  const books = await getDocumentBooks(expense);
  const voided = expense.status === "void";
  const draft = expense.status === "draft";
  const posted = !voided && !draft;
  const editHref = `/expenses/${encodeURIComponent(expense.id)}/edit`;

  return (
    <>
      <PageTitle
        crumbs={<>Expense</>}
        title={<>Expense <span className="num">{expense.number}</span> {voided ? <Pill>Void</Pill> : draft ? <Pill>Draft</Pill> : <Pill tone="good">Paid</Pill>}</>}
        actions={draft && expense.can?.edit ? <Link href={editHref} className="btn">Edit draft</Link>
          : posted && expense.can?.correct ? <ConfirmLink href={editHref} warnings={expense.edit_warnings} className="btn">Edit</ConfirmLink> : undefined}
      />
      <RecordStamp kind="expense" id={id} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">
          Changes saved. The history below shows what changed, and the version before.
        </p>
      )}
      {draft && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          A draft: nothing is in the books yet. Post it when it is ready, or edit it first.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Expense">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Paid to</dt><dd><Link href={`/suppliers/${encodeURIComponent(expense.contact.id)}`} className="font-bold hover:underline">{expense.contact.name}</Link></dd></div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={expense.issue_date} /></dd></div>
            <div><dt className="text-muted">Receipt</dt><dd className="num">{expense.reference ?? "—"}</dd></div>
            <div><dt className="text-muted">Paid from</dt><dd>{expense.paid_from ? `${expense.paid_from.code} ${expense.paid_from.name}` : "—"}</dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{expense.payment_method.replace("_", " ")}</dd></div>
            {books.foreign && <div><dt className="text-muted">Exchange rate</dt><dd className="num">1 {expense.currency} = {expense.fx_rate} {books.baseCurrency}</dd></div>}
          </dl>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount</th></tr>
              </thead>
              <tbody>
                {(expense.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}</td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    <td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 max-w-[320px] text-sm">
            <div className="flex justify-between py-1"><dt>Subtotal</dt><dd className="num">{formatAmount(expense.subtotal)}</dd></div>
            <div className="flex justify-between py-1"><dt>Tax</dt><dd className="num">{formatAmount(expense.tax_total)}</dd></div>
            <div className="mt-1 flex justify-between border-t-2 border-ink pt-2 text-lg font-extrabold"><dt>Total paid</dt><dd className="num">{formatMoney(expense.total, expense.currency)}</dd></div>
            {books.baseTotal && <div className="flex justify-between py-1 text-[13px] text-muted"><dt>Total paid in {books.baseCurrency}</dt><dd className="num">{formatMoney(books.baseTotal, books.baseCurrency)}</dd></div>}
          </dl>
          {expense.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{expense.notes}</p>}
        </Card>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          {draft && expense.can?.post && <PostExpense id={expense.id} />}
          {posted && <FixExpense id={expense.id} canCorrect={Boolean(expense.can?.correct)} blocked={expense.correct_blocked} canVoid={Boolean(expense.can?.void)} warnings={expense.edit_warnings} />}
          {!voided && expense.can?.void && <VoidExpense id={expense.id} draft={draft} warnings={expense.edit_warnings} />}
          <AttachmentsPanel kind="expense" documentId={expense.id} flag={typeof attachment === "string" ? attachment : undefined} />
          <TagsPanel kind="expense" id={expense.id} />
        </aside>
      </div>
      {books.journal && <div className="mt-4 max-w-[1100px]"><TransactionJournal found={books.journal} /></div>}
      <RecordHistory kind="expense" id={id} />
    </>
  );
}
