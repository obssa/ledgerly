"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type WithholdingAdvice } from "@/lib/api";
import { confirmStateFromError, formStateFromError, text, type FormState } from "@/lib/forms";
import { afterSave } from "@/lib/afterSave";
import { postSaved } from "@/lib/postSaved";
import { numberShown, withQuery } from "@/lib/numbering";
import { nextFormHref, wantsNew } from "@/lib/savedNote";
import { invoiceBody } from "@/lib/invoice";
import { getSession } from "@/lib/session";
import { acknowledgeOf } from "@/lib/editWarnings";
import { preparedWithAssistant } from "@/lib/assist/logged";

/*
 * Server Functions behind the expense screens. The API decides who may record, change and post a draft
 * (expenses.create), and who may edit a posted expense or void one (transactions.edit).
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
  // A change to confirm first (reconciled, matched, closed books) is a question for the pop-up, not "someone else changed this".
  const ask = confirmStateFromError(error);
  if (ask) return ask;
  if (error instanceof ApiError && error.status === 409) {
    return { error: "Someone else changed this expense after you opened it. Open it again to see their changes, then make yours." };
  }
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/**
 * Saves the expense, then posts it (the money has already been spent), or keeps it as a draft (Save draft, E1). The two
 * are separate steps, as for an invoice: a posting a rule of the books refuses (closed period, the approval limit)
 * leaves the draft, and its page says why. The draft being changed (id, with the version it was read at) is saved, and
 * posted too. Then its page opens (Save and close), or an empty expense that says what was saved (Save and new).
 * A posted expense is edited in place with a reason (intent=correct): it keeps its number and shows the new figures,
 * and the API keeps the version before in its history.
 */
export async function createExpense(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const existing = text(form, "id");
  const correcting = Boolean(existing) && form.get("intent") === "correct";
  const posting = !correcting && form.get("intent") !== "draft";
  let id: string;
  let number: string | null = null;
  let was = "";   // the number the form showed, when it was saved under another
  try {
    const reason = text(form, "reason");
    if (correcting && (!reason || reason.trim().length < 3)) {
      return { error: "Say why it is being changed: the reason is kept in the history.", fields: { reason: ["Required"] } };
    }
    // An edit of a posted expense has no draft-or-post choice: it stays posted.
    const body = correcting ? { ...invoiceBody(form), reason, ...acknowledgeOf(form) } : { ...invoiceBody(form), intent: "draft" };
    const version = Number(text(form, "lock_version"));
    if (existing) {
      const kept = await ledgerly.updateExpense(existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}) }, ctx);
      id = kept.id;
      number = kept.number;
    } else {
      const made = await ledgerly.createExpense(body, ctx);
      id = made.id;
      number = made.number;
      was = numberShown(form, made.number);
    }
  } catch (error) {
    return refusal(error);
  }
  if (correcting) redirect(`/expenses/${encodeURIComponent(id)}?corrected=1`);
  // A new one saved from a form the assistant filled in is logged as prepared with it (never in the way of the save).
  if (!existing) await preparedWithAssistant(form, "expense", id, ctx);
  // 112: its tags now; files chosen on the form go up from the browser before the page opens.
  const page = withQuery(`/expenses/${encodeURIComponent(id)}`, was);
  const pending = await afterSave("expense", id, form, ctx, page);
  const flag = posting ? await postSaved(id, () => ledgerly.postExpense(id, ctx)) : "";
  // Save and new: an empty expense, which says what became of this one. Files chosen on the form go up first.
  const to = wantsNew(form) ? nextFormHref("expense", { id, number }, flag) : withQuery(page, flag);
  if (pending?.next) return { next: { ...pending.next, href: to, page: withQuery(page, flag) } };
  if (pending) return pending;
  redirect(to);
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
    await ledgerly.voidExpense(text(form, "id") ?? "", text(form, "reason") ?? "", ctx, acknowledgeOf(form));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. The number is kept and the entry reversed." };
}

/**
 * 172: what the country pack says about withholding tax from this supplier, for the expense form's suggestion: the rate,
 * the thresholds, or why none is withheld (an exemption certificate). Null when it cannot be asked (a role that may not
 * record expenses, a supplier not of this company). Read only.
 */
export async function expenseWithholding(supplierId: string): Promise<WithholdingAdvice | null> {
  if (!/^[0-9a-f-]{36}$/i.test(supplierId)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return await ledgerly.expenseWithholdingAdvice(supplierId, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}
