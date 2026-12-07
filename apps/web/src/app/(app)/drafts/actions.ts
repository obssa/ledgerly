"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";
import { postedHref } from "@/lib/transactionDrafts";

/*
 * Server Functions behind the Drafts tabs (138, E2). The API decides who may see, post and discard a draft: its author,
 * and whoever may post its kind; posting goes through the kind's own form endpoint, with its own checks.
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot post this kind of draft." };
  if (error instanceof ApiError && error.status === 404) return { error: "This draft is gone: it was posted or discarded." };
  if (error instanceof ApiError && error.status === 422) {
    // Checked as the form checks it: open the draft to see each problem beside its field.
    const { error: first } = formStateFromError(error);
    return { error: `Not posted: ${first ?? "the draft needs changes"} Open it to fix it.` };
  }
  return formStateFromError(error);
}

/** Posts a draft as it was saved, then opens what it made. */
export async function postDraft(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const version = Number(text(form, "lock_version"));
  let to: string;
  try {
    to = postedHref(await ledgerly.postTransactionDraft(text(form, "id") ?? "", Number.isInteger(version) && version > 0 ? { lock_version: version } : {}, ctx));
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

export async function discardDraft(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.discardTransactionDraft(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Draft discarded." };
}
