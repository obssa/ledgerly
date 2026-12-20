"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { EmailNotSaved } from "@/components/EmailNotSaved";

import { useActionState, useState } from "react";
import type { QuoteDetail } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { invoiceRecipients } from "@/lib/invoice";
import { convertQuote, deliverGoods, emailQuote, quoteStep } from "./actions";
import { ShareWhatsApp } from "@/components/ShareWhatsApp";
import { GoodsWarehouse } from "@/components/GoodsWarehouse";
import { stockNeeds } from "@/lib/onHand";
import { pickWarehouse, type WarehouseChoice } from "@/lib/warehouses";
import { OnHandHint, useStockOnHand } from "@/components/StockOnHand";

/** What can be done with this quote or sales order now, for this role. The API checks again on every call. */
export function QuoteActions({ doc, warehouses = [] }: { doc: QuoteDetail; warehouses?: WarehouseChoice[] }) {
  const [state, action, pending] = useActionState(quoteStep, undefined);
  const [mailed, mail, mailing] = useActionState(emailQuote, undefined);
  const [converted, convert, converting] = useActionState(convertQuote, undefined);
  const [delivered, deliver, delivering] = useActionState(deliverGoods, undefined);
  const quote = doc.type === "quote";
  // Who the email goes to: the document's own Customer email, else the customer's; another address is for this email only.
  const [mailTo, setMailTo] = useState(invoiceRecipients(doc.email_to, doc.contact.email).join(", "));
  // 067: a confirmed order is invoiced for what goes out now; each line starts at what is left of it. 071: a line whose
  // goods leave on delivery notes starts at what left and is not yet invoiced.
  const toInvoice = (id: string) => doc.delivery?.[id]?.billable ?? doc.delivery?.[id]?.remaining ?? "0";
  const open = !quote && doc.status === "accepted" && doc.delivery
    ? doc.lines.filter((l) => l.id && Number(toInvoice(l.id)) > 0) : [];
  const leaving = doc.lines.filter((l) => l.id && doc.leaving?.[l.id]);
  // What is on hand where the goods leave from, and what is typed to leave: said before the note is refused.
  // Until one is chosen here it follows the order: the form appears on this same page when the order is confirmed.
  const [chosen, setFrom] = useState("");
  const from = warehouses.some((w) => w.id === chosen) ? chosen : pickWarehouse(warehouses, doc.warehouse?.id) ?? "";
  const [going, setGoing] = useState<Record<string, string>>({});
  const onHand = useStockOnHand(doc.can.deliver ? from : "", leaving.map((l) => l.item_id ?? "").filter(Boolean));
  const needs = stockNeeds(leaving.map((l) => ({ itemId: l.item_id ?? "", quantity: (going[l.id ?? ""] ?? doc.leaving?.[l.id ?? ""] ?? "0").replace(/[,\s]/g, ""), factor: l.unit_factor ?? undefined })));
  const hidden = (step?: string) => (
    <>
      <input type="hidden" name="id" value={doc.id} />
      <input type="hidden" name="doc_kind" value={doc.type} />
      {step && <input type="hidden" name="step" value={step} />}
    </>
  );
  const flash = (s: typeof state) => (
    <>
      {s?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{s.error}</p>}
      {s?.notice && <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{s.notice}</p>}
    </>
  );

  return (
    <div className="flex flex-col gap-3">
      {flash(state)}
      {flash(converted)}
      {flash(delivered)}

      {doc.can.deliver && (
        <ActionForm action={deliver} state={delivered} pending={delivering} className="rounded-xl border border-line p-3">
          {hidden()}
          <h2 className="text-[15px] font-bold">Goods leaving?</h2>
          <p className="mt-1 text-[13px] text-muted">
            Record what goes to the customer on a delivery note: it leaves stock today at its cost. The invoice then bills it without moving it again.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label className="field-label" htmlFor="delivered-on">Delivered on</label>
              <DateInput className="field num" id="delivered-on" name="delivered_on" defaultValue={todayIn()} max={todayIn()} required />
            </div>
            <div>
              <label className="field-label" htmlFor="delivered-ref">Waybill or their order</label>
              <input className="field" id="delivered-ref" name="reference" maxLength={100} />
            </div>
          </div>
          <GoodsWarehouse id="delivered-from" label="Goods leave from" warehouses={warehouses} orders={doc.warehouse} onChoose={setFrom} />
          <fieldset className="mt-2">
            <legend className="sr-only">Quantities leaving</legend>
            {leaving.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 border-t border-line py-1.5 text-[13px]">
                <label htmlFor={`leave-${l.id}`} className="min-w-0 flex-1">{l.description} <span className="text-muted">({doc.leaving?.[l.id ?? ""]} to deliver)</span>
                  {l.item_id && onHand[l.item_id] && <OnHandHint on={onHand[l.item_id]} warehouse={warehouses.find((w) => w.id === from)?.name ?? ""} need={needs[l.item_id]} refuses />}</label>
                <input className="field num !w-[96px] text-right" id={`leave-${l.id}`} name={`receive_${l.id}`} defaultValue={doc.leaving?.[l.id ?? ""]}
                  onChange={(e) => setGoing((g) => ({ ...g, [l.id ?? ""]: e.target.value }))}
                  inputMode="decimal" data-places="0" pattern="[\d,]+(\.\d{1,2})?" aria-describedby="leave-help" />
              </div>
            ))}
            <p id="leave-help" className="mt-1 text-[12px] text-muted">Type 0 for a line that does not go now. Only stock products go on a delivery note.</p>
          </fieldset>
          <label className="field-label mt-2" htmlFor="delivered-note">Note</label>
          <input className="field" id="delivered-note" name="note" maxLength={500} />
          <button type="submit" className="btn btn-primary mt-2" disabled={delivering}>{delivering ? "Recording…" : "Record the delivery note"}</button>
        </ActionForm>
      )}

      {doc.can.convert && (
        <ActionForm action={convert} state={converted} pending={converting} className="rounded-xl border border-line p-3">
          {hidden()}
          <h2 className="text-[15px] font-bold">{quote ? "The customer agreed?" : "Delivered?"}</h2>
          <p className="mt-1 text-[13px] text-muted">
            {quote
              ? "Make a sales order to deliver against, or bill it straight away. The new document is a draft with the same lines and prices."
              : open.length > 0 && doc.invoices && doc.invoices.length > 0
                ? "Invoice what goes out now: a draft dated today for the quantities below. What stays is the back-order."
                : "Invoice what goes out now: a draft with the same prices, dated today, to approve as usual. Lower a quantity to deliver part of it; the rest stays on order."}
          </p>
          {open.length > 0 && (
            <fieldset className="mt-2">
              <legend className="sr-only">Quantities to deliver now</legend>
              {open.map((l) => {
                const d = doc.delivery?.[l.id ?? ""];
                const shipped = Number(d?.shipped ?? 0) > 0;
                return (
                  <div key={l.id} className="flex items-center justify-between gap-2 border-t border-line py-1.5 text-[13px]">
                    <label htmlFor={`deliver-${l.id}`} className="min-w-0 flex-1">{l.description} <span className="text-muted">({toInvoice(l.id ?? "")} {shipped ? "delivered, not invoiced" : "left"})</span></label>
                    <input className="field num !w-[96px] text-right" id={`deliver-${l.id}`} name={`deliver_${l.id}`} defaultValue={toInvoice(l.id ?? "")}
                      inputMode="decimal" data-places="0" pattern="[\d,]+(\.\d{1,2})?" aria-describedby="deliver-help" />
                  </div>
                );
              })}
              <p id="deliver-help" className="mt-1 text-[12px] text-muted">Type 0 for a line that does not go out now.</p>
            </fieldset>
          )}
          <details className="mt-2 text-[13px]">
            <summary className="cursor-pointer text-muted">Numbering by hand?</summary>
            <label className="field-label mt-2" htmlFor="convert-number">Number of the new document</label>
            <input className="field" id="convert-number" name="number" maxLength={40} />
          </details>
          <div className="mt-2 flex flex-wrap gap-2">
            {quote && <button type="submit" name="to" value="sales_order" className="btn" disabled={converting}>Make a sales order</button>}
            <button type="submit" name="to" value="invoice" className="btn btn-primary" disabled={converting}>{converting ? "Making…" : quote ? "Make an invoice" : "Make the invoice"}</button>
          </div>
        </ActionForm>
      )}

      {doc.can.send && (
        <ActionForm action={action} state={state} pending={pending}>
          {hidden("send")}
          <button type="submit" className="btn w-full justify-center" disabled={pending}>Mark as sent</button>
        </ActionForm>
      )}
      {doc.can.accept && (
        <ActionForm action={action} state={state} pending={pending}>
          {hidden("accept")}
          <button type="submit" className={`btn w-full justify-center ${quote ? "" : "btn-primary"}`} disabled={pending}>{quote ? "The customer accepted" : "Confirm the order"}</button>
        </ActionForm>
      )}

      {doc.can.email && (
        <ActionForm action={mail} state={mailed} pending={mailing} draft={false} resetOnSuccess={false} className="rounded-xl border border-line p-3">
          {hidden()}
          <h2 className="text-[15px] font-bold">Email to the customer</h2>
          {flash(mailed)}
          <label className="field-label mt-2" htmlFor="quote-to">To</label>
          <input className="field" id="quote-to" name="to" type="text" inputMode="email" maxLength={500} value={mailTo} onChange={(e) => setMailTo(e.target.value)}
            placeholder="name@example.com" aria-describedby="quote-to-hint" />
          <EmailNotSaved typed={mailTo} saved={doc.contact.email} name={doc.contact.name} what={quote ? "quote" : "sales order"} />
          <p id="quote-to-hint" className="mt-1.5 text-[13px] text-muted">
            {mailTo.trim() === "" ? "Neither this document nor the customer has an email address yet: type one here. " : ""}
            {doc.email_cc ? `Copy to ${doc.email_cc}. ` : ""}Sent with its lines and totals; replies come to the company.
            {quote && doc.status === "draft" ? ` Sending marks it as sent${doc.number ? "" : " and numbers it"}.` : ""}
          </p>
          <label className="field-label mt-2" htmlFor="quote-note">Message</label>
          <input className="field" id="quote-note" name="note" maxLength={500} />
          <button type="submit" className="btn mt-2" disabled={mailing || mailTo.trim() === ""}>{mailing ? "Sending…" : "Send"}</button>
        </ActionForm>
      )}

      {doc.can.email && quote && ["draft", "sent"].includes(doc.status) && (
        <ShareWhatsApp kind="quote" id={doc.id} phone={doc.contact.phone ?? null} draft={doc.status === "draft"} numbered={Boolean(doc.number)} />
      )}

      {doc.can.extend && (
        <ActionForm action={action} state={state} pending={pending} className="rounded-xl border border-line p-3">
          {hidden("extend")}
          <label className="field-label" htmlFor="valid_until">Offer it again until</label>
          <DateInput className="field" id="valid_until" name="valid_until" min={todayIn()} required />
          <button type="submit" className="btn mt-2" disabled={pending}>Extend</button>
        </ActionForm>
      )}
      {doc.can.decline && (
        <ActionForm action={action} state={state} pending={pending} className="rounded-xl border border-line p-3">
          {hidden("decline")}
          <label className="field-label" htmlFor="decline-note">The customer declined: why</label>
          <input className="field" id="decline-note" name="note" maxLength={500} />
          <button type="submit" className="btn mt-2" disabled={pending}>Mark as declined</button>
        </ActionForm>
      )}
      {doc.can.close && (
        <ActionForm action={action} state={state} pending={pending} className="rounded-xl border border-line p-3">
          {hidden("close")}
          <h2 className="text-[15px] font-bold">Nothing more to deliver?</h2>
          <p className="mt-1 text-[13px] text-muted">Close the order: what is left is no longer owed to the customer, nor reserved in stock.</p>
          <label className="field-label mt-2" htmlFor="close-note">Reason</label>
          <input className="field" id="close-note" name="note" maxLength={500} />
          <button type="submit" className="btn mt-2" disabled={pending}>Close the order</button>
        </ActionForm>
      )}
      {doc.can.cancel && (
        <ActionForm action={action} state={state} pending={pending} className="rounded-xl border border-line p-3">
          {hidden("cancel")}
          <label className="field-label" htmlFor="cancel-note">Cancel: reason</label>
          <input className="field" id="cancel-note" name="note" maxLength={500} />
          <button type="submit" className="btn mt-2" disabled={pending}>{quote ? "Cancel the quote" : "Cancel the order"}</button>
        </ActionForm>
      )}
    </div>
  );
}
