"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type PaymentReceived } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { getSession } from "@/lib/session";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";
import { getOpenForName } from "@/lib/data";
import type { NameOpen, RecordedPayment } from "@/lib/depositNames";
import { paymentAcknowledge, paymentBody, settledIn, settleProblem } from "@/lib/payments";
import type { Added } from "@/app/(app)/quick-add-actions";

/* Server Functions behind bank deposits. The API checks who may make, edit or void one (banking.deposit). */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot make or change deposits." };
  return formStateFromError(error);
}

const json = <T,>(form: FormData, name: string, fallback: T): T => {
  try {
    return JSON.parse(text(form, name) ?? "") as T;
  } catch {
    return fallback;
  }
};

/**
 * Makes a deposit, or (with an id and a reason) saves its edit. The payments, what the bank gave for those in another
 * currency, and the other lines come as JSON from the form's own state. "Save and new" opens a blank form saying what was saved; "Save and close" opens the deposit.
 * Save draft keeps a new one to finish later (E2); a reopened draft is posted and is gone.
 */
export async function saveDeposit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id");
  const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");
  const banked = json<Record<string, string>>(form, "banked", {});
  const body: Record<string, unknown> = {
    date: text(form, "date") ?? "", bank_account_id: text(form, "bank_account_id") ?? "",
    payments: json<string[]>(form, "payments", []), lines: json<Record<string, string>[]>(form, "lines", []),
    // 170: the rate of a deposit into an account in another currency (none in the company's), and what the bank gave
    // for each payment in another currency on a deposit in the company's.
    ...(text(form, "fx_rate") ? { fx_rate: text(form, "fx_rate") } : {}),
    ...(Object.keys(banked).length > 0 ? { banked } : {}),
    // 171: whether the other money was typed before tax or including it (sent only when the form offers tax codes).
    ...(text(form, "amounts_are") ? { amounts_are: text(form, "amounts_are") } : {}),
    ...(text(form, "memo") ? { memo: text(form, "memo") } : {}),
    ...(text(form, "slip_number") ? { slip_number: text(form, "slip_number") } : {}),
    ...(amount(text(form, "cash_back_amount")) ? { cash_back_amount: amount(text(form, "cash_back_amount")), cash_back_account_id: text(form, "cash_back_account_id") ?? null } : {}),
    ...(text(form, "cash_back_memo") ? { cash_back_memo: text(form, "cash_back_memo") } : {}),
    ...(id ? { reason: text(form, "reason") ?? "", ...acknowledgeOf(form) } : {}),
  };
  let saved: { id: string; number: number } | null = null;
  let to: string | null = null;
  try {
    // A new deposit may be saved as a draft (E2), or be a reopened draft posted; an edit is never a draft.
    const step = id ? null : await draftStep("deposit", form, body, ctx);
    if (step && "saved" in step) to = savedDraftHref("deposit");
    else if (step) to = postedHref(step.posted);
    else saved = id ? await ledgerly.editDeposit(id, body, ctx) : await ledgerly.makeDeposit(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  if (to || !saved) redirect(to ?? "/banking/deposits");
  if (form.get("then") === "new") redirect(`/banking/deposits/new?saved=${saved.number}`);
  redirect(`/banking/deposits/${encodeURIComponent(saved.id)}`);
}

/*
 * Step 8: a name chosen on an other-money line. What is open for it is read when it is chosen (read only: the API's open
 * items and lists check who may see them); a payment received against a customer's invoices, or a supplier's refund of
 * a credit or advance, is recorded into undeposited funds through the same routes as Receive payment and Refunds
 * (payments.receive), and then waits on the deposit, ticked.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What is open for a customer or supplier chosen on a deposit line, in every currency; null when there is nothing to say. */
export async function openForName(side: "customer" | "supplier", contactId: string): Promise<NameOpen | null> {
  if ((side !== "customer" && side !== "supplier") || !UUID.test(contactId)) return null;
  return getOpenForName(side, contactId);
}

function quickRefusal(error: unknown, what: string): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: `Your role cannot ${what}.` };
  // Asked to confirm what the form already confirmed (or something it does not ask about): said, nothing saved.
  if (error instanceof ApiError && error.status === 409 && typeof (error.body as { message?: unknown } | null)?.message === "string") {
    return { error: (error.body as { message: string }).message };
  }
  return formStateFromError(error);
}

/** The company's undeposited funds: where a payment recorded from a deposit always goes, whatever the browser sends. */
async function undepositedFunds(ctx: { token: string; companyId: string }): Promise<string | null> {
  return (await ledgerly.accounts(ctx)).data.find((a) => a.system_key === "undeposited_funds" && a.is_active)?.id ?? null;
}

/**
 * A payment received against a customer's open invoices from a deposit line: the fields of Receive payment (lib/payments
 * paymentBody), into undeposited funds, with `acknowledge: unallocated` only when Keep as a credit is ticked, as Receive
 * payment sends it. Answers the payment as recorded, for the deposit to tick.
 */
export async function receiveForDeposit(form: FormData): Promise<Added<RecordedPayment>> {
  const ctx = await context();
  const settled = settledIn(form);
  const missing = settleProblem(settled, settled.length, form.get("keep_as_credit") === "on", "invoice");
  if (missing) return { error: missing };
  try {
    const account = await undepositedFunds(ctx);
    if (!account) return { error: "This company has no undeposited funds account to receive the payment into." };
    const body: Record<string, unknown> = { ...paymentBody(form), account_id: account, ...paymentAcknowledge(form) };
    delete body.fee;   // money taken to the bank with the deposit: no bank fee was kept on it
    delete body.account_amount;
    const p = await ledgerly.receivePayment(body, ctx);
    return { added: recorded(p) };
  } catch (error) {
    return quickRefusal(error, "record payments received");
  }
}

/** A supplier's refund of a credit (credit_id) or of an advance (payment_id) from a deposit line, into undeposited funds. */
export async function refundForDeposit(form: FormData): Promise<Added<RecordedPayment>> {
  const ctx = await context();
  const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");
  const [kind, id] = (text(form, "source") ?? "").split(":");
  if (!(kind === "vendor_credit" || kind === "payment_made") || !UUID.test(id ?? "")) return { error: "Choose the credit or advance the supplier refunds." };
  try {
    const account = await undepositedFunds(ctx);
    if (!account) return { error: "This company has no undeposited funds account to receive the refund into." };
    const body: Record<string, unknown> = {
      contact_id: text(form, "contact_id") ?? "", account_id: account, payment_date: text(form, "payment_date") ?? "", method: text(form, "method") ?? "",
      currency: text(form, "currency") ?? "", amount: amount(text(form, "amount")), ...(kind === "vendor_credit" ? { credit_id: id } : { payment_id: id }),
      ...(text(form, "reference") ? { reference: text(form, "reference") } : {}),
      ...(text(form, "payment_method_id") ? { payment_method_id: text(form, "payment_method_id") } : {}),
      ...(amount(text(form, "fx_rate")) ? { fx_rate: amount(text(form, "fx_rate")) } : {}),
    };
    const p = await ledgerly.recordRefund("supplier", body, ctx);
    return { added: recorded(p) };
  } catch (error) {
    return quickRefusal(error, "record a supplier's refund");
  }
}

/** What the deposit needs of the payment just recorded: no more than its own list of waiting payments shows. */
function recorded(p: PaymentReceived): RecordedPayment {
  return { id: p.id, contact_id: p.contact_id, contact: p.contact ? { name: p.contact.name } : null, payment_date: p.payment_date, method: p.method,
    payment_method_id: p.payment_method_id ?? null, reference: p.reference, currency: p.currency, amount: p.amount, fee: p.fee, fx_rate: p.fx_rate, account_amount: p.account_amount ?? null };
}

/** Voids a deposit with the reason given: its entry is reversed and its payments wait to be deposited again. */
export async function voidDeposit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.voidDeposit(text(form, "id") ?? "", text(form, "reason") ?? "", ctx, acknowledgeOf(form));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. Its payments are waiting to be deposited again." };
}
