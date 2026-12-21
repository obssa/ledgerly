"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";

/* Server Functions behind expense claims (083). The API checks who may claim (expenses.claim) and whose claim it is. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot claim expenses." };
  return formStateFromError(error);
}

/**
 * The claim from its form. Rows are `kind.N` (receipt, mileage or per_diem; receipt when absent), `desc.N`, and for a
 * receipt `amount.N`, `account.N`, `tax.N`; for mileage or allowance `quantity.N` (km or days), which the API prices at
 * the company's rate. A row with nothing typed in it is left out.
 */
function claimBody(form: FormData): Record<string, unknown> | null {
  const lines: Record<string, string>[] = [];
  const number = (name: string) => (text(form, name) ?? "").replace(/[,\s]/g, "");
  for (let i = 0; i < 20; i++) {
    const kind = text(form, `kind.${i}`) ?? "receipt";
    const description = text(form, `desc.${i}`);
    if (kind === "receipt") {
      const amount = number(`amount.${i}`);
      if (!description && !amount) continue;
      lines.push({ kind, description: description ?? "", amount, account_id: text(form, `account.${i}`) ?? "", ...(text(form, `tax.${i}`) ? { tax_rate_id: text(form, `tax.${i}`) ?? "" } : {}) });
    } else {
      const quantity = number(`quantity.${i}`);
      if (!description && !quantity) continue;
      lines.push({ kind, description: description ?? "", quantity });
    }
  }
  if (lines.length === 0) return null;
  return { issue_date: text(form, "issue_date") ?? "", notes: text(form, "notes") || null, lines };
}

export async function createExpenseClaim(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = claimBody(form);
  if (!body) return { error: "Add at least one line." };
  let id: string;
  try {
    id = (await ledgerly.createExpenseClaim(body, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  redirect(`/expense-claims/${encodeURIComponent(id)}`);
}

/** 163: the claimant changes their own draft before sending it; the API refuses once it is sent. */
export async function updateExpenseClaim(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const body = claimBody(form);
  if (!body) return { error: "Add at least one line." };
  try {
    await ledgerly.updateExpenseClaim(id, body, ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(`/expense-claims/${encodeURIComponent(id)}`);
}

export async function submitExpenseClaim(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.submitExpenseClaim(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Sent for approval." };
}
