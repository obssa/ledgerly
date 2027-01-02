import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getDocumentBooks, getLineDimensions, getPaymentMethods, getRecordHistory, getSalesReceipt, getTaxRateNames } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { TransactionJournal } from "@/components/TransactionJournal";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { CERTIFICATE_WORDS, savedWithheld } from "@/lib/documentWithholding";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { ASK_ADMIN, FixOptions } from "@/components/document/FixOptions";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, filesTab, railTabs } from "@/components/document/tabs";
import { pdfHref } from "@/lib/documentPdf";
import { PostingPreview } from "@/components/assist/PostingPreview";
import { ChangeNumber } from "@/components/ChangeNumber";
import { CertificateNumber } from "@/components/CertificateNumber";
import { postSalesReceipt, voidSalesReceipt } from "../actions";
import { notPostedLine } from "@/lib/refusedPosting";
import { refusalFor } from "@/lib/session";

export const metadata = { title: "Cash sale" };

/**
 * One cash sale (070): the customer, where the money went, the lines and totals, and beside it what was received and
 * what belongs to it (activity, files, the e-invoice). A draft (E1) is posted from the header, edited or voided. A
 * posted one is edited in place with a reason (155), credited, printed as a delivery note, or voided from More.
 */
export default async function SalesReceiptPage({ params, searchParams }: PageProps<"/sales-receipts/[id]">) {
  const [{ id }, { attachment, corrected, was, posted: flag }] = await Promise.all([params, searchParams]);
  const [receipt, history, files, dims, rateNames, methods] = await Promise.all([getSalesReceipt(id), getRecordHistory("sales_receipt", id), getAttachments("sales_receipt", id),
    getLineDimensions(), getTaxRateNames(), getPaymentMethods()]);
  if (!receipt) notFound();
  const books = await getDocumentBooks(receipt);
  const voided = receipt.status === "void";
  const draft = receipt.status === "draft";
  const posted = !voided && !draft;
  const submission = receipt.einvoice_submissions?.[0];
  // Registered with the tax authority, a cash sale is corrected with a credit note, never voided.
  const registered = posted && (submission?.status === "cleared" || submission?.status === "submitted");
  const base = `/sales-receipts/${encodeURIComponent(receipt.id)}`;
  // A posting refused as the form was saved: the draft's page says why (kept five minutes for this document only).
  const notPosted = flag === "0" && draft ? notPostedLine(await refusalFor(receipt.id)) : null;
  const canVoid = !voided && Boolean(receipt.can?.void) && submission?.status !== "cleared";
  const canCorrect = posted && Boolean(receipt.can?.correct);
  const canRenumber = posted && Boolean(receipt.can?.renumber);
  const canCredit = posted && Boolean(receipt.can?.credit);
  // 172: the tax the customer withheld: claimed back against profit tax; the money account took the rest.
  const withheld = parse(receipt.withholding ?? "0");
  const canCertificate = posted && Boolean(receipt.can?.certificate);   // 181: their certificate's number, entered once it arrives

  const groups = menus(
    menu("Print",
      // The receipt for the customer (DocumentPdf): what was sold, paid and how, the amount in words. A draft prints DRAFT.
      { kind: "link", label: "Print receipt", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true },
      // 153: its goods without prices, to go with them; moves nothing.
      posted && { kind: "link", label: "Delivery note", href: `${base}/delivery-note`, newTab: true }),
    menu("More",
      canRenumber && { kind: "action", label: "Change number", name: "number" },
      canCertificate && { kind: "action", label: receipt.withholding_certificate ? CERTIFICATE_WORDS.theirs.change : CERTIFICATE_WORDS.theirs.enter, name: "certificate" },
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canCredit && { kind: "link", label: "Issue a credit note", href: `${base}/credit-note` },
      canVoid && { kind: "action", label: "Void", name: "void", danger: true }),
  );
  const tabs = railTabs(
    activityTab(receipt.id, history),
    filesTab("sales_receipt", receipt.id, files, { flag: attachment }),
    submission && {
      key: "einvoice", label: "E-invoice",
      content: (
        <p className="text-sm">
          {submission.status === "cleared" ? <>Registered · <span className="num">{submission.clearance_number}</span></> :
            submission.status === "rejected" ? <span className="text-bad">Rejected: {submission.last_error}</span> : "Queued for the tax authority."}
        </p>
      ),
    },
  );

  return (
    <PageActions actions={{ post: postSalesReceipt, void: voidSalesReceipt }}>
      <DocumentHeader
        crumbs={<>Cash sale</>}
        title={<>Cash sale <span className="num">{receipt.number}</span></>}
        status={voided ? <Pill>Void</Pill> : draft ? <Pill>Draft</Pill> : <Pill tone="good">Paid</Pill>}
        primary={draft && receipt.can?.post ? <PageActionButton name="post" fields={{ id: receipt.id }} label="Post" busy="Posting…" /> : undefined}
        edit={draft && receipt.can?.edit ? { href: `${base}/edit`, label: "Edit draft" } : canCorrect ? { href: `${base}/edit`, label: "Edit", warnings: receipt.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={receipt.number} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
          Changes saved. Activity shows what changed, and the version before.
        </p>
      )}
      {notPosted && <p role="status" data-not-posted="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{notPosted}</p>}
      {draft && !notPosted && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">
          A draft: nothing is in the books yet and no stock has left. Post it when it is ready, or edit it first.
        </p>
      )}
      {(receipt.warnings ?? []).map((w) => (
        <p key={w.type} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{w.message}</p>
      ))}
      {draft && receipt.can?.post && <PostingPreview kind="sales-receipts" id={receipt.id} action="post" />}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} open={typeof attachment === "string" ? "files" : undefined} label="More about this cash sale"
          summary={
            <DocumentSummary currency={receipt.currency}
              summary={{
                open: { label: withheld > 0n ? "Total" : "Total received", amount: receipt.total },
                rows: [{ label: "Subtotal", amount: receipt.subtotal }, { label: "Tax", amount: receipt.tax_total },
                  ...(withheld > 0n ? [{ label: "Tax withheld", amount: receipt.withholding ?? "0" }] : [])],
                idle: voided ? "void" : draft ? "draft" : null,
                total: receipt.total,
              }}
              facts={receipt.paid_from ? <>Into {receipt.paid_from.code} {receipt.paid_from.name}</> : undefined}>
              {registered && (
                <p className="mt-3 border-t border-line-soft pt-2.5 text-[13px] text-muted">
                  Registered with the tax authority: correct it with a credit note.
                </p>
              )}
            </DocumentSummary>
          } />
      }>
        <Card className="min-w-0" label="Cash sale">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Customer</dt><dd><Link href={`/customers/${encodeURIComponent(receipt.contact.id)}`} className="font-bold hover:underline">{receipt.contact.name}</Link></dd></div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={receipt.issue_date} /></dd></div>
            <div><dt className="text-muted">Slip</dt><dd className="num">{receipt.reference ?? "—"}</dd></div>
            <div><dt className="text-muted">Received into</dt><dd>{receipt.paid_from ? `${receipt.paid_from.code} ${receipt.paid_from.name}` : "—"}</dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{methodLabel(receipt.payment_method, receipt.payment_method_id, methods.data)}</dd></div>
            {books.foreign && <div><dt className="text-muted">Exchange rate</dt><dd className="num">1 {receipt.currency} = {receipt.fx_rate} {books.baseCurrency}</dd></div>}
            {withheld > 0n && (
              <div><dt className="text-muted">Tax withheld by the customer</dt><dd className="num">{formatAmount(receipt.withholding ?? "0")}{receipt.withholding_certificate ? ` · certificate ${receipt.withholding_certificate}` : ""}
                {canCertificate && <> <OpenAction name="certificate" className="text-[13px] font-semibold text-brand hover:underline print:hidden">{receipt.withholding_certificate ? "Change the number" : "Enter the certificate number"}</OpenAction></>}</dd></div>
            )}
          </dl>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price ({receipt.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({receipt.currency})</th></tr>
              </thead>
              <tbody>
                {(receipt.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}<LineTracking dimensions={dims} line={l} doc={receipt} /></td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    <td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* The same rows as the form (components/DocumentTotals): the discount (113), tax by code. */}
          <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(receipt, rateNames, {
            totalLabel: withheld > 0n ? "Total" : "Total received",
            inBase: books.baseTotal ? { currency: books.baseCurrency, total: parse(books.baseTotal) } : undefined,
            withheld: savedWithheld("sales_receipt", receipt),
          })} />
          {receipt.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{receipt.notes}</p>}
        </Card>
        {books.journal ? <TransactionJournal found={books.journal} />
          : receipt.journal_entry_id && <Link href={`/journal/${encodeURIComponent(receipt.journal_entry_id)}`} className="btn self-start print:hidden">See its journal entry</Link>}
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={[
            canCorrect
              ? {
                title: "Edit this cash sale", action: <ConfirmLink href={`${base}/edit`} warnings={receipt.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
                text: "Change the customer, the date, the account it was received into, how it was paid, the slip number, the lines or the amounts, say why, and save. The cash sale keeps its number and shows the new figures; its goods leave again at the new quantities, and the version before stays in its Activity.",
              }
              : receipt.correct_blocked ? { title: "This cash sale cannot be edited as it is", text: receipt.correct_blocked }
              : { title: "Edit this cash sale", text: ASK_ADMIN("cash sale") },
            canCredit && {
              title: "Goods came back, or part was refunded", action: <Link href={`${base}/credit-note`} className="btn">Issue a credit note</Link>,
              text: "The sale stands as it was; the credit note records what came back or was taken off, and its goods return to stock.",
            },
            canVoid && {
              title: "Void the whole cash sale", action: <OpenAction name="void">Void</OpenAction>,
              text: "When it should never have been recorded: void it with a reason. Its entry is reversed, its goods come back, and its number is kept.",
            },
          ]} />
        </ActionDialog>
      )}
      {canCertificate && (
        <ActionDialog name="certificate" title={CERTIFICATE_WORDS.theirs.title}>
          <CertificateNumber id={receipt.id} current={receipt.withholding_certificate ?? null} side="theirs" />
        </ActionDialog>
      )}
      {canRenumber && (
        <ActionDialog name="number" title="Change number">
          <ChangeNumber id={receipt.id} current={receipt.number ?? ""} field="number" noun="cash sale" />
        </ActionDialog>
      )}
      <ActionDialog name="void" title="Void this cash sale">
        {canVoid ? (
          <ReasonForm name="void" id={receipt.id} verb="void" warnings={draft ? undefined : receipt.edit_warnings} button="Void cash sale" busy="Voiding…"
            intro={draft
              ? "For a draft that should not be posted. Nothing was posted, so nothing is reversed; the number is kept, marked Void."
              : "For a sale entered by mistake. The entry is reversed, any goods come back into stock and the number is kept."} />
        ) : <p className="text-sm text-muted">{registered ? "Registered with the tax authority: correct it with a credit note." : "This cash sale cannot be voided as it is."}</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
