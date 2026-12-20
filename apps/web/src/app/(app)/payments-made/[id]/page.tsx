import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getMoneyAccounts, getOpenBills, getPaymentMade, getRefundDraft } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { AllocateLeft } from "../../payments/[id]/AllocateLeft";
import { RefundPanel } from "../../refunds/RefundPanel";
import { ReversePayment } from "../../payments/[id]/ReversePayment";
import { RecordHistory, RecordStamp } from "@/components/RecordStamp";
import { AppliedList } from "@/components/AppliedList";
import { FixPayment } from "../../payments/EditingPayment";

export const metadata = { title: "Payment made" };

export default async function PaymentMadePage({ params, searchParams }: PageProps<"/payments-made/[id]">) {
  const { id } = await params;
  const { cash, draft } = await searchParams;
  const payment = await getPaymentMade(id);
  if (!payment) notFound();
  const canAllocate = payment.status === "posted" && payment.can.allocate && payment.unallocated !== "0.00";
  const bills = canAllocate && payment.contact ? await getOpenBills(payment.contact.id, payment.currency) : [];
  const canRefund = payment.status === "posted" && payment.can.refund && payment.unallocated !== "0.00";
  const moneyAccounts = canRefund ? await getMoneyAccounts(payment.currency) : [];
  // A refund saved as a draft (E2) opens again in the refund form, as it was saved.
  const refundDraft = canRefund ? await getRefundDraft(draft, "supplier", { payment_id: payment.id }) : null;

  return (
    <>
      <PageTitle
        crumbs={<>Payment</>}
        title={<>{formatMoney(payment.amount, payment.currency)} to {payment.contact?.name} {payment.status === "reversed" ? <Pill tone="bad">Reversed</Pill> : <Pill tone="good">Recorded</Pill>}</>}
      />
      <RecordStamp kind="payment_made" id={id} />
      {cash === "over" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          Recorded. This cash payment is above the country&apos;s limit: payments that large must go through a bank or an authorised electronic channel.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_520px]" label="Payment">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={payment.payment_date} /></dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{payment.method.replace("_", " ")}</dd></div>
            <div><dt className="text-muted">Reference</dt><dd className="num">{payment.reference ?? "—"}</dd></div>
            {payment.cheque_number && (
              <div><dt className="text-muted">Cheque</dt><dd className="num">{payment.cheque_number}{" "}
                <Link href={`/payments-made/${encodeURIComponent(payment.id)}/cheque`} className="font-semibold text-brand hover:underline">Print</Link></dd></div>
            )}
            <div><dt className="text-muted">Tax withheld</dt><dd className="num">{formatAmount(payment.withholding)}</dd></div>
            <div><dt className="text-muted">Withholding receipt</dt><dd className="num">{payment.withholding_certificate ?? "—"}
              {payment.withholding !== "0.00" && <> <Link href={`/payments-made/${encodeURIComponent(payment.id)}/withholding-certificate`} className="text-[13px] font-semibold text-brand hover:underline">Print it</Link></>}</dd></div>
            <div><dt className="text-muted">Bank fee</dt><dd className="num">{formatAmount(payment.fee)}</dd></div>
            {Number(payment.fx_rate) !== 1 && <div><dt className="text-muted">Rate</dt><dd className="num">{payment.fx_rate}</dd></div>}
          </dl>
          {/* 141: what it is applied to (bills, amounts owed by journal), each un-applied on its own. */}
          {(payment.applications ?? []).length > 0 ? (
            <AppliedList bare applications={payment.applications!} canUnapply={payment.status === "posted" && payment.can.allocate} />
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
        </Card>
        {payment.status === "posted" && (
          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
            {canAllocate && <AllocateLeft id={payment.id} left={payment.unallocated} documents={bills} made />}
            {canRefund && payment.contact && <RefundPanel key={refundDraft?.id ?? "new"} side="supplier" contactId={payment.contact.id} currency={payment.currency} left={payment.unallocated} paymentId={payment.id} accounts={moneyAccounts} draft={refundDraft} />}
            {/* 147: edited in place with a reason, or why it cannot be as it is. */}
            <FixPayment href={`/payments-made/${encodeURIComponent(payment.id)}/edit`} noun="payment" canCorrect={Boolean(payment.can.correct)} blocked={payment.correct_blocked} warnings={payment.edit_warnings}
              changes="Change the date, the account it was paid from, the method, the reference, the amount, the tax withheld, or the bills it pays." />
            {payment.can.reverse && <ReversePayment id={payment.id} made warnings={payment.edit_warnings} />}
          </aside>
        )}
      </div>
      <RecordHistory kind="payment_made" id={id} />
    </>
  );
}
