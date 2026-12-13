import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getInvoice, getPaymentAccount, getPaymentReceived, getReceiveOptions } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { formatMoney } from "@/lib/format";
import { editingOf, owedWithout, withCurrentAccount } from "@/lib/paymentEdit";
import type { Invoice } from "@/lib/api";
import { PaymentForm } from "../../new/PaymentForm";

export const metadata = { title: "Edit payment" };

/**
 * 147: a posted payment from a customer is edited in the form it was recorded in, with a reason, when the API says it
 * can be (not on a bank deposit, not in a filed return and so on); one the bank statement agrees with or dated in closed
 * books after the pop-up on its page is confirmed, which arrives here as `?ack=` and is sent with the save. Its customer and
 * currency stay; each invoice is listed owing what it would without this payment, those it paid in full too.
 */
export default async function EditPaymentPage({ params, searchParams }: PageProps<"/payments/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const payment = await getPaymentReceived(id);
  if (!payment) notFound();
  const back = `/payments/${encodeURIComponent(id)}`;
  if (payment.status !== "posted" || !payment.can.correct) redirect(back);
  const settled = payment.allocations ?? [];
  const [options, current] = await Promise.all([getReceiveOptions(payment.contact_id), getPaymentAccount(payment.account_id)]);
  if (!options.customer) redirect(back);
  const open = options.invoices.filter((i) => i.currency === payment.currency);
  // Invoices this payment paid in full are no longer in the open list: read on their own.
  const paid = (await Promise.all(settled.filter((a) => !open.some((i) => i.id === a.document_id)).map((a) => getInvoice(a.document_id)))).filter((i): i is NonNullable<typeof i> => i !== null);
  const invoices = owedWithout<Invoice>(open, paid, settled);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Payment</Link>, "Edit"]}
        title={<>Edit payment: {formatMoney(payment.amount, payment.currency)} from {options.customer.name} <Pill tone="good">Recorded</Pill></>}
      />
      <PaymentForm key={`${id}-${payment.lock_version ?? ""}`} options={{ ...options, customer: options.customer, invoices, openItems: null, accounts: withCurrentAccount(options.accounts, current) }} editing={{ ...editingOf(payment), acknowledged }} />
    </>
  );
}
