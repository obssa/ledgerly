import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getMoneyAccounts, getOpenBills, getPaymentMade, getPaymentMethods, getRecordHistory, getRefundDraft } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { StampLine } from "@/components/RecordStamp";
import { AppliedList } from "@/components/AppliedList";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount, formatMoney } from "@/lib/format";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { FixOptions } from "@/components/document/FixOptions";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, railTabs } from "@/components/document/tabs";
import { AllocateLeft, NothingOpen } from "../../payments/[id]/AllocateLeft";
import { InBaseRows, paymentFixes, paymentRows } from "../../payments/paymentPage";
import { RefundPanel } from "../../refunds/RefundPanel";
import { allocatePaymentMade, reversePaymentMade } from "../actions";

export const metadata = { title: "Payment made" };

/**
 * One payment made: when and how it went out, the bills it pays, and beside it what is not applied yet and its
 * activity. The cheque and the withholding receipt print from Print; what is left is applied to another bill or
 * refunded by the supplier; a posted payment is edited in place with a reason (147) or reversed, from More.
 */
export default async function PaymentMadePage({ params, searchParams }: PageProps<"/payments-made/[id]">) {
  const { id } = await params;
  const { cash, draft } = await searchParams;
  const [payment, history, methods] = await Promise.all([getPaymentMade(id), getRecordHistory("payment_made", id), getPaymentMethods()]);
  if (!payment) notFound();
  const posted = payment.status === "posted";
  const left = payment.unallocated !== "0.00";
  const canAllocate = posted && payment.can.allocate && left;
  const canRefund = posted && payment.can.refund && left && Boolean(payment.contact);
  // At once, not one after another (speed, 21 Dec 2026). A refund saved as a draft (E2) opens again as it was saved.
  const [{ open: bills, elsewhere }, moneyAccounts, refundDraft] = await Promise.all([
    canAllocate && payment.contact ? getOpenBills(payment.contact.id, payment.currency) : { open: [], elsewhere: [] },
    canRefund ? getMoneyAccounts(payment.currency) : [],
    canRefund ? getRefundDraft(draft, "supplier", { payment_id: payment.id }) : null,
  ]);
  const canReverse = posted && payment.can.reverse;
  const canCorrect = posted && Boolean(payment.can.correct);
  const base = `/payments-made/${encodeURIComponent(payment.id)}`;
  const who = payment.contact?.name ?? "";

  const groups = menus(
    menu("Print",
      { kind: "print", label: "Print", title: `Payment to ${who}` },
      Boolean(payment.cheque_number) && { kind: "link", label: "Cheque", href: `${base}/cheque` },
      payment.withholding !== "0.00" && { kind: "link", label: "Withholding receipt", href: `${base}/withholding-certificate` }),
    menu("More",
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canAllocate && bills.length > 0 && { kind: "action", label: "Apply to a bill", name: "allocate" },
      canRefund && { kind: "action", label: "Record a refund from the supplier", name: "refund" },
      canReverse && { kind: "action", label: "Reverse", name: "reverse", danger: true }),
  );

  return (
    <PageActions actions={{ allocate: allocatePaymentMade, reverse: reversePaymentMade }}>
      <DocumentHeader
        crumbs={<>Payment</>}
        title={<>{formatMoney(payment.amount, payment.currency)} to {who}</>}
        status={payment.status === "reversed" ? <Pill tone="bad">Reversed</Pill> : <Pill tone="good">Recorded</Pill>}
        primary={canAllocate && bills.length > 0 ? <OpenAction name="allocate" className="btn btn-primary">Apply to a bill</OpenAction> : undefined}
        edit={canCorrect ? { href: `${base}/edit`, label: "Edit", warnings: payment.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />
      {cash === "over" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          Recorded. This cash payment is above the country&apos;s limit: payments that large must go through a bank or an authorised electronic channel.
        </p>
      )}

      <DocumentColumns rail={
        <DocumentRail tabs={railTabs(activityTab(payment.id, history))} label="More about this payment"
          summary={
            <DocumentSummary currency={payment.currency} summary={paymentRows(payment, "Amount paid")}
              facts={<>Paid <span className="num"><Dt v={payment.payment_date} /></span></>} />
          } />
      }>
        <Card className="min-w-0" label="Payment">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Supplier</dt><dd>{payment.contact ? <Link href={`/suppliers/${encodeURIComponent(payment.contact.id)}`} className="font-bold hover:underline">{who}</Link> : "—"}</dd></div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={payment.payment_date} /></dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{methodLabel(payment.method, payment.payment_method_id, methods.data)}</dd></div>
            <div><dt className="text-muted">Reference</dt><dd className="num">{payment.reference ?? "—"}</dd></div>
            {payment.cheque_number && (
              <div><dt className="text-muted">Cheque</dt><dd className="num">{payment.cheque_number}{" "}
                <Link href={`${base}/cheque`} className="font-semibold text-brand hover:underline print:hidden">Print</Link></dd></div>
            )}
            <div><dt className="text-muted">Tax withheld</dt><dd className="num">{formatAmount(payment.withholding)}</dd></div>
            <div><dt className="text-muted">Withholding receipt</dt><dd className="num">{payment.withholding_certificate ?? "—"}
              {payment.withholding !== "0.00" && <> <Link href={`${base}/withholding-certificate`} className="text-[13px] font-semibold text-brand hover:underline print:hidden">Print it</Link></>}</dd></div>
            <div><dt className="text-muted">Bank fee</dt><dd className="num">{formatAmount(payment.fee)}</dd></div>
            <InBaseRows payment={payment} verb="paid" />
          </dl>
          {/* 141: what it is applied to (bills, amounts owed by journal), each un-applied on its own. */}
          {(payment.applications ?? []).length > 0 ? (
            <AppliedList bare applications={payment.applications!} canUnapply={posted && payment.can.allocate} />
          ) : <>
            <h2 className="mb-2 mt-5 text-[15px] font-bold">Bills settled</h2>
            {(payment.allocations ?? []).length === 0 ? (
              <p className="text-sm text-muted">{payment.status === "reversed" ? "None: the payment was reversed and its bills are open again." : "None: the payment is an advance to the supplier."}</p>
            ) : (
              <ul className="text-sm">
                {payment.allocations!.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2 border-t border-line py-1.5">
                    <span>
                      <Link href={`/bills/${encodeURIComponent(a.document_id)}`} className="num hover:underline">{a.document?.number}</Link>
                      {a.document?.reference && <span className="ml-2 text-muted">Supplier inv. no. <span className="num">{a.document.reference}</span></span>}
                    </span>
                    <span className="num font-semibold">{formatAmount(a.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>}
          {/* Nothing open in its currency, so no Apply button: what is open in another, where the advance cannot go. */}
          {canAllocate && bills.length === 0 && elsewhere.length > 0 && <div className="mt-3"><NothingOpen made currency={payment.currency} elsewhere={elsewhere} /></div>}
        </Card>
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={paymentFixes({
            noun: "payment", canCorrect, blocked: payment.correct_blocked, canReverse,
            editButton: <ConfirmLink href={`${base}/edit`} warnings={payment.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
            changes: "Change the date, the account it was paid from, the method, the reference, the amount, the tax withheld, or the bills it pays.",
            reverse: "For a cheque that bounced or a transfer that came back: the entry is reversed and its bills are open again.",
          })} />
        </ActionDialog>
      )}
      {canAllocate && (
        <ActionDialog name="allocate" title="Apply to a bill" intro={<>Not applied yet: <span className="num">{formatAmount(payment.unallocated)}</span></>}>
          <AllocateLeft id={payment.id} left={payment.unallocated} documents={bills} made currency={payment.currency} elsewhere={elsewhere} />
        </ActionDialog>
      )}
      {canRefund && payment.contact && (
        <ActionDialog name="refund" title={refundDraft ? "Refund from the supplier (draft)" : "Refund from the supplier"} startOpen={Boolean(refundDraft)}>
          <RefundPanel key={refundDraft?.id ?? "new"} side="supplier" contactId={payment.contact.id} currency={payment.currency} left={payment.unallocated} paymentId={payment.id} accounts={moneyAccounts} draft={refundDraft} paymentMethods={methods} />
        </ActionDialog>
      )}
      <ActionDialog name="reverse" title="Reverse this payment">
        {canReverse ? (
          <ReasonForm name="reverse" id={payment.id} verb="reverse" warnings={payment.edit_warnings} button="Reverse payment" busy="Reversing…" date={{ label: "Date" }}
            intro="For a cheque that bounced or a transfer that came back. The entry is reversed and its bills are open again." />
        ) : <p className="text-sm text-muted">This payment cannot be reversed as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
