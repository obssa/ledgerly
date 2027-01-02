"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { paymentAcknowledge, settleProblem, settledIn } from "@/lib/payments";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { paymentBody } from "@/lib/payments";
import { getSession } from "@/lib/session";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";
import { nextFormHref, wantsNew } from "@/lib/savedNote";

/* Server Functions behind the payment screens. The API checks who may receive (payments.receive) and reverse (payments.reverse). */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot do this." };
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/**
 * Records a payment; or keeps it as a draft to finish later (E2), or posts a reopened draft as the form now stands.
 * Recorded, the payment's page opens (Save and close), or the form again for the next payment (Save and new).
 */
export async function receivePayment(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let to: string;
  const settled = settledIn(form);
  const missing = form.get("intent") === "draft" ? null : settleProblem(settled, settled.length, form.get("keep_as_credit") === "on", "invoice");
  if (missing) return { error: missing };
  try {
    // Money left unallocated is kept as the customer's credit only when ticked (the API asks otherwise).
    const body = { ...paymentBody(form), ...paymentAcknowledge(form) };
    const step = await draftStep("receive_payment", form, body, ctx);
    if (step && "saved" in step) to = savedDraftHref("receive_payment");
    else {
      const id = step ? step.posted.document.id ?? "" : (await ledgerly.receivePayment(body, ctx)).id;
      to = wantsNew(form) ? nextFormHref("payment", { id }) : step ? postedHref(step.posted) : `/payments/${encodeURIComponent(id)}`;
    }
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

/**
 * 147: a posted payment edited in place, with a reason. The API checks who may (transactions.edit), works it out as a
 * new payment is, and refuses with its own words what cannot be edited (matched to the bank's statement, on a deposit…).
 */
export async function editPayment(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const settled = settledIn(form);
  const missing = settleProblem(settled, settled.length, form.get("keep_as_credit") === "on", "invoice");
  if (missing) return { error: missing };
  try {
    const body = paymentBody(form);
    delete body.items;   // amounts owed by journal are applied on the payment's page
    await ledgerly.updatePaymentReceived(id, { ...body, reason: text(form, "reason") ?? "", ...paymentAcknowledge(form), ...(text(form, "lock_version") ? { lock_version: text(form, "lock_version") } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot edit a recorded payment. Ask your admin." };
    return refusal(error);
  }
  redirect(`/payments/${encodeURIComponent(id)}`);
}

export async function reversePayment(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.reversePayment(text(form, "id") ?? "", { date: text(form, "date") ?? "", reason: text(form, "reason") ?? "", ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Payment reversed. Its invoices owe again." };
}

/** A cheque received that bounced: reversed on the bank's date, its invoices owe again, the bank's charge booked. */
export async function bounceCheque(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const fee = (text(form, "fee") ?? "").replace(/[,\s]/g, "");
  try {
    await ledgerly.bounceCheque(text(form, "id") ?? "", { date: text(form, "date") ?? "", ...(fee ? { fee } : {}), ...(text(form, "reason") ? { reason: text(form, "reason") } : {}), ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Recorded as bounced. Its invoices owe again." };
}

/** Applies a customer's unused credit on this payment to one of their open invoices. */
export async function allocatePayment(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.allocatePayment(text(form, "id") ?? "", { allocations: [{ invoice_id: text(form, "document_id") ?? "", amount: (text(form, "amount") ?? "").replace(/,/g, "") }] }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Applied." };
}
