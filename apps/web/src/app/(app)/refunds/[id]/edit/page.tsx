import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { EntryPage } from "@/components/entry/EntryPage";
import { PageTitle, Pill } from "@/components/ui";
import { getMoneyAccounts, getPaymentAccount, getPaymentMethods, getRefund } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { formatMoney } from "@/lib/format";
import { editingOf, withCurrentAccount } from "@/lib/paymentEdit";
import { RefundPanel } from "../../RefundPanel";

export const metadata = { title: "Edit refund" };

/**
 * 147: a posted refund is edited in the form it was recorded in, with a reason, when the API says it can be. Who it is
 * for, its currency and what it gives back (the credit, or the unused part of a payment) stay; it may be at most what
 * that has left, counting the refund's own amount.
 */
export default async function EditRefundPage({ params, searchParams }: PageProps<"/refunds/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const refund = await getRefund(id);
  if (!refund) notFound();
  const back = `/refunds/${encodeURIComponent(id)}`;
  if (refund.status !== "posted" || !refund.can.correct) redirect(back);
  const out = refund.direction === "out";
  const [offered, current, paymentMethods] = await Promise.all([getMoneyAccounts(refund.currency), getPaymentAccount(refund.account_id), getPaymentMethods()]);
  // Always with the account the refund is in now, so saving never moves it to another one unless someone chose one.
  const base = offered[0]?.base ?? refund.currency;
  const accounts = withCurrentAccount(offered, current ? { ...current, currency: current.currency ?? base, base, subtype: "" } : null);

  // An entry page like every other edit (the menus go, Close at the top); the panel keeps its width, which its few
  // fields need.
  return (
    <EntryPage>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Refund</Link>, "Edit"]}
        title={<>Edit refund: {formatMoney(refund.amount, refund.currency)} {out ? "to" : "from"} {refund.contact?.name} <Pill tone="good">Recorded</Pill></>}
      />
      <div className="flex max-w-[560px] flex-col gap-4">
        <RefundPanel key={`${id}-${refund.lock_version ?? ""}`} side={out ? "customer" : "supplier"} contactId={refund.contact_id} currency={refund.currency}
          left={refund.refundable ?? refund.amount} accounts={accounts} editing={{ ...editingOf(refund), acknowledged }} paymentMethods={paymentMethods} />
      </div>
    </EntryPage>
  );
}
