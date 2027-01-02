"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { acknowledgeOf } from "@/lib/editWarnings";
import { ApiError, ledgerly } from "@/lib/api";
import { confirmStateFromError, formStateFromError, text, type FormState } from "@/lib/forms";
import { invoiceBody } from "@/lib/invoice";
import { numberShown, withQuery } from "@/lib/numbering";
import { nextFormHref, wantsNew } from "@/lib/savedNote";
import { deliveries } from "@/lib/orders";
import { getSession } from "@/lib/session";

/*
 * Server Functions behind the purchase order screens (068). They are purchase documents: the API checks bills.create
 * on every change and recalculates every amount. Nothing here posts; the bills made from an order do, when approved.
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

const pageOf = (id: string) => `/purchase-orders/${encodeURIComponent(id)}`;

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot do this." };
  // A change to confirm first (reconciled, matched, closed books) is a question for the pop-up, not "someone else changed this".
  const ask = confirmStateFromError(error);
  if (ask) return ask;
  if (error instanceof ApiError && error.status === 409) {
    return { error: "Someone else changed this after you opened it. Open it again to see their changes, then make yours." };
  }
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/** Saves a purchase order (new, or the one being edited); with intent=accept it is also issued. Its page opens either way. */
/** Emails the order to the supplier, attached as printed; a draft is issued first, so it goes with its number. */
export async function emailPurchaseOrder(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const { sent_to, number } = await ledgerly.emailPurchaseOrder(text(form, "id") ?? "", { note: text(form, "note") ?? undefined, to: text(form, "to") ?? undefined }, ctx);
    refresh();
    return { notice: `Purchase order ${number ?? ""} sent to ${sent_to}.` };
  } catch (error) {
    return refusal(error);
  }
}

/**
 * Saves a purchase order (a new one, or the one being edited, with the version it was read at); with intent=accept it
 * is issued to the supplier too. Then its page opens (Save and close), or an empty order that says what was saved
 * (Save and new).
 */
export async function savePurchaseOrder(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const existing = text(form, "id");
  let id: string;
  let number: string | null = null;
  let was = "";   // the number the form showed, when it was saved under another
  try {
    const body = invoiceBody(form);
    const version = Number(text(form, "lock_version"));
    const reason = text(form, "reason");
    const kept = existing
      ? await ledgerly.updatePurchaseOrder(existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}), ...(reason ? { reason } : {}) }, ctx)
      : await ledgerly.createPurchaseOrder(body, ctx);
    id = kept.id;
    number = kept.number;
    if (!existing) was = numberShown(form, kept.number);
  } catch (error) {
    return refusal(error);
  }
  if (form.get("intent") === "accept") {
    try {
      await ledgerly.purchaseOrderStep(id, "issue", {}, ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
      if (wantsNew(form)) redirect(nextFormHref("purchase_order", { id, number }, "left=1"));   // saved; the empty form says it was not issued
      redirect(withQuery(pageOf(id), "saved=1", was));   // saved; the page shows why it could not be issued
    }
  }
  if (wantsNew(form)) redirect(nextFormHref("purchase_order", { id, number }));
  redirect(withQuery(pageOf(id), was));
}

/** Issue, cancel or close, from the order's page. */
export async function purchaseOrderStep(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const step = form.get("step");
  const NOTICE: Record<string, string> = { issue: "Issued.", cancel: "Cancelled.", close: "Closed: what was left is no longer on order." };
  if (typeof step !== "string" || !(step in NOTICE)) return { error: "Unknown action." };
  try {
    const note = text(form, "note");
    await ledgerly.purchaseOrderStep(text(form, "id") ?? "", step as "issue" | "cancel" | "close", note ? { note } : {}, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: NOTICE[step] };
}

/** Records the goods that arrived (receive_<line id>) on a goods received note, and opens it (069). */
export async function receiveGoods(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let made: { id: string };
  try {
    const reference = text(form, "reference");
    const note = text(form, "note");
    const warehouse = text(form, "warehouse_id");   // 151: the note names where its goods arrived
    made = await ledgerly.receivePurchaseOrder(text(form, "id") ?? "", {
      received_on: text(form, "received_on") ?? "",
      // 074: each line's batch and expiry, when given (for items tracked by batch).
      lines: (deliveries(form, "receive") ?? []).map((l) => ({ ...l,
        ...(text(form, `batch_${l.line_id}`) ? { batch: text(form, `batch_${l.line_id}`), ...(text(form, `expires_${l.line_id}`) ? { expires_on: text(form, `expires_${l.line_id}`) } : {}) } : {}) })),
      ...(reference ? { reference } : {}), ...(note ? { note } : {}), ...(warehouse ? { warehouse_id: warehouse } : {}),
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(`/goods-received/${encodeURIComponent(made.id)}`);
}

/** Voids a goods received note: its goods go out again and its entry is reversed (069). */
export async function voidGoodsReceipt(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const reason = text(form, "reason");
    await ledgerly.voidGoodsReceipt(text(form, "id") ?? "", { ...(reason ? { reason } : {}), ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided: its goods went out of stock again and its entry was reversed." };
}

/** Makes the draft bill for the quantities typed (deliver_<line id>), or for all that is left, and opens it. */
export async function billPurchaseOrder(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let made: { id: string };
  try {
    made = await ledgerly.billPurchaseOrder(text(form, "id") ?? "", deliveries(form), ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(`/bills/${encodeURIComponent(made.id)}`);
}
