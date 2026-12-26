"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { acknowledgeOf } from "@/lib/editWarnings";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { openingLines } from "@/lib/opening";
import { getSession } from "@/lib/session";

/** Enters (or replaces) the opening balances. Entered again, the opening entry keeps its number and shows the new figures; the version before is kept. */
export async function saveOpeningBalances(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");

  let difference = "0.00";
  try {
    difference = (await ledgerly.saveOpeningBalances(openingLines(form), { token, companyId }, acknowledgeOf(form).acknowledge)).difference;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot enter opening balances. Ask an accountant, owner or admin." };
    return formStateFromError(error);
  }
  refresh();
  // 168: each save says what finishes them, so they are not left open by mistake.
  const finish = " When everything from the old books is in, finish and lock them.";
  return {
    notice: difference === "0.00"
      ? `Opening balances posted. They balance.${finish}`
      : `Opening balances posted. The difference of ${difference} went to Opening balance equity: check it before closing the first period.${finish}`,
  };
}

/**
 * 168: the opening balances finished and locked for good, by an owner or admin who ticked that everything from the old
 * books is in. With "Move it" chosen, Opening balance equity is first brought to zero against the equity account named.
 */
export async function lockOpeningBalances(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const tick = "Tick that everything from the old books is in and checked.";
  if (form.get("confirm") !== "yes") return { error: tick, fields: { confirm: [tick] } };
  const move = form.get("equity") === "move" ? text(form, "move_equity_to") : undefined;
  let left = "0.00";
  try {
    left = (await ledgerly.lockOpeningBalances({ confirm: true, ...(move ? { move_equity_to: move } : {}) }, { token, companyId })).equity_left ?? "0.00";
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Only an owner or admin locks the opening balances." };
    return formStateFromError(error);
  }
  refresh();
  return { notice: left === "0.00"
    ? "Opening balances locked. Opening balance equity reads zero. A correction from now on is an entry dated after the conversion date."
    : "Opening balances locked, with the rest left on Opening balance equity. A correction from now on is an entry dated after the conversion date." };
}

/**
 * An open invoice or bill from the old books (057): what a customer still owed, or what was still owed to a supplier,
 * on the conversion date. It posts on that date against opening balance equity and is paid like any other.
 */
export async function enterOpeningDocument(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const type = form.get("type") === "bill" ? "bill" : "invoice";
  const amount = (text(form, "amount") ?? "").replace(/[\s,]/g, "");
  let number: string;
  try {
    number = (await ledgerly.enterOpeningDocument(type, {
      contact_id: text(form, type === "bill" ? "supplier_id" : "customer_id") ?? "",
      ...(text(form, "number") ? { number: text(form, "number") } : {}),
      ...(type === "bill" ? { reference: text(form, "reference") ?? "" } : {}),
      issue_date: text(form, "issue_date") ?? "",
      due_date: text(form, "due_date") ?? null,
      currency: text(form, "currency") ?? "",
      amount,
    }, { token, companyId })).number;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot enter opening balances. Ask an accountant, owner or admin." };
    const state = formStateFromError(error);
    // The supplier or customer field the API names as contact_id.
    if (state.fields?.contact_id) state.fields = { ...state.fields, [type === "bill" ? "supplier_id" : "customer_id"]: state.fields.contact_id };
    return state;
  }
  refresh();
  return { notice: `${type === "bill" ? "Bill" : "Invoice"} ${number} brought in. It is owed from the conversion date and paid like any other.` };
}

/**
 * A customer's credit, or an advance paid to a supplier, standing on the conversion date (140): it posts on that date
 * against opening balance equity and waits on the name's account as not applied, used like any other credit.
 */
export async function enterOpeningCredit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const side = form.get("side") === "payable" ? "payable" : "receivable";
  const who = side === "payable" ? "credit_supplier_id" : "credit_customer_id";
  const amount = (text(form, "credit_amount") ?? "").replace(/[\s,]/g, "");
  let made: { amount: string; currency: string; contact: { name: string } };
  try {
    made = await ledgerly.enterOpeningCredit({
      side, contact_id: text(form, who) ?? "", amount,
      ...(text(form, "credit_currency") ? { currency: text(form, "credit_currency") } : {}),
    }, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot enter opening balances. Ask an accountant, owner or admin." };
    const state = formStateFromError(error);
    // The form's own field names for what the API calls contact_id, amount and currency.
    if (state.fields) {
      const { contact_id, amount: a, currency, ...rest } = state.fields;
      state.fields = { ...rest, ...(contact_id ? { [who]: contact_id } : {}), ...(a ? { credit_amount: a } : {}), ...(currency ? { credit_currency: currency } : {}) };
    }
    return state;
  }
  refresh();
  return { notice: side === "payable"
    ? `Advance of ${made.currency} ${made.amount} to ${made.contact.name} brought in. It waits as not applied: use it in Pay bills.`
    : `Credit of ${made.currency} ${made.amount} for ${made.contact.name} brought in. It waits as not applied: use it in Receive a payment.` };
}
