"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { getSession } from "@/lib/session";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";

/* Server Functions behind refunds. The API checks who may pay a customer back (payments.pay) and record a supplier's refund (payments.receive). */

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

export async function recordRefund(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const side = form.get("side") === "supplier" ? "supplier" : "customer";
  const body: Record<string, unknown> = {
    contact_id: text(form, "contact_id") ?? "", account_id: text(form, "account_id") ?? "", payment_date: text(form, "payment_date") ?? "",
    method: text(form, "method") ?? "", currency: text(form, "currency") ?? "", amount: (text(form, "amount") ?? "").replace(/[,\s]/g, ""),
  };
  for (const name of ["payment_method_id", "reference", "credit_id", "payment_id"]) if (text(form, name)) body[name] = text(form, name);
  // Through an account in the company's currency: what it moved (107).
  if (text(form, "account_amount")) body.account_amount = (text(form, "account_amount") ?? "").replace(/[,\s]/g, "");
  // In another currency, the rate shown on the form; with what the account moved, that wins (PaymentAccount::through).
  if (text(form, "fx_rate")) body.fx_rate = (text(form, "fx_rate") ?? "").replace(/[,\s]/g, "");
  if (text(form, "method") === "cheque" && text(form, "cheque_number")) body.cheque_number = text(form, "cheque_number");
  let to: string;
  try {
    // Save draft keeps it to finish later (E2), with the side it is for; a reopened draft is posted and is gone.
    const step = await draftStep("refund", form, { ...body, side }, ctx);
    if (step && "saved" in step) to = savedDraftHref("refund");
    else if (step) to = postedHref(step.posted);
    else to = `/refunds/${encodeURIComponent((await ledgerly.recordRefund(side, body, ctx)).id)}`;
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

/** 147: a posted refund edited in place, with a reason. Who it is for, its currency and what it gives back stay. */
export async function editRefund(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const body: Record<string, unknown> = {
    account_id: text(form, "account_id") ?? "", payment_date: text(form, "payment_date") ?? "", method: text(form, "method") ?? "",
    amount: (text(form, "amount") ?? "").replace(/[,\s]/g, ""),
  };
  // 173: the company's payment method (none: the kind's built-in, or the one the refund has, of that kind).
  for (const name of ["payment_method_id", "reference"]) if (text(form, name)) body[name] = text(form, name);
  if (text(form, "account_amount")) body.account_amount = (text(form, "account_amount") ?? "").replace(/[,\s]/g, "");
  // In another currency, the rate shown on the form; with what the account moved, that wins (PaymentAccount::through).
  if (text(form, "fx_rate")) body.fx_rate = (text(form, "fx_rate") ?? "").replace(/[,\s]/g, "");
  if (text(form, "method") === "cheque" && text(form, "cheque_number")) body.cheque_number = text(form, "cheque_number");
  try {
    await ledgerly.updateRefund(id, { ...body, reason: text(form, "reason") ?? "", ...acknowledgeOf(form), ...(text(form, "lock_version") ? { lock_version: text(form, "lock_version") } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot edit a recorded refund. Ask your admin." };
    return refusal(error);
  }
  redirect(`/refunds/${encodeURIComponent(id)}`);
}

export async function reverseRefund(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.reverseRefund(text(form, "id") ?? "", { date: text(form, "date") ?? "", reason: text(form, "reason") ?? "", ...acknowledgeOf(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Refund reversed. The credit is back." };
}
