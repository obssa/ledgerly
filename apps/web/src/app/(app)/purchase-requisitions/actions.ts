"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { invoiceBody } from "@/lib/invoice";
import { getSession } from "@/lib/session";
import { nextFormHref, wantsNew } from "@/lib/savedNote";

/* Server Functions behind purchase requisitions (084, 132). The API checks who may ask, decide and order, and works out every amount. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot do this." };
  return formStateFromError(error);
}

const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");
const pageOf = (id: string) => `/purchase-requisitions/${encodeURIComponent(id)}`;

/**
 * Saves a requisition from the purchase form (new, or the draft being edited); with intent=submit it goes for approval
 * too. What it is for (reason) and when it is needed (needed_by) are its own; the rest is a purchase document's.
 * Then its page opens (Save and close), or an empty requisition that says what was saved (Save and new).
 */
export async function saveRequisition(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const existing = text(form, "id");
  const doc = invoiceBody(form);
  const body: Record<string, unknown> = {
    reason: text(form, "reason") ?? "",
    needed_by: text(form, "needed_by") || null,
    contact_id: doc.contact_id || null,
    currency: doc.currency,
    prices_include_tax: doc.prices_include_tax,
    lines: doc.lines,
    submit: form.get("intent") === "submit",
  };
  for (const name of ["tax_mode", "fx_rate", "notes", "number", "class_id", "location_id"]) if (doc[name] !== undefined) body[name] = doc[name];
  let saved: { id: string; number: string };
  try {
    saved = existing ? await ledgerly.updateRequisition(existing, body, ctx) : await ledgerly.createRequisition(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(wantsNew(form) ? nextFormHref("purchase_requisition", saved) : pageOf(saved.id));
}

/** A draft sent for approval from its page. */
export async function submitRequisition(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.submitRequisition(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Submitted for approval." };
}

export async function decideRequisition(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const approve = form.get("decision") === "approve";
  try {
    await ledgerly.decideRequisition(text(form, "id") ?? "", approve ? "approve" : "reject", text(form, "note") || null, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: approve ? "Approved." : "Rejected." };
}

export async function withdrawRequisition(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.withdrawRequisition(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Withdrawn." };
}

/** Turns an approved requisition into a draft purchase order, and opens it. */
export async function orderRequisition(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const count = Number(text(form, "lines") ?? "0");
  const prices = Array.from({ length: count }, (_, i) => amount(text(form, `price.${i}`)) || null);
  let orderId: string | null;
  try {
    orderId = (await ledgerly.orderRequisition(text(form, "id") ?? "", {
      contact_id: text(form, "contact_id") || null, account_id: text(form, "account_id") || null, prices,
    }, ctx)).purchase_order_id;
  } catch (error) {
    return refusal(error);
  }
  redirect(orderId ? `/purchase-orders/${encodeURIComponent(orderId)}` : "/purchase-requisitions");
}
