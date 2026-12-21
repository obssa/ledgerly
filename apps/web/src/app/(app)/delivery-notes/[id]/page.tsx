import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getCompanyDay, getDeliveryNote, getRecordHistory } from "@/lib/data";
import { StampLine } from "@/components/RecordStamp";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { ActionDialog } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail } from "@/components/document/DocumentRail";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, filesTab, railTabs } from "@/components/document/tabs";
import { EmailDocument } from "@/components/document/EmailDocument";
import { pdfHref } from "@/lib/documentPdf";
import { emailDeliveryNote, receiveDeliveryNote, voidDeliveryNote } from "../../quotes/actions";
import { OpenAction } from "@/components/document/ActionDialog";
import { ReceiveForm } from "./ReceiveForm";

export const metadata = { title: "Delivery note" };

/**
 * One delivery note (071): what left, where to and how (its address, packages, weight, driver and vehicle, kept on the
 * note, 156), its cost of goods sold; printed or emailed to the customer, and voided (from More) while its goods are
 * not invoiced. 162: who received the goods and when (Delivered once recorded, Awaiting proof until then), and the
 * signed copy under Files.
 */
export default async function DeliveryNotePage({ params }: PageProps<"/delivery-notes/[id]">) {
  const { id } = await params;
  const [n, history, files, day] = await Promise.all([getDeliveryNote(id), getRecordHistory("delivery_note", id), getAttachments("delivery_note", id), getCompanyDay()]);
  if (!n) notFound();
  const base = `/delivery-notes/${encodeURIComponent(n.id)}`;
  const load = [
    n.packages ? ["Packages", String(n.packages)] : null,
    n.weight_kg ? ["Gross weight", `${Number(n.weight_kg)} kg`] : null,
    n.driver ? ["Driver", n.driver] : null,
    n.vehicle ? ["Vehicle", n.vehicle] : null,
  ].filter((r): r is [string, string] => r !== null);

  const groups = menus(
    menu("Send", n.can.email && { kind: "action", label: "Email to the customer", name: "email" }),
    // 153: on paper, to go with the goods and come back signed: no prices or cost; a void note prints marked VOID.
    menu("Print",
      { kind: "link", label: "Print", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true }),
    menu("More",
      Boolean(n.can.receive && n.received_by) && { kind: "action", label: "Correct the receipt", name: "receive" },
      n.can.void && { kind: "action", label: "Void", name: "void", danger: true }),
  );

  return (
    <PageActions actions={{ void: voidDeliveryNote, receive: receiveDeliveryNote }}>
      <DocumentHeader
        crumbs={<>Delivery note</>}
        title={<>Delivery note <span className="num">{n.number}</span></>}
        status={n.status === "void" ? <Pill>Void</Pill> : n.received_by ? <Pill tone="good">Delivered</Pill> : <Pill tone="warn">Awaiting proof</Pill>}
        primary={n.can.receive && !n.received_by ? <OpenAction name="receive" className="btn btn-primary">Record the receipt</OpenAction> : undefined}
        menus={groups}
      />
      <StampLine history={history} />

      <DocumentColumns rail={<DocumentRail tabs={railTabs(activityTab(n.id, history), filesTab("delivery_note", n.id, files))} label="More about this delivery note" />}>
        <Card className="min-w-0" label="Delivery note">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <div className="text-[13px] text-muted">Customer</div>
              <Link href={`/customers/${encodeURIComponent(n.contact_id)}`} className="font-bold hover:underline">{n.customer}</Link>
              <div className="mt-1 text-[13px]">Sales order{" "}
                <Link href={`/sales-orders/${encodeURIComponent(n.sales_order_id)}`} className="num font-semibold hover:underline">{n.order_number ?? "—"}</Link></div>
              <div className="text-[13px]">Waybill or their order <span className="num font-semibold">{n.reference ?? "—"}</span></div>
              {n.delivery_address && <div className="mt-2 text-[13px]"><span className="text-muted">Deliver to</span><div className="whitespace-pre-line">{n.delivery_address}</div></div>}
            </div>
            <div className="text-right">
              <div><span className="text-muted">Delivered</span> <span className="num"><Dt v={n.delivered_on} /></span></div>
              <div><span className="text-muted">From</span> {n.warehouse}</div>
              {load.map(([label, value]) => <div key={label}><span className="text-muted">{label}</span> <span className="num">{value}</span></div>)}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Order line</th><th scope="col">Product</th><th scope="col" className="!text-right">Quantity</th></tr>
              </thead>
              <tbody>
                {n.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.line_no}. {l.description}</td>
                    <td>{l.item_name}</td>
                    <td className="num text-right">{l.quantity} {l.unit ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm"><span className="text-muted">Out of stock at their cost, as cost of goods sold:</span> <span className="num font-semibold">{formatAmount(n.cost)}</span></p>
          {n.note && <p className="mt-2 whitespace-pre-line text-sm text-muted">{n.note}</p>}
          {n.received_by && (
            <p className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px]">
              <strong>Received by {n.received_by}</strong> on <span className="num"><Dt v={n.received_at} time /></span>
              {n.received_note ? <>: {n.received_note}</> : null}
              {n.received_recorded_by && <span className="text-muted"> (recorded by {n.received_recorded_by})</span>}
            </p>
          )}
          {n.status === "void" && <p className="mt-2 text-[13px] text-muted">Voided{n.void_reason ? `: ${n.void_reason}` : ""}. Its goods came back into stock.</p>}
        </Card>
        {n.journal_entry_id && <Link href={`/journal/${encodeURIComponent(n.journal_entry_id)}`} className="btn self-start print:hidden">See its journal entry</Link>}
      </DocumentColumns>

      {n.can.email && (
        <ActionDialog name="email" title="Email to the customer">
          <EmailDocument send={emailDeliveryNote} id={n.id} what="delivery note" name={n.customer} saved={n.email?.saved}
            to={n.email?.to ?? ""} hint="Sent with the note attached as a PDF file, without prices; replies come to the company." />
        </ActionDialog>
      )}
      <ActionDialog name="void" title="Void this delivery note">
        {n.can.void ? (
          <ReasonForm name="void" id={n.id} verb="void" warnings={n.edit_warnings} reasonRequired={false} button="Void the note" busy="Voiding…"
            intro="Voiding brings its goods back into stock at the cost they left with and reverses its entry. Not possible once its goods are invoiced." />
        ) : <p className="text-sm text-muted">This delivery note cannot be voided as it is.</p>}
      </ActionDialog>
      {n.can.receive && (
        <ActionDialog name="receive" title={n.received_by ? "Correct the receipt" : "Record the receipt"}
          intro="Who signed for the goods and when, from the signed delivery note that came back.">
          <ReceiveForm note={n} timeZone={day.timezone} />
        </ActionDialog>
      )}
      <BarSpace />
    </PageActions>
  );
}
