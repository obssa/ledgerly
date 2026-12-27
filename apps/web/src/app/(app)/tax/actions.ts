"use server";

import { companyDate } from "@/lib/data";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type TaxRate, type TaxSettlePreview } from "@/lib/api";
import { rateFromPercent } from "@/lib/tax";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { entryLabel } from "@/lib/journal";
import { formatAmount } from "@/lib/format";
import { getSession } from "@/lib/session";

/* Server Functions behind the tax centre. The API checks who may file and settle returns (tax.file) and every rule. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot file tax returns." };
  return formStateFromError(error);
}

/** File the return for the period on screen: its figures are kept as they are, and the period is locked for that tax. */
export async function fileTaxReturn(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let id: string;
  try {
    id = (await ledgerly.fileTaxReturn({
      kind: text(form, "kind") ?? "", period_start: text(form, "period_start") ?? "", period_end: text(form, "period_end") ?? "",
      filed_on: text(form, "filed_on") ?? "", reference: text(form, "reference") ?? null,
    }, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  redirect(`/tax/returns/${encodeURIComponent(id)}`);
}

/**
 * Tax › Tax rates: a new rate, or a new version of one from another day (a change in the law). The rate is typed as a
 * percentage and sent as the API's fraction. The API checks the permission (tax.manage) and every rule.
 */
export async function addTaxRate(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const rate = rateFromPercent(text(form, "rate") ?? "");
  if (rate === null) return { error: "Give the rate as a percentage below 100, such as 15 or 7.5.", fields: { rate: ["A percentage below 100."] } };
  const kind = (text(form, "kind") ?? "") as TaxRate["kind"];
  try {
    await ledgerly.createTaxRate({ code: (text(form, "code") ?? "").toUpperCase(), name: text(form, "name") ?? "", kind, rate,
      effective_from: text(form, "effective_from") ?? "", ...(form.get("reverse_charge") === "on" ? { reverse_charge: true } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot add tax rates." };
    return refusal(error);
  }
  refresh();
  return { notice: kind === "tot" ? "Rate added. Turnover tax returns are now open in the Tax centre." : "Rate added." };
}

/** Settle a filed return: what is due is paid from a bank, wallet or cash account. */
export async function settleTaxReturn(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.settleTaxReturn(text(form, "id") ?? "", { date: text(form, "date") ?? "", bank_account_id: text(form, "bank_account_id") ?? null }, ctx);
    refresh();
    return { notice: `Settled on ${await companyDate(done.settled_on)}${done.settlement ? ` (journal ${entryLabel(done.settlement)})` : ""}.` };
  } catch (error) {
    return refusal(error);
  }
}

/**
 * 172: what settling the return on another day would pay, for the form before Save. Null when it cannot be told (a
 * date outside what the API takes, the session gone): the form then keeps what it showed.
 */
export async function settlePreview(id: string, date: string): Promise<TaxSettlePreview | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return await ledgerly.taxSettlePreview(id, date, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/**
 * 172: clear tax customers withheld (withholding receivable): used against profit tax, to the account it is owed on,
 * or written off to an expense. One entry; the API checks the amount against what the account holds, and who may.
 */
export async function clearWithheld(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.clearWithholding({
      how: text(form, "how") ?? "", date: text(form, "date") ?? "", amount: (text(form, "amount") ?? "").replace(/[,\s]/g, ""),
      account_id: text(form, "account_id") ?? "", note: text(form, "note") ?? "",
    }, ctx);
    refresh();
    return { notice: `Cleared (journal ${entryLabel(done.entry)}). Tax withheld by customers now holds ${formatAmount(done.balance)}.` };
  } catch (error) {
    return refusal(error);
  }
}

/** 172: undo a clearing of tax customers withheld: reversed on the day given, with a reason. */
export async function undoClearing(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.undoWithholdingClearing(text(form, "id") ?? "", { date: text(form, "date") ?? "", reason: text(form, "reason") ?? "" }, ctx);
    refresh();
    return { notice: `Undone (journal ${entryLabel(done.reversal)}): the tax is back to claim.` };
  } catch (error) {
    return refusal(error);
  }
}
