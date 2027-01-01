"use client";
import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { AssistFields } from "@/components/FormDrafts";
import { DateInput } from "@/components/DateInput";

import { useActionState, useState } from "react";
import { AccountSelect } from "@/components/QuickAdd";
import { AccountOptions } from "@/components/AccountOptions";
import { OpeningStock } from "@/components/OpeningStock";
import type { OpeningStockChoices } from "@/lib/openingStock";
import { COST_ACCOUNT_CHOICES, SALE_ACCOUNT_CHOICES } from "@/lib/chart";
import type { AccountOption } from "@/lib/options";
import type { Item } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { adjustStock, changeWarehouse, createItem, createWarehouse, saveItem, setItemActive, transferStock, issueStock } from "./actions";
import { todayIn } from "@/lib/dates";
import { FieldButton } from "@/components/FieldButton";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

const TYPES: Record<string, string> = {
  // Short enough for the list's width; what each means is under it.
  inventory: "Stock product", non_inventory: "Non-stock product", service: "Service", bundle: "Bundle",
};

/** New item, or the details of one. Type is fixed once the item has stock moves (the API says so). */
export function ItemForm({ item, readOnly = false, suppliers = [], accounts, stock }: {
  item?: Item; readOnly?: boolean; suppliers?: { id: string; name: string }[];
  /** Its income and expense accounts to choose from, and whether "+ Add new" may add one (not in the demo). */
  accounts?: { income: AccountOption[]; cost: AccountOption[]; canAdd: boolean;
    /** The main accounts above the listed ones that the lists leave out (another kind, archived): headings. */
    above?: { id: string; code: string; name: string; parent_id: string | null }[] };
  /** New: where what is on hand now may be, for a person who may record stock. */
  stock?: OpeningStockChoices;
}) {
  const [state, action, pending] = useActionState(item ? saveItem : createItem, undefined);
  const [type, setType] = useState<string>(item?.type ?? "inventory");
  const [tracking, setTracking] = useState<string>(item?.tracking ?? "none");
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      {item && <input type="hidden" name="id" value={item.id} />}
      {!item && !readOnly && <AssistFields form="product" />}
      <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[18px]">
        <legend className="sr-only">Product or service</legend>
        <Field name="name" label="Name" defaultValue={item?.name} required invalid={bad("name")} />
        <Field name="sku" label="SKU or code" defaultValue={item?.sku ?? ""} invalid={bad("sku")} />
        <Field name="barcode" label="Barcode" defaultValue={item?.barcode ?? ""} invalid={bad("barcode")} />
        <div>
          <label className="field-label" htmlFor="type">Type</label>
          <select className={`field ${bad("type") ? "!border-bad" : ""}`} id="type" name="type" defaultValue={item?.type ?? "inventory"} required onChange={(e) => setType(e.target.value)}>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <p className="mt-1 text-[12px] text-muted">A stock product is counted, with a bin card. A bundle is sold as one, made of other products and services.</p>
        </div>
        <Field name="unit" label="Unit" defaultValue={item?.unit ?? "each"} hint="each, kg, bag, carton" />
        <Field name="sale_price" label="Sale price" defaultValue={item?.sale_price ?? ""} invalid={bad("sale_price")} />
        {accounts && (
          <AccountSelect id="income_account_id" name="income_account_id" label="Income account" accounts={accounts.income} above={accounts.above}
            defaultValue={item?.income_account_id ?? ""} none="None" choices={SALE_ACCOUNT_CHOICES}
            canAdd={accounts.canAdd && !readOnly} invalid={bad("income_account_id")}
            hint={<p className="mt-1 text-[12px] text-muted">Where its sales go on invoices and sales receipts. None: chosen on each one.</p>} />
        )}
        <Field name="purchase_price" label="Purchase price" defaultValue={item?.purchase_price ?? ""} invalid={bad("purchase_price")} />
        {accounts && (
          <AccountSelect id="expense_account_id" name="expense_account_id" label="Expense account" accounts={accounts.cost} above={accounts.above}
            defaultValue={item?.expense_account_id ?? ""} none="None" choices={COST_ACCOUNT_CHOICES}
            canAdd={accounts.canAdd && !readOnly} invalid={bad("expense_account_id")}
            hint={<p className="mt-1 text-[12px] text-muted">Where its cost goes on bills and expenses. None: chosen on each one.</p>} />
        )}
        <Field name="reorder_point" label="Reorder when on hand falls to" defaultValue={item?.reorder_point ?? ""} invalid={bad("reorder_point")} />
        <Field name="max_level" label="Order back up to" defaultValue={item?.max_level ?? ""} invalid={bad("max_level")} hint="The maximum level a suggested order brings it to" />
        <div>
          <label className="field-label" htmlFor="preferred_supplier_id">Preferred supplier</label>
          <select className={`field ${bad("preferred_supplier_id") ? "!border-bad" : ""}`} id="preferred_supplier_id" name="preferred_supplier_id" defaultValue={item?.preferred_supplier_id ?? ""}>
            <option value="">None</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <p className="mt-1 text-[12px] text-muted">Who a suggested purchase order goes to.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="costing">Costing (stock products)</label>
          <select className={`field ${bad("costing") ? "!border-bad" : ""}`} id="costing" name="costing" defaultValue={item?.costing ?? "average"}>
            <option value="average">Weighted average</option>
            <option value="fifo">FIFO (first in, first out)</option>
          </select>
          <p className="mt-1 text-[12px] text-muted">Chosen before the first stock move, and kept.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="tracking">Batches or serial numbers (stock products)</label>
          <select className={`field ${bad("tracking") ? "!border-bad" : ""}`} id="tracking" name="tracking" defaultValue={item?.tracking ?? "none"} onChange={(e) => setTracking(e.target.value)}>
            <option value="none">Not tracked</option>
            <option value="batch">By batch, with expiry</option>
            <option value="serial">By serial number</option>
          </select>
          <p className="mt-1 text-[12px] text-muted">Batches: food, medicine, chemicals. Serial numbers: phones, machines, anything with a warranty. Chosen before the first stock move, and kept.</p>
        </div>
        {!item && stock && stock.warehouses.length > 0 && <OpeningStock id="opening" stock={stock} tracking={tracking} hidden={type !== "inventory"} fields={state?.fields} />}
      </fieldset>
      {/* A new one is an entry page with the save bar (components/entry); on its own page the button stays in place. */}
      {!readOnly && (item
        ? <button type="submit" className="btn btn-primary mt-6" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        : <EntryBar><button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add product or service"}</button></EntryBar>)}
    </ActionForm>
  );
}

/**
 * Archive or restore a product. An archived product leaves the lists and is no longer offered on new documents; the
 * documents and stock moves it is on keep it. One with stock on hand is not archived (the API refuses too).
 */
export function ArchiveItem({ item, onHand }: { item: Item; onHand: boolean }) {
  const [state, action, pending] = useActionState(setItemActive, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-col items-end gap-1">
      <Message state={state} />
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="is_active" value={item.is_active ? "false" : "true"} />
      <button type="submit" className="btn" disabled={pending || (item.is_active && onHand)}>{item.is_active ? "Archive" : "Restore"}</button>
      {item.is_active && onHand && <p className="max-w-[260px] text-right text-[12px] text-muted">It still has stock on hand: sell, move or adjust it to zero first, then archive it.</p>}
    </ActionForm>
  );
}

/** How stock going out of this product is valued, by its costing (064). */
export function costingHint(costing: Item["costing"]): string {
  return costing === "fifo"
    ? "Stock going out is valued first in, first out: at the cost of the oldest stock on hand"
    : "Stock going out is valued at the average cost";
}

/** Opening stock, a count difference, damage: moves stock with a reason and posts its value. */
export function AdjustStock({ item, warehouses }: { item: Item; warehouses: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(adjustStock, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-col gap-3">
      <Message state={state} />
      <input type="hidden" name="item_id" value={item.id} />
      <div>
        <label className="field-label" htmlFor="warehouse_id">Warehouse</label>
        <select className="field" id="warehouse_id" name="warehouse_id" required>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      </div>
      <Field name="quantity" label="Quantity (minus to take out)" required invalid={bad("quantity")} />
      <Field name="unit_cost" label="Unit cost (stock coming in)" invalid={bad("unit_cost")} hint={costingHint(item.costing)} />
      {item.tracking === "serial" && (
        <Field name="batch" label="Serial numbers" invalid={bad("batch")} hint="One per unit, separated by commas. Going out: empty takes the oldest in stock" />
      )}
      {item.tracking === "batch" && (
        <>
          <Field name="batch" label="Batch" invalid={bad("batch")} hint="Coming in: its batch number. Going out: empty takes the first to expire" />
          <Field name="expires_on" label="Expires on (coming in)" type="date" invalid={bad("expires_on")} />
        </>
      )}
      <Field name="date" label="Date" type="date" defaultValue={today} required invalid={bad("date")} />
      <Field name="reason" label="Reason" required invalid={bad("reason")} hint="For example: count on 30 Nov, bags torn" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="opening" className="size-4" /> Opening stock (against opening balance equity)</label>
      <button type="submit" className="btn self-start" disabled={pending}>{pending ? "Recording…" : "Record"}</button>
    </ActionForm>
  );
}

export function NewWarehouse() {
  const [state, action, pending] = useActionState(createWarehouse, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2.5">
      <div className="min-w-[200px] flex-1">
        <Message state={state} />
        <label className="field-label" htmlFor="wh_name">New warehouse, shop or van</label>
        <input className="field" id="wh_name" name="name" maxLength={120} required />
      </div>
      <button type="submit" className="btn" disabled={pending}>Add</button>
    </ActionForm>
  );
}

/**
 * A warehouse in the Warehouses tab: renamed, or archived and restored, by whoever may change items. One still holding
 * stock is not archived (the API refuses too): its stock is moved out first.
 */
export function WarehouseRow({ warehouse, holdsStock, manage }: { warehouse: { id: string; name: string; is_active: boolean; is_default?: boolean }; holdsStock: boolean; manage: boolean }) {
  const [renamed, rename, renaming] = useActionState(changeWarehouse, undefined);
  const [toggled, toggle, toggling] = useActionState(changeWarehouse, undefined);
  const [marked, mark, marking] = useActionState(changeWarehouse, undefined);
  const main = Boolean(warehouse.is_default);   // 151: the one a document with stock goods takes when none is chosen
  const blocked = warehouse.is_active && (holdsStock || main);
  return (
    <li className="border-t border-line py-1.5">
      <Message state={renamed ?? toggled ?? marked} />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span>{warehouse.name}</span>
        {main && <span className="rounded-full bg-good-tint px-2 py-0.5 text-[12px] font-semibold text-good">Main</span>}
        {!warehouse.is_active && <span className="text-muted">archived</span>}
      </div>
      {manage && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[13px] font-semibold text-brand">Change</summary>
          <div className="mt-2 grid gap-2">
            <ActionForm action={rename} state={renamed} pending={renaming} className="flex flex-wrap items-end gap-2" resetOnSuccess={false} draft={false}>
              <input type="hidden" name="id" value={warehouse.id} />
              <input className="field min-w-[200px] flex-1" name="name" maxLength={120} defaultValue={warehouse.name} required aria-label={`New name of ${warehouse.name}`} />
              <button type="submit" className="btn" disabled={renaming}>{renaming ? "Saving…" : "Rename"}</button>
            </ActionForm>
            <ActionForm action={toggle} state={toggled} pending={toggling} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={warehouse.id} />
              <input type="hidden" name="is_active" value={warehouse.is_active ? "false" : "true"} />
              <button type="submit" className="btn" disabled={toggling || blocked}>{warehouse.is_active ? "Archive" : "Restore"}</button>
              <span className="text-[12px] text-muted">
                {main ? "The main warehouse is not archived: make another the main one first."
                  : blocked ? "It still holds stock: move it to another warehouse first." : warehouse.is_active ? "An archived warehouse takes no new stock. Its history is kept." : ""}
              </span>
            </ActionForm>
            {warehouse.is_active && !main && (
              <ActionForm action={mark} state={marked} pending={marking} className="flex flex-wrap items-center gap-2" draft={false}>
                <input type="hidden" name="id" value={warehouse.id} />
                <input type="hidden" name="is_default" value="true" />
                <button type="submit" className="btn" disabled={marking}>{marking ? "Saving…" : "Make main"}</button>
                <span className="text-[12px] text-muted">The main warehouse is the one chosen first on quotes, orders, invoices and bills.</span>
              </ActionForm>
            )}
          </div>
        </details>
      )}
    </li>
  );
}

/**
 * Moves stock between warehouses at its cost; nothing posts to the ledger. It may leave an archived warehouse that
 * still holds stock (from), and goes only to an active one (warehouses). 074, 096: a tracked product names the batch or
 * serial numbers to move, or the first to expire (the oldest) go.
 */
export function TransferStock({ items, warehouses, from = warehouses }: {
  items: { id: string; name: string; tracking?: Item["tracking"] }[]; warehouses: { id: string; name: string }[]; from?: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(transferStock, undefined);
  const [picked, setPicked] = useState(items[0]?.id ?? "");
  const tracking = items.find((i) => i.id === picked)?.tracking ?? "none";
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-start gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      <div>
        <label className="field-label" htmlFor="t_item">Product</label>
        <select className="field" id="t_item" name="item_id" required defaultValue={picked} onChange={(e) => setPicked(e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
      </div>
      <div>
        <label className="field-label" htmlFor="t_from">From</label>
        <select className={`field ${bad("from_warehouse_id") ? "!border-bad" : ""}`} id="t_from" name="from_warehouse_id" required>{from.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      </div>
      <div>
        <label className="field-label" htmlFor="t_to">To</label>
        <select className={`field ${bad("to_warehouse_id") ? "!border-bad" : ""}`} id="t_to" name="to_warehouse_id" defaultValue={warehouses[1]?.id} required>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      <Field name="quantity" label="Quantity" required invalid={bad("quantity")} />
      <Field name="date" label="Date" type="date" defaultValue={today} required />
      {tracking === "batch" && <Field name="batch" label="Batch" invalid={bad("batch")} hint="Empty moves the first to expire" />}
      {tracking === "serial" && <Field name="batch" label="Serial numbers" invalid={bad("batch")} hint="One per unit, separated by commas. Empty moves the oldest" />}
      <Field name="reference" label="Reference" invalid={bad("reference")} hint="Such as a delivery note number. Empty: Transfer to the warehouse" />
      <FieldButton><button type="submit" className="btn" disabled={pending}>{pending ? "Moving…" : "Move stock"}</button></FieldButton>
    </ActionForm>
  );
}

/** Module 9a: materials from a warehouse for a project; they leave at the warehouse's cost and count in its profit. */
export function IssueToProject({ items, warehouses, projects, costAccounts, above }: {
  items: { id: string; name: string }[]; warehouses: { id: string; name: string }[];
  projects: { id: string; code: string; name: string }[]; costAccounts: { id: string; code: string; name: string; parent_id: string | null }[];
  /** The main accounts above the cost accounts that the list leaves out: headings. */
  above?: { id: string; code: string; name: string; parent_id: string | null }[];
}) {
  const [state, action, pending] = useActionState(issueStock, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-start gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      <div>
        <label className="field-label" htmlFor="i_item">Product</label>
        <select className="field" id="i_item" name="item_id" required>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
      </div>
      <div>
        <label className="field-label" htmlFor="i_from">From</label>
        <select className={`field ${bad("warehouse_id") ? "!border-bad" : ""}`} id="i_from" name="warehouse_id" required>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      </div>
      <div>
        <label className="field-label" htmlFor="i_project">Project</label>
        <select className={`field ${bad("project_id") ? "!border-bad" : ""}`} id="i_project" name="project_id" required>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>
      </div>
      <div>
        <label className="field-label" htmlFor="i_account">Cost account</label>
        <select className={`field ${bad("account_id") ? "!border-bad" : ""}`} id="i_account" name="account_id" required><AccountOptions accounts={costAccounts} all={above} /></select>
      </div>
      <Field name="quantity" label="Quantity" required invalid={bad("quantity")} />
      <Field name="date" label="Date" type="date" defaultValue={today} required />
      <FieldButton><button type="submit" className="btn" disabled={pending}>{pending ? "Issuing…" : "Issue to project"}</button></FieldButton>
    </ActionForm>
  );
}

function Field({ name, label, type = "text", defaultValue = "", required, invalid, hint }: { name: string; label: string; type?: string; defaultValue?: string; required?: boolean; invalid?: boolean; hint?: string }) {
  return (
    <div>
      <label className="field-label" htmlFor={name}>{label}</label>
      {type === "date" ? <DateInput className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} defaultValue={defaultValue} required={required} aria-invalid={invalid || undefined} aria-describedby={hint ? `${name}-hint` : undefined} /> : (
        <input className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} type={type} defaultValue={defaultValue} required={required} aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${name}-hint` : undefined} />)}
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}
