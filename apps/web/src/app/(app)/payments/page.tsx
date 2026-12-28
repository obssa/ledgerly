import { Dt } from "@/components/Dt";
import { ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { appliedTo, methodLabel } from "@/lib/docStatus";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { TransactionDrafts } from "@/components/TransactionDrafts";
import { getPaymentMethods, getPaymentsReceived, getReportPeriod, getTransactionDrafts } from "@/lib/data";
import { draftTabs } from "@/lib/transactionDrafts";
import { formatMoney } from "@/lib/format";

export const metadata = { title: "Payments received" };

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  const [payments, drafts, methods] = await Promise.all([getPaymentsReceived(listQuery(q, period.picked)), getTransactionDrafts("receive_payment"), getPaymentMethods()]);
  // E2: payments saved as drafts, in a tab of their own.
  const { tabs, tab } = draftTabs(q, "Payments", drafts.length);
  // Find by number (step 13): the payment's reference or cheque number, a number of what it paid, or the name; kept in the address.
  const search = listSearch(q);
  const keep = { search: search || undefined };
  const top = <>
    <PageTitle title="Payments received" actions={<Link href="/payments/new" className="btn btn-primary">+ Receive a payment</Link>} />
    <PageTabs label="Payments received" path="/payments" query={{ ...q, saved: undefined }} tabs={tabs} open={tab} />
  </>;
  if (tab === "drafts") {
    return <>{top}<TransactionDrafts drafts={drafts} saved={q.saved === "draft"} empty="No payment drafts. Save draft on Receive a payment keeps one here to finish later." /></>;
  }

  return (
    <>
      {top}
      <ListPeriod picked={period.picked} keep={keep} />
      <ListSearch path="/payments" picked={period.picked} search={search} label="Reference, invoice no. or customer" name="Find a payment received" />
      <Card className="!p-2" label="Payments received">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Payment method</th><th scope="col">Reference no.</th><th scope="col">Applied to</th><th scope="col" className="!text-right">Amount</th></tr>
            </thead>
            <tbody>
              {payments.length === 0 && <tr><td colSpan={6} className="text-muted">{search ? `No payment found for "${search}" in this period.` : "No payments yet."}</td></tr>}
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="num"><Link href={`/payments/${encodeURIComponent(p.id)}`} className="hover:underline"><Dt v={p.payment_date} /></Link></td>
                  <td>{p.contact?.name}{p.status === "reversed" && <> <Pill tone="bad">Reversed</Pill></>}</td>
                  <td>{methodLabel(p.method, p.payment_method_id, methods.data)}</td>
                  <td className="num">{p.reference ?? "—"}</td>
                  <td>{appliedTo(p.allocations_count, "invoice")}</td>
                  <td className="num text-right font-semibold">{formatMoney(p.amount, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <ListPager path="/payments" picked={period.picked} next={payments.next} prev={payments.prev} keep={keep} />
    </>
  );
}
