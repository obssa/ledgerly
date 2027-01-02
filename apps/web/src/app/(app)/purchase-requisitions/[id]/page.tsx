import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getRequisition } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { REQUISITION_STATUS } from "../status";
import { OrderRequisition, RejectRequisition, WithdrawRequisition } from "../RequisitionForms";
import { decideRequisition, submitRequisition, withdrawRequisition } from "../actions";
import { menu, menus } from "@/lib/documentActions";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { Cur } from "@/components/CompanyCurrency";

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
  const primary = r.can.submit ? <PageActionButton name="submit" fields={{ id: r.id }} label="Submit for approval" busy="Submitting…" />
    : r.can.decide ? <PageActionButton name="decide" fields={{ id: r.id, decision: "approve" }} label="Approve" busy="Approving…" />
    : r.can.order ? <OpenAction name="order" className="btn btn-primary">Make the purchase order</OpenAction>
    : undefined;
  const groups = menus(
    menu("Print", { kind: "print", label: "Print", title: `Purchase requisition ${r.number}` }),
    menu("More",
      r.can.decide && { kind: "action", label: "Reject", name: "reject", danger: true },
      r.can.withdraw && { kind: "action", label: r.status === "draft" ? "Withdraw the draft" : "Withdraw the request", name: "withdraw", danger: true }),
  );
  return (
    <PageActions actions={{ submit: submitRequisition, decide: decideRequisition, withdraw: withdrawRequisition }}>
      <DocumentHeader
        crumbs={<>{r.number}</>}
        title={<>Purchase requisition <span className="num">{r.number}</span></>}
        status={<Pill tone={status.tone}>{status.label}</Pill>}
        primary={primary}
        edit={r.can.edit ? { href: `/purchase-requisitions/${encodeURIComponent(r.id)}/edit`, label: "Edit draft" } : null}
        menus={groups}
      />
      {r.status === "draft" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">
          A draft: only you see it. Submit it when it is ready: then it stays as asked, for someone who approves bills.
        </p>
      )}
      {r.status === "requested" && !r.can.decide && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">Waiting for someone who approves bills.</p>
      )}
      <DocumentColumns rail={
        <DocumentRail tabs={[]} label="More about this requisition"
          summary={
            <DocumentSummary currency={r.currency}
              summary={{ open: { label: "Estimated total", amount: r.total }, rows: untaxed ? [] : [{ label: "Subtotal", amount: r.subtotal }, { label: "Tax", amount: r.tax_total }], idle: null }}
              facts={<>Needed by <span className="num">{r.needed_by ? <Dt v={r.needed_by} /> : "—"}</span></>} />
          } />
      }>
        <Card className="min-w-0" label="Purchase requisition">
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
                <tr><th scope="col">Description</th><th scope="col">Bought as</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">About, each<Cur code={r.currency} /></th>
                  {!untaxed && <th scope="col">Tax</th>}<th scope="col" className="!text-right">Amount<Cur code={r.currency} /></th>{dims && <th scope="col">Tracking</th>}</tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}{l.item_name && l.item_name !== l.description && <span className="block text-[12px] text-muted">{l.item_name}</span>}</td>
                    <td className="text-[13px]">{l.account_code ? `${l.account_code} ${l.account_name ?? ""}` : <span className="text-muted">Chosen when ordered</span>}</td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    {!untaxed && <td className="text-[13px]">{l.tax_rate_name ?? "No tax"}</td>}
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                    {dims && <td className="text-[13px] text-muted">{[l.class_name, l.project_name, l.location_name].filter(Boolean).join(" · ") || "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 max-w-[320px] text-sm">
            <div className="flex justify-between py-1"><dt>Subtotal</dt><dd className="num">{formatAmount(r.subtotal)}</dd></div>
            {!untaxed && <div className="flex justify-between py-1"><dt>Tax</dt><dd className="num">{formatAmount(r.tax_total)}</dd></div>}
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
      </DocumentColumns>

      {r.can.order && (
        <ActionDialog name="order" title="Order it" intro="A draft purchase order to check and send; nothing posts.">
          <OrderRequisition r={r} />
        </ActionDialog>
      )}
      {r.can.decide && (
        <ActionDialog name="reject" title="Reject this requisition" intro="The person who asked sees the reason.">
          <RejectRequisition id={r.id} />
        </ActionDialog>
      )}
      {r.can.withdraw && (
        <ActionDialog name="withdraw" title={r.status === "draft" ? "Withdraw the draft" : "Withdraw the request"}>
          <WithdrawRequisition id={r.id} draft={r.status === "draft"} />
        </ActionDialog>
      )}
      <BarSpace />
    </PageActions>
  );
}
