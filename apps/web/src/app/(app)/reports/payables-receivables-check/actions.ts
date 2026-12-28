"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";
import { formatMoney } from "@/lib/format";

/**
 * 169: posts the exchange difference of a credit applied across two rates before it was booked with it. The API checks
 * accounting.revalue, that the credit is still applied and has none yet, dates it, and records who asked.
 */
export async function postCreditDifference(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  let done: Awaited<ReturnType<typeof ledgerly.postCreditDifference>>;
  try {
    done = await ledgerly.postCreditDifference(text(form, "id") ?? "", { token, companyId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role does not post exchange differences: ask an owner or accountant." };
    return formStateFromError(error);
  }
  refresh();
  return { notice: `Posted as journal ${done.entry.number}: an exchange ${done.exchange} of ${formatMoney(done.amount, done.currency)}.` };
}
