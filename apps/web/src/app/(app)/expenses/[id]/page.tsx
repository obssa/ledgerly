import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getDocumentBooks, getExpense, getLineDimensions, getPaymentMethods, getRecordHistory, getTaxRateNames, getTransactionTags } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { TransactionJournal } from "@/components/TransactionJournal";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { ChangeNumber } from "@/components/ChangeNumber";
import { CERTIFICATE_WORDS, CertificateNumber } from "@/components/CertificateNumber";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { ASK_ADMIN, FixOptions } from "@/components/document/FixOptions";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, filesTab, railTabs, tagsTab } from "@/components/document/tabs";
import { PostingPreview } from "@/components/assist/PostingPreview";
import { savedWithheld } from "@/lib/documentWithholding";
import { postExpense, voidExpense } from "../actions";
import { notPostedLine } from "@/lib/refusedPosting";
import { refusalFor } from "@/lib/session";

export const metadata = { title: "Expense" };

/**
 * One expense: who was paid, from which account, the lines and totals, and beside it what was paid and what belongs to
 * it (activity, files, tags). A draft (E1) is posted from the header, edited or voided. A posted one is edited in place
 * with a reason (it keeps its number unless another is typed, and the version before stays in its Activity), given
 * another number (Change number, 177) or voided, from More.
 */
export default async function ExpensePage({ params, searchParams }: PageProps<"/expenses/[id]">) {
  const [{ id }, { attachment, corrected, was, posted: flag }] = await Promise.all([params, searchParams]);
  const [expense, history, files, tags, dims, rateNames, methods] = await Promise.all([
    getExpense(id), getRecordHistory("expense", id), getAttachments("expense", id), getTransactionTags("expense", id), getLineDimensions(), getTaxRateNames(), getPaymentMethods(),
  ]);
  if (!expense) notFound();
  const books = await getDocumentBooks(expense);
  const voided = expense.status === "void";
  const draft = expense.status === "draft";
  const posted = !voided && !draft;
  const base = `/expenses/${encodeURIComponent(expense.id)}`;
  // A posting refused as the form was saved: the draft's page says why (kept five minutes for this document only).
  const notPosted = flag === "0" && draft ? notPostedLine(await refusalFor(expense.id)) : null;
  const canVoid = !voided && Boolean(expense.can?.void);
  const canCorrect = posted && Boolean(expense.can?.correct);
  const canRenumber = posted && Boolean(expense.can?.renumber);
  // 172: the tax withheld from the supplier: owed to the authority, the supplier paid the rest; its certificate is printed.
  const withheld = parse(expense.withholding ?? "0");
  const certificate = !draft && withheld > 0n ? `${base}/withholding-certificate` : null;
  const canCertificate = posted && Boolean(expense.can?.certificate);   // 181: the receipt's number, entered once it is written

  const groups = menus(
    menu("More",
      { kind: "print", label: "Print", title: `Expense ${expense.number ?? ""}`.trim() },
      certificate !== null && { kind: "link", label: "Withholding receipt", href: certificate },
      canRenumber && { kind: "action", label: "Change number", name: "number" },
      canCertificate && { kind: "action", label: expense.withholding_certificate ? CERTIFICATE_WORDS.ours.change : CERTIFICATE_WORDS.ours.enter, name: "certificate" },
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canVoid && { kind: "action", label: "Void", name: "void", danger: true }),
  );
  const tabs = railTabs(
    activityTab(expense.id, history),
    filesTab("expense", expense.id, files, { flag: attachment }),
    tagsTab("expense", expense.id, tags),
  );

  return (
    <PageActions actions={{ post: postExpense, void: voidExpense }}>
      <DocumentHeader
        crumbs={<>Expense</>}
        title={<>Expense <span className="num">{expense.number}</span></>}
        status={voided ? <Pill>Void</Pill> : draft ? <Pill>Draft</Pill> : <Pill tone="good">Paid</Pill>}
        primary={draft && expense.can?.post ? <PageActionButton name="post" fields={{ id: expense.id }} label="Post" busy="Posting…" /> : undefined}
        edit={draft && expense.can?.edit ? { href: `${base}/edit`, label: "Edit draft" } : canCorrect ? { href: `${base}/edit`, label: "Edit", warnings: expense.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={expense.number} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
          Changes saved. Activity shows what changed, and the version before.
        </p>
      )}
      {notPosted && <p role="status" data-not-posted="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{notPosted}</p>}
      {draft && !notPosted && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">
          A draft: nothing is in the books yet. Post it when it is ready, or edit it first.
        </p>
      )}
      {draft && expense.can?.post && <PostingPreview kind="expenses" id={expense.id} action="post" />}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} open={typeof attachment === "string" ? "files" : undefined} label="More about this expense"
          summary={
            <DocumentSummary currency={expense.currency}
              summary={{
                open: { label: withheld > 0n ? "Total" : "Total paid", amount: expense.total },
                rows: [{ label: "Subtotal", amount: expense.subtotal }, { label: "Tax", amount: expense.tax_total },
                  ...(withheld > 0n ? [{ label: "Tax withheld", amount: expense.withholding ?? "0" }] : [])],
                idle: voided ? "void" : draft ? "draft" : null,
                total: expense.total,
              }}
              facts={expense.paid_from ? <>From {expense.paid_from.code} {expense.paid_from.name}</> : undefined} />
          } />
      }>
        <Card className="min-w-0" label="Expense">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Paid to</dt><dd><Link href={`/suppliers/${encodeURIComponent(expense.contact.id)}`} className="font-bold hover:underline">{expense.contact.name}</Link></dd></div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={expense.issue_date} /></dd></div>
            <div><dt className="text-muted">Receipt</dt><dd className="num">{expense.reference ?? "—"}</dd></div>
            <div><dt className="text-muted">Paid from</dt><dd>{expense.paid_from ? `${expense.paid_from.code} ${expense.paid_from.name}` : "—"}</dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{methodLabel(expense.payment_method, expense.payment_method_id, methods.data)}</dd></div>
            {books.foreign && <div><dt className="text-muted">Exchange rate</dt><dd className="num">1 {expense.currency} = {expense.fx_rate} {books.baseCurrency}</dd></div>}
            {withheld > 0n && (
              <div><dt className="text-muted">Tax withheld</dt><dd className="num">{formatAmount(expense.withholding ?? "0")}{expense.withholding_certificate ? ` · receipt ${expense.withholding_certificate}` : ""}
                {canCertificate && <> <OpenAction name="certificate" className="text-[13px] font-semibold text-brand hover:underline print:hidden">{expense.withholding_certificate ? "Change the number" : "Enter its number"}</OpenAction></>}
                {certificate && <> <Link href={certificate} className="text-[13px] font-semibold text-brand hover:underline print:hidden">Print it</Link></>}</dd></div>
            )}
          </dl>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price ({expense.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({expense.currency})</th></tr>
              </thead>
              <tbody>
                {(expense.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}<LineTracking dimensions={dims} line={l} doc={expense} /></td>
                    <td className="num text-right">{l.quantity}{l.unit_name ? ` ${l.unit_name}` : ""}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    <td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* The same rows as the form (components/DocumentTotals), tax by code. */}
          <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(expense, rateNames, {
            totalLabel: withheld > 0n ? "Total" : "Total paid",
            inBase: books.baseTotal ? { currency: books.baseCurrency, total: parse(books.baseTotal) } : undefined,
            withheld: savedWithheld("expense", expense),
          })} />
          {expense.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{expense.notes}</p>}
        </Card>
        {books.journal && <TransactionJournal found={books.journal} />}
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={[
            canCorrect
              ? {
                title: "Edit this expense", action: <ConfirmLink href={`${base}/edit`} warnings={expense.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
                text: "Change the date, who was paid, the account it was paid from, the receipt number, the lines or the amounts, say why, and save. The expense keeps its number and shows the new figures; the version before stays in its Activity.",
              }
              : expense.correct_blocked ? { title: "This expense cannot be edited as it is", text: expense.correct_blocked }
              : { title: "Edit this expense", text: ASK_ADMIN("expense") },
            canVoid && {
              title: "Void the whole expense", action: <OpenAction name="void">Void</OpenAction>,
              text: "When it should never have been recorded: void it with a reason. Its entry is reversed and it no longer counts in the books; its number is kept.",
            },
          ]} />
        </ActionDialog>
      )}
      {canCertificate && (
        <ActionDialog name="certificate" title={CERTIFICATE_WORDS.ours.title}>
          <CertificateNumber id={expense.id} current={expense.withholding_certificate ?? null} side="ours" />
        </ActionDialog>
      )}
      {canRenumber && (
        <ActionDialog name="number" title="Change number">
          <ChangeNumber id={expense.id} current={expense.number ?? ""} field="number" noun="expense" />
        </ActionDialog>
      )}
      <ActionDialog name="void" title="Void this expense">
        {canVoid ? (
          <ReasonForm name="void" id={expense.id} verb="void" warnings={draft ? undefined : expense.edit_warnings} button="Void expense" busy="Voiding…"
            intro={draft
              ? "For a draft that should not be posted. Nothing was posted, so nothing is reversed; the number is kept, marked Void."
              : "For an expense that should never have been recorded. The entry is reversed and the number kept. To correct a figure, a date or an account, edit the expense instead."} />
        ) : <p className="text-sm text-muted">This expense cannot be voided as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
