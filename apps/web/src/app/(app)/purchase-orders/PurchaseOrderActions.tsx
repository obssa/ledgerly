"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";

import { useActionState, type ReactNode } from "react";
import type { PurchaseOrderDetail } from "@/lib/api";
import { GoodsWarehouse } from "@/components/GoodsWarehouse";
import type { WarehouseChoice } from "@/lib/warehouses";
import { billPurchaseOrder, receiveGoods } from "./actions";
import { ActionProblem, CloseDialog } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import { DANGER_BUTTON } from "@/components/document/ReasonForm";

/*
 * What can be done with a purchase order, each in its pop-up on the order's page (PurchaseOrderView): record the goods
 * that came, make the bill, close or cancel it. The page offers only what this role may do now; the API checks again.
 */

/** Close or cancel, sent as the page's "step" action (PageActions), with the reason. */
export function PurchaseOrderStepForm({ id, step, intro, button, busy, danger = false }: {
  id: string; step: "close" | "cancel"; intro: ReactNode; button: string; busy: string; danger?: boolean;
}) {
  const { action, state, pending } = usePageAction("step");
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="step" value={step} />
      <p className="text-sm text-muted">{intro}</p>
      <div>
        <label className="field-label" htmlFor={`${step}-note`}>Reason</label>
        <input className="field" id={`${step}-note`} name="note" maxLength={500} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={danger ? DANGER_BUTTON : "btn btn-primary"} disabled={pending}>{pending ? busy : button}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/**
 * The goods that came, on a goods received note: into stock at the order's price, as goods received not yet billed;
 * the supplier's bill then clears it (069). 151: they arrive in the order's warehouse unless another is chosen.
 */
export function ReceiveGoods({ doc, today, warehouses = [] }: { doc: PurchaseOrderDetail; today: string; warehouses?: WarehouseChoice[] }) {
  const [state, action, pending] = useActionState(receiveGoods, undefined);
  const arriving = doc.lines.filter((l) => l.id && doc.arriving[l.id]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={doc.id} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="field-label" htmlFor="received-on">Arrived on</label>
          <DateInput className="field num" id="received-on" name="received_on" defaultValue={today} max={today} required />
        </div>
        <div>
          <label className="field-label" htmlFor="received-ref">Their delivery note</label>
          <input className="field" id="received-ref" name="reference" maxLength={100} />
        </div>
      </div>
      <GoodsWarehouse id="received-in" label="Goods arrived in" warehouses={warehouses} orders={doc.warehouse} />
      <fieldset>
        <legend className="sr-only">Quantities that arrived</legend>
        {arriving.map((l) => (
          <div key={l.id} className="border-t border-line py-2 text-[13px]">
            <label htmlFor={`receive-${l.id}`} className="block">{l.description} <span className="text-muted">({doc.arriving[l.id ?? ""]} to come)</span></label>
            <div className="mt-1.5 grid grid-cols-[minmax(72px,96px)_minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
              <input className="field num text-right" id={`receive-${l.id}`} name={`receive_${l.id}`} defaultValue={doc.arriving[l.id ?? ""]}
                inputMode="decimal" data-places="0" pattern="[\d,]+(\.\d{1,2})?" aria-describedby="receive-help" />
              <input className="field text-[13px]" aria-label={`Batch of ${l.description}`} name={`batch_${l.id}`} placeholder="Batch" maxLength={60} />
              <DateInput className="field text-[13px]" aria-label={`Expiry of ${l.description}`} name={`expires_${l.id}`} />
            </div>
          </div>
        ))}
        <p id="receive-help" className="mt-1 text-[12px] text-muted">Type 0 for a line that did not come. Only stock products are received. Batch and expiry: for products tracked by batch.</p>
      </fieldset>
      <div>
        <label className="field-label" htmlFor="received-note">Note</label>
        <input className="field" id="received-note" name="note" maxLength={500} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Recording…" : "Record the goods received"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}

/**
 * The bill for what the supplier's invoice covers: a draft dated today with the order's prices, opened to check and
 * approve as usual. 069: a line whose goods came on goods received notes starts at what arrived and is not billed yet.
 */
export function BillPurchaseOrder({ doc }: { doc: PurchaseOrderDetail }) {
  const [state, action, pending] = useActionState(billPurchaseOrder, undefined);
  const open = doc.lines.filter((l) => l.id && Number(doc.delivery[l.id]?.billable ?? 0) > 0);
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={doc.id} />
      <fieldset>
        <legend className="sr-only">Quantities on this bill</legend>
        {open.map((l) => {
          const d = doc.delivery[l.id ?? ""];
          const received = Number(d?.received ?? 0) > 0;
          return (
            <div key={l.id} className="flex items-center justify-between gap-2 border-t border-line py-1.5 text-[13px]">
              <label htmlFor={`deliver-${l.id}`} className="min-w-0 flex-1">{l.description} <span className="text-muted">({d?.billable} {received ? "received, not billed" : "to come"})</span></label>
              <input className="field num !w-[96px] text-right" id={`deliver-${l.id}`} name={`deliver_${l.id}`} defaultValue={d?.billable}
                inputMode="decimal" data-places="0" pattern="[\d,]+(\.\d{1,2})?" aria-describedby="bill-help" />
            </div>
          );
        })}
        <p id="bill-help" className="mt-1 text-[12px] text-muted">Type 0 for a line this invoice does not cover.</p>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Making…" : "Make the bill"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
