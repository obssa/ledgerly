import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getMoneyAccounts, getRefund } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { editingOf } from "@/lib/paymentEdit";
import { RefundPanel } from "../../RefundPanel";

export const metadata = { title: "Edit refund" };

/**
 * 147: a posted refund is edited in the form it was recorded in, with a reason, when the API says it can be. Who it is
 * for, its currency and what it gives back (the credit, or the unused part of a payment) stay; it may be at most what
 * that has left, counting the refund's own amount.
 */
export default async function EditRefundPage({ params }: PageProps<"/refunds/[id]/edit">) {
  const { id } = await params;
  const refund = await getRefund(id);
  if (!refund) notFound();
  const back = `/refunds/${encodeURIComponent(id)}`;
  if (refund.status !== "posted" || !refund.can.correct) redirect(back);
  const out = refund.direction === "out";
  const accounts = await getMoneyAccounts(refund.currency);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Refund</Link>, "Edit"]}
        title={<>Edit refund: {formatMoney(refund.amount, refund.currency)} {out ? "to" : "from"} {refund.contact?.name} <Pill tone="good">Recorded</Pill></>}
      />
      <div className="max-w-[560px]">
        <RefundPanel key={`${id}-${refund.lock_version ?? ""}`} side={out ? "customer" : "supplier"} contactId={refund.contact_id} currency={refund.currency}
          left={refund.refundable ?? refund.amount} accounts={accounts} editing={editingOf(refund)} />
      </div>
    </>
  );
}
