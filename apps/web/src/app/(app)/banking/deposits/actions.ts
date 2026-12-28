"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { getSession } from "@/lib/session";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";

/* Server Functions behind bank deposits. The API checks who may make, edit or void one (banking.deposit). */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot make or change deposits." };
  return formStateFromError(error);
}

const json = <T,>(form: FormData, name: string, fallback: T): T => {
  try {
    return JSON.parse(text(form, name) ?? "") as T;
  } catch {
    return fallback;
  }
};

/**
 * Makes a deposit, or (with an id and a reason) saves its edit. The payments, what the bank gave for those in another
 * currency, and the other lines come as JSON from the form's own state. "Save and new" opens a blank form saying what was saved; "Save and close" opens the deposit.
 * Save draft keeps a new one to finish later (E2); a reopened draft is posted and is gone.
 */
export async function saveDeposit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id");
  const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");
  const banked = json<Record<string, string>>(form, "banked", {});
  const body: Record<string, unknown> = {
    date: text(form, "date") ?? "", bank_account_id: text(form, "bank_account_id") ?? "",
    payments: json<string[]>(form, "payments", []), lines: json<Record<string, string>[]>(form, "lines", []),
    // 170: the rate of a deposit into an account in another currency (none in the company's), and what the bank gave
    // for each payment in another currency on a deposit in the company's.
    ...(text(form, "fx_rate") ? { fx_rate: text(form, "fx_rate") } : {}),
    ...(Object.keys(banked).length > 0 ? { banked } : {}),
    // 171: whether the other money was typed before tax or including it (sent only when the form offers tax codes).
    ...(text(form, "amounts_are") ? { amounts_are: text(form, "amounts_are") } : {}),
    ...(text(form, "memo") ? { memo: text(form, "memo") } : {}),
    ...(text(form, "slip_number") ? { slip_number: text(form, "slip_number") } : {}),
    ...(amount(text(form, "cash_back_amount")) ? { cash_back_amount: amount(text(form, "cash_back_amount")), cash_back_account_id: text(form, "cash_back_account_id") ?? null } : {}),
    ...(text(form, "cash_back_memo") ? { cash_back_memo: text(form, "cash_back_memo") } : {}),
    ...(id ? { reason: text(form, "reason") ?? "", ...acknowledgeOf(form) } : {}),
  };
  let saved: { id: string; number: number } | null = null;
  let to: string | null = null;
  try {
    // A new deposit may be saved as a draft (E2), or be a reopened draft posted; an edit is never a draft.
    const step = id ? null : await draftStep("deposit", form, body, ctx);
    if (step && "saved" in step) to = savedDraftHref("deposit");
    else if (step) to = postedHref(step.posted);
    else saved = id ? await ledgerly.editDeposit(id, body, ctx) : await ledgerly.makeDeposit(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  if (to || !saved) redirect(to ?? "/banking/deposits");
  if (form.get("then") === "new") redirect(`/banking/deposits/new?saved=${saved.number}`);
  redirect(`/banking/deposits/${encodeURIComponent(saved.id)}`);
}

/** Voids a deposit with the reason given: its entry is reversed and its payments wait to be deposited again. */
export async function voidDeposit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.voidDeposit(text(form, "id") ?? "", text(form, "reason") ?? "", ctx, acknowledgeOf(form));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. Its payments are waiting to be deposited again." };
}
