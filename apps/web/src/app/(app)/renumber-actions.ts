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

/**
 * The certificate number of the tax withheld on a posted invoice, bill, expense or cash sale, entered or corrected
 * once it is known (API 181, WithholdingCertificateNumber): a customer's certificate arrives with their payment or
 * after it, when the invoice can no longer be edited. The API checks the permission and a closed period, saves the
 * version as it was and records the change in the audit log. Nothing typed takes the number away.
 */
export async function setWithholdingCertificate(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const certificate = text(form, "certificate") ?? null;
  const reason = text(form, "reason");
  try {
    await ledgerly.setWithholdingCertificate(text(form, "id") ?? "", { certificate, ...(reason ? { reason } : {}) }, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    return formStateFromError(error);
  }
  refresh();
  return { notice: certificate ? `Saved ${certificate}. What it was before is kept in the history.` : "Taken away. What it was before is kept in the history." };
}
