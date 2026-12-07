"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { afterSave } from "@/lib/afterSave";
import { invoiceBody } from "@/lib/invoice";
import { getSession } from "@/lib/session";

/*
 * Server Functions behind the expense screens. The API decides who may record, change and post a draft
 * (expenses.create) and void (transactions.edit).
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot do this." };
  if (error instanceof ApiError && error.status === 409) {
    return { error: "Someone else changed this expense after you opened it. Open it again to see their changes, then make yours." };
  }
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/**
 * Records and posts the expense at once (the money has already been spent), or keeps it as a draft (Save draft, E1).
 * The draft being changed (id, with the version it was read at) is saved, and posted too with Save and post.
 */
export async function createExpense(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const existing = text(form, "id");
  const intent = form.get("intent") === "draft" ? "draft" : "post";
  let id: string;
  try {
    const body = { ...invoiceBody(form), intent };
    const version = Number(text(form, "lock_version"));
    id = existing
      ? (await ledgerly.updateExpense(existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}) }, ctx)).id
      : (await ledgerly.createExpense(body, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  // 112: its tags now; files chosen on the form go up from the browser before the page opens.
  const pending = await afterSave("expense", id, form, ctx, `/expenses/${encodeURIComponent(id)}`);
  if (pending) return pending;
  redirect(`/expenses/${encodeURIComponent(id)}`);
}

/** A draft posted from its page: the entry is made as recording it would have made it, under its number. */
export async function postExpense(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.postExpense(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Posted. The money paid now shows in the books." };
}

export async function voidExpense(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.voidExpense(text(form, "id") ?? "", text(form, "reason") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. The number is kept and the entry reversed." };
}
