import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getGoodsReceipt, getRecordHistory } from "@/lib/data";
import { StampLine } from "@/components/RecordStamp";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { ActionDialog } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail } from "@/components/document/DocumentRail";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, railTabs } from "@/components/document/tabs";
import { voidGoodsReceipt } from "../../purchase-orders/actions";
import { Cur, BaseMoney } from "@/components/CompanyCurrency";

export const metadata = { title: "Goods received note" };

/** One goods received note (069): what arrived, at the order's cost, and its void (from More) while its goods are not billed. */
export default async function GoodsReceiptPage({ params }: PageProps<"/goods-received/[id]">) {
  const { id } = await params;
  const [r, history] = await Promise.all([getGoodsReceipt(id), getRecordHistory("goods_receipt", id)]);
  if (!r) notFound();
  const total = r.lines.reduce((s, l) => s + Number(l.amount), 0);

  const groups = menus(
    menu("More",
      { kind: "print", label: "Print", title: `Goods received ${r.number}` },
      r.can.void && { kind: "action", label: "Void", name: "void", danger: true }),
  );

  return (
    <PageActions actions={{ void: voidGoodsReceipt }}>
      <DocumentHeader
        crumbs={<>Goods received note</>}
        title={<>Goods received <span className="num">{r.number}</span></>}
        status={r.status === "void" ? <Pill>Void</Pill> : <Pill tone="good">Received</Pill>}
        menus={groups}
      />
      <StampLine history={history} />

      <DocumentColumns rail={<DocumentRail tabs={railTabs(activityTab(r.id, history))} label="More about this goods received note" />}>
        <Card className="min-w-0" label="Goods received note">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <div className="text-[13px] text-muted">Supplier</div>
              <Link href={`/suppliers/${encodeURIComponent(r.contact_id)}`} className="font-bold hover:underline">{r.supplier}</Link>
              <div className="mt-1 text-[13px]">Purchase order{" "}
                <Link href={`/purchase-orders/${encodeURIComponent(r.purchase_order_id)}`} className="num font-semibold hover:underline">{r.order_number ?? "—"}</Link></div>
              <div className="text-[13px]">Their delivery note <span className="num font-semibold">{r.reference ?? "—"}</span></div>
            </div>
            <div className="text-right">
              <div><span className="text-muted">Arrived</span> <span className="num"><Dt v={r.received_on} /></span></div>
              <div><span className="text-muted">Into</span> {r.warehouse}</div>
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Order line</th><th scope="col">Product</th><th scope="col" className="!text-right">Quantity</th><th scope="col" className="!text-right">Value at the order&apos;s cost<Cur /></th></tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.line_no}. {l.description}</td>
                    <td>{l.item_name}</td>
                    <td className="num text-right">{l.quantity} {l.unit ?? ""}</td>
                    <td className="num text-right">{formatAmount(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm"><span className="text-muted">Into stock, as goods received not yet billed:</span> <span className="num font-semibold"><BaseMoney v={total.toFixed(2)} /></span></p>
          {r.note && <p className="mt-2 whitespace-pre-line text-sm text-muted">{r.note}</p>}
          {r.status === "void" && <p className="mt-2 text-[13px] text-muted">Voided{r.void_reason ? `: ${r.void_reason}` : ""}. Its goods went out of stock again.</p>}
        </Card>
        {r.journal_entry_id && <Link href={`/journal/${encodeURIComponent(r.journal_entry_id)}`} className="btn self-start print:hidden">See its journal entry</Link>}
      </DocumentColumns>

      <ActionDialog name="void" title="Void this goods received note">
        {r.can.void ? (
          <ReasonForm name="void" id={r.id} verb="void" warnings={r.edit_warnings} reasonRequired={false} button="Void the note" busy="Voiding…"
            intro="Voiding takes its goods out of stock again and reverses its entry. Not possible once its goods are billed." />
        ) : <p className="text-sm text-muted">This goods received note cannot be voided as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
