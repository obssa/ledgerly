"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { EmailNotSaved } from "@/components/EmailNotSaved";

import { useActionState, useState, type ReactNode } from "react";
import type { QuoteDetail } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { invoiceRecipients } from "@/lib/invoice";
import { convertQuote, deliverGoods, emailQuote, takeOrderDeposit } from "./actions";
import { treeLabel } from "@/lib/accountTree";
import { formatMoney } from "@/lib/format";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import { AccountOptions } from "@/components/AccountOptions";
import { GoodsWarehouse } from "@/components/GoodsWarehouse";
import { stockNeeds } from "@/lib/onHand";
import { pickWarehouse, type WarehouseChoice } from "@/lib/warehouses";
import { OnHandHint, useStockOnHand } from "@/components/StockOnHand";
import { ActionMessages, ActionProblem, CloseDialog } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import { DANGER_BUTTON } from "@/components/document/ReasonForm";

/*
 * What can be done with a quote or sales order, each in its pop-up on the document's page (QuoteView): email it, make
 * the order or the invoice, record the goods that leave, and the steps of its life (sent, accepted, declined, offered
 * again, closed, cancelled). The page offers only what this role may do now; the API checks again on every call.
 */

function Ids({ doc, step }: { doc: QuoteDetail; step?: string }) {
  return (
    <>
      <input type="hidden" name="id" value={doc.id} />
      <input type="hidden" name="doc_kind" value={doc.type} />
      {step && <input type="hidden" name="step" value={step} />}
    </>
  );
}

/**
 * One step of the document's life, sent as the page's "step" action (PageActions): what it does, a note when it takes
 * one (why it was declined, closed or cancelled), the date it is offered again until.
 */
export function QuoteStepForm({ doc, step, intro, button, busy, note, until, danger = false }: {
  doc: QuoteDetail;
  step: "send" | "accept" | "decline" | "extend" | "close" | "cancel";
  intro: ReactNode;
  button: string;
  busy: string;
  /** The note's label, when the step takes one. */
  note?: string;
  /** Offered again: the new date it is valid until. */
  until?: boolean;
  danger?: boolean;
}) {
  const { action, state, pending } = usePageAction("step");
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <Ids doc={doc} step={step} />
      <p className="text-sm text-muted">{intro}</p>
      {until && (
        <div>
          <label className="field-label" htmlFor="valid_until">Offer it again until</label>
          <DateInput className="field num" id="valid_until" name="valid_until" min={todayIn()} required />
        </div>
      )}
      {note && (
        <div>
          <label className="field-label" htmlFor={`${step}-note`}>{note}</label>
          <input className="field" id={`${step}-note`} name="note" maxLength={500} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={danger ? DANGER_BUTTON : "btn btn-primary"} disabled={pending}>{pending ? busy : button}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/** The quote or order by email: to the document's own Customer email, else the customer's; another address is for this email only. */
export function QuoteEmail({ doc }: { doc: QuoteDetail }) {
  const [state, action, pending] = useActionState(emailQuote, undefined);
  const quote = doc.type === "quote";
  const [mailTo, setMailTo] = useState(invoiceRecipients(doc.email_to, doc.contact.email).join(", "));
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} resetOnSuccess={false} className="grid gap-3">
      <ActionMessages state={state} />
      <Ids doc={doc} />
      <div>
        <label className="field-label" htmlFor="quote-to">To</label>
        <input className="field" id="quote-to" name="to" type="text" inputMode="email" maxLength={500} value={mailTo} onChange={(e) => setMailTo(e.target.value)}
          placeholder="name@example.com" aria-describedby="quote-to-hint" />
        <EmailNotSaved typed={mailTo} saved={doc.contact.email} name={doc.contact.name} what={quote ? "quote" : "sales order"} />
        <p id="quote-to-hint" className="mt-1.5 text-[13px] text-muted">
          {mailTo.trim() === "" ? "Neither this document nor the customer has an email address yet: type one here. " : ""}
          {doc.email_cc ? `Copy to ${doc.email_cc}. ` : ""}Sent with its lines and totals; replies come to the company.
          {quote && doc.status === "draft" ? ` Sending marks it as sent${doc.number ? "" : " and numbers it"}.` : ""}
        </p>
      </div>
      <div>
        <label className="field-label" htmlFor="quote-note">Message</label>
        <input className="field" id="quote-note" name="note" maxLength={500} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending || mailTo.trim() === ""}>{pending ? "Sending…" : "Send"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/**
 * A quote becomes a sales order or an invoice; a confirmed order is invoiced for what goes out now (067), each line
 * starting at what is left of it, or (071) at what left on delivery notes and is not invoiced yet. The new document
 * is a draft and opens.
 */
export function QuoteConvert({ doc }: { doc: QuoteDetail }) {
  const [state, action, pending] = useActionState(convertQuote, undefined);
  const quote = doc.type === "quote";
  const toInvoice = (id: string) => doc.delivery?.[id]?.billable ?? doc.delivery?.[id]?.remaining ?? "0";
  const open = !quote && doc.status === "accepted" && doc.delivery
    ? doc.lines.filter((l) => l.id && Number(toInvoice(l.id)) > 0) : [];
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <Ids doc={doc} />
      <p className="text-sm text-muted">
        {quote
          ? "Make a sales order to deliver against, or bill it straight away. The new document is a draft with the same lines and prices."
          : open.length > 0 && doc.invoices && doc.invoices.length > 0
            ? "Invoice what goes out now: a draft dated today for the quantities below. What stays is the back-order."
            : "Invoice what goes out now: a draft with the same prices, dated today, to approve as usual. Lower a quantity to deliver part of it; the rest stays on order."}
      </p>
      {open.length > 0 && (
        <fieldset>
          <legend className="sr-only">Quantities to deliver now</legend>
          {open.map((l) => {
            const shipped = Number(doc.delivery?.[l.id ?? ""]?.shipped ?? 0) > 0;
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
      <details className="text-[13px]">
        <summary className="cursor-pointer text-muted">Numbering by hand?</summary>
        <label className="field-label mt-2" htmlFor="convert-number">Number of the new document</label>
        <input className="field" id="convert-number" name="number" maxLength={40} />
      </details>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="to" value="invoice" className="btn btn-primary" disabled={pending}>{pending ? "Making…" : quote ? "Make an invoice" : "Make the invoice"}</button>
        {quote && <button type="submit" name="to" value="sales_order" className="btn" disabled={pending}>Make a sales order</button>}
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

const METHODS: Record<string, string> = {
  bank_transfer: "Bank transfer", cash: "Cash", mobile_money: "Mobile money (telebirr, M-PESA …)", cheque: "Cheque", card: "Card", other: "Other",
};

/** A bank, cash or wallet account the deposit can go into (getMoneyAccounts); its balance only when the member may see it. */
export type DepositAccount = { id: string; code: string; name: string; currency?: string; base?: string; parent_id?: string | null; balance?: string };

/**
 * 161: money the customer pays on a confirmed order before it is invoiced. It is recorded as a payment received, held as
 * the customer's credit, and each invoice made from the order uses it when approved. At most what is still to be paid.
 */
export function QuoteDeposit({ doc, accounts }: { doc: QuoteDetail; accounts: DepositAccount[] }) {
  const [state, action, pending] = useActionState(takeOrderDeposit, undefined);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const cross = Boolean(account?.currency && account.currency !== doc.currency);
  const left = doc.deposits?.still_to_pay ?? doc.total;
  if (accounts.length === 0) {
    return <p className="text-sm text-muted">Add a bank, cash or mobile-money account in {doc.currency} first (Banking), then take the deposit here.</p>;
  }
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionMessages state={state} />
      <Ids doc={doc} />
      <p className="text-sm text-muted">
        Still to be paid on this order: <span className="num font-semibold text-ink">{formatMoney(left, doc.currency)}</span>. The deposit is held as
        the customer&apos;s credit; each invoice made from the order uses it when it is approved.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="field-label" htmlFor="deposit-amount">Amount ({doc.currency})</label>
          <input className={`field num ${state?.fields?.amount ? "!border-bad" : ""}`} id="deposit-amount" name="amount" inputMode="decimal" defaultValue={left}
            pattern="[\d,]+(\.\d{1,2})?" required />
        </div>
        <div>
          <label className="field-label" htmlFor="deposit-date">Received on</label>
          <DateInput className="field num" id="deposit-date" name="payment_date" defaultValue={todayIn()} max={todayIn()} required />
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="deposit-account">Received into</label>
        <select className="field" id="deposit-account" name="account_id" value={account?.id ?? ""} required onChange={(e) => setAccountId(e.target.value)}>
          <AccountOptions accounts={accounts} label={(a) => `${treeLabel(a)}${a.currency && a.currency !== doc.currency ? ` (${a.currency})` : ""}`} />
        </select>
        <AccountBalanceHint accounts={accounts} selectId="deposit-account" amountName="amount" currency={doc.currency} direction="in" />
      </div>
      {cross && (
        <div>
          <label className="field-label" htmlFor="deposit-account-amount">Amount received in {account?.currency}</label>
          <input className={`field num ${state?.fields?.account_amount ? "!border-bad" : ""}`} id="deposit-account-amount" name="account_amount" inputMode="decimal" required />
          <p className="mt-1.5 text-[13px] text-muted">What {account?.name} received for the {doc.currency} deposit.</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="field-label" htmlFor="deposit-method">Payment method</label>
          <select className="field" id="deposit-method" name="method" defaultValue="bank_transfer" required>
            {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="deposit-reference">Reference</label>
          <input className="field" id="deposit-reference" name="reference" maxLength={100} placeholder={`Deposit on ${doc.number ?? "the order"}`} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Recording…" : "Record the deposit"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/**
 * The goods that go to the customer, on a delivery note (071): they leave stock on that day at their cost, and the
 * invoice then bills them without moving them again. What is on hand where they leave from is said before the note is
 * refused (151: from the order's warehouse unless another is chosen).
 */
export function QuoteDeliver({ doc, warehouses = [] }: { doc: QuoteDetail; warehouses?: WarehouseChoice[] }) {
  const [state, action, pending] = useActionState(deliverGoods, undefined);
  const leaving = doc.lines.filter((l) => l.id && doc.leaving?.[l.id]);
  const [chosen, setFrom] = useState("");
  const from = warehouses.some((w) => w.id === chosen) ? chosen : pickWarehouse(warehouses, doc.warehouse?.id) ?? "";
  const [going, setGoing] = useState<Record<string, string>>({});
  const onHand = useStockOnHand(from, leaving.map((l) => l.item_id ?? "").filter(Boolean));
  const needs = stockNeeds(leaving.map((l) => ({ itemId: l.item_id ?? "", quantity: (going[l.id ?? ""] ?? doc.leaving?.[l.id ?? ""] ?? "0").replace(/[,\s]/g, ""), factor: l.unit_factor ?? undefined })));
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
      <Ids doc={doc} />
      <div className="grid grid-cols-2 gap-2">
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
      <fieldset>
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
      {/* 156: what the paper copy carries, kept on the note. The address starts as the order's. */}
      <div>
        <label className="field-label" htmlFor="delivered-to">Deliver to</label>
        <textarea className="field min-h-[60px]" id="delivered-to" name="delivery_address" maxLength={500}
          defaultValue={doc.shipping_address || doc.billing_address || ""} aria-describedby="delivered-to-help" />
        <p id="delivered-to-help" className="mt-1 text-[12px] text-muted">Kept on the note as it is now, even if the order&apos;s address changes later.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="field-label" htmlFor="delivered-packages">Packages</label>
          <input className="field num" id="delivered-packages" name="packages" inputMode="numeric" pattern="[\d,]{1,7}" placeholder="3" />
        </div>
        <div>
          <label className="field-label" htmlFor="delivered-weight">Gross weight (kg)</label>
          <input className="field num" id="delivered-weight" name="weight_kg" inputMode="decimal" pattern="[\d,]+(\.\d{1,3})?" placeholder="120.5" />
        </div>
        <div>
          <label className="field-label" htmlFor="delivered-driver">Driver</label>
          <input className="field" id="delivered-driver" name="driver" maxLength={100} autoComplete="off" />
        </div>
        <div>
          <label className="field-label" htmlFor="delivered-vehicle">Vehicle plate</label>
          <input className="field" id="delivered-vehicle" name="vehicle" maxLength={40} autoComplete="off" />
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="delivered-note">Note</label>
        <input className="field" id="delivered-note" name="note" maxLength={500} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Recording…" : "Record the delivery note"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
