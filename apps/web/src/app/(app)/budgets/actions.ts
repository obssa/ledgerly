"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly, type BudgetPrefill, type BudgetSubdivide } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession } from "@/lib/session";

/* Server Functions behind budgets (119). The API checks who may keep budgets (accounting.budgets) and every rule. */

const PREFILLS: BudgetPrefill[] = ["none", "actuals", "budget", "grow", "average", "target"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown, what: string): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: `Your role cannot ${what}.` };
  if (error instanceof ApiError && error.status === 404) return { error: "This budget is no longer there." };
  return formStateFromError(error);
}

/** Add budget: a name, the fiscal year, how it is subdivided, and what it starts from; then its amounts. */
export async function createBudget(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const prefill = text(form, "prefill");
  const from = text(form, "from_budget_id");
  let id: string;
  try {
    id = (await ledgerly.createBudget({
      name: text(form, "name") ?? "",
      fiscal_year_start: text(form, "fiscal_year_start") ?? "",
      subdivide: (text(form, "subdivide") ?? "none") as BudgetSubdivide,
      prefill: PREFILLS.find((p) => p === prefill) ?? "none",
      ...(prefill === "budget" && from && UUID.test(from) ? { from_budget_id: from } : {}),
      // The assistant's drafts: the API checks each figure (a percentage from -100 to 1000, an income above zero).
      ...(prefill === "grow" ? { change_percent: (text(form, "change_percent") ?? "").replace(/[,\s%]/g, "") } : {}),
      ...(prefill === "target" ? { target_income: (text(form, "target_income") ?? "").replace(/[,\s]/g, "") } : {}),
    }, ctx)).id;
  } catch (error) {
    return refusal(error, "make budgets");
  }
  redirect(`/budgets/${encodeURIComponent(id)}`);
}

/**
 * Saves the grid: the name and every account's twelve amounts (for one location, class or project of a subdivided
 * budget). The lines come as JSON from the grid's state; the API checks each account and amount.
 */
export async function saveBudget(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const dimension = text(form, "dimension_id");
  let lines: { account_id: string; amounts: (string | null)[] }[];
  try {
    const parsed = JSON.parse(String(form.get("lines") ?? "[]")) as unknown;
    if (!Array.isArray(parsed)) throw new Error("lines");
    lines = parsed.map((l: { account_id?: unknown; amounts?: unknown }) => ({
      account_id: String(l.account_id ?? ""),
      amounts: Array.isArray(l.amounts) ? l.amounts.slice(0, 12).map((v) => (typeof v === "string" && v.trim() !== "" ? v.trim().replace(/,/g, "") : null)) : [],
    })).filter((l) => l.amounts.some((v) => v !== null));
  } catch {
    return { error: "The amounts could not be read. Reload the page and try again." };
  }
  try {
    await ledgerly.updateBudget(id, { name: text(form, "name") ?? "", ...(dimension && UUID.test(dimension) ? { dimension_id: dimension } : {}), lines }, ctx);
    refresh();
    return { notice: "Budget saved." };
  } catch (error) {
    return refusal(error, "change budgets");
  }
}

export async function deleteBudget(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.deleteBudget(text(form, "id") ?? "", ctx);
  } catch (error) {
    return refusal(error, "delete budgets");
  }
  refresh();
  redirect("/budgets");
}
