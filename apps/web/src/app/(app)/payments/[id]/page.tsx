import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getMoneyAccounts, getOpenInvoices, getPaymentMethods, getPaymentReceived, getRecordHistory, getRefundDraft } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { StampLine } from "@/components/RecordStamp";
import { AppliedList } from "@/components/AppliedList";
import { menu, menus } from "@/lib/documentActions";
import { pdfHref } from "@/lib/documentPdf";
import { formatAmount, formatMoney } from "@/lib/format";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { FixOptions } from "@/components/document/FixOptions";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, railTabs } from "@/components/document/tabs";
import { RefundPanel } from "../../refunds/RefundPanel";
import { InBaseRows, paymentFixes, paymentRows } from "../paymentPage";
import { allocatePayment, bounceCheque, reversePayment } from "../actions";
import { AllocateLeft, NothingOpen } from "./AllocateLeft";

export const metadata = { title: "Payment" };

/**
 * One payment received: when and how it came in, the invoices it settles, and beside it what is not applied yet and its
 * activity. What is left is applied to another invoice or refunded; a posted payment is edited in place with a reason
 * (147), or reversed (a transfer that came back), or recorded as a bounced cheque, from More.
 */
export default async function PaymentPage({ params, searchParams }: PageProps<"/payments/[id]">) {
  const { id } = await params;
  const { draft } = await searchParams;
  const [payment, history, methods] = await Promise.all([getPaymentReceived(id), getRecordHistory("payment", id), getPaymentMethods()]);
  if (!payment) notFound();
  const posted = payment.status === "posted";
  const left = payment.unallocated !== "0.00";
  const canAllocate = posted && payment.can.allocate && left;
  const canRefund = posted && payment.can.refund && left && Boolean(payment.contact);
  // At once, not one after another (speed, 21 Dec 2026). A refund saved as a draft (E2) opens again as it was saved.
  const [{ open: invoices, elsewhere }, moneyAccounts, refundDraft] = await Promise.all([
    canAllocate && payment.contact ? getOpenInvoices(payment.contact.id, payment.currency) : { open: [], elsewhere: [] },
    canRefund ? getMoneyAccounts(payment.currency) : [],
    canRefund ? getRefundDraft(draft, "customer", { payment_id: payment.id }) : null,
  ]);
  const canReverse = posted && payment.can.reverse;
  const cheque = canReverse && payment.method === "cheque";
  const canCorrect = posted && Boolean(payment.can.correct);
  const edit = `/payments/${encodeURIComponent(payment.id)}/edit`;
  const who = payment.contact?.name ?? "";

  const base = `/payments/${encodeURIComponent(payment.id)}`;
  const groups = menus(
    // The receipt for the customer: who paid, how, what it paid, the amount in words; a reversed one prints VOID.
    menu("Print",
      { kind: "link", label: "Print receipt", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true }),
    menu("More",
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canAllocate && invoices.length > 0 && { kind: "action", label: "Apply to an invoice", name: "allocate" },
      canRefund && { kind: "action", label: "Refund what is left", name: "refund" },
      cheque && { kind: "action", label: "The cheque bounced", name: "bounce", danger: true },
      canReverse && { kind: "action", label: "Reverse", name: "reverse", danger: true }),
  );

  return (
    <PageActions actions={{ allocate: allocatePayment, bounce: bounceCheque, reverse: reversePayment }}>
      <DocumentHeader
        crumbs={<>Payment</>}
        title={<>{formatMoney(payment.amount, payment.currency)} from {who}</>}
        status={payment.bounced_on ? <Pill tone="bad">Bounced</Pill> : payment.status === "reversed" ? <Pill tone="bad">Reversed</Pill> : <Pill tone="good">Recorded</Pill>}
        primary={canAllocate && invoices.length > 0 ? <OpenAction name="allocate" className="btn btn-primary">Apply to an invoice</OpenAction> : undefined}
        edit={canCorrect ? { href: edit, label: "Edit", warnings: payment.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />

      <DocumentColumns rail={
        <DocumentRail tabs={railTabs(activityTab(payment.id, history))} label="More about this payment"
          summary={
            <DocumentSummary currency={payment.currency} summary={paymentRows(payment, "Amount received")}
              facts={<>Received <span className="num"><Dt v={payment.payment_date} /></span></>} />
          } />
      }>
        <Card className="min-w-0" label="Payment">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Customer</dt><dd>{payment.contact ? <Link href={`/customers/${encodeURIComponent(payment.contact.id)}`} className="font-bold hover:underline">{who}</Link> : "—"}</dd></div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={payment.payment_date} /></dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{methodLabel(payment.method, payment.payment_method_id, methods.data)}</dd></div>
            <div><dt className="text-muted">Reference</dt><dd className="num">{payment.reference ?? "—"}</dd></div>
            {payment.cheque_number && <div><dt className="text-muted">Cheque</dt><dd className="num">{payment.cheque_number}</dd></div>}
            {payment.bounced_on && <div><dt className="text-muted">Bounced on</dt><dd className="num"><Dt v={payment.bounced_on} /></dd></div>}
            <div><dt className="text-muted">Tax withheld</dt><dd className="num">{formatAmount(payment.withholding)}</dd></div>
            <div><dt className="text-muted">Bank fee</dt><dd className="num">{formatAmount(payment.fee)}</dd></div>
            <InBaseRows payment={payment} verb="received" />
          </dl>
          {/* 141: what it is applied to (invoices, amounts owed by journal), each un-applied on its own. */}
          {(payment.applications ?? []).length > 0 ? (
            <AppliedList bare applications={payment.applications!} canUnapply={posted && payment.can.allocate} />
          ) : <>
            <h2 className="mb-2 mt-5 text-[15px] font-bold">Invoices settled</h2>
            {(payment.allocations ?? []).length === 0 ? (
              <p className="text-sm text-muted">{payment.status === "reversed" ? "None: the payment was reversed and its invoices owe again." : "None: the payment is the customer's credit."}</p>
            ) : (
              <ul className="text-sm">
                {payment.allocations!.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2 border-t border-line py-1.5">
                    <Link href={`/invoices/${encodeURIComponent(a.document_id)}`} className="num hover:underline">{a.document?.number}</Link>
                    <span className="num font-semibold">{formatAmount(a.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>}
          {/* Nothing open in its currency, so no Apply button: what is open in another, where the credit cannot go. */}
          {canAllocate && invoices.length === 0 && elsewhere.length > 0 && <div className="mt-3"><NothingOpen currency={payment.currency} elsewhere={elsewhere} /></div>}
        </Card>
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={paymentFixes({
            noun: "payment", canCorrect, blocked: payment.correct_blocked, canReverse,
            editButton: <ConfirmLink href={edit} warnings={payment.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
            changes: "Change the date, the account it was received into, the method, the reference, the amount, or the invoices it settles.",
            reverse: "For a transfer that came back: the entry is reversed and its invoices owe again.",
          })} />
        </ActionDialog>
      )}
      {canAllocate && (
        <ActionDialog name="allocate" title="Apply to an invoice" intro={<>Not applied yet: <span className="num">{formatAmount(payment.unallocated)}</span></>}>
          <AllocateLeft id={payment.id} left={payment.unallocated} documents={invoices} currency={payment.currency} elsewhere={elsewhere} />
        </ActionDialog>
      )}
      {canRefund && payment.contact && (
        <ActionDialog name="refund" title={refundDraft ? "Refund what is left (draft)" : "Refund what is left"} startOpen={Boolean(refundDraft)}>
          <RefundPanel key={refundDraft?.id ?? "new"} side="customer" contactId={payment.contact.id} currency={payment.currency} left={payment.unallocated} paymentId={payment.id} accounts={moneyAccounts} draft={refundDraft} paymentMethods={methods} />
        </ActionDialog>
      )}
      <ActionDialog name="bounce" title="The cheque bounced">
        {cheque ? (
          <ReasonForm name="bounce" id={payment.id} verb="reverse" button="Record bounced cheque" busy="Recording…" reasonRequired={false} placeholder="Insufficient funds"
            intro="The payment is reversed on the day the bank returned the cheque and its invoices owe again. The deposit and the bounce both stay on the bank statement."
            date={{ label: "Returned by the bank on", min: payment.payment_date, max: "today" }}
            fields={
              <div>
                <label className="field-label" htmlFor="bounce-fee">The bank&apos;s charge</label>
                <input className="field num" id="bounce-fee" name="fee" inputMode="decimal" placeholder="0.00" />
              </div>
            } />
        ) : <p className="text-sm text-muted">Only a cheque received and not reversed can be recorded as bounced.</p>}
      </ActionDialog>
      <ActionDialog name="reverse" title="Reverse this payment">
        {canReverse ? (
          <ReasonForm name="reverse" id={payment.id} verb="reverse" warnings={payment.edit_warnings} button="Reverse payment" busy="Reversing…" date={{ label: "Date" }}
            intro="For a cheque that bounced or a transfer that came back. The entry is reversed and its invoices owe again." />
        ) : <p className="text-sm text-muted">This payment cannot be reversed as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
