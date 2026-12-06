import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getRequisition } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { REQUISITION_STATUS } from "../status";
import { DecideRequisition, OrderRequisition, PrintRequisition, SubmitRequisition, WithdrawRequisition } from "../RequisitionForms";

export const metadata = { title: "Purchase requisition" };

const MODES: Record<string, string> = { exclusive: "Exclusive of tax", inclusive: "Inclusive of tax", out_of_scope: "Out of scope of tax" };

/**
 * One purchase requisition (084, 132), laid out as a purchase document that prints: its number, who asked and for
 * what, the supplier if known, each line with its account and tax, the totals; then the decision and the order it became.
 */
export default async function RequisitionPage({ params }: PageProps<"/purchase-requisitions/[id]">) {
  const { id } = await params;
  const r = await getRequisition(id);
  if (!r) notFound();
  const status = REQUISITION_STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
  const dims = r.lines.some((l) => l.project_name || l.class_name || l.location_name);
  const untaxed = r.tax_mode === "out_of_scope";
  return (
    <>
      <PageTitle crumbs={r.number}
        title={<>Purchase requisition <span className="num">{r.number}</span> <Pill tone={status.tone}>{status.label}</Pill></>}
        actions={<>
          {r.can.edit && <Link href={`/purchase-requisitions/${encodeURIComponent(r.id)}/edit`} className="btn">Edit draft</Link>}
          <PrintRequisition />
        </>} />
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Purchase requisition">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div className="min-w-0">
              <div className="text-[13px] text-muted">What it is for</div>
              <div className="font-bold">{r.reason}</div>
              <div className="mt-2 text-[13px] text-muted">Supplier</div>
              <div>{r.supplier_name ?? <span className="text-muted">Not chosen yet</span>}</div>
            </div>
            <div className="text-right">
              <div><span className="text-muted">Asked by</span> {r.requested_by_name}</div>
              <div><span className="text-muted">Asked on</span> <span className="num"><Dt v={r.created_at} /></span></div>
              <div><span className="text-muted">Needed by</span> <span className="num">{r.needed_by ? <Dt v={r.needed_by} /> : "—"}</span></div>
              <div className="text-muted">{MODES[r.tax_mode] ?? r.tax_mode}{Number(r.fx_rate) !== 1 && <> · rate <span className="num">{r.fx_rate}</span></>}</div>
              {(r.class_name || r.location_name) && <div className="text-muted">{[r.class_name, r.location_name].filter(Boolean).join(" · ")}</div>}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col">Bought as</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">About, each</th>
                  {!untaxed && <th scope="col">Tax</th>}<th scope="col" className="!text-right">Amount</th>{dims && <th scope="col">Tracking</th>}</tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}{l.item_name && l.item_name !== l.description && <span className="block text-[12px] text-muted">{l.item_name}</span>}</td>
                    <td className="text-[13px]">{l.account_code ? `${l.account_code} ${l.account_name ?? ""}` : <span className="text-muted">Chosen when ordered</span>}</td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price, r.currency)}</td>
                    {!untaxed && <td className="text-[13px]">{l.tax_rate_name ?? "No tax"}</td>}
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal, r.currency)}</td>
                    {dims && <td className="text-[13px] text-muted">{[l.class_name, l.project_name, l.location_name].filter(Boolean).join(" · ") || "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 max-w-[320px] text-sm">
            <div className="flex justify-between py-1"><dt>Subtotal</dt><dd className="num">{formatAmount(r.subtotal, r.currency)}</dd></div>
            {!untaxed && <div className="flex justify-between py-1"><dt>Tax</dt><dd className="num">{formatAmount(r.tax_total, r.currency)}</dd></div>}
            <div className="mt-1 flex justify-between border-t-2 border-ink pt-2 font-extrabold"><dt>Estimated total</dt><dd className="num">{formatMoney(r.total, r.currency)}</dd></div>
          </dl>
          {r.notes && <p className="mt-4 whitespace-pre-line text-sm"><span className="text-muted">Notes: </span>{r.notes}</p>}
          {r.decided_by_name && (
            <p className="mt-4 text-sm">{r.status === "rejected" ? "Rejected" : "Approved"} by {r.decided_by_name}{r.decided_at && <> on <span className="num"><Dt v={r.decided_at} /></span></>}{r.decision_note ? `: ${r.decision_note}` : "."}</p>
          )}
          {r.purchase_order_id && (
            <p className="mt-2 text-sm">Ordered on <Link href={`/purchase-orders/${encodeURIComponent(r.purchase_order_id)}`} className="font-semibold underline">{r.purchase_order_number ?? "the draft purchase order"}</Link>.</p>
          )}
        </Card>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 print:hidden">
          {r.can.submit && (
            <Card label="Submit">
              <h2 className="mb-2 text-[17px] font-bold">A draft</h2>
              <p className="mb-3 text-sm text-muted">Only you see it. Submit it when it is ready: then it stays as asked, for someone who approves bills.</p>
              <SubmitRequisition id={r.id} />
            </Card>
          )}
          {r.can.decide && <Card label="Decide"><h2 className="mb-2 text-[17px] font-bold">Decide</h2><DecideRequisition id={r.id} /></Card>}
          {r.can.order && <Card label="Order"><h2 className="mb-2 text-[17px] font-bold">Order it</h2><OrderRequisition r={r} /></Card>}
          {r.can.withdraw && <WithdrawRequisition id={r.id} draft={r.status === "draft"} />}
          {r.status === "requested" && !r.can.decide && <p className="text-sm text-muted">Waiting for someone who approves bills.</p>}
        </aside>
      </div>
    </>
  );
}
