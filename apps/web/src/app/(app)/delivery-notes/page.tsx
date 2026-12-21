import { Dt } from "@/components/Dt";
import { ListPager, ListPeriod } from "@/components/ListPeriod";
import { listQuery } from "@/lib/lists";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getCompanyDay, getDeliveryNotes, getReportPeriod } from "@/lib/data";

export const metadata = { title: "Delivery notes" };

/**
 * Module 2: the delivery notes (071), newest first. Each is recorded from its sales order, while the company records
 * them (153, Settings › Sales); switched off, the list still shows the ones there are, and says where to switch it on.
 */
export default async function DeliveryNotesPage({ searchParams }: PageProps<"/delivery-notes">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  const [rows, { deliveryNotes }] = await Promise.all([getDeliveryNotes(listQuery(q, period.picked)), getCompanyDay()]);
  return (
    <>
      <PageTitle
       
        title="Delivery notes"
        actions={<Link href="/delivery-notes/uninvoiced" className="btn">Delivered, not invoiced</Link>}
      />
      {!deliveryNotes && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] text-warn">
          <strong>Delivery notes that take goods out of stock are switched off.</strong> The notes recorded before stay here, and can be opened, printed
          and voided. Any posted invoice or cash sale prints a delivery note without prices (<strong>Print delivery note</strong>). To deliver sales orders
          in parts again, switch them on in <Link href="/settings/sales" className="font-semibold underline">Settings › Sales</Link>.
        </p>
      )}
      <ListPeriod picked={period.picked} />
      <Card className="!p-2" label="Delivery notes">
        {rows.length === 0 ? (
          <p className="p-3 text-sm text-muted">{deliveryNotes
            ? "No delivery notes yet. When goods leave for a customer, open their sales order and record what went: it leaves stock at its cost."
            : "No delivery notes. To print one for goods you invoiced, open the invoice or cash sale and click Print delivery note."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Date</th><th scope="col">No.</th><th scope="col">Customer</th><th scope="col">Sales order</th>
                  <th scope="col">Waybill no.</th><th scope="col">Warehouse</th><th scope="col">Received by</th><th scope="col">Status</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num"><Dt v={r.delivered_on} /></td>
                    <td className="num font-semibold"><Link href={`/delivery-notes/${encodeURIComponent(r.id)}`} className="hover:underline">{r.number}</Link></td>
                    <td>{r.customer}</td>
                    <td className="num"><Link href={`/sales-orders/${encodeURIComponent(r.sales_order_id)}`} className="hover:underline">{r.order_number ?? "—"}</Link></td>
                    <td className="num">{r.reference ?? "—"}</td>
                    <td>{r.warehouse}</td>
                    <td>{r.received_by ?? <span className="text-muted">—</span>}</td>
                    {/* 162: delivered once who received it is recorded; until then the signed note is awaited. */}
                    <td>{r.status === "void" ? <Pill>Void</Pill> : r.received_by ? <Pill tone="good">Delivered</Pill> : <Pill tone="warn">Awaiting proof</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ListPager path="/delivery-notes" picked={period.picked} next={rows.next} prev={rows.prev} />
    </>
  );
}
