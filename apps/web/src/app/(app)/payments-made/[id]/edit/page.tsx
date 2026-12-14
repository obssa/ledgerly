import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getBill, getPaymentAccount, getPaymentMade, getPayOptions } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { formatMoney } from "@/lib/format";
import { editingOf, owedWithout, withCurrentAccount } from "@/lib/paymentEdit";
import type { Bill } from "@/lib/api";
import { PayForm } from "../../new/PayForm";

export const metadata = { title: "Edit payment made" };

/**
 * 147: a posted payment to a supplier is edited in the form it was recorded in, with a reason, when the API says it can
 * be (no filed withholding return over it and so on); one the bank statement agrees with or dated in closed books
 * after the pop-up on its page is confirmed, which arrives here as `?ack=` and is sent with the save. Its
 * supplier and currency stay; each bill is listed owing what it would without this payment, those it paid in full too.
 */
export default async function EditPaymentMadePage({ params, searchParams }: PageProps<"/payments-made/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const payment = await getPaymentMade(id);
  if (!payment) notFound();
  const back = `/payments-made/${encodeURIComponent(id)}`;
  if (payment.status !== "posted" || !payment.can.correct) redirect(back);
  const settled = payment.allocations ?? [];
  const [options, current] = await Promise.all([getPayOptions(payment.contact_id), getPaymentAccount(payment.account_id)]);
  if (!options.supplier) redirect(back);
  const open = options.bills.filter((b) => b.currency === payment.currency);
  // Bills this payment paid in full are no longer in the open list: read on their own.
  const paid = (await Promise.all(settled.filter((a) => !open.some((b) => b.id === a.document_id)).map((a) => getBill(a.document_id)))).filter((b): b is NonNullable<typeof b> => b !== null);
  const bills = owedWithout<Bill>(open, paid, settled);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Payment</Link>, "Edit"]}
        title={<>Edit payment: {formatMoney(payment.amount, payment.currency)} to {options.supplier.name} <Pill tone="good">Recorded</Pill></>}
      />
      <PayForm key={`${id}-${payment.lock_version ?? ""}`} options={{ ...options, supplier: options.supplier, bills, openItems: null, accounts: withCurrentAccount(options.accounts, current) }} editing={{ ...editingOf(payment, "bill_id"), acknowledged }} />
    </>
  );
}
