"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { applyBody } from "@/lib/applications";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";

/*
 * Server Functions behind "Credits available" and the "Applied" lists (141). The API checks who may: whoever records
 * customers' payments on the receivable side (payments.receive), whoever pays suppliers on the payable side
 * (payments.pay), and journals.create as well for a journal's credit against a journal's amount.
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot apply or un-apply this." };
  if (error instanceof ApiError && error.status === 404) return { error: "This is no longer there to apply or un-apply. Reload the page." };
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/** One credit applied to what the same customer or supplier owes: every amount typed, or none of them. */
export async function applyCreditToOwed(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = applyBody(form, (name) => text(form, name));
  if (body.targets.length === 0) return { error: "Type how much of the credit goes to each line first." };
  try {
    await ledgerly.applyOpenItems(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Applied." };
}

/** One settlement undone: what it settled owes again, and the credit is available again. Nothing else changes. */
export async function unapplySettlement(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const date = text(form, "date");
  try {
    await ledgerly.unapplyOpenItem({ kind: text(form, "kind") ?? "", id: text(form, "id") ?? "", ...(date ? { date } : {}) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Un-applied. Both are open again." };
}
