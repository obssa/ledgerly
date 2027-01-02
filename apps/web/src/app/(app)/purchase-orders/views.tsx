import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import { ListFilterNote, ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { contactFilter, filterText, listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import type { PurchaseOrderStatus } from "@/lib/api";
import { getAttachments, getBillOptions, getCompanyToday, getLineDimensions, getPurchaseOrder, getPurchaseOrders, getRecordHistory, getReportPeriod, getTaxRateNames, getWarehouses } from "@/lib/data";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { warehouseChoices } from "@/lib/warehouses";
import { formatAmount, formatMoney } from "@/lib/format";
import { InvoiceForm } from "../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { BillPurchaseOrder, PurchaseOrderStepForm, ReceiveGoods } from "./PurchaseOrderActions";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { menu, menus } from "@/lib/documentActions";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { activityTab, filesTab, railTabs } from "@/components/document/tabs";
import { EmailDocument } from "@/components/document/EmailDocument";
import { pdfHref } from "@/lib/documentPdf";
import { emailPurchaseOrder, purchaseOrderStep } from "./actions";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

/* Module 3: the screens of purchase orders (068). An order posts nothing; the bills made from it do. */

export function statusOf(status: PurchaseOrderStatus): { label: string; tone: "neutral" | "good" | "warn" | "bad" | "brand" } {
  return ({
    draft: { label: "Draft", tone: "neutral" },
    accepted: { label: "Issued", tone: "brand" },
    converted: { label: "Billed", tone: "good" },
    void: { label: "Cancelled", tone: "neutral" },
  } as const)[status] ?? { label: status, tone: "neutral" };
}

/** The breadcrumb's last step under Purchase orders (PageCrumbs): New, Edit, the order's number; none on the list. */
const eyebrow = (last?: string) => last;

export async function PurchaseOrderList({ q = {} }: { q?: Record<string, string | string[] | undefined> } = {}) {
  const period = await getReportPeriod(q, "all");
  // A supplier's page leads here for their purchase orders in one currency: ?supplier=, ?currency=.
  const filter = contactFilter(q, "supplier", { open: false });
  const rows = await getPurchaseOrders({ ...listQuery(q, period.picked), ...filter.api });
  // Find by number (step 13): ours or the supplier's name; kept in the address.
  const search = listSearch(q);
  const keep = { ...filter.keep, search: search || undefined };
  return (
    <>
      <PageTitle crumbs={eyebrow()} title="Purchase orders" actions={<>
        <Link href="/purchase-orders/open" className="btn">Still to come</Link>
        <Link href="/purchase-orders/new" className="btn btn-primary">+ New purchase order</Link>
      </>} />
      <ListPeriod picked={period.picked} keep={keep} />
      {filter.active && <ListFilterNote text={filterText(filter, "purchase orders", rows[0]?.contact.name ?? "this supplier")} path="/purchase-orders" picked={period.picked} />}
      <ListSearch path="/purchase-orders" picked={period.picked} keep={keep} search={search} label="Number or supplier" name="Find a purchase order" />
      <Card className="!p-2" label="Purchase orders">
        {rows.length === 0 ? (
          <p className="p-3 text-sm text-muted">{search ? `No purchase order found for "${search}" in this period.` : filter.active ? "No purchase orders in this period." : <>No purchase orders yet. An order posts nothing; issue it to the supplier, then bill it as their invoices come in.</>}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Date</th><th scope="col">No.</th><th scope="col">Supplier</th><th scope="col">Expected date</th><th scope="col" className="!text-right">Amount</th><th scope="col">Status</th></tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const s = statusOf(o.status);
                  return (
                    <tr key={o.id}>
                      <td className="num"><Dt v={o.issue_date} /></td>
                      <td className="num font-semibold"><Link href={`/purchase-orders/${encodeURIComponent(o.id)}`} className="hover:underline">{o.number ?? <span className="text-muted">Draft</span>}</Link></td>
                      <td>{o.contact.name}</td>
                      <td className="num"><Dt v={o.due_date} /></td>
                      <td className="num text-right">{formatMoney(o.total, o.currency)}</td>
                      <td><Pill tone={s.tone}>{s.label}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ListPager path="/purchase-orders" picked={period.picked} next={rows.next} prev={rows.prev} keep={keep} />
    </>
  );
}

export async function NewPurchaseOrder({ q = {} }: { q?: Record<string, string | string[] | undefined> } = {}) {
  const options = await getBillOptions("cost");   // what is ordered is a cost
  return (
    <>
      <PageTitle crumbs={eyebrow("New")} title={<>New purchase order <Pill>Draft</Pill></>} actions={<CustomizeFormLink />} />
      <SavedNote kind="purchase_order" query={q} />
      <InvoiceForm key={againKey(q)} options={options} kind="purchase_order" />
    </>
  );
}

export async function EditPurchaseOrder({ id }: { id: string }) {
  const [doc, options] = await Promise.all([getPurchaseOrder(id), getBillOptions("cost")]);
  if (!doc) notFound();
  if (!doc.can.edit) redirect(`/purchase-orders/${encodeURIComponent(id)}`);
  const s = statusOf(doc.status);
  return (
    <>
      <PageTitle crumbs={eyebrow("Edit")} title={<>{doc.status === "draft" ? "Edit" : "Revise"} purchase order {doc.number && <span className="num">{doc.number}</span>} <Pill tone={s.tone}>{s.label}</Pill></>} actions={<CustomizeFormLink />} />
      {doc.status !== "draft" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          The supplier has this order. Saving keeps the earlier version, with what changed, and the number stays unless you type another.
        </p>
      )}
      <InvoiceForm options={options} kind="purchase_order" draft={doc} />
    </>
  );
}

export async function PurchaseOrderView({ id, saved, was }: { id: string; saved?: boolean; was?: string | string[] }) {
  const [doc, today, history, files, dims, rateNames] = await Promise.all([
    getPurchaseOrder(id), getCompanyToday(), getRecordHistory("purchase_order", id), getAttachments("purchase_order", id), getLineDimensions(), getTaxRateNames(),
  ]);
  if (!doc) notFound();
  // 151: the goods received note names where its goods arrived, starting on the order's warehouse.
  const warehouses = doc.can.receive ? warehouseChoices(await getWarehouses()) : [];
  const s = statusOf(doc.status);
  const shown = doc.status !== "draft";
  const receipts = doc.receipts ?? [];
  const byReceipt = receipts.length > 0;
  const left = Object.values(doc.delivery).some((d) => Number(d.remaining) > 0);
  const base = `/purchase-orders/${encodeURIComponent(doc.id)}`;

  // The one thing to do next: issue it, record what came, bill it.
  const first = doc.can.issue ? "issue" : doc.can.receive ? "receive" : doc.can.bill ? "bill" : null;
  const primary = first === "issue" ? <PageActionButton name="step" fields={{ id: doc.id, step: "issue" }} label="Issue to the supplier" busy="Issuing…" />
    : first === "receive" ? <OpenAction name="receive" className="btn btn-primary">Receive goods</OpenAction>
    : first === "bill" ? <OpenAction name="bill" className="btn btn-primary">Make the bill</OpenAction>
    : undefined;
  const groups = menus(
    // Emailed with the PDF attached; a draft is issued as it goes, so the supplier never gets one without its number.
    menu("Send", doc.can.email && { kind: "action", label: "Email to the supplier", name: "email" }),
    // Print opens the PDF (to the supplier, delivered to the company, a place to authorise it); a draft prints marked DRAFT.
    menu("Print",
      { kind: "link", label: "Print", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true }),
    menu("More",
      doc.can.receive && first !== "receive" && { kind: "action", label: "Receive goods", name: "receive" },
      doc.can.bill && first !== "bill" && { kind: "action", label: "Make the bill", name: "bill" },
      doc.can.close && { kind: "action", label: "Close the order", name: "close" },
      doc.can.cancel && { kind: "action", label: "Cancel the order", name: "cancel", danger: true }),
  );
  const linked = doc.bills.length > 0 || byReceipt;
  const tabs = railTabs(
    activityTab(doc.id, history),
    linked && {
      key: "linked", label: "Linked", count: doc.bills.length + receipts.length,
      content: (
        <div className="grid gap-3 text-sm">
          {doc.bills.length > 0 && (
            <div>
              <h3 className="text-[13px] font-semibold text-muted">Bills made from it</h3>
              <ul>
                {doc.bills.map((b) => (
                  <li key={b.id} className="flex justify-between gap-2 border-t border-line py-1.5 first:border-t-0">
                    <span>Bill <Link href={`/bills/${encodeURIComponent(b.id)}`} className="num font-semibold hover:underline">{b.number ?? "draft"}</Link>
                      {b.reference && <span className="num ml-1 text-muted">{b.reference}</span>}
                      {b.status === "void" && <span className="ml-1 text-muted">(void)</span>}</span>
                    <span className="num">{formatAmount(b.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {byReceipt && (
            <div>
              <h3 className="text-[13px] font-semibold text-muted">Goods received</h3>
              <ul>
                {receipts.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2 border-t border-line py-1.5 first:border-t-0">
                    <span><Link href={`/goods-received/${encodeURIComponent(r.id)}`} className="num font-semibold hover:underline">{r.number}</Link>
                      <span className="num ml-1 text-muted"><Dt v={r.received_on} /></span>
                      {r.status === "void" && <span className="ml-1 text-muted">(void)</span>}</span>
                    <span className="num">{formatAmount(r.value ?? "0")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ),
    },
    filesTab("purchase_order", doc.id, files),
  );

  return (
    <PageActions actions={{ step: purchaseOrderStep }}>
      <DocumentHeader
        crumbs={<>{doc.number ?? "Draft"}</>}
        title={<>Purchase order {doc.number ? <span className="num">{doc.number}</span> : "(draft)"}</>}
        status={<Pill tone={s.tone}>{s.label}</Pill>}
        primary={primary}
        edit={doc.can.edit ? { href: `${base}/edit`, label: doc.status === "draft" ? "Edit draft" : "Revise" } : null}
        menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={doc.number} />
      {saved && doc.status === "draft" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">Saved as a draft. Choose Issue to the supplier to see why it could not be issued.</p>
      )}
      <DocumentColumns rail={
        <DocumentRail tabs={tabs} label="More about this order"
          summary={
            <DocumentSummary currency={doc.currency}
              summary={{ open: { label: "Total", amount: doc.total }, rows: [{ label: "Subtotal", amount: doc.subtotal }, { label: "Tax", amount: doc.tax_total }], idle: null }}
              facts={<>
                Expected <span className="num"><Dt v={doc.due_date} /></span>
                {doc.versions > 0 && <span className="block">Revised {doc.versions} {doc.versions === 1 ? "time" : "times"}; every earlier version is kept.</span>}
              </>} />
          } />
      }>
        <Card className="min-w-0" label="Purchase order">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <div className="text-[13px] text-muted">Supplier</div>
              <Link href={`/suppliers/${encodeURIComponent(doc.contact.id)}`} className="font-bold hover:underline">{doc.contact.name}</Link>
              {doc.contact.tax_id && <div className="num text-[13px] text-muted">TIN {doc.contact.tax_id}</div>}
            </div>
            <div className="text-right">
              <div><span className="text-muted">Purchase order date</span> <span className="num"><Dt v={doc.issue_date} /></span></div>
              {doc.reference && <div><span className="text-muted">Supplier&apos;s reference</span> <span className="num">{doc.reference}</span></div>}
              <div><span className="text-muted">Expected date</span> <span className="num"><Dt v={doc.due_date} /></span></div>
              {doc.warehouse && <div><span className="text-muted">Goods arrive in</span> {doc.warehouse.name}{doc.warehouse.is_active ? "" : " (archived)"}</div>}
              {Number(doc.fx_rate) !== 1 && <div className="text-muted">Exchange rate <span className="num">{doc.fx_rate}</span></div>}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th>
                  {shown && <>{byReceipt && <th scope="col" className="!text-right">Received</th>}<th scope="col" className="!text-right">Billed</th><th scope="col" className="!text-right">To come</th></>}
                  <th scope="col" className="!text-right">Unit price ({doc.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({doc.currency})</th></tr>
              </thead>
              <tbody>
                {doc.lines.map((l) => {
                  const d = doc.delivery[l.id ?? ""];
                  return (
                    <tr key={l.line_no}>
                      <td>{l.description}<LineTracking dimensions={dims} line={l} doc={doc} /></td>
                      <td className="num text-right">{l.quantity}</td>
                      {shown && <>
                        {byReceipt && <td className="num text-right">{d?.received ?? "—"}</td>}
                        <td className="num text-right">{d?.delivered ?? "—"}</td>
                        <td className={`num text-right ${Number(d?.remaining ?? 0) > 0 ? "font-semibold text-warn" : ""}`}>{d?.remaining ?? "—"}</td>
                      </>}
                      <td className="num text-right">{formatAmount(l.unit_price)}</td>
                      <td className="num text-right">{formatAmount(l.line_tax)}</td>
                      <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* The same rows as the form (components/DocumentTotals), tax by code. */}
          <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(doc, rateNames)} />
          {doc.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{doc.notes}</p>}
          {doc.status === "converted" && left && <p className="mt-4 text-[13px] text-muted">Closed before everything came: what is left is no longer on order.</p>}
        </Card>
      </DocumentColumns>

      {doc.can.receive && (
        <ActionDialog name="receive" title="Receive goods" wide
          intro="Record what came: it goes into stock at the order's price, as goods received not yet billed. The supplier's bill then clears it.">
          <ReceiveGoods doc={doc} today={today} warehouses={warehouses} />
        </ActionDialog>
      )}
      {doc.can.bill && (
        <ActionDialog name="bill" title="The supplier's invoice came in"
          intro="Make the bill for what it covers: a draft dated today with the order's prices, to check against their invoice and approve as usual. What is not billed stays on order.">
          <BillPurchaseOrder doc={doc} />
        </ActionDialog>
      )}
      {doc.can.close && (
        <ActionDialog name="close" title="Nothing more coming?">
          <PurchaseOrderStepForm id={doc.id} step="close" button="Close the order" busy="Closing…"
            intro="Close the order: what is left is no longer on order from the supplier." />
        </ActionDialog>
      )}
      {doc.can.cancel && (
        <ActionDialog name="cancel" title="Cancel the order">
          <PurchaseOrderStepForm id={doc.id} step="cancel" danger button="Cancel the order" busy="Cancelling…"
            intro="Kept with its number, marked Cancelled. Nothing was posted, so nothing is reversed." />
        </ActionDialog>
      )}
      {doc.can.email && (
        <ActionDialog name="email" title="Email to the supplier">
          <EmailDocument send={emailPurchaseOrder} id={doc.id} what="purchase order" name={doc.contact.name} saved={doc.contact.email}
            to={doc.email_to ?? doc.contact.email ?? ""}
            hint={`Sent with the order attached as a PDF file; replies come to the company.${doc.status === "draft" ? " Sending issues it: it takes its number." : ""}`} />
        </ActionDialog>
      )}
      <BarSpace />
    </PageActions>
  );
}
