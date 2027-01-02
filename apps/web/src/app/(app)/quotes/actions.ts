"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { acknowledgeOf } from "@/lib/editWarnings";
import { ApiError, ledgerly, type QuoteKind } from "@/lib/api";
import { confirmStateFromError, formStateFromError, text, type FormState } from "@/lib/forms";
import { invoiceBody } from "@/lib/invoice";
import { numberShown, withQuery } from "@/lib/numbering";
import { nextFormHref, wantsNew } from "@/lib/savedNote";
import { deliveries } from "@/lib/orders";
import { getSession } from "@/lib/session";
import { preparedWithAssistant } from "@/lib/assist/logged";

/*
 * Server Functions behind the quote and sales order screens (056). They are sales documents: the API checks
 * invoices.create on every change and recalculates every amount. Nothing here posts.
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

const kindOf = (form: FormData): QuoteKind => (form.get("doc_kind") === "sales_order" ? "sales_order" : "quote");
const pageOf = (kind: QuoteKind, id: string) => `/${kind === "quote" ? "quotes" : "sales-orders"}/${encodeURIComponent(id)}`;

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) {
    return { error: (error.body as { type?: string } | null)?.type === "DemoAccount" ? "Not available in the demo: nothing is emailed from the shared demo accounts." : "Your role cannot do this." };
  }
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

/**
 * Saves a quote or a sales order (a new one, or the one being edited, with the version it was read at). With
 * intent=send a quote is also marked as sent, with intent=accept an order is confirmed. Then its page opens (Save and
 * close), or an empty one that says what was saved (Save and new).
 */
export async function saveQuote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const kind = kindOf(form);
  const existing = text(form, "id");
  let id: string;
  let number: string | null = null;
  let was = "";   // the number the form showed, when it was saved under another
  try {
    const body = invoiceBody(form);
    const version = Number(text(form, "lock_version"));
    const reason = text(form, "reason");
    const kept = existing
      ? await ledgerly.updateQuote(kind, existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}), ...(reason ? { reason } : {}) }, ctx)
      : await ledgerly.createQuote(kind, body, ctx);
    id = kept.id;
    number = kept.number;
    if (!existing) was = numberShown(form, kept.number);
  } catch (error) {
    return refusal(error);
  }
  // A new one saved from a form the assistant filled in is logged as prepared with it (never in the way of the save).
  if (!existing) await preparedWithAssistant(form, kind, id, ctx);
  const intent = form.get("intent");
  if (intent === "send" || intent === "accept") {
    try {
      await ledgerly.quoteStep(kind, id, intent, {}, ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
      if (wantsNew(form)) redirect(nextFormHref(kind, { id, number }, "left=1"));   // saved; the empty form says the step was left
      redirect(withQuery(pageOf(kind, id), "saved=1", was));   // saved; the page shows what is left to do
    }
  }
  if (wantsNew(form)) redirect(nextFormHref(kind, { id, number }));
  redirect(withQuery(pageOf(kind, id), was));
}

/** Send, accept or confirm, decline, extend or cancel, from the document's page. */
export async function quoteStep(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const kind = kindOf(form);
  const id = text(form, "id") ?? "";
  const step = form.get("step");
  const note = text(form, "note");
  const NOTICE: Record<string, string> = {
    send: "Marked as sent.", accept: kind === "quote" ? "Accepted." : "Confirmed.", decline: "Declined.", extend: "Offered again.", cancel: "Cancelled.",
    ...(kind === "sales_order" ? { close: "Closed: what was left is no longer owed." } : {}),
  };
  if (typeof step !== "string" || !(step in NOTICE)) return { error: "Unknown action." };
  try {
    const body = step === "extend" ? { valid_until: text(form, "valid_until") ?? "" } : note ? { note } : {};
    await ledgerly.quoteStep(kind, id, step as "send" | "accept" | "decline" | "extend" | "cancel" | "close", body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: NOTICE[step] };
}

export async function emailQuote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const { sent_to } = await ledgerly.emailQuote(kindOf(form), text(form, "id") ?? "", { note: text(form, "note") ?? undefined, to: text(form, "to") ?? undefined }, ctx);
    refresh();
    return { notice: `Sent to ${sent_to}.` };
  } catch (error) {
    return refusal(error);
  }
}

/**
 * 161: a deposit received on a confirmed sales order: a payment held as the customer's credit, used by the order's
 * invoices as each is approved. The API never takes more than the order still has to be paid.
 */
export async function takeOrderDeposit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const money = (name: string) => (text(form, name) ?? "").replace(/[,\s]/g, "");
  try {
    const reference = text(form, "reference");
    const methodId = text(form, "payment_method_id");
    await ledgerly.takeOrderDeposit(text(form, "id") ?? "", {
      account_id: text(form, "account_id") ?? "", payment_date: text(form, "payment_date") ?? "", method: text(form, "method") ?? "bank_transfer",
      ...(methodId ? { payment_method_id: methodId } : {}),
      amount: money("amount"), ...(reference ? { reference } : {}), ...(money("account_amount") ? { account_amount: money("account_amount") } : {}),
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Deposit recorded. Each invoice made from this order uses it when it is approved." };
}

/** Records the goods that left (receive_<line id>, the delivery fields of the note form) on a delivery note, and opens it (071). */
export async function deliverGoods(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let made: { id: string };
  try {
    const reference = text(form, "reference");
    const note = text(form, "note");
    const warehouse = text(form, "warehouse_id");   // 151: the note names where its goods leave from
    // 156: what the paper copy carries; each left out when not given (the address then is the order's).
    const details: Record<string, string> = {};
    for (const k of ["delivery_address", "packages", "weight_kg", "driver", "vehicle"] as const) {
      const v = text(form, k);
      if (v) details[k] = k === "packages" || k === "weight_kg" ? v.replace(/[,\s]/g, "") : v;
    }
    made = await ledgerly.deliverSalesOrder(text(form, "id") ?? "", {
      delivered_on: text(form, "delivered_on") ?? "", lines: deliveries(form, "receive") ?? [],
      ...(reference ? { reference } : {}), ...(note ? { note } : {}), ...(warehouse ? { warehouse_id: warehouse } : {}), ...details,
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(`/delivery-notes/${encodeURIComponent(made.id)}`);
}

/** Emails a delivery note to the customer, the note attached as printed. */
export async function emailDeliveryNote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const { sent_to } = await ledgerly.emailDeliveryNote(text(form, "id") ?? "", { note: text(form, "note") ?? undefined, to: text(form, "to") ?? undefined }, ctx);
    refresh();
    return { notice: `Sent to ${sent_to}.` };
  } catch (error) {
    return refusal(error);
  }
}

/** 162: who received a delivery note's goods, when (the company's local time) and a note; recorded again to correct it. */
export async function receiveDeliveryNote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const had = form.get("had") === "1";
  try {
    const note = text(form, "received_note");
    await ledgerly.receiveDeliveryNote(text(form, "id") ?? "", {
      received_by: text(form, "received_by") ?? "", received_at: (text(form, "received_at") ?? "").slice(0, 16), ...(note ? { received_note: note } : {}),
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: had ? "Corrected; the earlier entry stays in its history." : "Receipt recorded." };
}

/** Voids a delivery note: its goods come back into stock and its entry is reversed (071). */
export async function voidDeliveryNote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const reason = text(form, "reason");
    await ledgerly.voidDeliveryNote(text(form, "id") ?? "", { ...(reason ? { reason } : {}), ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided: its goods are back in stock and its entry was reversed." };
}

/** Makes the sales order or the draft invoice, and opens it. */
export async function convertQuote(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const kind = kindOf(form);
  const to = form.get("to") === "sales_order" ? "sales_order" : "invoice";
  // 067: an order's quantities to deliver now, one field per open line (deliver_<line id>).
  const lines = kind === "sales_order" ? deliveries(form) : undefined;
  let made: { id: string; type: string };
  try {
    made = await ledgerly.convertQuote(kind, text(form, "id") ?? "", to, text(form, "number") ?? undefined, ctx, lines);
  } catch (error) {
    return refusal(error);
  }
  redirect(made.type === "invoice" ? `/invoices/${encodeURIComponent(made.id)}` : pageOf("sales_order", made.id));
}
