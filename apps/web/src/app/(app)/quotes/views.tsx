import { DocumentFields } from "@/components/DocumentFields";
import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import { ListFilterNote, ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { contactFilter, filterText, listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { ShareWhatsApp } from "@/components/ShareWhatsApp";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { menu, menus } from "@/lib/documentActions";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { activityTab, filesTab, railTabs } from "@/components/document/tabs";
import { quoteStep } from "./actions";
import { pdfHref } from "@/lib/documentPdf";
import { Card, PageTitle, Pill } from "@/components/ui";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";
import type { Dimension, QuoteDetail, QuoteKind, QuoteStatus } from "@/lib/api";
import { getAttachments, getCompanySettings, getInvoiceOptions, getLineDimensions, getMoneyAccounts, getPaymentMethods, getQuote, getQuotes, getRecordHistory, getReportPeriod, getTaxRateNames, getWarehouses } from "@/lib/data";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { warehouseChoices } from "@/lib/warehouses";
import { formatAmount, formatMoney } from "@/lib/format";
import { InvoiceForm } from "../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";
import { QuoteConvert, QuoteDeliver, QuoteDeposit, QuoteEmail, QuoteStepForm } from "./QuoteActions";

/*
 * Module 2: the screens of quotes and sales orders (056), shared by /quotes and /sales-orders. Both are sales
 * documents that post nothing; a quote becomes a sales order or an invoice, a sales order an invoice.
 */

export const WORDS = {
  quote: { title: "Quotes", one: "Quote", path: "/quotes", newLabel: "+ New quote", until: "Expiration date" },
  sales_order: { title: "Sales orders", one: "Sales order", path: "/sales-orders", newLabel: "+ New sales order", until: "Delivery date" },
} as const;

export function statusOf(kind: QuoteKind, status: QuoteStatus): { label: string; tone: "neutral" | "good" | "warn" | "bad" | "brand" } {
  const order = kind === "sales_order";
  return ({
    draft: { label: "Draft", tone: "neutral" },
    sent: { label: "Sent", tone: "brand" },
    accepted: { label: order ? "Confirmed" : "Accepted", tone: "good" },
    declined: { label: "Declined", tone: "bad" },
    expired: { label: "Expired", tone: "warn" },
    converted: { label: order ? "Invoiced" : "Converted", tone: "good" },
    void: { label: "Cancelled", tone: "neutral" },
  } as const)[status] ?? { label: status, tone: "neutral" };
}

/** The breadcrumb's last step under Quotes or Sales orders (PageCrumbs): New, Edit, the number; none on the list. */
const eyebrow = (_kind: QuoteKind, last?: string) => last;

export async function QuoteList({ kind, q = {} }: { kind: QuoteKind; q?: Record<string, string | string[] | undefined> }) {
  const period = await getReportPeriod(q, "all");
  // A customer's page leads here for their quotes or orders in one currency: ?customer=, ?currency=.
  const filter = contactFilter(q, "customer", { open: false });
  const rows = await getQuotes(kind, { ...listQuery(q, period.picked), ...filter.api });
  const w = WORDS[kind];
  // Find by number (step 13): ours, the customer's reference, or the customer's name; kept in the address.
  const search = listSearch(q);
  const keep = { ...filter.keep, search: search || undefined };

  return (
    <>
      <PageTitle crumbs={eyebrow(kind)} title={w.title} actions={<>
        {kind === "sales_order" && <Link href="/sales-orders/back-orders" className="btn">Back-orders</Link>}
        <Link href={`${w.path}/new`} className="btn btn-primary">{w.newLabel}</Link>
      </>} />
      <ListPeriod picked={period.picked} keep={keep} />
      {filter.active && <ListFilterNote text={filterText(filter, w.title.toLowerCase(), rows[0]?.contact.name ?? "this customer")} path={w.path} picked={period.picked} />}
      <ListSearch path={w.path} picked={period.picked} keep={keep} search={search} label="Number, PO no. or customer" name={kind === "quote" ? "Find a quote" : "Find a sales order"} />
      <Card className="!p-2" label={w.title}>
        {rows.length === 0 ? (
          <p className="p-3 text-sm text-muted">
            {search ? `No ${kind === "quote" ? "quote" : "sales order"} found for "${search}" in this period.` : filter.active ? `No ${w.title.toLowerCase()} in this period.` : kind === "quote" ? "No quotes yet. A quote posts nothing; once accepted it becomes a sales order or an invoice." : "No sales orders yet. Make one here or from an accepted quote."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Date</th><th scope="col">No.</th><th scope="col">Customer</th><th scope="col">{w.until}</th><th scope="col" className="!text-right">Amount</th><th scope="col">Status</th></tr>
              </thead>
              <tbody>
                {rows.map((q) => {
                  const s = statusOf(kind, q.status);
                  return (
                    <tr key={q.id}>
                      <td className="num"><Dt v={q.issue_date} /></td>
                      <td className="num font-semibold"><Link href={`${w.path}/${encodeURIComponent(q.id)}`} className="hover:underline">{q.number ?? <span className="text-muted">Draft</span>}</Link></td>
                      <td>{q.contact.name}</td>
                      <td className="num"><Dt v={q.due_date} /></td>
                      <td className="num text-right">{formatMoney(q.total, q.currency)}</td>
                      <td><Pill tone={s.tone}>{s.label}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ListPager path={kind === "quote" ? "/quotes" : "/sales-orders"} picked={period.picked} next={rows.next} prev={rows.prev} keep={keep} />
    </>
  );
}

export async function NewQuote({ kind, q = {} }: { kind: QuoteKind; q?: Record<string, string | string[] | undefined> }) {
  const options = await getInvoiceOptions(kind);
  const again = againKey(q);   // another after each Save and new: the form opens empty, with the next number
  return (
    <>
      <PageTitle crumbs={eyebrow(kind, "New")} title={<>New {WORDS[kind].one.toLowerCase()} <FormValue key={again} field="number" initial={suggestedNumber(options, kind)} /> <Pill>Draft</Pill></>} actions={<CustomizeFormLink />} />
      <SavedNote kind={kind} query={q} />
      <InvoiceForm key={again} options={options} kind={kind} />
    </>
  );
}

export async function EditQuote({ kind, id }: { kind: QuoteKind; id: string }) {
  const [doc, options] = await Promise.all([getQuote(kind, id), getInvoiceOptions(kind)]);
  if (!doc) notFound();
  const page = `${WORDS[kind].path}/${encodeURIComponent(id)}`;
  if (!doc.can.edit) redirect(page);
  const s = statusOf(kind, doc.status);

  return (
    <>
      <PageTitle crumbs={eyebrow(kind, "Edit")} title={<>{doc.status === "draft" ? "Edit" : "Revise"} {WORDS[kind].one.toLowerCase()} {doc.number && <span className="num">{doc.number}</span>} <Pill tone={s.tone}>{s.label}</Pill></>} actions={<CustomizeFormLink />} />
      {doc.status !== "draft" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          {kind === "quote" ? "The customer has this quote." : "This order is confirmed."} Saving keeps the earlier version, with what changed, and the number stays unless you type another.
        </p>
      )}
      <InvoiceForm options={options} kind={kind} draft={doc} />
    </>
  );
}

export async function QuoteView({ kind, id, saved, was }: { kind: QuoteKind; id: string; saved?: boolean; was?: string | string[] }) {
  const [doc, history, files, company, dims, rateNames] = await Promise.all([getQuote(kind, id), getRecordHistory(kind, id), getAttachments(kind, id), getCompanySettings(),
    getLineDimensions(), getTaxRateNames()]);
  if (!doc) notFound();
  const w = WORDS[kind];
  const s = statusOf(kind, doc.status);
  const quote = kind === "quote";
  const noun = quote ? "quote" : "order";
  // 151: the delivery note names where its goods leave from, starting on the order's warehouse.
  // 151, 161: loaded only for the dialogs this member can open, together.
  const [warehouses, moneyAccounts, paymentMethods] = await Promise.all([
    doc.can.deliver ? getWarehouses().then(warehouseChoices) : Promise.resolve([]),
    doc.can.take_deposit ? getMoneyAccounts(doc.currency) : Promise.resolve([]),
    doc.can.take_deposit ? getPaymentMethods() : undefined,
  ]);
  const base = `${w.path}/${encodeURIComponent(doc.id)}`;
  const step = (name: string, label: string, busy: string) =>
    <PageActionButton name="step" fields={{ id: doc.id, doc_kind: kind, step: name }} label={label} busy={busy} />;
  const accept = quote ? "Mark as accepted" : "Confirm the order";
  const convert = quote ? "Convert" : "Make the invoice";

  // The one thing to do next: a draft quote is sent first; then deliver what is confirmed, invoice it, accept it.
  const sendFirst = quote && doc.status === "draft" && (doc.can.email || doc.can.send);
  const first = sendFirst ? (doc.can.email ? "email" : "send")
    : doc.can.deliver ? "deliver" : doc.can.convert ? "convert" : doc.can.accept ? "accept" : doc.can.email && doc.status === "draft" ? "email" : doc.can.send ? "send" : null;
  const primary = first === "deliver" ? <OpenAction name="deliver" className="btn btn-primary">Record a delivery</OpenAction>
    : first === "convert" ? <OpenAction name="convert" className="btn btn-primary">{convert}</OpenAction>
    : first === "accept" ? step("accept", accept, quote ? "Saving…" : "Confirming…")
    : first === "email" ? <OpenAction name="email" className="btn btn-primary">Send by email</OpenAction>
    : first === "send" ? step("send", "Mark as sent", "Saving…")
    : undefined;
  const canWhatsApp = doc.can.email && quote && ["draft", "sent"].includes(doc.status);

  const groups = menus(
    menu("Send",
      doc.can.email && { kind: "action", label: "Email", name: "email" },
      canWhatsApp && { kind: "action", label: "WhatsApp", name: "whatsapp" }),
    // Print opens the PDF (the same layout as an invoice, with a place to sign); a draft prints marked DRAFT.
    menu("Print",
      { kind: "link", label: "Print", href: pdfHref(base, true), newTab: true },
      { kind: "link", label: "Download PDF", href: pdfHref(base, false), download: true }),
    menu("More",
      doc.can.send && first !== "send" && { kind: "action", label: "Mark as sent", name: "send" },
      doc.can.accept && first !== "accept" && { kind: "action", label: accept, name: "accept" },
      doc.can.deliver && first !== "deliver" && { kind: "action", label: "Record a delivery", name: "deliver" },
      doc.can.take_deposit && { kind: "action", label: "Take a deposit", name: "deposit" },
      doc.can.convert && first !== "convert" && { kind: "action", label: quote ? "Make an invoice or sales order" : convert, name: "convert" },
      doc.can.extend && { kind: "action", label: "Offer it again", name: "extend" },
      doc.can.decline && { kind: "action", label: "Mark as declined", name: "decline" },
      doc.can.close && { kind: "action", label: "Close the order", name: "close" },
      doc.can.cancel && { kind: "action", label: quote ? "Cancel the quote" : "Cancel the order", name: "cancel", danger: true }),
  );

  const linked = Boolean(doc.source || doc.made || (doc.invoices && doc.invoices.length > 0) || (doc.delivery_notes && doc.delivery_notes.length > 0)
    || (doc.deposits && doc.deposits.deposits.length > 0));
  const tabs = railTabs(
    activityTab(doc.id, history),
    linked && { key: "linked", label: "Linked", content: <Linked doc={doc} /> },
    filesTab(kind, doc.id, files),
  );

  return (
    <PageActions actions={{ step: quoteStep }}>
      <DocumentHeader
        crumbs={<>{doc.number ?? "Draft"}</>}
        title={<>{w.one} {doc.number ? <span className="num">{doc.number}</span> : "(draft)"}</>}
        status={<Pill tone={s.tone}>{s.label}</Pill>}
        primary={primary}
        edit={doc.can.edit ? { href: `${base}/edit`, label: doc.status === "draft" ? "Edit draft" : "Revise" } : null}
        menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={doc.number} />
      {saved && doc.status === "draft" && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">
          Saved as a draft. {quote ? "Choose Mark as sent in More to see why it could not be sent." : "Choose Confirm the order to see why it could not be confirmed."}
        </p>
      )}
      {(doc.warnings ?? []).map((x) => (
        <p key={x.type} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{x.message}</p>
      ))}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} label={`More about this ${noun}`}
          summary={
            <DocumentSummary currency={doc.currency}
              summary={{ open: { label: "Total", amount: doc.total }, rows: [{ label: "Subtotal", amount: doc.subtotal }, { label: "Tax", amount: doc.tax_total }], idle: null }}
              facts={<>
                {w.until} <span className="num"><Dt v={doc.due_date} /></span>
                {doc.versions > 0 && <span className="block">Revised {doc.versions} {doc.versions === 1 ? "time" : "times"}; every earlier version is kept.</span>}
              </>} />
          } />
      }>
        <QuoteBody doc={doc} dims={dims} rateNames={rateNames} terms={company.invoice_template?.[quote ? "terms_quote" : "terms_sales_order"]} />
      </DocumentColumns>

      {doc.can.email && <ActionDialog name="email" title={`Email the ${quote ? "quote" : "sales order"}`}><QuoteEmail doc={doc} /></ActionDialog>}
      {canWhatsApp && (
        <ActionDialog name="whatsapp" title="Send by WhatsApp">
          <ShareWhatsApp kind="quote" id={doc.id} phone={doc.contact.phone ?? null} draft={doc.status === "draft"} numbered={Boolean(doc.number)} />
        </ActionDialog>
      )}
      {doc.can.convert && <ActionDialog name="convert" title={quote ? "The customer agreed" : "Invoice what goes out"} wide={!quote}><QuoteConvert doc={doc} /></ActionDialog>}
      {doc.can.deliver && (
        <ActionDialog name="deliver" title="Record a delivery" wide
          intro="What goes to the customer, on a delivery note: it leaves stock on that day at its cost. The invoice then bills it without moving it again.">
          <QuoteDeliver doc={doc} warehouses={warehouses} />
        </ActionDialog>
      )}
      {doc.can.take_deposit && (
        <ActionDialog name="deposit" title="Take a deposit"><QuoteDeposit doc={doc} accounts={moneyAccounts} paymentMethods={paymentMethods} /></ActionDialog>
      )}
      {doc.can.send && (
        <ActionDialog name="send" title="Mark as sent">
          <QuoteStepForm doc={doc} step="send" button="Mark as sent" busy="Saving…"
            intro={`For a ${noun} given to the customer another way: on paper, or by your own email.${doc.number ? "" : " It gets its number now."}`} />
        </ActionDialog>
      )}
      {doc.can.accept && (
        <ActionDialog name="accept" title={accept}>
          <QuoteStepForm doc={doc} step="accept" button={accept} busy="Saving…"
            intro={quote ? "The customer said yes. Then make the sales order or the invoice from it." : "The customer's order stands: its goods are reserved, and it can be delivered and invoiced."} />
        </ActionDialog>
      )}
      {doc.can.extend && (
        <ActionDialog name="extend" title="Offer it again">
          <QuoteStepForm doc={doc} step="extend" until button="Extend" busy="Saving…" intro="The same quote, valid until a new date." />
        </ActionDialog>
      )}
      {doc.can.decline && (
        <ActionDialog name="decline" title="The customer declined">
          <QuoteStepForm doc={doc} step="decline" note="Why" button="Mark as declined" busy="Saving…" intro="Kept with its lines, marked Declined." />
        </ActionDialog>
      )}
      {doc.can.close && (
        <ActionDialog name="close" title="Nothing more to deliver?">
          <QuoteStepForm doc={doc} step="close" note="Reason" button="Close the order" busy="Closing…"
            intro="Close the order: what is left is no longer owed to the customer, nor reserved in stock." />
        </ActionDialog>
      )}
      {doc.can.cancel && (
        <ActionDialog name="cancel" title={quote ? "Cancel the quote" : "Cancel the order"}>
          <QuoteStepForm doc={doc} step="cancel" note="Reason" danger button={quote ? "Cancel the quote" : "Cancel the order"} busy="Cancelling…"
            intro={Number(doc.deposits?.received ?? 0) > 0
              ? `Kept with its number, marked Cancelled. Its deposits stay as the customer's credit: apply them to another invoice or refund them.`
              : `Kept with its number, marked Cancelled. Nothing was posted, so nothing is reversed.`} />
        </ActionDialog>
      )}
      <BarSpace />
    </PageActions>
  );
}

/** Where it came from and what it became: the quote of an order, the order or invoices made from it, its delivery notes. */
function Linked({ doc }: { doc: QuoteDetail }) {
  return (
    <div className="grid gap-3 text-sm">
      {doc.source && <p>Made from quote <Link href={`/quotes/${encodeURIComponent(doc.source.id)}`} className="num font-semibold hover:underline">{doc.source.number}</Link></p>}
      {doc.invoices && doc.invoices.length > 0 ? (
        <ul>
          {doc.invoices.map((i) => (
            <li key={i.id} className="flex justify-between gap-2 border-t border-line py-1.5 first:border-t-0">
              <span>Invoice <Link href={`/invoices/${encodeURIComponent(i.id)}`} className="num font-semibold hover:underline">{i.number ?? "draft"}</Link>
                {i.status === "void" && <span className="ml-1 text-muted">(void)</span>}</span>
              <span className="num">{formatAmount(i.total)}</span>
            </li>
          ))}
        </ul>
      ) : doc.made && (
        <p>
          {doc.made.type === "invoice" ? "Invoiced as " : "Became sales order "}
          <Link href={doc.made.type === "invoice" ? `/invoices/${encodeURIComponent(doc.made.id)}` : `/sales-orders/${encodeURIComponent(doc.made.id)}`} className="num font-semibold hover:underline">
            {doc.made.number ?? "a draft"}
          </Link>
        </p>
      )}
      {doc.deposits && doc.deposits.deposits.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold text-muted">Deposits</h3>
          <ul>
            {doc.deposits.deposits.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 border-t border-line py-1.5 first:border-t-0">
                <span><Link href={`/payments/${encodeURIComponent(p.id)}`} className="num font-semibold hover:underline"><Dt v={p.payment_date} /></Link>
                  <span className="ml-1 text-muted">{p.status === "reversed" ? "(reversed)" : Number(p.used) > 0 ? `(${formatAmount(p.used)} used)` : "(not used yet)"}</span></span>
                <span className="num">{formatAmount(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {doc.delivery_notes && doc.delivery_notes.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold text-muted">Delivery notes</h3>
          <ul>
            {doc.delivery_notes.map((n) => (
              <li key={n.id} className="flex justify-between gap-2 border-t border-line py-1.5 first:border-t-0">
                <span><Link href={`/delivery-notes/${encodeURIComponent(n.id)}`} className="num font-semibold hover:underline">{n.number}</Link>
                  {n.status === "void" && <span className="ml-1 text-muted">(void)</span>}</span>
                <span className="num text-muted"><Dt v={n.delivered_on} />{n.status === "posted" && (n.received_by ? " · received" : " · awaiting proof")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * The quote or order as it prints: Bill to and Ship to, its dates and the customer's PO number, the lines, the totals
 * with the discount before tax, the notes and the terms for its kind (the company's template).
 */
function QuoteBody({ doc, dims, terms, rateNames }: { doc: QuoteDetail; dims: Dimension[]; terms?: string | null; rateNames?: { id: string; name: string }[] | null }) {
  const w = WORDS[doc.type];
  const shipTo = doc.shipping_address || doc.ship_via || doc.tracking_number;
  // 067: a sales order shows, line by line, what its invoices delivered and what is left (its back-order).
  const delivery = doc.type === "sales_order" && doc.status !== "draft" ? doc.delivery : null;
  const notes = (doc.delivery_notes ?? []).length > 0;   // 071: what left on delivery notes, line by line
  const left = delivery ? Object.values(delivery).some((d) => Number(d.remaining) > 0) : false;
  return (
    <Card className="min-w-0" label={w.one}>
      <div className="flex flex-wrap justify-between gap-4 text-sm">
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <div>
            <div className="text-[13px] text-muted">Bill to</div>
            <Link href={`/customers/${encodeURIComponent(doc.contact.id)}`} className="font-bold hover:underline">{doc.contact.name}</Link>
            {doc.contact.tax_id && <div className="num text-[13px] text-muted">TIN {doc.contact.tax_id}</div>}
            {doc.billing_address && <div className="whitespace-pre-line">{doc.billing_address}</div>}
          </div>
          {shipTo && (
            <div>
              <div className="text-[13px] text-muted">Ship to</div>
              <div className="whitespace-pre-line">{doc.shipping_address || doc.billing_address}</div>
            </div>
          )}
        </div>
        <div className="text-right">
          {doc.reference && <div><span className="text-muted">Customer&apos;s PO no.</span> <span className="num">{doc.reference}</span></div>}
          <div><span className="text-muted">{w.one} date</span> <span className="num"><Dt v={doc.issue_date} /></span></div>
          <div><span className="text-muted">{w.until}</span> <span className="num"><Dt v={doc.due_date} /></span></div>
          {doc.salesperson && <div><span className="text-muted">Salesperson</span> {doc.salesperson.name}</div>}
          {/* 112: who it is emailed to, its addresses and how it ships, as typed on the form. */}
          <DocumentFields doc={doc} addresses={false} />
          {doc.warehouse && <div><span className="text-muted">Goods leave from</span> {doc.warehouse.name}{doc.warehouse.is_active ? "" : " (archived)"}</div>}
          {Number(doc.fx_rate) !== 1 && <div className="text-muted">Exchange rate <span className="num">{doc.fx_rate}</span></div>}
        </div>
      </div>
      <div className="mt-5 overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th>
              {delivery && <>{notes && <th scope="col" className="!text-right">On notes</th>}<th scope="col" className="!text-right">{notes ? "Invoiced" : "Delivered"}</th><th scope="col" className="!text-right">Left</th></>}
              <th scope="col" className="!text-right">Unit price ({doc.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({doc.currency})</th></tr>
          </thead>
          <tbody>
            {doc.lines.map((l) => (
              <tr key={l.line_no}>
                <td>{l.description}<LineTracking dimensions={dims} line={l} doc={doc} /></td>
                <td className="num text-right">{l.quantity}</td>
                {delivery && <>
                  {notes && <td className="num text-right">{delivery[l.id ?? ""]?.shipped ?? "—"}</td>}
                  <td className="num text-right">{delivery[l.id ?? ""]?.delivered ?? "—"}</td>
                  <td className={`num text-right ${Number(delivery[l.id ?? ""]?.remaining ?? 0) > 0 ? "font-semibold text-warn" : ""}`}>{delivery[l.id ?? ""]?.remaining ?? "—"}</td>
                </>}
                <td className="num text-right">{formatAmount(l.unit_price)}</td>
                <td className="num text-right">{formatAmount(l.line_tax)}</td>
                <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* The same rows as the form (components/DocumentTotals): the discount (113), tax by code, then 161's deposits. */}
      <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(doc, rateNames)} rows={Number(doc.deposits?.received ?? 0) > 0 && <>
        <div className="flex justify-between py-1"><dt>Deposit received</dt><dd className="num">−{formatAmount(doc.deposits?.received ?? "0")}</dd></div>
        <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Still to pay</dt><dd className="num">{formatMoney(doc.deposits?.still_to_pay ?? "0", doc.currency)}</dd></div>
      </>} />
      {doc.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{doc.notes}</p>}
      {terms && <div className="mt-4 text-[13px]"><strong>Terms and conditions</strong><p className="whitespace-pre-line text-muted">{terms}</p></div>}
      {delivery && left && doc.status === "converted" && (
        <p className="mt-4 text-[13px] text-muted">Closed before everything was delivered: what is left is no longer owed to the customer.</p>
      )}
    </Card>
  );
}
