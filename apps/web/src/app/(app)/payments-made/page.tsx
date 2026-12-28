import { Dt } from "@/components/Dt";
import { ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { appliedTo, methodLabel } from "@/lib/docStatus";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { TransactionDrafts } from "@/components/TransactionDrafts";
import { getPaymentMethods, getPaymentsMade, getScheduledPayments, getReportPeriod, getTransactionDrafts } from "@/lib/data";
import { draftTabs } from "@/lib/transactionDrafts";
import { formatAmount, formatMoney } from "@/lib/format";

export const metadata = { title: "Payments made" };

/** Module 3: what the company paid its suppliers, newest first. */
export default async function PaymentsMadePage({ searchParams }: PageProps<"/payments-made">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  const [payments, scheduled, drafts, methods] = await Promise.all([getPaymentsMade(listQuery(q, period.picked)), getScheduledPayments("scheduled").catch(() => null),
    getTransactionDrafts("pay_bills"), getPaymentMethods()]);
  const due = scheduled?.totals.filter((t) => t.due_count > 0) ?? [];
  // E2: payments of bills saved as drafts, in a tab of their own.
  const { tabs, tab } = draftTabs(q, "Payments", drafts.length);
  // Find by number (step 13): the payment's reference or cheque number, a number of what it paid, or the name; kept in the address.
  const search = listSearch(q);
  const keep = { search: search || undefined };
  const top = <>
    <PageTitle title="Payments made" actions={<><Link href="/refunds" className="btn">Refunds</Link><Link href="/payments-made/bank-file" className="btn">Bank file</Link><Link href="/payments-made/new" className="btn btn-primary">+ Pay bills</Link></>} />
    <PageTabs label="Payments made" path="/payments-made" query={{ ...q, saved: undefined }} tabs={tabs} open={tab} />
  </>;
  if (tab === "drafts") {
    return <>{top}<TransactionDrafts drafts={drafts} saved={q.saved === "draft"} empty="No payment drafts. Save draft on Pay bills keeps one here to finish later." /></>;
  }

  return (
    <>
      {top}
      {due.length > 0 && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-warn-tint px-3 py-2 text-[13.5px] font-semibold text-warn">
          <span>Scheduled payments due: {due.map((t) => `${t.due_count} (${formatMoney(t.due, t.currency)})`).join(" · ")}. Confirm them once the money has gone out.</span>
          <Link href="/payments-made/scheduled" className="btn">Open scheduled payments</Link>
        </p>
      )}
      <ListPeriod picked={period.picked} keep={keep} />
      <ListSearch path="/payments-made" picked={period.picked} search={search} label="Reference, bill no. or supplier" name="Find a payment made" />
      <Card className="!p-2" label="Payments made">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Date</th><th scope="col">Supplier</th><th scope="col">Payment method</th><th scope="col">Reference no.</th><th scope="col">Applied to</th>
                <th scope="col" className="!text-right">Withholding tax</th><th scope="col" className="!text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 && <tr><td colSpan={7} className="text-muted">{search ? `No payment found for "${search}" in this period.` : "No payments yet."}</td></tr>}
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="num"><Link href={`/payments-made/${encodeURIComponent(p.id)}`} className="hover:underline"><Dt v={p.payment_date} /></Link></td>
                  <td>{p.contact?.name}{p.status === "reversed" && <> <Pill tone="bad">Reversed</Pill></>}</td>
                  <td>{methodLabel(p.method, p.payment_method_id, methods.data)}</td>
                  <td className="num">{p.reference ?? "—"}</td>
                  <td>{appliedTo(p.allocations_count, "bill")}</td>
                  <td className="num text-right">{p.withholding === "0.00" ? "—" : formatAmount(p.withholding)}</td>
                  <td className="num text-right font-semibold">{formatMoney(p.amount, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <ListPager path="/payments-made" picked={period.picked} next={payments.next} prev={payments.prev} keep={keep} />
    </>
  );
}
