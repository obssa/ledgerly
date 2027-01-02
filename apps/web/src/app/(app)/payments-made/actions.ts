"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { paymentAcknowledge, settleProblem, settledIn } from "@/lib/payments";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { paymentBody } from "@/lib/payments";
import { batchBody } from "@/lib/batchPayments";
import { getSession } from "@/lib/session";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";
import { nextFormHref, wantsNew } from "@/lib/savedNote";

/* Server Functions behind the pay-bills screens. The API checks who may pay (payments.pay) and reverse (payments.reverse). */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Only an accountant, owner or admin can pay suppliers." };
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/** Module 3: the pay run. One payment per supplier for the bills ticked; all are made or none. */
export async function payBatch(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let suppliers: Record<string, string> = {};
  try {
    suppliers = JSON.parse(text(form, "suppliers") ?? "{}") as Record<string, string>;
  } catch {
    return { error: "Reload the page and try again." };
  }
  const { bills, withholding } = batchBody(form, suppliers);
  if (bills.length === 0) return { error: "Tick at least one bill." };
  try {
    await ledgerly.payBatch({
      account_id: text(form, "account_id") ?? "", payment_date: text(form, "payment_date") ?? "", method: text(form, "method") ?? "",
      payment_method_id: text(form, "payment_method_id") ?? null,
      reference: text(form, "reference") || null, currency: text(form, "currency") ?? "", bills, withholding,
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect("/payments-made");
}

/**
 * 147: a posted payment to a supplier edited in place, with a reason. The API checks who may (transactions.edit), works
 * it out as a new payment is, and refuses with its own words what cannot be edited.
 */
export async function editPaymentMade(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const settled = settledIn(form);
  const missing = settleProblem(settled, settled.length, form.get("keep_as_credit") === "on", "bill");
  if (missing) return { error: missing };
  try {
    const body = paymentBody(form, "bill");
    delete body.items;   // amounts owed by journal are applied on the payment's page
    await ledgerly.updatePaymentMade(id, { ...body, reason: text(form, "reason") ?? "", ...paymentAcknowledge(form), ...(text(form, "lock_version") ? { lock_version: text(form, "lock_version") } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot edit a recorded payment. Ask your admin." };
    return refusal(error);
  }
  redirect(`/payments-made/${encodeURIComponent(id)}`);
}

/**
 * Records a payment of bills; or keeps it as a draft to finish later (E2), or posts a reopened draft as the form now
 * stands. Recorded, the payment's page opens (Save and close), or the form again for the next payment (Save and new).
 * A payment with a warning to read (cash above the legal limit) opens on its own page whichever button saved it.
 */
export async function payBills(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let to: string;
  const settled = settledIn(form);
  const missing = form.get("intent") === "draft" ? null : settleProblem(settled, settled.length, form.get("keep_as_credit") === "on", "bill");
  if (missing) return { error: missing };
  try {
    // Money left unallocated is kept as an advance to the supplier only when ticked (the API asks otherwise).
    const body = { ...paymentBody(form, "bill"), ...paymentAcknowledge(form) };
    const step = await draftStep("pay_bills", form, body, ctx);
    if (step && "saved" in step) to = savedDraftHref("pay_bills");
    else {
      let id: string;
      let page: string;
      if (step) {
        id = step.posted.document.id ?? "";
        page = postedHref(step.posted);
      } else {
        const paid = await ledgerly.payBills(body, ctx);
        id = paid.id;
        // A fixed flag, never text in the URL: the payment page shows the warning.
        page = `/payments-made/${encodeURIComponent(paid.id)}${paid.warnings.some((w) => w.type === "cash_limit") ? "?cash=over" : ""}`;
      }
      to = wantsNew(form) && !page.includes("?cash=over") ? nextFormHref("payment_made", { id }) : page;
    }
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

export async function reversePaymentMade(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.reversePaymentMade(text(form, "id") ?? "", { date: text(form, "date") ?? "", reason: text(form, "reason") ?? "", ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Payment reversed. Its bills are open again." };
}

/** Applies an advance on this payment to one of the supplier's open bills. */
export async function allocatePaymentMade(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.allocatePaymentMade(text(form, "id") ?? "", { allocations: [{ bill_id: text(form, "document_id") ?? "", amount: (text(form, "amount") ?? "").replace(/,/g, "") }] }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Applied." };
}
