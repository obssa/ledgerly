"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type Moved } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";
import { formatAmount, formatMoney } from "@/lib/format";

/* Server Functions behind the chart of accounts. The API checks who may change it (accounting.chart) and every rule. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot change the chart of accounts." };
  return formStateFromError(error);
}

export async function addAccount(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.addAccount({ code: text(form, "code") ?? "", name: text(form, "name") ?? "", type: text(form, "type") ?? "",
      ...(text(form, "kind") ? { kind: text(form, "kind") } : {}), ...(text(form, "parent_id") ? { parent_id: text(form, "parent_id") } : {}),
      ...(text(form, "currency") ? { currency: text(form, "currency") } : {}),
      ...(form.has("pays_bills") ? { pays_bills: true } : {}) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: `Account ${text(form, "code")} added.` };
}

/** Module 1: adds the accounts of an industry template that the chart does not have yet. */
export async function addIndustryAccounts(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let added: { code: string }[];
  try {
    ({ added } = await ledgerly.addIndustryAccounts(text(form, "industry") ?? "", ctx));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: added.length === 0 ? "Nothing to add: the chart has all of them." : `Added ${added.length} account${added.length === 1 ? "" : "s"}: ${added.map((a) => a.code).join(", ")}.` };
}

/** Adds the standard chart's accounts that the chart does not have yet (a company that began with its own). */
export async function addStandardAccounts(): Promise<FormState> {
  const ctx = await context();
  let added: { code: string }[];
  try {
    ({ added } = await ledgerly.addStandardAccounts(ctx));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: added.length === 0 ? "Nothing to add: the chart has all of them." : `Added ${added.length} account${added.length === 1 ? "" : "s"}.` };
}

/**
 * 136: "This is a bank, wallet or cash account": a General asset becomes a money account of the kind chosen, with its
 * entries, at the top of the chart or under an account of that kind. The API checks banking.manage and records it.
 */
export async function makeMoneyAccount(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  try {
    await ledgerly.makeMoneyAccount(id, { kind: text(form, "kind") ?? "", ...(text(form, "parent_id") ? { parent_id: text(form, "parent_id") } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role does not open bank accounts: ask an owner, accountant or bookkeeper." };
    return refusal(error);
  }
  redirect(`/banking/${encodeURIComponent(id)}`);
}

/**
 * An account kept in another currency that holds none of it, with value left in the company's currency: that value is
 * cleared to exchange gain or loss (137). The API checks accounting.revalue, that nothing of the currency is left on the
 * date, and records it.
 */
export async function clearRemainder(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let done: { entry: { id: string; number: number }; cleared: string; currency: string };
  try {
    done = await ledgerly.clearRemainder(text(form, "id") ?? "", { ...(text(form, "date") ? { date: text(form, "date") } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role does not post exchange differences: ask an owner or accountant." };
    return refusal(error);
  }
  refresh();
  return { notice: `Cleared ${formatMoney(done.cleared.replace(/^-/, ""), done.currency)} to exchange gain or loss.` };
}

export async function changeAccount(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body: Record<string, unknown> = {};
  for (const name of ["code", "name"]) if (form.has(name)) body[name] = text(form, name) ?? "";
  if (form.has("kind")) body.kind = text(form, "kind") ?? null;
  if (form.has("parent_id")) body.parent_id = text(form, "parent_id") ?? null;
  if (form.has("currency")) body.currency = text(form, "currency") ?? null;
  if (form.has("pays_bills_shown")) body.pays_bills = form.has("pays_bills");
  if (form.has("is_active")) body.is_active = form.get("is_active") === "true";
  try {
    await ledgerly.changeAccount(text(form, "id") ?? "", body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: form.has("is_active") ? (body.is_active ? "Restored." : "Archived.") : "Saved." };
}

/** What a move says when it is done: the notice, and what was moved for the links that follow. */
export type MoveState = FormState & { moved?: Moved };

/**
 * An old balance on a sub-account under accounts receivable or payable, moved onto the control account for one customer
 * or supplier: one journal entry, never made without being asked. The API checks journals.create, the account, the
 * name and the amount, posts it as any manual journal (above the approval limit it waits for approval) and records it.
 */
export async function moveToControl(_: MoveState | undefined, form: FormData): Promise<MoveState> {
  const ctx = await context();
  const amount = (text(form, "amount") ?? "").replace(/[\s,]/g, "");
  let moved: Moved;
  try {
    ({ moved } = await ledgerly.moveToControl(text(form, "id") ?? "", {
      contact_id: text(form, "contact_id") ?? "",
      ...(text(form, "date") ? { date: text(form, "date") } : {}),
      ...(amount ? { amount } : {}),
      ...(text(form, "memo") ? { memo: text(form, "memo") } : {}),
    }, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role does not write journal entries: ask an owner or accountant." };
    return formStateFromError(error);
  }
  refresh();
  const what = `${formatAmount(moved.amount)} moved from ${moved.account.code} ${moved.account.name} to ${moved.contact.name}'s account`;
  return { moved, notice: moved.status === "posted" ? `${what}.` : "The journal entry is above the approval limit: it waits for approval, and nothing has moved yet." };
}
