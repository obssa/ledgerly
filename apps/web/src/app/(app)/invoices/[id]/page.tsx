import { Dt } from "@/components/Dt";
import { DocumentFields } from "@/components/DocumentFields";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getCompanySettings, getCompanyToday, getDocumentBooks, getDocumentHistory, getInvoice, getMoneyAccounts, getOpenInvoices, getLateInterest, getWriteOffs, getCustomerChoices, getRefundDraft } from "@/lib/data";
import { creditStatus, paymentStatus } from "@/lib/docStatus";
import { formatAmount, formatMoney } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { invoiceRecipients } from "@/lib/invoice";
import { RefundPanel } from "../../refunds/RefundPanel";
import { ApplyCredit } from "./ApplyCredit";
import { AppliedList } from "@/components/AppliedList";
import { Reminders } from "./Reminders";
import { RetentionPanel } from "./RetentionPanel";
import { BadDebtPanel } from "./BadDebtPanel";
import { InterestPanel } from "./InterestPanel";
import { BatchInvoice } from "./BatchInvoice";
import { InvoiceActions } from "./InvoiceActions";
import { PrintInvoice, SendInvoice } from "./SendInvoice";
import { ShareWhatsApp } from "@/components/ShareWhatsApp";
import { AttachmentsPanel } from "../../attachments/AttachmentsPanel";
import { TagsPanel } from "../../tags/TagsPanel";
import { RepeatInvoice } from "./RepeatInvoice";
import { FixMistake } from "@/components/FixMistake";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { ChangeNumber } from "@/components/ChangeNumber";
import { TransactionJournal } from "@/components/TransactionJournal";
import { DocumentHistoryPanel } from "@/components/DocumentHistoryPanel";
import { StampLine } from "@/components/RecordStamp";

export const metadata = { title: "Invoice" };

/** One invoice: lines, totals, e-invoice state, warnings (credit limit) and what can be done next. */
export default async function InvoicePage({ params, searchParams }: PageProps<"/invoices/[id]">) {
  const { id } = await params;
  const { posted, attachment, corrected, draft } = await searchParams;
  const [invoice, company, history] = await Promise.all([getInvoice(id), getCompanySettings(), getDocumentHistory("invoice", id)]);
  if (!invoice) notFound();
  // Multicurrency: the rate as "1 USD = … ETB", the total as booked, and the Transaction journal.
  const books = await getDocumentBooks(invoice);
  const writeOffs = invoice.type === "invoice" && !invoice.demo && ["posted", "part_paid", "paid"].includes(invoice.status) ? await getWriteOffs(invoice.id) : null;
  const batchable = invoice.type === "invoice" && !invoice.demo && invoice.can.credit && invoice.status !== "void";
  const customers = batchable ? await getCustomerChoices() : [];
  const interest = invoice.type === "invoice" && !invoice.demo && ["posted", "part_paid", "paid"].includes(invoice.status) ? await getLateInterest(invoice.id) : null;
  const creditNote = invoice.type === "credit_note";
  await connection();
  // In the usual words: "Overdue 12 days", "Due in 30 days", "Partially paid"; a credit note "Unapplied" or "Applied".
  const status = creditNote ? creditStatus(invoice) : paymentStatus(invoice, await getCompanyToday());
  const submission = invoice.einvoice_submissions?.[0];
  const kind = creditNote ? "Credit note" : "Invoice";
  // 120: what it is called on paper, as on its PDF ("Tax invoice" while the company is registered for VAT).
  const printed = invoice.title ?? kind;
  const taxInvoice = printed === "Tax invoice";
  const discounted = Number(invoice.discount_total ?? 0) > 0;
  const canApply = creditNote && invoice.can.apply && ["posted", "part_paid"].includes(invoice.status) && Number(invoice.amount_due) > 0 && !invoice.demo;
  const openInvoices = canApply ? await getOpenInvoices(invoice.contact.id, invoice.currency) : [];
  const canRefund = creditNote && Boolean(invoice.can.refund) && ["posted", "part_paid"].includes(invoice.status) && invoice.amount_due !== "0.00" && !invoice.demo;
  const moneyAccounts = canRefund ? await getMoneyAccounts(invoice.currency) : [];
  // A refund saved as a draft (E2) opens again in the refund form, as it was saved.
  const refundDraft = canRefund ? await getRefundDraft(draft, "customer", { credit_id: invoice.id }) : null;

  return (
    <>
      <PageTitle
        crumbs={<>{kind}</>}
        title={<><span className="print:hidden">{kind}</span><span className="hidden print:inline">{printed}</span> {invoice.number ? <span className="num">{invoice.number}</span> : "(draft)"} <span className="print:hidden"><Pill tone={status.tone}>{status.label}</Pill></span></>}
        actions={["posted", "part_paid", "paid"].includes(invoice.status)
          ? <>{invoice.can.correct && !invoice.demo && <ConfirmLink href={`/invoices/${encodeURIComponent(invoice.id)}/edit`} warnings={invoice.edit_warnings} className="btn print:hidden">Edit</ConfirmLink>}<a href={`/invoices/${encodeURIComponent(invoice.id)}/pdf`} className="btn print:hidden">Download PDF</a><PrintInvoice title={`${printed} ${invoice.number ?? ""}`.trim()} />
            {/* 153: the goods without prices, to go with them and come back signed; moves nothing. */}
            {!creditNote && <a href={`/invoices/${encodeURIComponent(invoice.id)}/delivery-note`} target="_blank" rel="noopener" className="btn print:hidden">Print delivery note</a>}</>
          : !creditNote && invoice.can.edit && !invoice.demo && ["draft", "awaiting_approval"].includes(invoice.status)
            ? <Link href={`/invoices/${encodeURIComponent(invoice.id)}/edit`} className="btn print:hidden">Edit draft</Link> : undefined}
      />
      <StampLine history={history} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
          Changes saved. The history below shows what changed, and the version before.
        </p>
      )}
      {/* On paper: who it is from (the page's own header and side panels are not printed). */}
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
      {posted === "0" && invoice.status !== "posted" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          Saved as a draft but not posted. Approve it below to see why, or send it for approval.
        </p>
      )}
      {invoice.warnings.map((w) => (
        <p key={w.type} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">{w.message}</p>
      ))}

      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Invoice">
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
              {creditNote && invoice.original && (
                <div className="mt-1 text-[13px]">Original invoice <Link href={`/invoices/${encodeURIComponent(invoice.original.id)}`} className="num font-semibold hover:underline">{invoice.original.number}</Link></div>
              )}
              {creditNote && invoice.restock && <div className="mt-1 text-[13px]">The goods came back into stock</div>}
            </div>
            <div className="text-right">
              <div><span className="text-muted">{creditNote ? "Credit note date" : "Invoice date"}</span> <span className="num"><Dt v={invoice.issue_date} /></span></div>
              {!creditNote && invoice.payment_terms && <div><span className="text-muted">Terms</span> {invoice.payment_terms.name}</div>}
              {invoice.tax_mode && invoice.tax_mode !== "exclusive" && <div><span className="text-muted">Amounts are</span> {invoice.tax_mode === "inclusive" ? "Inclusive of tax" : "Out of scope of tax"}</div>}
              <DocumentFields doc={invoice} />
              {!creditNote && <div><span className="text-muted">Due date</span> <span className="num"><Dt v={invoice.due_date} /></span></div>}
              {invoice.salesperson && <div><span className="text-muted">Salesperson</span> {invoice.salesperson.name}</div>}
              {books.foreign && <div className="text-muted">Exchange rate <span className="num">1 {invoice.currency} = {invoice.fx_rate} {books.baseCurrency}</span></div>}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount</th></tr>
              </thead>
              <tbody>
                {invoice.lines.map((l) => (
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
            {/* 113: before the discount, the discount, and what tax is worked out on. */}
            {discounted ? (
              <>
                <div className="flex justify-between py-1"><dt>Subtotal</dt><dd className="num">{formatAmount(parse(invoice.subtotal) + parse(invoice.discount_total ?? "0"))}</dd></div>
                <div className="flex justify-between py-1"><dt>Discount{invoice.discount_type === "percent" && invoice.discount_value ? ` (${Number(invoice.discount_value)}%)` : ""}</dt><dd className="num">−{formatAmount(invoice.discount_total ?? "0")}</dd></div>
                <div className="flex justify-between py-1"><dt>Taxable subtotal</dt><dd className="num">{formatAmount(invoice.subtotal)}</dd></div>
              </>
            ) : <div className="flex justify-between py-1"><dt>Subtotal</dt><dd className="num">{formatAmount(invoice.subtotal)}</dd></div>}
            <div className="flex justify-between py-1"><dt>Tax</dt><dd className="num">{formatAmount(invoice.tax_total)}</dd></div>
            <div className="mt-1 flex justify-between border-t-2 border-ink pt-2 text-lg font-extrabold"><dt>Total</dt><dd className="num">{formatMoney(invoice.total, invoice.currency)}</dd></div>
            {books.baseTotal && <div className="flex justify-between py-1 text-[13px] text-muted"><dt>Total in {books.baseCurrency}</dt><dd className="num">{formatMoney(books.baseTotal, books.baseCurrency)}</dd></div>}
            {Number(invoice.deposit_amount ?? 0) > 0 && <div className="flex justify-between py-1"><dt>Deposit</dt><dd className="num">−{formatAmount(invoice.deposit_amount ?? "0")}</dd></div>}
            <div className="flex justify-between py-1 font-semibold"><dt>{creditNote ? "Remaining credit" : "Balance due"}</dt><dd className="num">{formatMoney(invoice.amount_due, invoice.currency)}</dd></div>
          </dl>
          {invoice.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{invoice.notes}</p>}
          {/* On paper: how to pay and the footer line, from the company's invoice template. */}
          {!creditNote && company.invoice_template?.payment_details && (
            <div className="mt-4 hidden text-[13px] print:block"><strong>How to pay</strong><p className="whitespace-pre-line">{company.invoice_template.payment_details}</p></div>
          )}
          {company.invoice_template?.footer && <p className="mt-6 hidden text-center text-[12px] text-muted print:block">{company.invoice_template.footer}</p>}
        </Card>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 print:hidden">
          {/* Receive payment, first on an invoice that is still owed. */}
          {!invoice.demo && !creditNote && ["posted", "part_paid"].includes(invoice.status) && (
            <Link href={`/payments/new?customer=${encodeURIComponent(invoice.contact.id)}`} className="btn btn-primary justify-center">Receive payment</Link>
          )}
          {!invoice.demo && invoice.can.email && ["posted", "part_paid", "paid"].includes(invoice.status) && (
            <SendInvoice invoiceId={invoice.id} recipients={invoiceRecipients(invoice.email_to, invoice.contact.email)} cc={invoice.email_cc ?? null} label={kind}
              saved={invoice.contact.email ?? null} customer={invoice.contact.name} />
          )}
          {!invoice.demo && invoice.can.email && !creditNote && ["posted", "part_paid", "paid"].includes(invoice.status) && (
            <ShareWhatsApp kind="invoice" id={invoice.id} phone={invoice.contact.phone ?? null} />
          )}
          {!invoice.demo && <InvoiceActions invoice={invoice} />}
          {!invoice.demo && invoice.can.renumber && (
            <ChangeNumber id={invoice.id} current={invoice.number ?? ""} field="number" noun={creditNote ? "credit note" : "invoice"} />
          )}
          {/* A posted credit note is edited like an invoice; while its credit is applied, the card says to un-apply it first. */}
          {!invoice.demo && <FixMistake kind={creditNote ? "credit_note" : "invoice"} doc={invoice} />}
          {!creditNote && !invoice.demo && ["posted", "part_paid"].includes(invoice.status) && Number(invoice.amount_due) > 0 && (
            <Reminders invoiceId={invoice.id} sent={invoice.reminders ?? []} canSend={Boolean(invoice.can.remind)} />
          )}
          {!creditNote && !invoice.demo && ["posted", "part_paid", "paid"].includes(invoice.status) && (invoice.can.retain || (invoice.retentions ?? []).length > 0) && (
            <RetentionPanel invoiceId={invoice.id} retentions={invoice.retentions ?? []} canManage={Boolean(invoice.can.retain)}
              canHold={["posted", "part_paid"].includes(invoice.status) && Number(invoice.amount_due) > 0} />
          )}
          {!creditNote && !invoice.demo && invoice.can.credit && invoice.status !== "void" && (
            <RepeatInvoice invoiceId={invoice.id} canPost={invoice.can.approve} />
          )}
          {batchable && customers.length > 0 && <BatchInvoice invoiceId={invoice.id} customers={customers} canPost={invoice.can.approve} />}
          {interest && (interest.charged.length > 0 || (interest.rate !== null && interest.can.charge && Number(interest.amount) > 0)) && (
            <InterestPanel invoiceId={invoice.id} interest={interest} />
          )}
          {writeOffs && (writeOffs.can.write_off || writeOffs.data.length > 0) && (
            <BadDebtPanel invoiceId={invoice.id} writeOffs={writeOffs.data} canManage={writeOffs.can.write_off}
              owed={["posted", "part_paid"].includes(invoice.status) ? invoice.amount_due : "0"} issueDate={invoice.issue_date} />
          )}
          <DocumentHistoryPanel history={history} timeZone={company.timezone || "Africa/Addis_Ababa"} auditHref={`/audit?subject_id=${encodeURIComponent(invoice.id)}`} />
          <AttachmentsPanel kind="invoice" documentId={invoice.id} flag={typeof attachment === "string" ? attachment : undefined} demo={invoice.demo} />
          <TagsPanel kind="invoice" id={invoice.id} demo={invoice.demo} />
          {/* 141: what settles it (or what this credit note settles), each un-applied on its own. */}
          <AppliedList applications={invoice.applications ?? []} canUnapply={invoice.can.apply && !invoice.demo} />
          {canApply && <ApplyCredit creditNoteId={invoice.id} left={invoice.amount_due} invoices={openInvoices} />}
          {canRefund && <RefundPanel key={refundDraft?.id ?? "new"} side="customer" contactId={invoice.contact.id} currency={invoice.currency} left={invoice.amount_due} creditId={invoice.id} accounts={moneyAccounts} draft={refundDraft} />}
          <Card label="E-invoice">
            <h2 className="text-[17px] font-bold">E-invoice</h2>
            <p className="mt-1.5 text-sm">
              {!submission ? "Not required, or not posted yet." :
                submission.status === "cleared" ? <>Registered · <span className="num">{submission.clearance_number}</span></> :
                submission.status === "rejected" ? <span className="text-bad">Rejected: {submission.last_error}</span> :
                "Queued for the tax authority."}
            </p>
          </Card>
        </aside>
      </div>
      {books.journal && <div className="mt-4 max-w-[1100px]"><TransactionJournal found={books.journal} /></div>}
    </>
  );
}
