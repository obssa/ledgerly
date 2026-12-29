import { Dt } from "@/components/Dt";
import { ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { listQuery, listSearch } from "@/lib/lists";
import { periodQuery } from "@/lib/periodParams";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getSalesReceipts, getReportPeriod } from "@/lib/data";
import { formatMoney } from "@/lib/format";

export const metadata = { title: "Cash sales" };

/** Module 2: sales paid on the spot (070), newest first; drafts (E1) marked, or alone. */
export default async function SalesReceiptsPage({ searchParams }: PageProps<"/sales-receipts">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  const draftsOnly = q.status === "draft";
  const receipts = await getSalesReceipts({ ...listQuery(q, period.picked), ...(draftsOnly ? { status: "draft" } : {}) });
  // Find by number (step 13), kept in the address with drafts only.
  const search = listSearch(q);
  const keep = { status: draftsOnly ? "draft" : undefined, search: search || undefined };
  const found: Record<string, string> = search ? { search } : {};

  return (
    <>
      <PageTitle title="Cash sales"
        actions={<Link href="/sales-receipts/new" className="btn btn-primary">+ Record a cash sale</Link>} />
      <ListPeriod picked={period.picked} keep={keep} />
      <ListSearch path="/sales-receipts" picked={period.picked} keep={keep} search={search} label="Number, slip no. or customer" name="Find a cash sale" />
      <p className="mb-3 text-[13px] print:hidden">
        {draftsOnly
          ? <>Drafts only, not posted yet. <Link href={`/sales-receipts?${new URLSearchParams({ ...periodQuery(period.picked), ...found })}`} className="font-semibold text-primary hover:underline">Show all cash sales</Link></>
          : <Link href={`/sales-receipts?${new URLSearchParams({ ...periodQuery(period.picked), ...found, status: "draft" })}`} className="font-semibold text-primary hover:underline">Show drafts only</Link>}
      </p>
      <Card className="!p-2" label="Cash sales">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Date</th><th scope="col">No.</th><th scope="col">Customer</th><th scope="col">Reference no.</th><th scope="col">Deposit to</th>
                <th scope="col" className="!text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {receipts.length === 0 && <tr><td colSpan={6} className="text-muted">{search ? `No cash sale found for "${search}"${draftsOnly ? " among the drafts" : ""} in this period.` : draftsOnly ? "No draft cash sales in this period."
                : "No cash sales yet. A sale paid on the spot is recorded here, without an invoice to collect."}</td></tr>}
              {receipts.map((r) => (
                <tr key={r.id}>
                  <td className="num"><Dt v={r.issue_date} /></td>
                  <td className="num font-semibold">
                    <Link href={`/sales-receipts/${encodeURIComponent(r.id)}`} className="hover:underline">{r.number ?? "—"}</Link>
                    {r.status === "void" && <> <Pill>Void</Pill></>}
                    {r.status === "draft" && <> <Pill>Draft</Pill></>}
                  </td>
                  <td>{r.contact.name}</td>
                  <td className="num">{r.reference ?? "—"}</td>
                  <td>{r.paid_from ? `${r.paid_from.code} ${r.paid_from.name}` : "—"}</td>
                  <td className="num text-right font-semibold">{formatMoney(r.total, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <ListPager path="/sales-receipts" picked={period.picked} next={receipts.next} prev={receipts.prev} keep={keep} />
    </>
  );
}
