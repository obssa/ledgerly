"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type BillReferenceCheck, type WithholdingAdvice } from "@/lib/api";
import { confirmStateFromError, formStateFromError, text, type FormState } from "@/lib/forms";
import { afterSave } from "@/lib/afterSave";
import { postSaved } from "@/lib/postSaved";
import { aboveApprovalLimit, SENT_NOTICE } from "@/lib/refusedPosting";
import { numberShown, withQuery } from "@/lib/numbering";
import { nextFormHref, wantsNew } from "@/lib/savedNote";
import { invoiceBody, reverseWithholdingOf } from "@/lib/invoice";
import { getSession } from "@/lib/session";
import { acknowledgeOf } from "@/lib/editWarnings";
import { preparedWithAssistant } from "@/lib/assist/logged";

/*
 * Server Functions behind the bill screens. The API recalculates every amount and decides who may save (bills.create),
 * approve (bills.approve) and void (transactions.edit).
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
    return { error: "Someone else changed this bill after you opened it. Open it again to see their changes, then make yours." };
  }
  if (error instanceof ApiError && error.status === 422 && (error.body as { type?: string } | null)?.type) {
    return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
  }
  return formStateFromError(error);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the supplier's bill number is free for that supplier, and the one to use when it is not: the bill form asks
 * as the number is typed. Null when it could not be asked; saving checks again.
 */
export async function checkBillNumber(contactId: string, reference: string, billId?: string): Promise<BillReferenceCheck | null> {
  const { token, companyId } = await getSession();
  const typed = reference.trim();
  if (!token || !companyId || !UUID.test(contactId) || typed === "" || typed.length > 60 || (billId && !UUID.test(billId))) return null;
  try {
    return await ledgerly.checkBillReference({ contact_id: contactId, reference: typed, ...(billId ? { bill_id: billId } : {}) }, { token, companyId });
  } catch {
    return null;
  }
}

/**
 * Saves a new bill, the draft being edited (with the version it was read at), or corrects a posted bill with a
 * reason (intent=correct: the API reverses and reposts it and keeps the old version). With intent=approve the saved
 * bill is then posted: refused, the draft stays and its page says why; above its maker's approval limit, it goes for
 * approval in the same step. Then the bill's page opens (Save and close), or an empty bill that says what was saved
 * (Save and new).
 */
/**
 * 180: what the country pack says about withholding tax from this supplier, for the bill form's suggestion: the rate,
 * the thresholds, or why none is withheld (an exemption certificate). Null when it cannot be asked (a role that may not
 * record bills, a supplier not of this company). Read only.
 */
export async function billWithholding(supplierId: string): Promise<WithholdingAdvice | null> {
  if (!/^[0-9a-f-]{36}$/i.test(supplierId)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return await ledgerly.billWithholdingAdvice(supplierId, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export async function createBill(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const existing = text(form, "id");
  const correcting = form.get("intent") === "correct";
  let id: string;
  let number: string | null = null;
  let was = "";   // our own number as the form showed it, when the bill was saved under another
  try {
    const body = invoiceBody(form);
    const version = Number(text(form, "lock_version"));
    const reason = text(form, "reason");
    if (existing && correcting && (!reason || reason.trim().length < 3)) {
      return { error: "Say why it is being changed: the reason is kept in the history.", fields: { reason: ["Required"] } };
    }
    if (existing) {
      const kept = await ledgerly.updateBill(existing, { ...body, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}), ...(correcting ? { reason, ...acknowledgeOf(form) } : {}) }, ctx);
      id = kept.id;
      number = kept.number;
    } else {
      const made = await ledgerly.createBill(body, ctx);
      id = made.id;
      number = made.number;
      was = numberShown(form, made.number);
    }
  } catch (error) {
    return refusal(error);
  }
  if (correcting) redirect(`/bills/${encodeURIComponent(id)}?corrected=1`);
  // A new one saved from a form the assistant filled in is logged as prepared with it (never in the way of the save).
  if (!existing) await preparedWithAssistant(form, "bill", id, ctx);
  // 112: its tags now; files chosen on the form go up from the browser before the page opens.
  const page = withQuery(`/bills/${encodeURIComponent(id)}`, was);
  const pending = await afterSave("bill", id, form, ctx, page);
  // The draft is saved. A fixed flag, never text in the URL: the bill page says what became of the posting.
  let flag = form.get("intent") === "approve" ? await postSaved(id, () => ledgerly.approveBill(id, ctx), () => ledgerly.submitBill(id, ctx)) : "";
  // A role that cannot post sends it to someone who can. Refused, the draft is saved all the same: its page says why
  // and offers Send for approval again.
  let asked = false;
  if (form.get("intent") === "submit") asked = (flag = await postSaved(id, () => ledgerly.submitBill(id, ctx))) === "";
  // Save and new: an empty bill, which says what became of this one. Files chosen on the form go up first.
  const to = wantsNew(form) ? nextFormHref("bill", { id, number }, asked ? "posted=sent" : flag) : withQuery(page, flag);
  if (pending?.next) return { next: { ...pending.next, href: to, page: withQuery(page, flag) } };
  if (pending) return pending;
  redirect(to);
}

export async function billAction(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const action = form.get("action");
  try {
    if (action === "approve") {
      try {
        await ledgerly.approveBill(id, ctx);
      } catch (error) {
        // Above its maker's limit: a draft goes for approval in the same step. One already waiting cannot be sent
        // again, so the person is told who has to approve it.
        if (!aboveApprovalLimit(error)) throw error;
        try {
          await ledgerly.submitBill(id, ctx);
        } catch {
          throw error;
        }
        refresh();
        return { notice: SENT_NOTICE };
      }
    } else if (action === "submit") await ledgerly.submitBill(id, ctx);
    else if (action === "void") await ledgerly.voidBill(id, text(form, "reason") ?? "", ctx, acknowledgeOf(form));
    else if (action === "reject") await ledgerly.rejectBill(id, text(form, "reason") ?? "", ctx);
    else return { error: "Unknown action." };
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: action === "approve" ? "Posted." : action === "submit" ? "Sent for approval." : action === "reject" ? "Sent back to draft, with your reason in its history."
    : "Voided. It no longer counts in the books; the number is kept." };
}

/**
 * A supplier credit for a posted bill, or the draft being changed (credit_id, with the version it was read at): saved,
 * then posted as a bill is (Save and close), sent for approval by a role that cannot post, or kept as a draft (Save
 * draft). It opens on its own page, which says what became of the posting.
 */
export async function createSupplierCredit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const billId = text(form, "invoice_id") ?? "";
  const creditId = text(form, "credit_id");
  const body = invoiceBody(form);
  const fields = { issue_date: body.issue_date, notes: body.notes, reference: body.reference, lines: body.lines, restock: form.get("restock") === "1", ...(body.number ? { number: body.number } : {}), ...reverseWithholdingOf(form) };
  let id: string;
  let was = "";
  try {
    if (creditId) {
      const version = Number(text(form, "lock_version"));
      id = (await ledgerly.updateSupplierCredit(creditId, { ...fields, ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}) }, ctx)).id;
    } else {
      const made = await ledgerly.createSupplierCredit(billId, fields, ctx);
      id = made.id;
      was = numberShown(form, made.number);
    }
  } catch (error) {
    return refusal(error);
  }
  const flag = form.get("intent") === "approve" ? await postSaved(id, () => ledgerly.approveBill(id, ctx), () => ledgerly.submitBill(id, ctx)) : "";
  if (form.get("intent") === "submit") {
    try {
      await ledgerly.submitBill(id, ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
      // The draft is saved all the same; its page offers Send for approval again.
    }
  }
  redirect(withQuery(`/bills/${encodeURIComponent(id)}`, was, flag));
}

export async function applySupplierCredit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.applySupplierCredit(text(form, "credit_note_id") ?? "", { bill_id: text(form, "invoice_id") ?? "", amount: (text(form, "amount") ?? "").replace(/,/g, "") }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Credit applied." };
}

/** Module 4: a freight, duty or clearing bill added to the cost of the goods another bill brought in (060). */
export async function applyLandedCost(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const amount = (text(form, "amount") ?? "").replace(/[\s,]/g, "");
  let done: { amount: string; inventory: string; cost_of_sales: string };
  try {
    done = await ledgerly.applyLandedCost(text(form, "id") ?? "", {
      goods_bill_id: text(form, "goods_bill_id") ?? "", method: form.get("method") === "quantity" ? "quantity" : "value",
      ...(amount ? { amount } : {}), ...(text(form, "date") ? { date: text(form, "date") } : {}),
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: `${done.amount} added: ${done.inventory} onto the goods on hand, ${done.cost_of_sales} to cost of goods sold.` };
}
