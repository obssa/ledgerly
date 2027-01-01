import { Dt } from "@/components/Dt";
import { ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getRequisitions, getReportPeriod } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { REQUISITION_STATUS } from "./status";

export const metadata = { title: "Purchase requisitions" };

/** Module 3, purchase requisitions (084, 132): one's own, or everyone's submitted ones for those who decide or order. */
export default async function RequisitionsPage({ searchParams }: PageProps<"/purchase-requisitions">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  const list = await getRequisitions(listQuery(q, period.picked));
  if (!list) redirect("/no-access");
  // Find by number, what it is for, supplier or who asked (step 13's search box), kept in the address with the period.
  const search = listSearch(q);
  const keep = { search: search || undefined };
  return (
    <>
      <PageTitle title="Purchase requisitions" actions={<Link href="/purchase-requisitions/new" className="btn btn-primary">+ New requisition</Link>} />
      <ListPeriod picked={period.picked} keep={keep} />
      <ListSearch path="/purchase-requisitions" picked={period.picked} keep={keep} search={search} label="Number, what it is for, supplier or who asked" name="Find a requisition" />
      <Card className="max-w-[1100px]" label="Purchase requisitions">
        <p className="mb-3 text-sm text-muted">
          Ask for something to be bought; someone who approves bills decides, and an approved requisition becomes a purchase order to a supplier.
          {list.can.see_all ? " You see every submitted requisition, and your own drafts." : " You see your own requisitions."}
        </p>
        {list.data.length === 0 ? <p className="text-sm text-muted">{search ? `No requisition found for "${search}" in this period.` : "No requisitions yet."}</p> : (
          <div className="relative overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Date</th><th scope="col">No.</th><th scope="col">Requested by</th><th scope="col">What it is for</th><th scope="col">Supplier</th>
              <th scope="col">Needed by</th><th scope="col" className="!text-right">Total</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td className="num"><Dt v={r.created_at} /></td>
                  <td className="num font-semibold"><Link href={`/purchase-requisitions/${encodeURIComponent(r.id)}`} className="hover:underline">{r.number}</Link></td>
                  <td>{r.requested_by_name}</td>
                  <td>{r.reason} <span className="text-[12px] text-muted">({r.lines} line{r.lines === 1 ? "" : "s"})</span></td>
                  <td>{r.supplier_name ?? <span className="text-muted">—</span>}</td>
                  <td className="num">{r.needed_by ? <Dt v={r.needed_by} /> : "—"}</td>
                  <td className="num text-right">{formatMoney(r.total, r.currency)}</td>
                  <td><Pill tone={REQUISITION_STATUS[r.status]?.tone ?? "neutral"}>{REQUISITION_STATUS[r.status]?.label ?? r.status}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>
    </>
  );
}
