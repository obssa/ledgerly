"use server";

import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { refresh } from "next/cache";
import { getSession } from "@/lib/session";

/**
 * Another number for a posted invoice, credit note, bill, supplier credit, expense or cash sale (API 117 and 177,
 * RenumberDocument). The API checks
 * the permission, that the number is free, the tax authority and a closed period, saves the version as it was and
 * records the change in the audit log; a bill's is the supplier's number (its Bill no.).
 */
export async function renumberDocument(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const number = text(form, "number") ?? "";
  try {
    await ledgerly.renumberDocument(text(form, "id") ?? "", { number, reason: text(form, "reason") ?? "" }, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    return formStateFromError(error);
  }
  refresh();
  return { notice: `Changed to ${number}. The number before is kept in the history.` };
}
