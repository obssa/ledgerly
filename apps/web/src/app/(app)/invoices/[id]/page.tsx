import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import { DocumentFields } from "@/components/DocumentFields";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getCompanySettings, getCompanyToday, getDocumentBooks, getDocumentHistory, getInvoice, getLineDimensions, getMoneyAccounts, getOpenInvoices, getPaymentMethods, getLateInterest, getTransactionTags, getWriteOffs, getCustomerChoices, getRefundDraft, getTaxRateNames } from "@/lib/data";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { CERTIFICATE_WORDS, savedWithheld } from "@/lib/documentWithholding";
import { creditStatus, paymentStatus } from "@/lib/docStatus";
import { menu, menus, summaryOf, workflowOf } from "@/lib/documentActions";
import { formatAmount, formatMoney } from "@/lib/format";
import { parse, toString } from "@/lib/decimal";
import { invoiceRecipients } from "@/lib/invoice";
import { RefundPanel } from "../../refunds/RefundPanel";
import { ApplyCredit } from "./ApplyCredit";
import { AppliedList } from "@/components/AppliedList";
import { Reminders } from "./Reminders";
import { RetentionPanel } from "./RetentionPanel";
import { BadDebtPanel } from "./BadDebtPanel";
import { InterestPanel } from "./InterestPanel";
import { BatchInvoice } from "./BatchInvoice";
import { InvoiceWorkflow, WorkflowButton } from "./InvoiceActions";
import { notPostedLine, SENT_FOR_APPROVAL } from "@/lib/refusedPosting";
import { refusalFor } from "@/lib/session";
import { SendInvoice } from "./SendInvoice";
import { ShareWhatsApp } from "@/components/ShareWhatsApp";
import { TagsBody, hasTags } from "../../tags/TagsPanel";
import { RepeatInvoice } from "./RepeatInvoice";
import { FixMistake, hasFixes } from "@/components/FixMistake";
import { ChangeNumber } from "@/components/ChangeNumber";
import { CertificateNumber } from "@/components/CertificateNumber";
import { TransactionJournal } from "@/components/TransactionJournal";
import { DocumentHistoryPanel } from "@/components/DocumentHistoryPanel";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { AttachFiles } from "@/components/document/AttachFiles";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import type { RailTab } from "@/components/document/RailTabs";
import { pdfHref } from "@/lib/documentPdf";
import { PostingPreview } from "@/components/assist/PostingPreview";

export const metadata = { title: "Invoice" };

/**
 * One invoice or credit note: the document itself (lines, totals, warnings such as the credit limit), and beside it
 * what is owed and what belongs to it (history, files, tags, what settles it, the e-invoice). Everything that can be
 * done with it is in the header: one main button, Edit, and the Send, Print and More menus, each opening a pop-up.
 */
export default async function InvoicePage({ params, searchParams }: PageProps<"/invoices/[id]">) {
  const { id } = await params;
  const { posted, attachment, corrected, draft, was } = await searchParams;
  const [invoice, company, history, files, tags, dims, rateNames] = await Promise.all([
    getInvoice(id), getCompanySettings(), getDocumentHistory("invoice", id), getAttachments("invoice", id), getTransactionTags("invoice", id), getLineDimensions(),
    getTaxRateNames(),
  ]);
  if (!invoice) notFound();
  const live = !invoice.demo;
  const creditNote = invoice.type === "credit_note";
  const booked = ["posted", "part_paid", "paid"].includes(invoice.status);
  const owed = ["posted", "part_paid"].includes(invoice.status);
  const batchable = !creditNote && live && invoice.can.credit && invoice.status !== "void";
  const canApply = creditNote && invoice.can.apply && owed && Number(invoice.amount_due) > 0 && live;
  const canRefund = creditNote && Boolean(invoice.can.refund) && owed && invoice.amount_due !== "0.00" && live;
  // Everything else the page needs, asked for at once once the invoice is known: one round, not seven (speed, 21 Dec 2026).
  const [books, writeOffs, customers, interest, today, openInvoices, moneyAccounts, refundDraft, paymentMethods] = await Promise.all([
    getDocumentBooks(invoice),   // multicurrency: the rate as "1 USD = … ETB", the total as booked, and the Transaction journal
    !creditNote && live && booked ? getWriteOffs(invoice.id) : null,
    batchable ? getCustomerChoices() : [],
    !creditNote && live && booked ? getLateInterest(invoice.id) : null,
    creditNote ? null : getCompanyToday(),
    canApply ? getOpenInvoices(invoice.contact.id, invoice.currency) : { open: [], elsewhere: [] },
    canRefund ? getMoneyAccounts(invoice.currency) : [],
    // A refund saved as a draft (E2) opens again in the refund form, as it was saved.
    canRefund ? getRefundDraft(draft, "customer", { credit_id: invoice.id }) : null,
    canRefund ? getPaymentMethods() : undefined,
  ]);
  await connection();
  // In the usual words: "Overdue 12 days", "Due in 30 days", "Partially paid"; a credit note "Unapplied" or "Applied".
  const status = creditNote || today === null ? creditStatus(invoice) : paymentStatus(invoice, today);
  const submission = invoice.einvoice_submissions?.[0];
  const kind = creditNote ? "Credit note" : "Invoice";
  const noun = kind.toLowerCase();
  // 120: what it is called on paper, as on its PDF ("Tax invoice" while the company is registered for VAT).
  const printed = invoice.title ?? kind;
  const taxInvoice = printed === "Tax invoice";

  // ---------- what can be done with it now ----------
  const base = `/invoices/${encodeURIComponent(invoice.id)}`;
  const worked = workflowOf(invoice);
  // The shared demo accounts read; they approve, reject and void nothing.
  const flow = live ? worked : { ...worked, approve: false, submit: false, reject: false, void: false };
  const canSend = live && Boolean(invoice.can.email) && booked;
  const canWhatsApp = canSend && !creditNote;
  const canRenumber = live && Boolean(invoice.can.renumber);
  // 181: the customer's certificate number, entered once it arrives: on a paid invoice too.
  const canCertificate = live && !creditNote && Boolean(invoice.can.certificate);
  const fixes = live && hasFixes(creditNote ? "credit_note" : "invoice", invoice);
  const canRemind = !creditNote && live && owed && Number(invoice.amount_due) > 0;
  const retention = !creditNote && live && booked && (Boolean(invoice.can.retain) || (invoice.retentions ?? []).length > 0);
  const canRepeat = !creditNote && live && invoice.can.credit && invoice.status !== "void";
  const canBatch = batchable && customers.length > 0;
  const hasInterest = interest !== null && (interest.charged.length > 0 || (interest.rate !== null && interest.can.charge && Number(interest.amount) > 0));
  const hasWriteOffs = writeOffs !== null && (writeOffs.can.write_off || writeOffs.data.length > 0);
  // The Apply credit pop-up stays on the page once the credit is used up: it is there to say so, and that it was applied.
  const applies = creditNote && invoice.can.apply && booked && live;

  const waiting = invoice.status === "awaiting_approval";
  // A posting refused as the form was saved: the draft's page says why (kept five minutes for this document only).
  const notPosted = posted === "0" && invoice.status === "draft" ? notPostedLine(await refusalFor(invoice.id)) : null;
  const primary = flow.approve
    ? <>{flow.reject && <OpenAction name="reject">Reject</OpenAction>}<WorkflowButton id={invoice.id} step="approve" waiting={waiting} /></>
    : flow.submit ? <WorkflowButton id={invoice.id} step="submit" />
    : live && !creditNote && owed ? <Link href={`/payments/new?customer=${encodeURIComponent(invoice.contact.id)}&currency=${encodeURIComponent(invoice.currency)}`} className="btn btn-primary">Receive payment</Link>
    : canApply ? <OpenAction name="apply" className="btn btn-primary">Apply credit</OpenAction>
    : undefined;
  // A posted credit note is edited like an invoice; while its credit is applied, Fix a mistake says to un-apply it first.
  const edit = booked
    ? (invoice.can.correct && live ? { href: `${base}/edit`, label: "Edit", warnings: invoice.edit_warnings } : null)
    : !creditNote && invoice.can.edit && live && ["draft", "awaiting_approval"].includes(invoice.status) ? { href: `${base}/edit`, label: "Edit draft" } : null;
  const groups = menus(
    menu("Send",
      canSend && { kind: "action", label: "Email", name: "send" },
      canWhatsApp && { kind: "action", label: "WhatsApp", name: "whatsapp" }),
    // Print opens the PDF, so paper and screen cannot differ; a draft prints marked DRAFT.
    menu("Print",
      { kind: "link", label: "Print", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true },
      // 153: the goods without prices, to go with them and come back signed; moves nothing.
      !creditNote && { kind: "link", label: "Delivery note", href: `${base}/delivery-note`, newTab: true }),
    menu("More",
      canRenumber && { kind: "action", label: "Change number", name: "number" },
      canCertificate && { kind: "action", label: invoice.withholding_certificate ? CERTIFICATE_WORDS.theirs.change : CERTIFICATE_WORDS.theirs.enter, name: "certificate" },
      fixes && { kind: "action", label: "Fix a mistake", name: "fix" },
      live && booked && !creditNote && invoice.can.credit && { kind: "link", label: "Issue a credit note", href: `${base}/credit-note` },
      canApply && { kind: "action", label: "Apply credit", name: "apply" },
      canRefund && { kind: "action", label: "Pay the credit back", name: "refund" },
      canRepeat && { kind: "action", label: "Make recurring", name: "repeat" },
      canBatch && { kind: "action", label: "Send to more customers", name: "batch" },
      canRemind && { kind: "action", label: "Reminders", name: "reminders" },
      retention && { kind: "action", label: "Retention", name: "retention" },
      hasInterest && { kind: "action", label: "Interest", name: "interest" },
      hasWriteOffs && { kind: "action", label: "Write off", name: "write-off" },
      flow.void && { kind: "action", label: "Void", name: "void", danger: true }),
  );

  // ---------- beside the document ----------
  const standingOff = (writeOffs?.data ?? []).filter((w) => w.reversed_on === null).reduce((sum, w) => sum + parse(w.amount), 0n);
  const heldBack = (invoice.retentions ?? []).filter((r) => r.released_on === null).reduce((sum, r) => sum + parse(r.amount), 0n);
  const summary = summaryOf(invoice, { writtenOff: toString(standingOff), retained: toString(heldBack) });
  const applications = invoice.applications ?? [];
  const tabs: RailTab[] = [];
  if (history) tabs.push({ key: "activity", label: "Activity", content: <DocumentHistoryPanel bare history={history} auditHref={`/audit?subject_id=${encodeURIComponent(invoice.id)}`} /> });
  if (files) tabs.push({
    key: "files", label: "Files", count: files.data.length,
    content: <AttachFiles kind="invoice" documentId={invoice.id} files={files.data} canAdd={files.can.add && live} flag={typeof attachment === "string" ? attachment : undefined} />,
  });
  if (hasTags(tags)) tabs.push({
    key: "tags", label: "Tags", count: tags.data.length,
    content: <>
      <TagsBody kind="invoice" id={invoice.id} tags={tags} demo={invoice.demo} />
      <p className="mt-3 text-[13px] text-muted">Tags are made and renamed in <Link href="/tags" className="font-semibold text-brand hover:underline">Manage tags</Link>.</p>
    </>,
  });
  // 141: what settles it (or what this credit note settles), each un-applied on its own.
  if (booked || applications.length > 0) tabs.push({
    key: "applied", label: "Applied", count: applications.length,
    content: <AppliedList tab applications={applications} canUnapply={invoice.can.apply && live}
      empty={creditNote ? "This credit has not been applied to an invoice or paid back yet." : "No payment or credit has been applied to this invoice yet."} />,
  });
  if (submission) tabs.push({
    key: "einvoice", label: "E-invoice",
    content: (
      <p className="text-sm">
        {submission.status === "cleared" ? <>Registered · <span className="num">{submission.clearance_number}</span></> :
          submission.status === "rejected" ? <span className="text-bad">Rejected: {submission.last_error}</span> :
          "Queued for the tax authority."}
      </p>
    ),
  });

  return (
    <InvoiceWorkflow id={invoice.id} flow={flow} warnings={invoice.edit_warnings}>
      <DocumentHeader
        crumbs={<>{kind}</>}
        title={<><span className="print:hidden">{kind}</span><span className="hidden print:inline">{printed}</span> {invoice.number ? <span className="num">{invoice.number}</span> : "(draft)"}</>}
        status={<Pill tone={status.tone}>{status.label}</Pill>}
        primary={primary} edit={edit} menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={invoice.number} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
          Changes saved. Activity shows what changed, and the version before.
        </p>
      )}
      {/* On paper: who it is from (the page's own header and side panel are not printed). */}
      <div className="mb-4 hidden text-[13px] print:block">
        {/* eslint-disable-next-line @next/next/no-img-element -- the company's own logo, served by this site */}
        {company.has_logo && <img src="/company-logo" alt="" className="mb-1.5 max-h-[56px] max-w-[200px] object-contain" />}
        <div className="text-[16px] font-bold">{company.trading_name || company.legal_name}</div>
        {company.trading_name && <div>{company.legal_name}</div>}
        {/* The VAT registration number on a tax invoice only, as on the PDF. */}
        {(company.tin || (taxInvoice && company.vat_number)) && (
          <div>
            {company.tin && <>TIN <span className="num">{company.tin}</span></>}
            {company.tin && taxInvoice && company.vat_number && " · "}
            {taxInvoice && company.vat_number && <>VAT <span className="num">{company.vat_number}</span></>}
          </div>
        )}
        {[company.address_line1, company.address_line2, company.city].filter(Boolean).join(", ") && <div>{[company.address_line1, company.address_line2, company.city].filter(Boolean).join(", ")}</div>}
        {(company.phone || company.email) && <div>{[company.phone, company.email].filter(Boolean).join(" · ")}</div>}
      </div>
      {notPosted && <p role="status" data-not-posted="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{notPosted}</p>}
      {posted === "sent" && waiting && <p role="status" data-sent-for-approval="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{SENT_FOR_APPROVAL}</p>}
      {invoice.warnings.map((w) => (
        <p key={w.type} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">{w.message}</p>
      ))}
      {live && invoice.can.approve && ["draft", "awaiting_approval"].includes(invoice.status) && <PostingPreview kind="invoices" id={invoice.id} action="approve" waiting={waiting} />}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} open={typeof attachment === "string" ? "files" : undefined} label={`More about this ${noun}`}
          summary={
            <DocumentSummary summary={summary} currency={invoice.currency}
              facts={!creditNote && invoice.due_date ? <>Due <span className="num"><Dt v={invoice.due_date} /></span></> : undefined}>
              {worked.registered && (
                <p className="mt-3 border-t border-line-soft pt-2.5 text-[13px] text-muted">
                  Registered with the tax authority: correct it with a credit note and, if needed, a new invoice.
                </p>
              )}
            </DocumentSummary>
          } />
      }>
        <Card className="min-w-0" label="Invoice">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <div className="text-[13px] text-muted">Customer</div>
              <Link href={`/customers/${encodeURIComponent(invoice.contact.id)}`} className="font-bold hover:underline">{invoice.contact.name}</Link>
              {invoice.contact.tax_id && <div className="num text-[13px] text-muted">TIN {invoice.contact.tax_id}</div>}
              {invoice.source && (
                <div className="mt-1 text-[13px]">
                  Made from {invoice.source.type === "quote" ? "quote" : "sales order"}{" "}
                  <Link href={`/${invoice.source.type === "quote" ? "quotes" : "sales-orders"}/${encodeURIComponent(invoice.source.id)}`} className="num font-semibold hover:underline">{invoice.source.number}</Link>
                </div>
              )}
              {invoice.order_deposit && (
                <div className="mt-1 text-[13px] font-semibold text-brand">
                  {formatMoney(invoice.order_deposit.amount, invoice.currency)} deposit from sales order {invoice.order_deposit.order} is used when this is approved.
                </div>
              )}
              {creditNote && invoice.original && (
                <div className="mt-1 text-[13px]">Original invoice <Link href={`/invoices/${encodeURIComponent(invoice.original.id)}`} className="num font-semibold hover:underline">{invoice.original.number}</Link></div>
              )}
              {creditNote && invoice.restock && <div className="mt-1 text-[13px]">The goods came back into stock</div>}
            </div>
            <div className="text-right">
              <div><span className="text-muted">{creditNote ? "Credit note date" : "Invoice date"}</span> <span className="num"><Dt v={invoice.issue_date} /></span></div>
              {!creditNote && invoice.payment_terms && <div><span className="text-muted">Terms</span> {invoice.payment_terms.name}</div>}
              {invoice.tax_mode && invoice.tax_mode !== "exclusive" && <div><span className="text-muted">Amounts are</span> {invoice.tax_mode === "inclusive" ? "Inclusive of tax" : "Out of scope of tax"}</div>}
              {!creditNote && invoice.reference && <div><span className="text-muted">Customer&apos;s PO no.</span> <span className="num">{invoice.reference}</span></div>}
              <DocumentFields doc={invoice} />
              {!creditNote && <div><span className="text-muted">Due date</span> <span className="num"><Dt v={invoice.due_date} /></span></div>}
              {invoice.salesperson && <div><span className="text-muted">Salesperson</span> {invoice.salesperson.name}</div>}
              {books.foreign && <div className="text-muted">Exchange rate <span className="num">1 {invoice.currency} = {invoice.fx_rate} {books.baseCurrency}</span></div>}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price ({invoice.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({invoice.currency})</th></tr>
              </thead>
              <tbody>
                {invoice.lines.map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}<LineTracking dimensions={dims} line={l} doc={invoice} /></td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    <td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* The same rows as the form (components/DocumentTotals): the discount and taxable subtotal (113), tax by code. */}
          <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(invoice, rateNames, {
            inBase: books.baseTotal ? { currency: books.baseCurrency, total: parse(books.baseTotal) } : undefined,
            balance: { label: creditNote ? "Remaining credit" : "Balance due", amount: parse(invoice.amount_due) },
            // 180: the tax the customer withholds (a credit note: its part given back), under the Subtotal and off the balance.
            withheld: savedWithheld(creditNote ? "credit_note" : "invoice", invoice),
          })} />
          {!creditNote && (invoice.withholding_certificate || canCertificate) && parse(invoice.withholding ?? "0") > 0n && (
            <p className="ml-auto max-w-[320px] text-right text-[12px] text-muted" data-their-certificate="">Their withholding certificate{" "}
              {invoice.withholding_certificate ? <span className="num">{invoice.withholding_certificate}</span> : "not entered yet"}
              {canCertificate && <> <OpenAction name="certificate" className="text-[13px] font-semibold text-brand hover:underline print:hidden">{invoice.withholding_certificate ? "Change" : "Enter it"}</OpenAction></>}</p>
          )}
          {invoice.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{invoice.notes}</p>}
          {/* On paper: how to pay and the footer line, from the company's invoice template. */}
          {!creditNote && company.invoice_template?.payment_details && (
            <div className="mt-4 hidden text-[13px] print:block"><strong>How to pay</strong><p className="whitespace-pre-line">{company.invoice_template.payment_details}</p></div>
          )}
          {company.invoice_template?.footer && <p className="mt-6 hidden text-center text-[12px] text-muted print:block">{company.invoice_template.footer}</p>}
        </Card>
        {books.journal && <TransactionJournal found={books.journal} />}
      </DocumentColumns>

      {/* The pop-ups behind the menus. Each is on the page while its menu item can be: what it did is then said after it closes. */}
      {canSend && (
        <ActionDialog name="send" title={`Email the ${noun}`}>
          <SendInvoice invoiceId={invoice.id} recipients={invoiceRecipients(invoice.email_to, invoice.contact.email)} cc={invoice.email_cc ?? null} label={kind}
            saved={invoice.contact.email ?? null} customer={invoice.contact.name} />
        </ActionDialog>
      )}
      {canWhatsApp && (
        <ActionDialog name="whatsapp" title="Send by WhatsApp">
          <ShareWhatsApp kind="invoice" id={invoice.id} phone={invoice.contact.phone ?? null} />
        </ActionDialog>
      )}
      {canCertificate && (
        <ActionDialog name="certificate" title={CERTIFICATE_WORDS.theirs.title}>
          <CertificateNumber id={invoice.id} current={invoice.withholding_certificate ?? null} side="theirs" />
        </ActionDialog>
      )}
      {canRenumber && (
        <ActionDialog name="number" title="Change number">
          <ChangeNumber id={invoice.id} current={invoice.number ?? ""} field="number" noun={noun} />
        </ActionDialog>
      )}
      {fixes && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right, for the state it is in. Each of them keeps the history.">
          <FixMistake kind={creditNote ? "credit_note" : "invoice"} doc={invoice} canVoid={flow.void} registered={worked.registered} canWriteOff={hasWriteOffs && Boolean(writeOffs?.can.write_off)} />
        </ActionDialog>
      )}
      {canRemind && (
        <ActionDialog name="reminders" title="Payment reminders">
          <Reminders invoiceId={invoice.id} sent={invoice.reminders ?? []} canSend={Boolean(invoice.can.remind)} />
        </ActionDialog>
      )}
      {retention && (
        <ActionDialog name="retention" title="Retention" intro="What the customer holds back on this invoice until the work is complete.">
          <RetentionPanel invoiceId={invoice.id} currency={invoice.currency} retentions={invoice.retentions ?? []} canManage={Boolean(invoice.can.retain)} canHold={owed && Number(invoice.amount_due) > 0} />
        </ActionDialog>
      )}
      {canRepeat && (
        <ActionDialog name="repeat" title="Make this invoice recurring" intro="A new invoice with these lines, for this customer, on each date: dated that day and due by their terms.">
          <RepeatInvoice invoiceId={invoice.id} canPost={invoice.can.approve} />
        </ActionDialog>
      )}
      {canBatch && (
        <ActionDialog name="batch" title="Send to more customers" intro="A new invoice with these lines and notes for each customer ticked, dated the same day and due by their own terms. All are made, or none.">
          <BatchInvoice invoiceId={invoice.id} customers={customers} canPost={invoice.can.approve} />
        </ActionDialog>
      )}
      {hasInterest && interest && (
        <ActionDialog name="interest" title="Interest on late payment">
          <InterestPanel invoiceId={invoice.id} interest={interest} />
        </ActionDialog>
      )}
      {hasWriteOffs && writeOffs && (
        <ActionDialog name="write-off" title="Write off a bad debt" wide>
          <BadDebtPanel invoiceId={invoice.id} currency={invoice.currency} writeOffs={writeOffs.data} canManage={writeOffs.can.write_off} owed={owed ? invoice.amount_due : "0"} issueDate={invoice.issue_date} />
        </ActionDialog>
      )}
      {applies && (
        <ActionDialog name="apply" title="Apply credit" intro={<>Credit left: <span className="num">{formatAmount(invoice.amount_due)}</span></>}>
          <ApplyCredit creditNoteId={invoice.id} left={invoice.amount_due} invoices={openInvoices.open} available={canApply} currency={invoice.currency} elsewhere={openInvoices.elsewhere} />
        </ActionDialog>
      )}
      {canRefund && (
        <ActionDialog name="refund" title={refundDraft ? "Pay the credit back (draft)" : "Pay the credit back"} startOpen={Boolean(refundDraft)}>
          <RefundPanel key={refundDraft?.id ?? "new"} side="customer" contactId={invoice.contact.id} currency={invoice.currency} left={invoice.amount_due} creditId={invoice.id} accounts={moneyAccounts} draft={refundDraft} paymentMethods={paymentMethods} />
        </ActionDialog>
      )}
      <BarSpace />
    </InvoiceWorkflow>
  );
}
