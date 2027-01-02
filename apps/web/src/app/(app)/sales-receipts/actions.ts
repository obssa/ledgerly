"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { confirmStateFromError, formStateFromError, text, type FormState } from "@/lib/forms";
import { invoiceBody } from "@/lib/invoice";
import { postSaved } from "@/lib/postSaved";
import { numberShown, withQuery } from "@/lib/numbering";
import { nextFormHref, wantsNew } from "@/lib/savedNote";
import { getSession } from "@/lib/session";
import { acknowledgeOf } from "@/lib/editWarnings";

/*
 * Server Functions behind the cash sale screens (070). The API decides who may record one, or change and post a draft
 * (invoices.create and payments.receive), and who may edit a posted one or void it (transactions.edit), and recalculates
 * every amount.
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
    return { error: "Someone else changed this cash sale after you opened it. Open it again to see their changes, then make yours." };
  }
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

/**
 * Saves the cash sale, then posts it (the money is already in), or keeps it as a draft (Save draft, E1). The two are
 * separate steps, as for an invoice: a posting a rule of the books refuses (a closed period, for example) leaves
 * the draft, and its page says why. The draft being changed (id, with the version it was read at) is saved, and posted
 * too. Then its page opens (Save and close), or an empty cash sale that says what was saved (Save and new).
 * A posted cash sale is edited in place with a reason (intent=correct, 155): it keeps its number and shows the new
 * figures, and the API keeps the version before in its history.
 */
export async function createSalesReceipt(_: FormState | undefined, form: FormData): Promise<FormState> {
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
    // An edit of a posted cash sale has no draft-or-post choice: it stays posted.
    const body = correcting ? { ...invoiceBody(form), reason, ...acknowledgeOf(form) } : { ...invoiceBody(form), intent: "draft" };
    const version = Number(text(form, "lock_version"));
    if (existing) {
      const kept = await ledgerly.updateSalesReceipt(existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}) }, ctx);
      id = kept.id;
      number = kept.number;
    } else {
      const made = await ledgerly.createSalesReceipt(body, ctx);
      id = made.id;
      number = made.number;
      was = numberShown(form, made.number);
    }
  } catch (error) {
    return refusal(error);
  }
  const flag = posting ? await postSaved(id, () => ledgerly.postSalesReceipt(id, ctx)) : "";
  // Save and new: an empty cash sale, which says what became of this one.
  if (!correcting && wantsNew(form)) redirect(nextFormHref("sales_receipt", { id, number }, flag));
  redirect(withQuery(`/sales-receipts/${encodeURIComponent(id)}`, correcting ? "corrected=1" : "", was, flag));
}

/** A draft posted from its page: the entry (and any goods out) is made as recording it would have, under its number. */
export async function postSalesReceipt(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.postSalesReceipt(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Posted. The money received now shows in the books." };
}

export async function voidSalesReceipt(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.voidSalesReceipt(text(form, "id") ?? "", text(form, "reason") ?? "", ctx, acknowledgeOf(form));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. The number is kept, the entry reversed and any goods are back in stock." };
}
